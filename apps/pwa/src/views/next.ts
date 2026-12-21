import {
  findRecipe, findBook, parseDuration, durationInMonths, parseFilterLine, resolveMoodTerm,
  formatCondition, type GenerateOptions, type GenerateResult, type Book,
} from '@zeruhur/tsundoku-core';
import { bookRow, bookHref, empty } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { editSeason } from './plan';
import { bookLine } from '../actions';
import { explain, similar, type Selection } from '../selection';

function terms(s: string): string[] {
  return s.split(/[\s,]+/).filter(Boolean);
}

function button(label: string, action: () => void, style = 'button') {
  return h('button', { type: 'button', class: style, onclick: action }, label);
}

export function nextView(app: AppContext, ui: Selection, onQueue: (ids: string[]) => void): HTMLElement {
  const model = app.model!;
  const recipes = model.recipes?.recipes.map((r) => r.name) ?? [];
  if (!recipes.includes('default')) recipes.unshift('default');
  if (!recipes.includes(ui.recipe)) {
    ui.recipe = 'default';
    ui.reset();
    ui.remember();
  }
  const presets = model.state.moods.presets.map((p) => p.name);
  const out = h('div', { class: 'queue' });
  const message = h('p', { class: 'form-error', role: 'alert' });
  const summary = h('p', { class: 'muted' });

  function run() {
    message.textContent = '';
    out.replaceChildren();

    const recipe = findRecipe(model.recipes, ui.recipe);
    if (!recipe) return onQueue([]);
    const filters = recipe.filters.map((line) => line.map(formatCondition).join(', '));
    summary.textContent = ['Recipe: ' + ui.recipe, ...filters, ui.mood && 'Mood: ' + ui.mood, ui.prefer && 'Prefer: ' + ui.prefer,
      ui.avoid && 'Avoid: ' + ui.avoid].filter(Boolean).join(' · ');
    const mood = terms(ui.mood);
    const bad = mood.find((t) => resolveMoodTerm(t, model.state.moods) === null);
    if (bad) {
      message.textContent = bad.startsWith('#') ? '"' + bad + '" is a tag. Put it in Prefer.' : 'Unknown mood: ' + bad;
      return onQueue([]);
    }
    const opts: GenerateOptions = { kind: ui.kind, mood, asOf: model.asOf };
    for (const field of ['prefer', 'avoid'] as const) {
      if (!ui[field].trim()) continue;
      const line = parseFilterLine(ui[field]);
      if (!line) {
        message.textContent = 'Malformed ' + field + ' condition: ' + ui[field];
        return onQueue([]);
      }
      opts[field] = [line];
    }
    if (ui.kind === 'season') opts.months = durationInMonths(parseDuration(ui.season)!);
    const result = ui.run(model.state, recipe, opts);
    onQueue(result.queue.map(q => q.id));
    renderResult(app, ui, out, result, run);
    if (ui.kind === 'season') out.prepend(editSeason(app, recipe.name, opts, result));
  }

  const heading = h('h2', null, ui.kind === 'season' ? 'Your season' : 'What to read next');
  const select = (field: 'kind' | 'recipe' | 'season', options: string[][], label: string) =>
    h('select', { 'aria-label': label, onchange: (e: Event) => {
      const value = (e.target as HTMLSelectElement).value;
      if (field === 'kind') {
        ui.kind = value === 'season' ? 'season' : 'next';
        heading.textContent = ui.kind === 'season' ? 'Your season' : 'What to read next';
        season.hidden = ui.kind !== 'season';
      } else {
        ui[field] = value;
        if (field === 'recipe') ui.reset();
        ui.remember();
      }
      run();
    } }, options.map(([value, name]) => h('option', { value, selected: value === ui[field] }, name)));
  const season = select('season', [['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months'], ['1y', '1 year']], 'Season length');
  season.hidden = ui.kind !== 'season';
  const input = (field: 'mood' | 'prefer' | 'avoid', label: string) =>
    h('input', { type: 'text', value: ui[field], placeholder: label, 'aria-label': label, autocapitalize: 'off', spellcheck: 'false',
      oninput: (e: Event) => {
        ui[field] = (e.target as HTMLInputElement).value;
        ui.round();
        updateChips();
        run();
      } });
  const moodInput = input('mood', 'Mood: light, short, familiar');
  const chips = h('div', { class: 'chips' });
  function updateChips() {
    chips.replaceChildren(...(presets.length ? presets : ['short', 'light', 'familiar']).map((p) => {
      const active = terms(ui.mood).includes(p);
      const chip = button(p, () => {
        const words = terms(ui.mood);
        ui.mood = moodInput.value = (active ? words.filter((x) => x !== p) : [...words, p]).join(' ');
        ui.round();
        updateChips();
        run();
        Array.from(chips.children).find((el) => el.textContent === p)?.closest('button')?.focus();
      }, active ? 'chip on' : 'chip');
      chip.setAttribute('aria-pressed', String(active));
      return chip;
    }));
  }
  updateChips();
  const fine = h('details', { open: ui.advanced, ontoggle: () => { ui.advanced = fine.open; } },
    h('summary', null, 'Fine-tune suggestions'),
    h('div', { class: 'controls' }, select('recipe', recipes.map((r) => [r, 'Recipe: ' + r]), 'Recipe'),
      moodInput, input('prefer', 'Prefer: #japanese, lang:it'), input('avoid', 'Avoid: pages>600')),
    h('a', { href: '#/recipes' }, 'Create or manage recipes'));
  run();
  return h('div', { class: 'view next-view' }, heading,
    h('div', { class: 'controls' }, select('kind', [['next', 'Next 3'], ['season', 'Season']], 'What to propose'), season),
    chips, fine, summary, message, out);
}

