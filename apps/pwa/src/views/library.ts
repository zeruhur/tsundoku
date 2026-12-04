import { lastFinished, lastRating, parseFilterLine, type Book } from '@zeruhur/tsundoku-core';
import { empty } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { findBooks, type PileSort, type Shelf } from '../queries';
import { newSelection, selectable } from './selection';

const ui = { shelf: 'finished' as Shelf, text: '', filter: '', sort: 'finished-desc' as PileSort, selection: newSelection() };

const SHELVES: [Shelf, string][] = [
  ['finished', 'Read'],
  ['all', 'All books'],
  ['available', 'In the pile'],
  ['reading', 'Reading'],
  ['paused', 'Paused'],
  ['waiting', 'Waiting for chapters'],
  ['removed', 'Removed'],
];

const SORTS: [PileSort, string][] = [
  ['finished-desc', 'Last read first'],
  ['rating-desc', 'Best rated first'],
  ['added-desc', 'Newest first'],
  ['added-asc', 'Oldest first'],
  ['title', 'Title'],
  ['author', 'Author'],
  ['pages', 'Shortest first'],
];

/** Last finished date and rating, for read books. */
function readLine(b: Book): string | undefined {
  const date = lastFinished(b);
  if (!date) return undefined;
  const rating = lastRating(b);
  return `read ${date}${rating !== undefined ? ` *${rating}` : ''}`;
}

/** Every book, in any state: the catalog, with the books already read first. */
export function libraryView(app: AppContext): HTMLElement {
  const state = app.model!.state;
  const grid = h('div', { class: 'grid' });
  const info = h('p', { class: 'muted' });
  const message = h('p', { class: 'form-error', role: 'alert' });
  const sel = selectable(app, ui.selection, () => render());

  const render = () => {
    message.textContent = '';
    let filter = null;
    if (ui.filter.trim()) {
      filter = parseFilterLine(ui.filter);
      if (!filter) message.textContent = `Malformed condition "${ui.filter}". Examples: #essay, lang:it, owned, pages<300, ~light, list:wolves.`;
    }
    const books = findBooks(state, ui.shelf, { text: ui.text, filter, sort: ui.sort });
    const total = findBooks(state, ui.shelf).length;
    info.textContent = books.length === total ? `${total} book${total === 1 ? '' : 's'}` : `${books.length} of ${total} books`;
    grid.replaceChildren(...(books.length ? sel.tiles(books, readLine) : [empty('No books match.')]));
  };

  const select = <T extends string>(value: T, options: [T, string][], label: string, onChange: (v: T) => void) =>
    h('select', { 'aria-label': label, onchange: (e: Event) => { onChange((e.target as HTMLSelectElement).value as T); render(); } }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

  const controls = h(
    'div',
    { class: 'controls' },
    select(ui.shelf, SHELVES, 'Which books', (v) => (ui.shelf = v)),
    h('input', { type: 'search', value: ui.text, placeholder: 'Search title or author', 'aria-label': 'Search title or author', oninput: (e: Event) => { ui.text = (e.target as HTMLInputElement).value; render(); } }),
    h('input', { type: 'text', value: ui.filter, placeholder: 'Filter: #essay, lang:it, format:ebook', 'aria-label': 'Filter conditions', autocapitalize: 'off', spellcheck: 'false', onchange: (e: Event) => { ui.filter = (e.target as HTMLInputElement).value; render(); } }),
    select(ui.sort, SORTS, 'Sort', (v) => (ui.sort = v)),
  );
  render();
  return h('div', { class: 'view' }, h('div', { class: 'title-row' }, h('h1', null, 'Library'), sel.toggle), controls, message, sel.bar, info, grid);
}
