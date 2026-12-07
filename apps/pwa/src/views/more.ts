import { h, svg } from '../dom';
import { MORE_ITEMS, TABS, tabOf, type TabId } from '../tabs';

/** 24 x 24 stroke icons, drawn inline: no font, no download. */
const ICONS: Record<TabId, string[]> = {
  next: ['M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z'],
  pile: ['M4 19h16', 'M5 15h14v4H5z', 'M6 11h12v4H6z', 'M7 7h10v4H7z'],
  add: ['M12 5v14', 'M5 12h14'],
  reading: ['M3 6c3-1 6-1 9 1v12c-3-2-6-2-9-1z', 'M21 6c-3-1-6-1-9 1v12c3-2 6-2 9-1z'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
};

function icon(id: TabId): SVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': id === 'more' ? 3 : 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    ...ICONS[id].map((d) => svg('path', { d })),
  );
}

/** The bottom tab bar, shown only on narrow screens (styles.css). */
export function tabBar(route: string): HTMLElement {
  const active = tabOf(route);
  return h(
    'nav',
    { class: 'tabbar', 'aria-label': 'Screens' },
    TABS.map((t) => h('a', { href: t.href, class: `${t.id === 'add' ? 'tab-add ' : ''}${active === t.id ? 'active' : ''}`.trim() || null, 'aria-current': active === t.id ? 'page' : null }, h('span', { class: 'tab-icon' }, icon(t.id)), h('span', { class: 'tab-label' }, t.label))),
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
      MORE_ITEMS.map((m) => h('li', null, h('a', { href: `#/${m.route}` }, h('strong', null, m.label), h('span', { class: 'muted' }, m.hint)))),
    ),
  );
}
