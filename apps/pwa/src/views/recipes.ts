import { FORMATS, ID_RE, parseCondition, WEIGHT_NAMES, type State, type GenerateResult } from '@zeruhur/tsundoku-core';
import type { AppContext } from '../context';
import { download, h } from '../dom';
import { applyRecipeEdit, guidedRecipe, guidedSource, previewRecipe, recipeBlocks, RECIPE_PRESETS, singleRecipe, uniqueRecipeName, type GuidedRecipe, type RecipeEdit } from '../recipe-editor';

const STEPS = ['Purpose', 'Selection', 'Priorities', 'Order', 'Preview'];
const MODES = [['weighted', 'Best match'], ['ordered', 'Fixed order'], ['drawn', 'Weighted surprise']];
const WEIGHTS: Record<string, string> = {
  'loan-due': 'Urgent loans', age: 'Long-waiting books', 'recent-author': 'Author variety',
  'recent-abandon': 'Avoid recent abandons', reread: 'Reread weighting', status: 'Ownership priority',
};
const button = (label: string, action: () => void, disabled = false, primary = false) =>
  h('button', { type: 'button', class: primary ? 'button primary' : 'button', disabled, onclick: action }, label);
const label = (name: string, node: HTMLElement) => h('label', null, name, node);
const select = (options: string[][], value: string, change: (s: string) => void, name?: string) =>
  h('select', { 'aria-label': name, onchange: (e: Event) => change((e.target as HTMLSelectElement).value) },
    options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
const input = (value: string, change: (s: string) => void, props = {}) =>
  h('input', { type: 'text', value, oninput: (e: Event) => change((e.target as HTMLInputElement).value), ...props });
const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

function ruleBuilder(state: State, field: 'filter' | 'prefer' | 'avoid', fields: GuidedRecipe, refresh: () => void) {
  const title = { filter: 'Required conditions', prefer: 'Prefer', avoid: 'Avoid' }[field];
  const options = [['status', 'Ownership'], ['tag', 'Tag'], ['mood', 'Mood'], ['lang', 'Language'], ['format', 'Format'],
    ['author', 'Author'], ['short', 'Fewer pages than'], ['long', 'More pages than'], ['before', 'Added before'], ['after', 'Added after'], ['list', 'List'],
    ['series', 'Series'], ['reread', 'Reread']];
  let type = 'status';
  const holder = h('div', null);
  const error = h('p', { class: 'form-error', role: 'alert' });
  let value: HTMLInputElement | HTMLSelectElement;
  const datalist = h('datalist', { id: 'recipe-values-' + field });
  const negate = h('input', { type: 'checkbox' });
  const alternative = h('input', { type: 'checkbox', disabled: fields[field].length === 0 });
  function mount() {
    const books = state.books;
    const pick = (items: string[][]) => select(items, items[0]?.[0] ?? '', () => {}, title + ' value');
    datalist.replaceChildren();
    if (type === 'status') value = pick([['owned', 'Owned'], ['loan', 'On loan'], ['wanted', 'Wanted'], ['?', 'Unknown']]);
    else if (type === 'format') value = pick(FORMATS.map(s => [s, s]));
    else if (type === 'list') value = pick([['', 'Choose a list'], ...state.lists.map(l => [l.id, l.title])]);
    else if (type === 'reread') value = pick([['reread', 'Previously read']]);
    else {
      const suggestions = type === 'tag' ? books.flatMap(b => b.tags) : type === 'mood' ? books.flatMap(b => b.effectiveMoods.map(m => m.mood))
        : type === 'lang' ? books.flatMap(b => b.language ? [b.language] : []) : type === 'author' ? books.flatMap(b => b.author)
        : type === 'series' ? books.flatMap(b => b.series ? [b.series.id] : []) : [];
      datalist.append(...unique(suggestions).map(s => h('option', { value: s })));
      value = input('', () => {}, { 'aria-label': title + ' value', list: datalist.id,
        type: type === 'short' || type === 'long' ? 'number' : type === 'before' || type === 'after' ? 'date' : 'text',
        placeholder: type === 'series' ? 'Any series if empty' : type === 'lang' ? 'en, it…' : 'Value' });
    }
    holder.replaceChildren(value);
  }
  mount();
  function add() {
    const v = value.value.trim();
    const prefix: Record<string, string> = { tag: '#', mood: '~', lang: 'lang:', format: 'format:', list: 'list:', short: 'pages<', long: 'pages>', before: 'added<', after: 'added>' };
    const cond = (negate.checked ? '!' : '') + (type === 'author' ? 'author:"' + v + '"' : type === 'series' ? 'series' + (v ? ':' + v : '') : (prefix[type] ?? '') + v);
    if (!parseCondition(cond)) { error.textContent = 'Choose a valid value.'; return; }
    const rules = fields[field];
    if (alternative.checked && rules.length) rules[rules.length - 1] += ', ' + cond;
    else rules.push(cond);
    refresh();
  }
  return h('section', { class: 'recipe-rule' }, h('h3', null, title),
    fields[field].length ? h('ul', { class: 'recipe-rules' }, fields[field].map((r, i) => h('li', null,
      h('code', null, r), button('Remove', () => { fields[field].splice(i, 1); refresh(); })))) : h('p', { class: 'muted' }, 'No conditions'),
    h('div', { class: 'recipe-builder' }, select(options, type, s => { type = s; mount(); }, title + ' type'), holder, datalist),
    h('div', { class: 'buttons' }, h('label', { class: 'check' }, negate, ' Not'),
      h('label', { class: 'check' }, alternative, ' OR with last rule'), button('Add condition', add)), error);
}

function results(title: string, result: GenerateResult) {
  return h('section', { class: 'recipe-rule' }, h('h3', null, title),
    result.queue.length ? h('ol', { class: 'recipe-preview-list' }, result.queue.map(q => h('li', null, h('strong', null, q.title),
      h('div', { class: 'muted' }, q.author.join(', '), q.pages === undefined ? '' : ' · ' + q.pages + ' pages'),
      Object.keys(q.factors).length && result.mode !== 'ordered' ? h('small', { class: 'muted' }, Object.entries(q.factors).map(([k, v]) => k + ' ×' + v).join(' · ')) : null)))
      : h('p', { class: 'muted' }, 'No eligible books. Try changing the rules.'),
    result.pace ? h('p', { class: 'muted' }, (result.totalPages ?? 0) + ' / ' + Math.round(result.targetPages ?? 0) + ' pages · ' + Math.round(result.pace.pagesPerMonth) + ' pages/month') : null,
    [...result.warnings, ...result.droppedRules.map(r => 'Relaxed at position ' + r.position + ': ' + r.rule)].map(w => h('p', { class: 'muted' }, w)));
}

export function recipesView(app: AppContext): HTMLElement {
  const model = app.model!;
  const editor = app.recipeEditor;
  const file = model.snapshot.recipes ?? '';
  const draft = editor.draft;
  const busy = app.loading || editor.busy;
  const view = h('div', { class: 'view journey recipe-view' }, h('a', { href: '#/journeys' }, '← Journeys'), h('h1', null, 'Reading recipes'));
  const storageHint = model.snapshot.origin === 'github' ? 'Saved directly to recipes.txt on GitHub. An online connection is required.'
    : model.snapshot.origin === 'device' ? 'Saved in your device library. Included in backups.'
    : 'Saved in this browser. Export recipes.txt to keep a separate copy.';
  async function save(edit: RecipeEdit) {
    if (editor.busy) return;
    editor.busy = true;
    try {
      await app.saveRecipe(edit, editor);
      editor.draft = undefined;
      editor.message = edit.replacement === null ? 'Recipe deleted.' : 'Recipe saved.';
    } catch (e) {
      const message = (e as Error).message;
      if (editor.draft) editor.draft.error = message;
      else editor.message = message;
    } finally { editor.busy = false; app.refresh(); }
  }
  if (!draft) {
    const blocks = recipeBlocks(file);
    view.append(h('p', { class: 'muted' }, storageHint),
      h('div', { class: 'buttons' }, button('Create recipe', () => { editor.start(file); app.refresh(); }, busy, true),
        file ? button('Export recipes.txt', () => download('recipes.txt', 'text/plain', file), busy) : null),
      h('p', { role: 'status' }, editor.message));
    const show = (name: string, block?: typeof blocks[number]) => {
      const parsed = model.recipes?.recipes.find(r => r.name === name);
      return h('article', { class: 'recipe-card' }, h('h2', null, name), h('p', { class: 'muted' },
        block ? parsed ? parsed.mode + ' · ' + parsed.filters.length + ' required rules' : 'Check recipe syntax' : 'Built-in recipe'),
        h('div', { class: 'buttons' },
          button('Use in Today', () => app.selectRecipe(name), busy || (!!block && !parsed)),
          block ? button('Edit source', () => { editor.edit(block, file); app.refresh(); }, busy) : null,
          button('Duplicate', () => { editor.edit(block, file, true); app.refresh(); }, busy),
          block ? button('Delete', () => { if (confirm('Delete recipe "' + name + '"?')) void save({ original: block, replacement: null }); }, busy) : null));
    };
    if (!blocks.some(b => b.name === 'default')) view.append(show('default'));
    view.append(...blocks.map(b => show(b.name, b)));
    return view;
  }
  const f = draft.fields;
  const sync = () => { if (f) draft.source = guidedSource(f); };
  const refresh = () => { sync(); app.refresh(); };
  const step = draft.step;
  const formError = h('p', { class: 'form-error', role: 'alert' }, draft.error ?? '');
  const section = h('section', { class: 'recipe-card' });
  if (f) view.append(h('nav', { class: 'recipe-steps', 'aria-label': 'Recipe creation progress' }, STEPS.map((name, i) =>
    h('span', { class: i === step ? 'active' : '', 'aria-current': i === step ? 'step' : undefined }, name))));
  view.append(section);
  section.append(h('h2', null, f ? STEPS[step]! : draft.original ? 'Edit recipe source' : 'New recipe source'));
  if (f && step === 0) {
    section.append(h('p', null, 'Choose a starting point, then tailor it to your reading pile.'),
      h('div', { class: 'recipe-presets' }, RECIPE_PRESETS.map(p => h('button', { type: 'button', class: 'recipe-preset' + (draft.preset === p.name ? ' selected' : ''), 'aria-pressed': String(draft.preset === p.name), disabled: busy,
        onclick: () => {
          draft.preset = p.name;
          Object.assign(f, guidedRecipe('[' + uniqueRecipeName(p.name, file) + ']\n' + p.rules));
          refresh();
        } }, h('strong', null, p.title), h('span', null, p.hint)))),
      h('div', { class: 'plan-fields' }, label('Recipe name (3–16 lowercase letters, digits or hyphens)', input(f.name, v => { f.name = v; sync(); }, { maxlength: 16, autocapitalize: 'off', spellcheck: 'false' }))));
  } else if (f && step === 1) {
    section.append(h('p', null, 'Each required rule must pass. Alternatives within one rule use OR. Missing metadata is treated as neutral.'),
      draft.preset === 'author-path' ? h('p', { class: 'muted' }, 'Add an Author condition to follow a particular author.') : draft.preset === 'theme-reading' ? h('p', { class: 'muted' }, 'Add a Tag or List condition to define the theme.') : '',
      ruleBuilder(model.state, 'filter', f, refresh),
      h('div', { class: 'plan-fields' }, label('Rereads', select([['exclude', 'Exclude rereads'], ['allow', 'Allow rereads'], ['quota 1/4', 'At most 1 in 4'], ['quota 1/3', 'At most 1 in 3']], f.rereads, v => { f.rereads = v; sync(); })),
        label('Series', select([['gate', 'Read in series order'], ['free', 'Any volume']], f.series, v => { f.series = v; sync(); }))));
  } else if (f && step === 2) {
    section.append(h('p', null, 'Preferences affect scores without excluding books. Fixed-order recipes ignore scores when choosing order.'),
      ruleBuilder(model.state, 'prefer', f, refresh), ruleBuilder(model.state, 'avoid', f, refresh),
      h('h3', null, 'Automatic priorities'),
      h('div', { class: 'recipe-checks' }, WEIGHT_NAMES.map(w => {
        const active = f.weight.some(v => v.split(/\s+/)[0] === w);
        return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: active, onchange: () => {
          f.weight = active ? f.weight.filter(v => v.split(/\s+/)[0] !== w) : [...f.weight, w]; refresh();
        } }), ' ' + WEIGHTS[w]);
      })));
  } else if (f && step === 3) {
    section.append(h('div', { class: 'plan-fields' }, label('Selection mode', select(MODES, f.mode, v => { f.mode = v; refresh(); })),
      f.mode === 'ordered' ? label('Order by', select([['added', 'Date added'], ['year', 'Publication year'], ['pages', 'Book length'], ['series', 'Series order'],
        ...model.state.lists.map(l => ['list ' + l.id, 'List: ' + l.title])], f.order, v => { f.order = v; sync(); })) : null,
      f.mode === 'drawn' ? label('Fixed seed (optional)', input(f.seed, v => { f.seed = v; sync(); })) : null),
      h('h3', null, 'Sequence variety'),
      ...['alternate language', 'alternate status'].map(rule => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.sequence.includes(rule), onchange: () => {
        f.sequence = f.sequence.includes(rule) ? f.sequence.filter(r => r !== rule) : [...f.sequence, rule]; sync();
      } }), ' ' + rule)));
  } else {
    const output = h('div', { class: 'recipe-results' });
    const source = h('textarea', { class: 'recipe-source', rows: 11, 'aria-label': 'Recipe source', spellcheck: 'false', autocapitalize: 'off', disabled: busy }, draft.source);
    const saveButton = button('Save recipe', () => void save({ ...(draft.original ? { original: draft.original } : {}), replacement: draft.source }), busy, true);
    const update = () => {
      output.replaceChildren();
      try {
        applyRecipeEdit(file, { ...(draft.original ? { original: draft.original } : {}), replacement: draft.source });
        const p = previewRecipe(model.state, draft.source, draft.seed);
        saveButton.disabled = busy;
        output.append(h('p', { class: 'muted' }, (p.next.selection?.eligible ?? 0) + ' eligible for Next · ' + (p.next.selection?.blockedBySeries ?? 0) + ' waiting on earlier volumes',
          p.next.seed !== undefined ? ' · Seed: ' + p.next.seed : ''),
          ...p.warnings.map(w => h('p', { class: 'muted' }, w.message)),
          results('Next 3', p.next), results('Three-month season', p.season));
      } catch (e) {
        saveButton.disabled = true;
        output.append(h('p', { class: 'form-error', role: 'alert' }, (e as Error).message));
      }
    };
    source.addEventListener('input', () => {
      draft.source = source.value;
      if (draft.fields) { draft.fields = undefined; }
      // Once source is customized, the earlier guided steps cannot regenerate it.
      back.disabled = true;
      update();
    });
    const back = button('Back', () => { draft.step--; app.refresh(); }, busy || !f);
    section.append(h('p', null, 'Try the recipe against your current library before saving. No books or lists will change.'),
      output, h('details', { open: !f }, h('summary', null, 'Recipe source (editable)'), h('p', { class: 'muted' }, 'Editing the source switches this draft to text mode.'), source),
      h('p', { class: 'muted' }, storageHint), formError,
      h('div', { class: 'buttons' }, f ? back : null,
        button('Export draft', () => download('recipe-draft.txt', 'text/plain', draft.source), busy), saveButton));
    update();
  }
  if (f && step < 4) {
    section.append(formError, h('div', { class: 'buttons' },
      step > 0 ? button('Back', () => { draft.step--; refresh(); }, busy) : null,
      button(step === 3 ? 'Preview recipe' : 'Continue', () => {
        sync();
        try {
          if (!ID_RE.test(f.name)) throw Error('Use 3–16 lowercase letters, digits or hyphens.');
          singleRecipe(draft.source);
          draft.step++; delete draft.error; app.refresh();
        } catch (e) { formError.textContent = (e as Error).message; }
      }, busy, true)));
  }
  view.append(button('Discard draft', () => {
    if (confirm('Discard this recipe draft?')) { editor.draft = undefined; app.refresh(); }
  }, busy));
  if (busy) {
    for (const control of view.querySelectorAll('input, select, textarea, button')) (control as HTMLInputElement).disabled = true;
  }
  return view;
}
