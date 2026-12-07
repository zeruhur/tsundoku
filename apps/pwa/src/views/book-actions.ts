import { duplicatesOf, findBook, type Book, type State } from '@zeruhur/tsundoku-core';
import { actionsFor, bookLine, distinctLine, listLine, mergeLine, renameLine, type ActionKind as Kind, type BookAction } from '../actions';
import { bookHref, listHref } from '../components';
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
  rename: 'Correct',
};

function form(app: AppContext, book: Book, kind: Kind): HTMLElement {
  const today = app.model!.asOf;
  const message = h('p', { class: 'form-error', role: 'alert' });
  const date = h('input', { id: 'act-date', type: 'date', value: today, max: today, required: true });
  const note = h('input', { id: 'act-note', type: 'text', autocomplete: 'off' });
  const rating = h('select', { id: 'act-rating' }, h('option', { value: '' }, 'No rating'), ['5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1'].map((r) => h('option', { value: r }, `*${r}`)));
  const duration = h('select', { id: 'act-duration' }, [['2w', '2 weeks'], ['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months'], ['1y', '1 year']].map(([v, t]) => h('option', { value: v!, selected: v === '3m' }, t!)));
  const author = h('input', { id: 'act-author', type: 'text', autocomplete: 'off', value: book.author.join(' & ') });
  const title = h('input', { id: 'act-title', type: 'text', autocomplete: 'off', value: book.title });
  const tokens = h('input', { id: 'act-tokens', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '~light -#essay 320p loan:ana due:2027-01-15', required: true });

  const rows: (HTMLElement | null)[] = [h('label', { for: 'act-date' }, 'Date'), date];
  if (kind === 'finish' || kind === 'caught-up') rows.push(h('label', { for: 'act-rating' }, 'Rating'), rating);
  if (kind === 'pause') rows.push(h('label', { for: 'act-duration' }, 'For'), duration);
  if (kind === 'set') rows.push(h('label', { for: 'act-tokens' }, 'Tokens'), tokens, h('p', { class: 'hint' }, 'Only the tokens written change. Remove with -#tag, -~mood, -cover, -format, -series, -url, -wip.'));
  if (kind === 'rename') rows.push(h('label', { for: 'act-author' }, 'Author'), author, h('label', { for: 'act-title' }, 'Title'), title, h('p', { class: 'hint' }, 'The id stays the same. Several authors are separated by " & ".'));
  rows.push(h('label', { for: 'act-note' }, 'Note'), note);

  const submit = async (e: Event) => {
    e.preventDefault();
    message.textContent = '';
    if (kind === 'rename') {
      const newAuthor = author.value.trim() === book.author.join(' & ') ? '' : author.value;
      const newTitle = title.value.trim() === book.title ? '' : title.value;
      const built = renameLine(book.id, date.value || today, newAuthor, newTitle, note.value);
      if (!built.ok) {
        message.textContent = newAuthor === '' && newTitle === '' ? 'Nothing changed.' : built.error;
        return;
      }
      const r = await app.write([built.line], `Correct ${book.title}`);
      if (!r.ok) {
        message.textContent = r.error;
        return;
      }
      ui.kind = null;
      app.refresh();
      return;
    }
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
        action = { kind: kind as 'start' | 'abandon' | 'remove' | 'back' };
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

const REASON: Record<string, string> = { isbn: 'same ISBN', asin: 'same ASIN', work: 'same author and title', similar: 'similar title' };

/** Probable duplicates of the book, with merge and "not the same book" (SPEC 13.8). */
export function duplicates(app: AppContext, state: State, book: Book): HTMLElement | null {
  const group = duplicatesOf(state, book.id);
  if (!group) return null;
  const message = h('p', { class: 'form-error', role: 'alert' });
  const others = group.ids.filter((id) => id !== book.id);
  const reasonFor = (id: string) => group.pairs.find((p) => (p.a === id && p.b === book.id) || (p.b === id && p.a === book.id))?.reason;
  const run = async (built: ReturnType<typeof mergeLine>, label: string) => {
    if (!built.ok) {
      message.textContent = built.error;
      return;
    }
    const r = await app.write([built.line], label);
    if (!r.ok) message.textContent = r.error;
    else app.refresh();
  };
  return h(
    'div',
    null,
    h(
      'ul',
      { class: 'plain' },
      others.map((id) => {
        const o = findBook(state, id)!;
        const reason = reasonFor(id);
        const facts = [o.author.join(' & '), reason ? REASON[reason] : 'in the same group', o.formats.join(', '), o.readings.length ? `${o.readings.length} reading${o.readings.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
        return h(
          'li',
          null,
          h('a', { href: bookHref(o.id) }, o.title),
          h('span', { class: 'muted' }, ` ${facts} (id ${o.id})`),
          h(
            'div',
            { class: 'buttons' },
            h('button', { type: 'button', class: 'button', onclick: () => void run(mergeLine(book.id, o.id, app.model!.asOf), `Merge ${o.title} into ${book.title}`) }, 'Merge into this book'),
            h('button', { type: 'button', class: 'button', onclick: () => void run(distinctLine(book.id, o.id, app.model!.asOf), `${book.title} and ${o.title} are different works`) }, 'Not the same book'),
          ),
        );
      }),
    ),
    message,
  );
}
