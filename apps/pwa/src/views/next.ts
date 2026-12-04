import { findRecipe, findBook, generate, parseDuration, durationInMonths, parseFilterLine, resolveMoodTerm, type Condition, type GenerateResult } from '@zeruhur/tsundoku-core';
import { bookRow, empty } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { bookLine } from '../actions';
import { bookHref } from '../components';

/** Choices kept while the app is open. */
const ui = {
  kind: 'next' as 'next' | 'season',
  season: '3m',
  recipe: 'default',
  mood: '',
  prefer: '',
  avoid: '',
};

function terms(s: string): string[] {
  return s.split(/[\s,]+/).filter(Boolean);
}

export function nextView(app: AppContext): HTMLElement {
  const model = app.model!;
  const recipes = model.recipes?.recipes.map((r) => r.name) ?? [];
  if (!recipes.includes('default')) recipes.unshift('default');
  if (!recipes.includes(ui.recipe)) ui.recipe = 'default';
  const presets = model.state.moods.presets.map((p) => p.name);

  const out = h('div', { class: 'queue' });
  const message = h('p', { class: 'form-error', role: 'alert' });

  const run = () => {
    message.textContent = '';
    out.replaceChildren();
    const recipe = findRecipe(model.recipes, ui.recipe);
    if (!recipe) return;
    const mood = terms(ui.mood);
    const bad = mood.find((t) => resolveMoodTerm(t, model.state.moods) === null);
    if (bad) {
      message.textContent = bad.startsWith('#') ? `"${bad}" is a tag, not a mood: put it in Prefer.` : `"${bad}" is not a preset or a mood word.`;
      return;
    }
    const lines = (s: string, what: string): Condition[][] | null => {
      if (!s.trim()) return [];
      const line = parseFilterLine(s);
      if (!line) {
        message.textContent = `${what}: malformed condition "${s}".`;
        return null;
      }
      return [line];
    };
    const prefer = lines(ui.prefer, 'Prefer');
    const avoid = lines(ui.avoid, 'Avoid');
    if (!prefer || !avoid) return;
    const opts: Parameters<typeof generate>[2] = { kind: ui.kind, mood, prefer, avoid, asOf: model.asOf };
    if (ui.kind === 'season') {
      const d = parseDuration(ui.season);
      if (d) opts.months = durationInMonths(d);
    }
    if (recipe.mode === 'drawn' && recipe.seed === undefined) opts.seed = Math.random().toString(36).slice(2, 8);
    renderResult(app, out, generate(model.state, recipe, opts));
  };

  const select = (value: string, options: [string, string][], onChange: (v: string) => void, label: string) =>
    h(
      'select',
      { 'aria-label': label, onchange: (e: Event) => { onChange((e.target as HTMLSelectElement).value); run(); } },
      options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)),
    );
  const input = (value: string, placeholder: string, onInput: (v: string) => void, label: string) =>
    h('input', { type: 'text', value, placeholder, 'aria-label': label, autocapitalize: 'off', spellcheck: 'false', onchange: (e: Event) => { onInput((e.target as HTMLInputElement).value); run(); } });

  const controls = h(
    'div',
    { class: 'controls' },
    select(ui.kind, [['next', 'Next 3'], ['season', 'Season']], (v) => { ui.kind = v as 'next' | 'season'; seasonSel.hidden = ui.kind !== 'season'; }, 'What to propose'),
    h('span', null),
    select(ui.recipe, recipes.map((r) => [r, `Recipe: ${r}`]), (v) => (ui.recipe = v), 'Recipe'),
    input(ui.mood, presets.length ? `Mood: ${presets.slice(0, 2).join(', ')}, cozy, short...` : 'Mood: light, short, familiar...', (v) => (ui.mood = v), 'Mood terms'),
    input(ui.prefer, 'Prefer: #japanese, lang:it', (v) => (ui.prefer = v), 'Prefer conditions'),
    input(ui.avoid, 'Avoid: pages>600', (v) => (ui.avoid = v), 'Avoid conditions'),
  );
  const seasonSel = select(ui.season, [['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months'], ['1y', '1 year']], (v) => (ui.season = v), 'Season length');
  seasonSel.hidden = ui.kind !== 'season';
  controls.children[1]!.replaceWith(seasonSel);

  const presetChips = presets.length
    ? h(
        'div',
        { class: 'chips' },
        presets.map((p) =>
          h('button', { type: 'button', class: `chip${terms(ui.mood).includes(p) ? ' on' : ''}`, onclick: () => { const t = terms(ui.mood); ui.mood = (t.includes(p) ? t.filter((x) => x !== p) : [...t, p]).join(' '); app.refresh(); } }, p),
        ),
      )
    : null;

  const view = h('div', { class: 'view' }, h('h1', null, 'What to read next'), controls, presetChips, message, out);
  run();
  return view;
}

function renderResult(app: AppContext, out: HTMLElement, r: GenerateResult): void {
  const model = app.model!;
  const head: string[] = [`${r.recipe} (${r.mode})`];
  if (r.seed !== undefined) head.push(`seed ${r.seed}`);
  if (r.kind === 'season' && r.pace) {
    const src = r.pace.source === 'history' ? 'from your history' : r.pace.source === 'given' ? 'given' : 'default, no history';
    head.push(`pace ${Math.round(r.pace.pagesPerMonth)} pages a month (${src}), ${r.totalPages} of ${Math.round(r.targetPages!)} pages`);
  }
  out.append(h('p', { class: 'muted' }, head.join(' · ')));
  if (r.queue.length === 0) out.append(empty('No candidates: the pile is empty, or the recipe filters out every book.'));
  const list = h('ol', { class: 'queue-list' });
  for (const q of r.queue) {
    const book = findBook(model.state, q.id);
    if (!book) continue;
    const factors = Object.entries(q.factors).map(([k, v]) => `${k} x${v}`).join(', ');
    const start = h('button', {
      type: 'button',
      class: 'button',
      onclick: async () => {
        const built = bookLine(book.id, model.asOf, { kind: 'start' });
        const r = built.ok ? await app.write([built.line], `Start ${book.title}`) : built;
        if (r.ok) location.hash = bookHref(book.id);
        else start.title = r.error;
      },
    }, 'Start');
    list.append(h('li', null, h('div', { class: 'member' }, bookRow(app, book, h('div', { class: 'score' }, `score ${q.score}${q.reread ? ' · reread' : ''}`, factors ? h('span', { class: 'factors' }, ` (${factors})`) : null)), start)));
  }
  out.append(list);
  for (const d of r.droppedRules) out.append(h('p', { class: 'muted' }, `Rule dropped at position ${d.position}: ${d.rule}`));
  for (const w of r.warnings) out.append(h('p', { class: 'muted' }, w));
}
