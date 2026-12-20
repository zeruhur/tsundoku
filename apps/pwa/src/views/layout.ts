import type { Book } from '@zeruhur/tsundoku-core';
import { loadLayout, saveLayout, type ShelfName } from '../appearance';
import { empty } from '../components';
import { detailLines } from '../book-details';
import type { KeyValueStorage } from '../settings';
import { h, svg } from '../dom';

function detailCopy(b: Book, section: ShelfName) {
  const { meta, when, traits } = detailLines(b, section);
  return h(
    'div',
    { class: 'detail-copy' },
    h('div', { class: 'book-title' }, b.title),
    h('div', { class: 'byline' }, b.author.join(' & ')),
    meta ? h('div', { class: 'book-meta' }, meta) : null,
    h('div', { class: 'when' }, when),
    traits ? h('div', { class: 'traits' }, traits) : null,
  );
}

export function layoutSwitch(storage: KeyValueStorage, section: ShelfName, refresh?: () => void) {
  const group = h('div', { class: 'switch', role: 'group', 'aria-label': section === 'pile' ? 'Pile layout' : 'Library layout' });
  const options = (['grid', 'list'] as const).map((name, i) => {
    const title = i ? 'Detailed list' : 'Grid';
    const d = i
      ? 'M4 5H5 M4 12H5 M4 19H5 M10 5H21 M10 12H21 M10 19H21'
      : 'M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z';
    const b = h(
      'button',
      {
        type: 'button',
        title,
        'aria-label': title,
        'aria-pressed': String(loadLayout(storage, section) === name),
        onclick: () => {
          saveLayout(storage, section, name);
          for (const option of options) option.setAttribute('aria-pressed', String(option === b));
          refresh?.();
        },
      },
      svg(
        'svg',
        {
          'aria-hidden': 'true',
          width: 21,
          height: 21,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.8',
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
        },
        svg('path', { d }),
      ),
    );
    group.append(b);
    return b;
  });
  return group;
}

/** Keep one set of book controls across layout changes, including batch selection. */
export function shelfDisplay(storage: KeyValueStorage, section: ShelfName, info: HTMLElement) {
  const grid = h('div', { class: 'grid' });
  let shown: Book[] = [];
  let tiles: HTMLElement[] = [];
  const paint = () => {
    const detailed = loadLayout(storage, section) === 'list';
    grid.classList.toggle('detailed', detailed);
    if (detailed) {
      tiles.forEach((tile, i) => {
        if (!tile.querySelector('.detail-copy')) tile.append(detailCopy(shown[i]!, section));
      });
    }
  };
  return {
    bar: h('div', { class: 'displaybar' }, info, layoutSwitch(storage, section, paint)),
    grid,
    show(books: Book[], elements: HTMLElement[]) {
      shown = books;
      tiles = elements;
      paint();
      grid.replaceChildren(...(tiles.length ? tiles : [empty('No books match.')]));
    },
  };
}
