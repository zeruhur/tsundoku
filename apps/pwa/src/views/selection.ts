import type { Book } from '@zeruhur/tsundoku-core';
import { batchSetLines } from '../actions';
import { bookTile, selectTile } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';

/** Selection mode of a book grid, kept across re-renders. */
export interface Selection {
  on: boolean;
  ids: Set<string>;
  tokens: string;
}

export function newSelection(): Selection {
  return { on: false, ids: new Set(), tokens: '' };
}

/**
 * The "Select" button, the bar of a selection (count, select all shown,
 * tokens to apply) and the tiles, for the Pile and the Library. Applying
 * writes one `@` line per selected book in one commit; books that the
 * tokens would not change get no line.
 */
export function selectable(app: AppContext, sel: Selection, rerender: () => void) {
  const count = h('span', { class: 'muted' });
  const message = h('p', { class: 'form-error', role: 'alert' });
  const done = h('p', { class: 'muted', role: 'status' });
  let shown: Book[] = [];
  const updateCount = () => {
    count.textContent = `${sel.ids.size} selected`;
  };

  const toggle = h(
    'button',
    {
      type: 'button',
      class: `button${sel.on ? ' primary' : ''}`,
      'aria-pressed': sel.on ? 'true' : 'false',
      onclick: () => {
        sel.on = !sel.on;
        if (!sel.on) sel.ids.clear();
        app.refresh();
      },
    },
    sel.on ? 'Done' : 'Select',
  );

  const tokens = h('input', { type: 'text', value: sel.tokens, placeholder: '#fantasy ~cozy -#todo format:ebook', 'aria-label': 'Tokens to apply', autocapitalize: 'off', spellcheck: 'false', autocomplete: 'off', oninput: (e: Event) => void (sel.tokens = (e.target as HTMLInputElement).value) });
  const apply = async (e: Event) => {
    e.preventDefault();
    message.textContent = '';
    done.textContent = '';
    const state = app.model!.state;
    const books = state.books.filter((b) => sel.ids.has(b.id));
    if (books.length === 0) {
      message.textContent = 'Select some books first.';
      return;
    }
    const batch = batchSetLines(books, app.model!.asOf, sel.tokens);
    if (!batch.ok) {
      message.textContent = batch.error;
      return;
    }
    if (batch.lines.length === 0) {
      message.textContent = `Nothing to change: the ${books.length === 1 ? 'book has' : `${books.length} books have`} it already.`;
      return;
    }
    const r = await app.write(batch.lines, `Edit ${batch.lines.length} book${batch.lines.length === 1 ? '' : 's'}: ${sel.tokens.trim()}`);
    if (!r.ok) {
      message.textContent = r.error;
      return;
    }
    const applied = sel.tokens.trim();
    sel.tokens = '';
    app.refresh();
    // After the re-render, say what happened in the new bar.
    document.querySelector('.batch-bar [role=status]')!.textContent = `${applied}: ${batch.lines.length} book${batch.lines.length === 1 ? '' : 's'} changed${batch.unchanged.length ? `, ${batch.unchanged.length} had it already` : ''}.`;
  };

  const bar = sel.on
    ? h(
        'form',
        { class: 'batch-bar', onsubmit: apply },
        h(
          'div',
          { class: 'controls' },
          count,
          h('button', { type: 'button', class: 'button', onclick: () => { for (const b of shown) sel.ids.add(b.id); rerender(); } }, 'Select all shown'),
          h('button', { type: 'button', class: 'button', onclick: () => { sel.ids.clear(); rerender(); } }, 'Clear'),
        ),
        h('div', { class: 'controls' }, tokens, h('button', { type: 'submit', class: 'button primary' }, 'Apply')),
        h('p', { class: 'hint' }, 'Tags, moods, status, format, language, wip, and their removals (-#tag, -~mood). One line per book, in one commit.'),
        message,
        done,
      )
    : null;

  /** The tiles of the books shown: links, or toggles in selection mode. */
  const tiles = (books: Book[], extra?: (b: Book) => string | undefined): HTMLElement[] => {
    shown = books;
    // Books no longer shown (another filter) stay selected.
    updateCount();
    return books.map((b) =>
      sel.on
        ? selectTile(app, b, sel.ids.has(b.id), (on) => {
            if (on) sel.ids.add(b.id);
            else sel.ids.delete(b.id);
            updateCount();
          }, extra?.(b))
        : bookTile(app, b, extra?.(b)),
    );
  };

  return { toggle, bar, tiles };
}
