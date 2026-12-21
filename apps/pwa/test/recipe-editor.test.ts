import { describe, expect, it } from 'vitest';
import { parseRecipes, load } from '@zeruhur/tsundoku-core';
import { applyRecipeEdit, guidedRecipe, guidedSource, previewRecipe, recipeBlocks, RECIPE_PRESETS, renameRecipe, saveRepoRecipe, singleRecipe, uniqueRecipeName, RecipeEditor } from '../src/recipe-editor';
import { decodeBase64Utf8, encodeBase64Utf8, type HttpFetch } from '../src/github';

const first = '[first]\r\nmode: weighted ; keep\r\n; in block\r\nfilter: owned';
const second = '[second]\r\nmode: ordered\r\norder: year';
const file = '\uFEFF; heading\r\n' + first + '\r\n\r\n; before second\r\n' + second + '\r\n; end\r\n';
const replacement = '[renamed]\nmode: drawn\nseed: fixed';
describe('recipe blocks', () => {
  it('replaces only the selected block without touching BOM, comments or CRLF elsewhere', () => {
    const original = recipeBlocks(file)[0]!;
    expect(original.source).toBe(first);
    expect(applyRecipeEdit(file, { original, replacement })).toBe(file.replace(first, replacement.replaceAll('\n', '\r\n')));
  });
  it('leaves surrounding comments intact when deleting', () => {
    expect(applyRecipeEdit(file, { original: recipeBlocks(file)[1]!, replacement: null })).toBe(file.replace(second, ''));
  });
  it('appends a new recipe to a missing file or file without newline', () => {
    expect(applyRecipeEdit('', { replacement })).toBe(replacement + '\n');
    expect(applyRecipeEdit(first, { replacement })).toBe(first + '\r\n\r\n' + replacement.replaceAll('\n', '\r\n') + '\r\n');
  });
  it('rejects duplicate names, invalid source, multi-block edits and changed originals', () => {
    expect(() => applyRecipeEdit(file, { replacement: second })).toThrow(/already exists/);
    expect(() => applyRecipeEdit(file, { replacement: '[new]\nmode: wrong' })).toThrow(/unknown mode/);
    expect(() => applyRecipeEdit(file, { replacement: first + '\r\n' + second })).toThrow(/exactly one/);
    expect(() => applyRecipeEdit(file.replace('owned', 'wanted'), { original: recipeBlocks(file)[0]!, replacement })).toThrow(/changed/);
    expect(() => applyRecipeEdit(file + second, { original: recipeBlocks(file)[1]!, replacement: null })).toThrow(/changed/);
  });
  it('keeps exact original source for advanced edits and renames a copy only', () => {
    const ed = new RecipeEditor();
    ed.edit(recipeBlocks(file)[0], file);
    expect(ed.draft?.source).toBe(first);
    expect(ed.draft?.original?.source).toBe(first);
    ed.edit(recipeBlocks(file)[0], file, true);
    expect(ed.draft?.original).toBeUndefined();
    expect(ed.draft?.source).toBe(first.replace('[first]', '[first-copy]'));
    expect(renameRecipe('[first] ; comment\nmode: drawn', 'other')).toBe('[other] ; comment\nmode: drawn');
    expect(uniqueRecipeName('first', file)).toBe('first-2');
  });
  it('all presets serialize to real recipes and generate deterministic previews without changing state', () => {
    const state = load('', '2026-12-21');
    const before = JSON.stringify(state);
    for (const p of RECIPE_PRESETS) {
      const source = guidedSource(guidedRecipe('[' + p.name + ']\n' + p.rules));
      expect(parseRecipes(source).diagnostics).toEqual([]);
      expect(previewRecipe(state, source, 'test')).toEqual(previewRecipe(state, source, 'test'));
      expect(singleRecipe(source).name).toBe(p.name);
    }
    expect(JSON.stringify(state)).toBe(before);
  });
});

const cfg = { owner: 'reader', repo: 'data', branch: 'books', folder: 'library' };
function mock(initial: string | null, updateOnConflict?: (text: string) => string) {
  let text = initial;
  let revision = 0;
  const puts: { sha?: string; content: string; branch: string }[] = [];
  const fetch: HttpFetch = async (url, init) => {
    const response = (status: number, body: unknown) => ({ status, ok: status < 300, json: async () => body, text: async () => '' });
    if (!url.includes('/contents/')) return response(200, {});
    expect(url).toContain('/contents/library/recipes.txt');
    if (init?.method !== 'PUT') {
      expect(url).toContain('?ref=books');
      return text === null ? response(404, {}) : response(200, { type: 'file', encoding: 'base64', content: encodeBase64Utf8(text), sha: 'sha' + revision, size: text.length });
    }
    const body = JSON.parse(init.body!) as typeof puts[number];
    puts.push(body);
    expect(body.branch).toBe('books');
    if (updateOnConflict && puts.length === 1) {
      text = updateOnConflict(text ?? '');
      revision++;
      return response(409, {});
    }
    expect(body.sha).toBe(text === null ? undefined : 'sha' + revision);
    text = decodeBase64Utf8(body.content);
    return response(200, { content: { sha: 'saved' } });
  };
  return { fetch, puts, text: () => text };
}
describe('GitHub recipe writes', () => {
  it('creates a missing companion file without a sha', async () => {
    const m = mock(null);
    const saved = await saveRepoRecipe(cfg, 'token', { replacement }, m.fetch);
    expect(m.puts[0]!.sha).toBeUndefined();
    expect(m.text()).toBe(saved);
  });
  it('retries with a fresh sha and preserves concurrent edits to another block', async () => {
    const m = mock(file, t => t.replace('order: year', 'order: pages'));
    const saved = await saveRepoRecipe(cfg, 'token', { original: recipeBlocks(file)[0]!, replacement }, m.fetch);
    expect(m.puts).toHaveLength(2);
    expect(saved).toBe(file.replace(first, replacement.replaceAll('\n', '\r\n')).replace('order: year', 'order: pages'));
  });
  it('refuses to overwrite a concurrently edited target', async () => {
    const m = mock(file, t => t.replace('owned', 'wanted'));
    await expect(saveRepoRecipe(cfg, 'token', { original: recipeBlocks(file)[0]!, replacement }, m.fetch)).rejects.toThrow(/changed/);
    expect(m.puts).toHaveLength(1);
    expect(m.text()).toContain('filter: wanted');
  });
});