function renderResult(app: AppContext, ui: Selection, out: HTMLElement, r: GenerateResult, run: () => void) {
  const model = app.model!;
  const next = r.kind === 'next';
  const exhausted = r.selection && r.selection.eligible > 0 && !r.selection.remaining;
  const books = r.queue.map((q) => findBook(model.state, q.id)!);
  const refresh = (action: () => void) => () => {
    action();
    run();
    out.focus({ preventScroll: true });
  };
  out.tabIndex = -1;
  if (next) {
    const active = h('div', { class: 'chips' });
    for (const c of ui.refinements) active.append(button('Prefer ' + formatCondition(c) + ' ×', refresh(() => ui.refine(c)), 'chip on'));
    if (ui.different.length) active.append(button('Avoid this round: ' + ui.different.map(formatCondition).join(', ') + ' ×', refresh(() => ui.round()), 'chip on'));
    if (ui.surprise) active.append(button('Surprise draw ×', refresh(() => ui.round()), 'chip on'));
    if (ui.dismissed.size) active.append(h('span', { class: 'muted' }, ui.dismissed.size + ' set aside'));
    if (active.childElementCount || ui.pins.size || exhausted) active.append(button('Reset session', refresh(() => ui.reset()), 'chip'));
    if (active.childElementCount) out.append(active);
    if (ui.notice) out.append(h('p', { role: 'status' }, ui.notice));
  }
  if (r.pace) {
    const src = r.pace.source === 'history' ? 'from your history' : 'default, no history';
    out.append(h('p', { class: 'muted' }, Math.round(r.pace.pagesPerMonth) + ' pages a month (' + src + '), ' +
      r.totalPages + ' of ' + Math.round(r.targetPages!) + ' pages'));
  }
  const diagnostics = () => [
    ...r.droppedRules.map((d) => h('p', null, 'Rule dropped at position ' + d.position + ': ' + d.rule)),
    ...r.warnings.map((w) => h('p', null, w)),
  ];
  if (!books.length) {
    if (!model.state.books.some((b) => b.state === 'available')) {
      out.append(empty('Your pile is empty.'), h('a', { href: '#/add' }, 'Add a book'));
    } else if (exhausted) out.append(empty('You have seen all the matches. Reset the session to see them again.'));
    else out.append(empty(r.selection?.blockedBySeries
      ? 'Earlier volumes in a series must be read or removed first.'
      : 'No eligible matches. Check the recipe filters and reread policy.'),
      button('Review filters', () => { ui.advanced = true; app.refresh(); }));
    out.append(...diagnostics());
    return;
  }
  if (r.mode === 'ordered') out.append(h('p', { class: 'muted' }, 'Recipe order takes priority over preferences.'));
  const list = h('ol', { class: next ? 'picks' : 'queue-list' });
  for (const [index, q] of r.queue.entries()) {
    const book = books[index]!;
    const pinned = ui.pins.has(q.id);
    const error = h('div', { role: 'alert', class: 'form-error' }, ui.failure?.id === q.id ? ui.failure.message : '');
    const start = button('Start', async () => {
      if (ui.busy) return;
      start.disabled = ui.busy = true;
      delete ui.failure;
      error.textContent = '';
      try {
        const built = bookLine(book.id, model.asOf, { kind: 'start' });
        const saved = built.ok ? await app.write([built.line], 'Start ' + book.title) : built;
        if (saved.ok) location.hash = bookHref(book.id);
        else ui.failure = { id: q.id, message: saved.error };
      } catch (e) {
        ui.failure = { id: q.id, message: (e as Error).message || 'Could not save this change.' };
      } finally {
        start.disabled = ui.busy = false;
        if (ui.failure) app.refresh();
      }
    }, 'button primary');
    const why = h('details', { class: 'score' }, h('summary', null, 'Why this?'),
      h('p', null, [r.recipe, r.mode, r.seed !== undefined && 'seed ' + r.seed, 'score ' + q.score,
        ...Object.entries(q.factors).map(([k, v]) => k + ' ×' + v)].filter(Boolean).join(' · ')), diagnostics());
    const row = bookRow(app, book, h('div', { class: 'pick-reason' }, q.reread ? 'Reread · ' : '', explain(q, book, r.mode)));
    if (!next) {
      list.append(h('li', null, h('div', { class: 'member' }, row, start), error, why));
      continue;
    }
    const keep = button(pinned ? 'Unpin' : 'Keep this one', refresh(() => {
      if (pinned) ui.pins.delete(q.id);
      else ui.pins.add(q.id);
    }), pinned ? 'chip on' : 'button');
    keep.setAttribute('aria-pressed', String(pinned));
    list.append(h('li', { class: 'pick' }, row, h('div', { class: 'buttons' }, start, keep,
      pinned ? null : button('Not now', refresh(() => ui.dismiss(q.id)))), error,
      h('div', { class: 'pick-tools' }, why, r.mode === 'ordered' ? null : refinements(ui, book, q.pages, refresh))));
  }
  out.append(list);
  if (!next) return;
  const count = books.length - ui.pins.size;
  if (!count) {
    out.append(h('p', { class: 'muted' }, 'Unpin a book to change your picks.'));
    return;
  }
  const replacements = Math.min(count, (r.selection?.remaining ?? 0) - books.length);
  if (!replacements) out.append(h('p', { class: 'muted' }, 'These are all the remaining matches.'));
  out.append(h('div', { class: 'buttons' },
    replacements > 0 ? button(replacements === 3 ? 'Give me another three' : 'Show ' + replacements + ' more', refresh(() => ui.dismiss())) : null,
    r.mode === 'ordered' ? null : button('Something different', refresh(() => ui.vary(books))),
    button('Surprise me', refresh(() => ui.draw()))));
}

function refinements(ui: Selection, book: Book, pages: number | undefined, refresh: (action: () => void) => () => void) {
  const conditions = similar(book);
  const limit = h('input', { type: 'number', min: 1, required: true, 'aria-label': 'Maximum length, exclusive', placeholder: 'Pages' });
  const shorter = button('Something shorter', () => {
    if (pages === undefined && !limit.reportValidity()) return;
    refresh(() => ui.refine({ kind: 'pages', op: '<', value: pages ?? limit.valueAsNumber, negate: false }))();
  }, 'chip');
  return h('details', null, h('summary', null, 'More like this'),
    h('div', { class: 'chips' }, conditions.map((c) => button(formatCondition(c), refresh(() => ui.refine(c)), 'chip'))),
    h('div', { class: 'controls' }, pages === undefined ? limit : null, shorter));
}
