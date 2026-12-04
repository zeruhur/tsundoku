import { parseFilterLine, starterFromConditions } from '@zeruhur/tsundoku-core';
import { empty } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { pileBooks, type PileSort } from '../queries';
import { createList } from './lists';
import { newSelection, selectable } from './selection';

const ui = { text: '', filter: '', sort: 'added-desc' as PileSort, selection: newSelection() };

export function pileView(app: AppContext): HTMLElement {
  const state = app.model!.state;
  const grid = h('div', { class: 'grid' });
  const info = h('p', { class: 'muted' });
  const message = h('p', { class: 'form-error', role: 'alert' });
  const makeList = h('div');
  const sel = selectable(app, ui.selection, () => render());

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
    grid.replaceChildren(...(books.length ? sel.tiles(books) : [empty('No books match.')]));
    makeList.replaceChildren(filter ? listFromFilter(app, ui.filter, starterFromConditions(state, filter)) : '');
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
  return h('div', { class: 'view' }, h('div', { class: 'title-row' }, h('h1', null, 'Pile'), sel.toggle), controls, message, sel.bar, makeList, info, grid);
}

/** A new list with the books that match the filter (SPEC 8.6, 8.8), as `tsdku list new --from`. */
function listFromFilter(app: AppContext, filter: string, ids: string[]): HTMLElement {
  const message = h('p', { class: 'form-error', role: 'alert' });
  const title = h('input', { type: 'text', placeholder: 'Title of the list', 'aria-label': 'Title of the list', required: true, autocomplete: 'off' });
  return h(
    'details',
    { class: 'new-list' },
    h('summary', null, `Make a list from "${filter}"`),
    h(
      'form',
      {
        class: 'controls',
        onsubmit: async (e: Event) => {
          e.preventDefault();
          const error = await createList(app, title.value, '', '', ids);
          if (error) message.textContent = error;
        },
      },
      title,
      h('button', { type: 'submit', class: 'button primary', disabled: ids.length === 0 }, `Create with ${ids.length} book${ids.length === 1 ? '' : 's'}`),
    ),
    h('p', { class: 'hint' }, 'As tsdku list new --from: every book that matches, read ones too but not removed ones, in order of first publication. Then curate it by hand.'),
    message,
  );
}
