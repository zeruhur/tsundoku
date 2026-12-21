import { DEFAULT_RECIPE_TEXT, parseRecipes, stripComment, type Recipe, type State, generate } from '@zeruhur/tsundoku-core';
import { checkRepo, ConflictError, readRepoFile, repoPath, writeRepoFile, type HttpFetch, type RepoConfig } from './github';

export interface RecipeBlock { name: string; source: string; start: number; end: number }
export interface RecipeEdit { original?: Pick<RecipeBlock, 'name' | 'source'>; replacement: string | null }

/** Locate blocks without normalizing the original file, including its BOM and line endings.
 * Standalone trailing comments and blank lines are deliberately outside each block. */
export function recipeBlocks(text: string): RecipeBlock[] {
  const blocks: RecipeBlock[] = [];
  let block: RecipeBlock | undefined;
  for (const match of text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
    const raw = match[0].replace(/\r?\n$/, '');
    const bom = match.index === 0 && raw.startsWith('\uFEFF') ? 1 : 0;
    const line = stripComment(raw.slice(bom)).trim();
    if (!line) continue;
    const header = /^\[(.*)\]$/.exec(line);
    if (header) {
      block = { name: header[1]!.trim(), source: '', start: match.index! + bom, end: 0 };
      blocks.push(block);
    }
    if (block) block.end = match.index! + raw.length;
  }
  for (const b of blocks) b.source = text.slice(b.start, b.end);
  return blocks;
}

export function singleRecipe(source: string): Recipe {
  const parsed = parseRecipes(source);
  const errors = parsed.diagnostics.filter(d => d.level === 'error');
  if (errors.length) throw Error(errors.map(d => 'Line ' + d.line + ': ' + d.message).join('\n'));
  if (parsed.recipes.length !== 1) throw Error('Enter exactly one recipe.');
  return parsed.recipes[0]!;
}

export function applyRecipeEdit(text: string, edit: RecipeEdit): string {
  const blocks = recipeBlocks(text);
  const matches = blocks.filter(b => b.name === edit.original?.name);
  const target = matches[0];
  if (edit.original && (matches.length !== 1 || target?.source !== edit.original.source))
    throw Error('This recipe changed since you opened it. Copy your draft, reload and reopen the recipe.');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const replacement = edit.replacement?.replace(/^\uFEFF/, '').trimEnd().replace(/\r?\n/g, eol);
  if (replacement !== undefined) {
    const name = singleRecipe(replacement).name;
    if (blocks.some(b => b !== target && b.name === name)) throw Error('A recipe named "' + name + '" already exists.');
  }
  if (!target && replacement === undefined) throw Error('Choose a recipe to delete.');
  const next = target
    ? text.slice(0, target.start) + (replacement ?? '') + text.slice(target.end)
    : text + (text && text !== '\uFEFF' ? (text.endsWith(eol) ? eol : eol + eol) : '') + replacement + eol;
  const errors = parseRecipes(next).diagnostics.filter(d => d.level === 'error');
  if (errors.length) throw Error('Fix errors in recipes.txt before saving: ' + errors.map(d => d.message).join('; '));
  return next;
}

/** Read the latest companion file and retry only if our target block is unchanged. */
export async function saveRepoRecipe(cfg: RepoConfig, token: string, edit: RecipeEdit, fetch: HttpFetch): Promise<string> {
  await checkRepo(cfg, token, fetch);
  for (let attempt = 0; attempt < 3; attempt++) {
    const file = await readRepoFile(cfg, token, 'recipes.txt', fetch);
    const text = applyRecipeEdit(file?.text ?? '', edit);
    if (text === file?.text) return text;
    try {
      await writeRepoFile(cfg, token, repoPath(cfg, 'recipes.txt'), text, file?.sha, 'Edit recipe (Tsundoku app)', fetch);
      return text;
    } catch (e) {
      if (!(e instanceof ConflictError) || attempt === 2) throw e;
    }
  }
  throw Error('Recipe could not be saved.');
}

