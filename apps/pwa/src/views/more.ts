import { h } from '../dom';
import { icon } from '../appearance';
import { TABS, MORE_ITEMS, LIBRARY_LINKS, tabOf } from '../tabs';

export function tabBar(route: string) {
  const current = tabOf(route);
  return h(
    'nav',
    { class: 'menu', 'aria-label': 'Screens' },
    TABS.map((t) =>
      h(
        'a',
        { href: t.href, class: current === t.id ? 'chosen' : null, 'aria-current': current === t.id ? 'page' : null },
        icon(t.label),
        t.label,
      ),
    ),
  );
}
export function libraryTabs(route: string, view: HTMLElement) {
  return h(
    'div',
    null,
    h(
      'nav',
      { class: 'buttons', 'aria-label': 'Library sections' },
      LIBRARY_LINKS.map(([id, label]) =>
        h(
          'a',
          { href: '#/' + id, class: 'button' + (id === route ? ' primary' : ''), 'aria-current': id === route ? 'page' : null },
          label,
        ),
      ),
    ),
    view,
  );
}

/** The More screen: the screens that do not fit in the tab bar. */
export function moreView(): HTMLElement {
  return h(
    'div',
    { class: 'view' },
    h('h1', null, 'More'),
    h(
      'ul',
      { class: 'more-list' },
      MORE_ITEMS.map((m) =>
        h('li', null, h('a', { href: `#/${m.route}` }, h('strong', null, m.label), h('span', { class: 'muted' }, m.hint))),
      ),
    ),
  );
}
