import { parseFilterLine } from '@zeruhur/tsundoku-core';
import { bookTile, empty } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { pileBooks, type PileSort } from '../queries';

const ui = { text: '', filter: '', sort: 'added-desc' as PileSort };

export function pileView(app: AppContext): HTMLElement {
  const state = app.model!.state;
  const grid = h('div', { class: 'grid' });
  const info = h('p', { class: 'muted' });
  const message = h('p', { class: 'form-error', role: 'alert' });

  const render = () => {
    message.textContent = '';
    let filter = null;
    if (ui.filter.trim()) {
      filter = parseFilterLine(ui.filter);
      if (!filter) message.textContent = `Malformed condition "${ui.filter}". Examples: #essay, lang:it, owned, pages<300, ~light, list:wolves.`;
    }
    const books = pileBooks(state, { text: ui.text, filter, sort: ui.sort });
    const total = state.books.filter((b) => b.state === 'available').length;
    const paused = state.books.filter((b) => b.state === 'paused').length;
    info.textContent = `${books.length === total ? `${total} books in the pile` : `${books.length} of ${total} books`}${paused ? `, ${paused} paused` : ''}`;
    grid.replaceChildren(...(books.length ? books.map((b) => bookTile(app, b)) : [empty('No books match.')]));
  };

  const controls = h(
    'div',
    { class: 'controls' },
    h('input', { type: 'search', value: ui.text, placeholder: 'Search title or author', 'aria-label': 'Search title or author', oninput: (e: Event) => { ui.text = (e.target as HTMLInputElement).value; render(); } }),
    h('input', { type: 'text', value: ui.filter, placeholder: 'Filter: #essay, lang:it, owned', 'aria-label': 'Filter conditions', autocapitalize: 'off', spellcheck: 'false', onchange: (e: Event) => { ui.filter = (e.target as HTMLInputElement).value; render(); } }),
    h(
      'select',
      { 'aria-label': 'Sort', onchange: (e: Event) => { ui.sort = (e.target as HTMLSelectElement).value as PileSort; render(); } },
      ([['added-desc', 'Newest first'], ['added-asc', 'Oldest first'], ['title', 'Title'], ['author', 'Author'], ['pages', 'Shortest first']] as const).map(([v, t]) => h('option', { value: v, selected: v === ui.sort }, t)),
    ),
  );
  render();
  return h('div', { class: 'view' }, h('h1', null, 'Pile'), controls, message, info, grid);
}