export const RECIPE_PRESETS = [
  { title: 'Clear the pile', name: 'clear-pile', hint: 'Prioritize books you already own and have waited longest to read.', rules: 'mode: weighted\nfilter: owned\nweight: age x2\nweight: loan-due' },
  { title: 'Weekend reading', name: 'weekend', hint: 'Favor shorter books.', rules: 'mode: weighted\nprefer: pages<250' },
  { title: 'Deep reading', name: 'deep-reading', hint: 'Favor substantial books and reflective moods.', rules: 'mode: weighted\nprefer: pages>400\nprefer: ~reflective' },
  { title: 'Follow a mood', name: 'mood-reading', hint: 'Choose a mood in the next step.', rules: 'mode: weighted\nprefer: ~reflective' },
  { title: 'Explore a theme', name: 'theme-reading', hint: 'Add a tag or list in the next step.', rules: 'mode: weighted' },
  { title: 'Follow an author', name: 'author-path', hint: 'Add an author and read in publication order.', rules: 'mode: ordered\norder: year' },
  { title: 'Mix things up', name: 'variety', hint: 'Alternate languages and prioritize less recently read authors.', rules: 'mode: weighted\nweight: recent-author\nsequence: alternate language' },
  { title: 'Surprise me', name: 'surprise', hint: 'Let a weighted draw decide.', rules: 'mode: drawn\nweight: age' },
  { title: 'Start from scratch', name: 'new-recipe', hint: 'Build your own rules.', rules: 'mode: weighted' },
] as const;

export function uniqueRecipeName(base: string, text: string): string {
  const used = new Set(['default', ...recipeBlocks(text).map(b => b.name)]);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = '-' + i;
    const name = base.slice(0, 16 - suffix.length) + suffix;
    if (!used.has(name)) return name;
  }
}

export function renameRecipe(source: string, name: string): string {
  const block = recipeBlocks(source)[0];
  if (!block) throw Error('Missing recipe header.');
  const header = source.slice(block.start).split(/\r?\n/, 1)[0]!;
  return source.slice(0, block.start) + header.replace(/\[.*?\]/, '[' + name + ']') + source.slice(block.start + header.length);
}

export interface GuidedRecipe {
  name: string; mode: string; filter: string[]; prefer: string[]; avoid: string[];
  weight: string[]; sequence: string[]; rereads: string; series: string; order: string; seed: string;
}

export function guidedRecipe(source: string): GuidedRecipe {
  const r = singleRecipe(source);
  const values = (key: string) => source.split(/\r?\n/).map(s => stripComment(s).trim()).filter(s => s.startsWith(key + ':')).map(s => s.slice(key.length + 1).trim());
  return { name: r.name, mode: r.mode, filter: values('filter'), prefer: values('prefer'), avoid: values('avoid'), weight: values('weight'),
    sequence: values('sequence'), rereads: values('rereads').at(-1) ?? 'exclude', series: r.series,
    order: values('order').at(-1) ?? 'added', seed: r.seed ?? '' };
}

export function guidedSource(f: GuidedRecipe): string {
  const lines = ['[' + f.name + ']', 'mode: ' + f.mode];
  for (const key of ['filter', 'prefer', 'avoid', 'weight', 'sequence'] as const)
    for (const value of f[key]) lines.push(key + ': ' + value);
  lines.push('rereads: ' + f.rereads, 'series: ' + f.series);
  if (f.mode === 'ordered') lines.push('order: ' + f.order);
  if (f.mode === 'drawn' && f.seed.trim()) lines.push('seed: ' + f.seed.trim());
  return lines.join('\n');
}

export function previewRecipe(state: State, source: string, seed: string) {
  const recipe = singleRecipe(source);
  const opts = { seed: recipe.seed ?? seed, asOf: state.asOf };
  return {
    recipe,
    next: generate(state, recipe, { ...opts, kind: 'next', session: { dismissed: [], slots: [] } }),
    season: generate(state, recipe, { ...opts, kind: 'season', months: 3 }),
    warnings: parseRecipes(source).diagnostics.filter(d => d.level === 'warning'),
  };
}

export interface RecipeDraft {
  fields?: GuidedRecipe;
  preset?: string;
  source: string;
  original?: RecipeEdit['original'];
  step: number;
  seed: string;
  error?: string;
}
export class RecipeEditor {
  draft?: RecipeDraft;
  message = '';
  busy = false;
  start(text: string, preset?: typeof RECIPE_PRESETS[number]) {
    const p = preset ?? RECIPE_PRESETS[0];
    const fields = guidedRecipe('[' + uniqueRecipeName(p.name, text) + ']\n' + p.rules);
    this.draft = { fields, preset: p.name, source: guidedSource(fields), step: 0, seed: Math.random().toString(36).slice(2, 12) };
    this.message = '';
  }
  edit(block: RecipeBlock | undefined, text: string, duplicate = false) {
    const original = block?.source ?? DEFAULT_RECIPE_TEXT.trimEnd();
    this.draft = { source: duplicate ? renameRecipe(original, uniqueRecipeName((block?.name ?? 'default').slice(0, 11) + '-copy', text)) : original,
      ...(block && !duplicate ? { original: { name: block.name, source: block.source } } : {}), step: 4, seed: Math.random().toString(36).slice(2, 12) };
    this.message = '';
  }
}
