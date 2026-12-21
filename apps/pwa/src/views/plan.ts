import {
  seasonBudget,
  findBook,
  findList,
  formatCondition,
  type GenerateOptions,
  type GenerateResult,
} from '@zeruhur/tsundoku-core';
import { bookHref, bookRow } from '../components';
import type { AppContext } from '../context';
import { bookLine } from '../actions';
import { createList } from '../create-list';
import { h } from '../dom';
import {
  budgetOptions,
  settings,
  preview,
  scopedRecipe,
  listNext,
  type Draft,
  type PlanKind,
  type PlanSettings,
} from '../planner';

type Review = ReturnType<Draft['review']>;
const number = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
const action = (label: string, onclick: () => void, cls = 'button') =>
  h('button', { type: 'button', class: cls, onclick }, label);
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const label = (text: string, control: HTMLElement) => h('label', null, text, control);
const select = (options: string[][], value: string, change: (v: string) => void) =>
  h(
    'select',
    { onchange: (e: Event) => change((e.target as HTMLSelectElement).value) },
    options.map(([id, text]) => h('option', { value: id, selected: id === value }, text)),
  );
function input(value: string, change: (s: string) => void, placeholder = '', min?: number) {
  return h('input', {
    value,
    placeholder,
    type: min === undefined ? 'text' : 'number',
    min,
    step: min === undefined ? undefined : 1,
    oninput: (e: Event) => change((e.target as HTMLInputElement).value),
  });
}
function canReplace(app: AppContext) {
  const d = app.planner.draft;
  return !d || (!d.busy && confirm('Discard the current draft and start a different plan?'));
}
export function launchPlan(app: AppContext, kind: PlanKind, list = '') {
  return action(
    kind === 'path' ? 'Build a path' : 'Plan a season',
    () => {
      if (!canReplace(app)) return;
      app.planner.reset();
      app.planner.form = settings(kind, list);
      location.hash = '#/plan';
    },
    kind === 'path' && !app.planner.draft ? 'button primary' : 'button',
  );
}
export function editSeason(app: AppContext, recipe: string, opts: GenerateOptions, result: GenerateResult) {
  return action('Edit season in Journeys', () => {
    if (!canReplace(app)) return;
    const config = settings('season');
    config.recipe = recipe;
    config.months = opts.months ?? 3;
    config.soft = { mood: opts.mood ?? [], prefer: opts.prefer ?? [], avoid: opts.avoid ?? [] };
    config.seed = result.seed ?? '';
    app.planner.form = config;
    app.planner.draft = preview(app.model!.state, app.model!.recipes, config);
    location.hash = '#/plan';
  });
}
export function readNext(app: AppContext, id: string) {
  const box = h('div', { class: 'list-next' });
  const show = action(
    'Read next from this list',
    () => {
      const result = listNext(app.model!.state, id);
      show.setAttribute('aria-expanded', String(box.hidden));
      box.hidden = !box.hidden;
      if (box.hidden) return;
      box.replaceChildren();
      if (!result.queue.length) box.append(h('p', null, 'No available unread books. Check pauses and earlier volumes.'));
      for (const item of result.queue) {
        const book = findBook(app.model!.state, item.id)!;
        const error = h('p', { role: 'alert', class: 'form-error' });
        const start = action('Start', async () => {
          start.disabled = true;
          try {
            const line = bookLine(book.id, app.model!.asOf, { kind: 'start' });
            const r = line.ok ? await app.write([line.line], 'Start ' + book.title) : line;
            if (r.ok) location.hash = bookHref(book.id);
            else error.textContent = r.error;
          } catch (e) {
            error.textContent = errorText(e);
          } finally {
            start.disabled = false;
          }
        });
        box.append(h('div', { class: 'member' }, bookRow(app, book), start), error);
      }
    },
    'button primary',
  );
  box.hidden = true;
  show.setAttribute('aria-expanded', 'false');
  return [show, box];
}
function capacityFields(c: PlanSettings) {
  return h(
    'div',
    { class: 'plan-fields' },
    label(
      'Duration',
      select(
        Array.from({ length: 12 }, (_, i) => [String(i + 1), i + 1 + (i ? ' months' : ' month')]),
        String(c.months),
        (v) => (c.months = Number(v)),
      ),
    ),
    label(
      'Pages per month',
      input(c.pace, (v) => (c.pace = v), 'Automatic', 1),
    ),
    label(
      'Pages reserved for current reads',
      input(c.reserve, (v) => (c.reserve = v), '0', 0),
    ),
  );
}
function builder(app: AppContext) {
  const { state, recipes } = app.model!;
  const planner = app.planner,
    c = planner.form;
  const season = c.kind === 'season';
  const error = h('p', { class: 'form-error', role: 'alert' });
  const names = [...new Set(['default', ...(recipes?.recipes.map((r) => r.name) ?? [])])];
  const form = h(
    'form',
    {
      class: 'plan-form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        try {
          c.seed = scopedRecipe(state, recipes, c).seed ?? Math.random().toString(36).slice(2);
          planner.draft = preview(state, recipes, c);
          app.refresh();
        } catch (err) {
          error.textContent = errorText(err);
        }
      },
    },
    h('h1', null, season ? 'Plan a season' : 'Build a path'),
    h(
      'p',
      { class: 'muted' },
      season
        ? 'Use your reading history or enter a pace. Reserve pages once for the whole season.'
        : 'Choose a theme, list or recipe. You can edit the order after previewing.',
    ),
    h(
      'div',
      { class: 'plan-fields' },
      label(
        'Choose from',
        select([['', 'My pile'], ...state.lists.map((l) => [l.id, l.title])], c.list, (v) => {
          c.list = v;
          app.refresh();
        }),
      ),
      label(
        'Recipe',
        select(
          [['', c.list ? 'List order · unread' : 'Default'], ...names.map((n) => [n, n])],
          c.recipe,
          (v) => (c.recipe = v),
        ),
      ),
      label(
        'Order',
        select(
          [
            ['recipe', 'Follow recipe'],
            ['year', 'Publication year'],
            ['pages', 'Shortest first'],
            ['manual', 'Manual'],
          ],
          c.order,
          (v) => (c.order = v as typeof c.order),
        ),
      ),
      label(
        'Filter (optional)',
        input(c.filter, (v) => (c.filter = v), '#fiction, ~light'),
      ),
      season
        ? null
        : label(
            'Number of books',
            input(c.limit, (v) => (c.limit = v), 'All matches', 1),
          ),
    ),
    season ? capacityFields(c) : null,
    h(
      'p',
      { class: 'hint' },
      'Filters use recipe syntax. Manual order starts with the list order or the oldest additions. Recipe sequence rules still apply.',
    ),
    error,
    h('button', { class: 'button primary', type: 'submit' }, 'Preview plan'),
  );
  return form;
}
function summary(d: Draft, r: Review) {
  if (!r.budget) return d.ids.length + ' books · ' + number(r.pages) + ' pages';
  return (
    d.start +
    ' to ' +
    r.end +
    ' · ' +
    d.ids.length +
    ' books · ' +
    number(r.pages) +
    ' of ' +
    number(r.budget.target) +
    ' pages · ' +
    number(r.budget.reserved) +
    ' reserved'
  );
}
function totals(app: AppContext, d: Draft, r: Review) {
  const b = r.budget;
  const box = h(
    'section',
    { class: 'journey-launch' },
    h('small', null, b ? d.start + ' to ' + r.end : 'READING PATH'),
    h(
      'h2',
      null,
      b
        ? number(Math.abs(r.remaining!)) + (r.remaining! < 0 ? ' pages over budget' : ' pages left')
        : d.ids.length + ' books · ' + number(r.pages) + ' pages',
    ),
  );
  if (b) {
    const source = { history: 'reading history', default: 'default, no history', given: 'fallback', override: 'your pace' }[
      b.pace.source
    ];
    box.append(
      h('progress', { max: b.target || 1, value: Math.min(b.target, r.pages), 'aria-label': 'Page budget used' }),
      h(
        'p',
        null,
        number(r.pages) +
          ' of ' +
          number(b.target) +
          ' pages · ' +
          number(b.pace.pagesPerMonth) +
          ' pages/month (' +
          source +
          ')',
      ),
      h('p', null, number(b.total) + ' total · ' + number(b.reserved) + ' reserved for current reads'),
    );
    if (!b.target) box.append(h('p', null, 'No capacity left after the reserve.'));
    if (r.remaining! < 0 && d.ids.length) {
      const last = d.ids.length - 1;
      box.append(
        d.pins.has(d.ids[last]!)
          ? h('p', null, 'The final book is pinned. Unpin it to trim the season.')
          : action('Remove final book', () => {
              d.remove(last);
              app.refresh();
            }),
      );
    }
    const next = { ...d.config };
    const error = h('p', { role: 'alert', class: 'form-error' });
    box.append(
      h(
        'details',
        null,
        h('summary', null, 'Adjust budget'),
        h(
          'form',
          {
            onsubmit: (e: Event) => {
              e.preventDefault();
              try {
                seasonBudget(app.model!.state, budgetOptions(next));
                Object.assign(d.config, { months: next.months, pace: next.pace, reserve: next.reserve });
                app.refresh();
              } catch (err) {
                error.textContent = errorText(err);
              }
            },
          },
          capacityFields(next),
          h('button', { type: 'submit', class: 'button' }, 'Update budget'),
          h('p', { class: 'hint' }, 'Keeps every title and its position.'),
          error,
        ),
      ),
    );
  }
  box.append(
    h('p', { class: 'plan-facts' }, number(r.known) + ' known pages · ' + number(r.estimated) + ' estimated pages'),
  );
  return box;
}
function savePanel(app: AppContext, d: Draft, r: Review) {
  const error = h('p', { class: 'form-error', role: 'alert' }, d.error);
  const title = input(d.title, (v) => (d.title = v), 'e.g. Winter reading');
  title.required = true;
  const save = h(
    'button',
    { type: 'submit', class: 'button primary', disabled: d.busy || !!r.errors.length || !d.ids.length || app.loading },
    d.busy ? 'Saving…' : 'Save as list',
  );
  const planner = app.planner;
  return h(
    'form',
    {
      class: 'plan-save',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (d.busy || app.loading || planner !== app.planner || planner.draft !== d) return;
        d.busy = save.disabled = true;
        try {
          const fresh = d.review(app.model!.state, app.model!.recipes);
          if (!d.ids.length || fresh.errors.length) throw Error(fresh.errors.join(' ') || 'Add at least one book.');
          const note = [d.note.trim(), d.summary ? summary(d, fresh) : ''].filter(Boolean).join(' · ');
          const problem = await createList(app, d.title, '', note, [...d.ids]);
          if (problem) throw Error(problem);
          planner.reset();
        } catch (err) {
          d.error = errorText(err);
          error.textContent = d.error;
        } finally {
          d.busy = save.disabled = false;
          if (planner.draft === d) app.refresh();
        }
      },
    },
    h('h2', null, 'Save a snapshot'),
    h('p', { class: 'muted' }, 'The list keeps these books in this order. Pins and budget controls stay in the draft.'),
    h(
      'div',
      { class: 'plan-fields' },
      label('List title', title),
      label(
        'Note (optional)',
        input(d.note, (v) => (d.note = v)),
      ),
    ),
    h(
      'label',
      { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: d.summary,
        onchange: (e: Event) => (d.summary = (e.target as HTMLInputElement).checked),
      }),
      'Include summary in note',
    ),
    h('p', { class: 'hint' }, summary(d, r)),
    error,
    save,
  );
}
function editor(app: AppContext, d: Draft, r: Review) {
  const state = app.model!.state;
  const root = h('div', { class: 'plan-editor' });
  const scope = d.config.list ? findList(state, d.config.list)?.title : 'My pile';
  const soft = [
    ...(d.config.soft.mood ?? []),
    ...(d.config.soft.prefer ?? []).map((line) => 'Prefer ' + line.map(formatCondition).join(', ')),
    ...(d.config.soft.avoid ?? []).map((line) => 'Avoid ' + line.map(formatCondition).join(', ')),
  ];
  root.append(
    h('h1', null, d.config.kind === 'season' ? 'Your season' : 'Your path'),
    h('p', { class: 'muted' }, [scope, d.config.recipe, d.config.filter, ...soft].filter(Boolean).join(' · ')),
    totals(app, d, r),
  );
  const alerts = [...d.warnings, ...r.warnings];
  if (r.blocked.length) alerts.push('Earlier volumes required: ' + r.blocked.map((b) => b.title).join(', '));
  if (d.config.list) {
    const skipped = findList(state, d.config.list)!
      .members.map((id) => findBook(state, id))
      .filter((b) => b && b.state !== 'available');
    if (skipped.length) alerts.push('Unavailable: ' + skipped.map((b) => b!.title + ' (' + b!.state + ')').join(', '));
  }
  if (alerts.length)
    root.append(
      h(
        'details',
        { class: 'plan-warnings', open: true },
        h('summary', null, 'Selection notes'),
        alerts.map((t) => h('p', null, t)),
      ),
    );
  if (r.errors.length)
    root.append(
      h(
        'div',
        { role: 'alert', class: 'form-error' },
        r.errors.map((t) => h('p', null, t)),
      ),
    );
  if (!r.rows.length)
    root.append(
      h(
        'p',
        null,
        r.alternatives.length
          ? 'No books in this draft. Add a title below.'
          : 'No eligible books. Change the list, filter or recipe.',
      ),
    );
  const rows = h('ol', { class: 'plan-rows' });
  const update = (index: number) => {
    d.error = '';
    app.refresh();
    const controls = document.querySelectorAll<HTMLButtonElement>('.plan-pin');
    controls[Math.min(index, controls.length - 1)]?.focus({ preventScroll: true });
  };
  function picker(index: number | null) {
    const box = h('details', { class: 'plan-picker' }, h('summary', null, index === null ? 'Add a book' : 'Replace'));
    box.addEventListener('toggle', () => {
      if (!box.open || box.children.length > 1) return;
      const options = h('div', { class: 'plan-options' });
      const draw = (query: string) => {
        const matches = r.alternatives.filter((b) =>
          (b.title + ' ' + b.author.join(' ')).toLowerCase().includes(query.trim().toLowerCase()),
        );
        options.replaceChildren(
          ...matches.slice(0, 30).map((b) =>
            action(b.title + ' · ' + b.author.join(' & ') + (b.pages ? ' · ' + b.pages + 'p' : ''), () => {
              if (index === null) d.append(b.id);
              else d.replace(index, b.id);
              update(index ?? d.ids.length - 1);
            }),
          ),
        );
        if (matches.length > 30) options.append(h('p', null, 'Showing 30 of ' + matches.length + '. Narrow the search.'));
        if (!matches.length) options.append(h('p', null, 'No other matches.'));
      };
      draw('');
      const search = input('', draw, 'Search title or author');
      search.setAttribute('aria-label', 'Find a book');
      box.append(search, options);
    });
    return box;
  }
  r.rows.forEach(({ book, id, pages, estimate }, i) => {
    const pinned = d.pins.has(id);
    const meta = book
      ? [
          book.year ?? 'Year unknown',
          number(pages) +
            ' pages' +
            (!estimate ? '' : book.words ? ' (from words)' : r.knownLengths ? ' (pile median)' : ' (default estimate)'),
          book.series && book.series.id + ' #' + book.series.number,
        ]
          .filter(Boolean)
          .join(' · ')
      : id;
    const pin = action(
      pinned ? 'Unpin' : 'Pin',
      () => {
        d.toggle(id);
        update(i);
      },
      'button plan-pin' + (pinned ? ' primary' : ''),
    );
    pin.setAttribute('aria-pressed', String(pinned));
    const shift = (delta: number) => {
      const button = action(delta < 0 ? '↑' : '↓', () => {
        d.reorder(i, i + delta);
        update(i + delta);
      });
      button.disabled = i + delta < 0 || i + delta >= d.ids.length;
      button.setAttribute('aria-label', 'Move ' + (book?.title ?? id) + (delta < 0 ? ' up' : ' down'));
      return button;
    };
    rows.append(
      h(
        'li',
        null,
        book ? bookRow(app, book, h('div', { class: 'hint' }, meta)) : h('p', null, id + ' (missing)'),
        h(
          'div',
          { class: 'plan-actions' },
          shift(-1),
          shift(1),
          pin,
          pinned
            ? null
            : action('Remove', () => {
                d.remove(i);
                update(i);
              }),
        ),
        !pinned && r.alternatives.length ? picker(i) : null,
      ),
    );
  });
  root.append(rows);
  if (r.alternatives.length) root.append(picker(null));
  root.append(savePanel(app, d, r));
  return root;
}
export function planView(app: AppContext) {
  const planner = app.planner;
  const d = planner.draft;
  const root = h('div', { class: 'view journey' }, h('a', { href: '#/journeys' }, '← Journeys'));
  if (!d) {
    root.append(builder(app));
    return root;
  }
  try {
    const contents = editor(app, d, d.review(app.model!.state, app.model!.recipes));
    contents.inert = d.busy;
    root.append(contents);
  } catch (err) {
    root.append(h('p', { class: 'form-error', role: 'alert' }, errorText(err)));
  }
  root.append(
    h(
      'div',
      { class: 'buttons' },
      action('Change criteria', () => {
        if (!canReplace(app)) return;
        planner.form = { ...d.config };
        planner.draft = null;
        app.refresh();
        window.scrollTo(0, 0);
      }),
      action(
        'Discard draft',
        () => {
          if (d.busy || !confirm('Discard this unsaved plan?')) return;
          planner.reset();
          location.hash = '#/journeys';
        },
        'button danger',
      ),
    ),
  );
  return root;
}
