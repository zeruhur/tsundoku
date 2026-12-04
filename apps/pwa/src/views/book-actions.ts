import type { Book, State } from '@zeruhur/tsundoku-core';
import { actionsFor, bookLine, listLine, type ActionKind as Kind, type BookAction } from '../actions';
import { listHref } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';

/** The open form, kept across re-renders. */
const ui: { book: string; kind: Kind | null } = { book: '', kind: null };

const PAST: Record<Kind, string> = {
  start: 'Start',
  finish: 'Finish',
  'caught-up': 'Caught up on',
  abandon: 'Abandon',
  pause: 'Pause',
  remove: 'Remove',
  back: 'Back to the pile:',
  set: 'Edit',
};

function form(app: AppContext, book: Book, kind: Kind): HTMLElement {
  const today = app.model!.asOf;
  const message = h('p', { class: 'form-error', role: 'alert' });
  const date = h('input', { id: 'act-date', type: 'date', value: today, max: today, required: true });
  const note = h('input', { id: 'act-note', type: 'text', autocomplete: 'off' });
  const rating = h('select', { id: 'act-rating' }, h('option', { value: '' }, 'No rating'), ['5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1'].map((r) => h('option', { value: r }, `*${r}`)));
  const duration = h('select', { id: 'act-duration' }, [['2w', '2 weeks'], ['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months'], ['1y', '1 year']].map(([v, t]) => h('option', { value: v!, selected: v === '3m' }, t!)));
  const tokens = h('input', { id: 'act-tokens', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '~light -#essay 320p loan:ana due:2027-01-15', required: true });

  const rows: (HTMLElement | null)[] = [h('label', { for: 'act-date' }, 'Date'), date];
  if (kind === 'finish' || kind === 'caught-up') rows.push(h('label', { for: 'act-rating' }, 'Rating'), rating);
  if (kind === 'pause') rows.push(h('label', { for: 'act-duration' }, 'For'), duration);
  if (kind === 'set') rows.push(h('label', { for: 'act-tokens' }, 'Tokens'), tokens, h('p', { class: 'hint' }, 'Only the tokens written change. Remove with -#tag, -~mood, -cover, -format, -series, -url, -wip.'));
  rows.push(h('label', { for: 'act-note' }, 'Note'), note);

  const submit = async (e: Event) => {
    e.preventDefault();
    message.textContent = '';
    let action: BookAction;
    switch (kind) {
      case 'finish':
        action = { kind: 'finish', rating: rating.value };
        break;
      case 'caught-up':
        action = { kind: 'finish', rating: rating.value, caughtUp: true };
        break;
      case 'pause':
        action = { kind: 'pause', duration: duration.value };
        break;
      case 'set':
        action = { kind: 'set', tokens: tokens.value };
        break;
      default:
        action = { kind };
    }
    const built = bookLine(book.id, date.value || today, action, note.value);
    if (!built.ok) {
      message.textContent = built.error;
      return;
    }
    const r = await app.write([built.line], `${PAST[kind]} ${book.title}`);
    if (!r.ok) {
      message.textContent = r.error;
      return;
    }
    ui.kind = null;
    app.refresh();
  };

  return h(
    'form',
    { class: 'settings-form action-form', onsubmit: submit },
    ...rows,
    message,
    h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button primary' }, 'Save'), h('button', { type: 'button', class: 'button', onclick: () => { ui.kind = null; app.refresh(); } }, 'Cancel')),
  );
}

/** Buttons for the actions of a book, with a small form for the one chosen. */
export function bookActions(app: AppContext, book: Book): HTMLElement {
  if (ui.book !== book.id) {
    ui.book = book.id;
    ui.kind = null;
  }
  const buttons = actionsFor(book).map((a) =>
    h('button', { type: 'button', class: `button${a.kind === ui.kind ? ' primary' : ''}`, 'aria-expanded': a.kind === ui.kind ? 'true' : 'false', onclick: () => { ui.kind = ui.kind === a.kind ? null : a.kind; app.refresh(); } }, a.label),
  );
  return h('div', { class: 'actions' }, h('div', { class: 'buttons' }, buttons), ui.kind ? form(app, book, ui.kind) : null);
}

/** Add the book to an open list it is not in yet (SPEC 8.8). */
export function addToList(app: AppContext, state: State, book: Book): HTMLElement | null {
  const lists = state.lists.filter((l) => l.status === 'open' && !l.members.includes(book.id));
  if (lists.length === 0) return null;
  const message = h('p', { class: 'form-error', role: 'alert' });
  const select = h('select', { 'aria-label': 'List' }, lists.map((l) => h('option', { value: l.id }, l.title)));
  return h(
    'form',
    {
      class: 'controls',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const list = lists.find((l) => l.id === select.value)!;
        const built = listLine(list.id, app.model!.asOf, { kind: 'add', ids: [book.id] });
        const r = built.ok ? await app.write([built.line], `Add ${book.title} to the list ${list.title}`) : built;
        if (!r.ok) message.textContent = r.error;
        else location.hash = listHref(list.id);
      },
    },
    select,
    h('button', { type: 'submit', class: 'button' }, 'Add to the list'),
    message,
  );
}
