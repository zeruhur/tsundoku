import { h, svg } from './dom';
import type { KeyValueStorage } from './settings';

export type ShelfName = 'pile' | 'library';
export type Layout = 'grid' | 'list';
export type Theme = 'auto' | 'light' | 'dark';
export const themes: Theme[] = ['auto', 'light', 'dark'];
export function loadTheme(storage: KeyValueStorage): Theme {
  const theme = storage.getItem('tsundoku.theme');
  return theme === 'light' || theme === 'dark' ? theme : 'auto';
}
export function loadLayout(storage: KeyValueStorage, section: ShelfName): Layout {
  return storage.getItem('tsundoku.layout.' + section) === 'list' ? 'list' : 'grid';
}
export function saveLayout(storage: KeyValueStorage, section: ShelfName, mode: Layout) {
  storage.setItem('tsundoku.layout.' + section, mode);
}
/** Order of the lists in Journeys: by creation date or by title, either way round. */
export type ListOrder = 'oldest' | 'newest' | 'az' | 'za';
export const listOrders: [ListOrder, string][] = [
  ['oldest', 'Oldest first'],
  ['newest', 'Newest first'],
  ['az', 'Title A to Z'],
  ['za', 'Title Z to A'],
];
export function loadListOrder(storage: KeyValueStorage): ListOrder {
  const order = storage.getItem('tsundoku.journeys.order');
  return listOrders.some(([o]) => o === order) ? (order as ListOrder) : 'oldest';
}
export function saveListOrder(storage: KeyValueStorage, order: ListOrder) {
  storage.setItem('tsundoku.journeys.order', order);
}
/** The lists in the chosen order; ties keep the order of the file. Does not change `lists`. */
export function sortLists<T extends { title: string; createdOn: string; line: number }>(lists: readonly T[], order: ListOrder): T[] {
  const byTitle = (a: T, b: T) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  const byDate = (a: T, b: T) => (a.createdOn < b.createdOn ? -1 : a.createdOn > b.createdOn ? 1 : 0);
  const compare = order === 'az' || order === 'za' ? byTitle : byDate;
  const sign = order === 'newest' || order === 'za' ? -1 : 1;
  return [...lists].sort((a, b) => sign * compare(a, b) || a.line - b.line);
}
export const discoveryLabels = {
  enabled: 'Show Rediscover on Today',
  forgotten: 'Forgotten treasures',
  unfinished: 'Unfinished journeys',
};
export type DiscoverySetting = keyof typeof discoveryLabels;
export function discoveryEnabled(storage: KeyValueStorage, key: DiscoverySetting) {
  return storage.getItem('tsundoku.rediscover.' + key) !== 'off';
}
export function saveDiscovery(storage: KeyValueStorage, key: DiscoverySetting, enabled: boolean) {
  storage.setItem('tsundoku.rediscover.' + key, enabled ? 'on' : 'off');
}
export function clearAppearance(storage: KeyValueStorage) {
  for (const key of Object.keys(discoveryLabels)) storage.removeItem('tsundoku.rediscover.' + key);
  for (const key of ['theme', 'layout.pile', 'layout.library', 'journeys.order']) storage.removeItem('tsundoku.' + key);
}
const paths = {
  Today: 'M4 20V5Q8 3 12 6Q16 3 20 5V20Q16 18 12 21Q8 18 4 20 M12 6V21',
  Pile: 'M3 6L12 2L21 6L12 10Z M3 11L12 15L21 11 M3 16L12 20L21 16',
  Add: 'M12 4V20 M4 12H20',
  Journeys: 'M4 18C4 8 20 16 20 6 M4 16a2.5 2.5 0 1 0 .1 0 M20 3a2.5 2.5 0 1 0 .1 0',
  Library: 'M3 20V5H7V20Z M10 3V20H13V3Z M16 6L20 5L23 19L19 20Z',
  auto: 'M12 2a10 10 0 1 0 .01 0M12 2V22A10 10 0 0 0 12 2Z',
  light: 'M12 7a5 5 0 1 0 .01 0 M12 1V4M12 20V23M1 12H4M20 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4',
  dark: 'M20 15A9 9 0 0 1 9 3A9.5 9.5 0 1 0 20 15Z',
  settings: 'M3 6H8M12 6H21M3 17H13M17 17H21M8 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M13 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
};
export function icon(name: keyof typeof paths) {
  return h(
    'span',
    { class: 'ico', 'aria-hidden': 'true' },
    svg(
      'svg',
      {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.7',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
      svg('path', { d: paths[name] }),
    ),
  );
}
const names = { auto: 'System', light: 'Light', dark: 'Dark' };
export function applyTheme(storage: KeyValueStorage) {
  const mode = loadTheme(storage);
  const dark = mode === 'auto' ? matchMedia('(prefers-color-scheme: dark)').matches : mode === 'dark';
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#17211e' : '#f8f6ef');
  document
    .querySelectorAll('[data-theme-choice]')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.getAttribute('data-theme-choice') === mode)));
  const toggle = document.querySelector<HTMLButtonElement>('#theme-toggle');
  if (toggle) updateToggle(toggle, mode);
}
function updateToggle(button: HTMLButtonElement, mode: Theme) {
  button.replaceChildren(icon(mode));
  button.title = 'Theme: ' + names[mode] + '. Switch to ' + names[themes[(themes.indexOf(mode) + 1) % themes.length]!];
  button.setAttribute('aria-label', button.title);
}
function choose(storage: KeyValueStorage, mode: Theme) {
  storage.setItem('tsundoku.theme', mode);
  applyTheme(storage);
}
export function themeToggle(storage: KeyValueStorage) {
  const button = h('button', {
    id: 'theme-toggle',
    class: 'tool',
    type: 'button',
    onclick: () => choose(storage, themes[(themes.indexOf(loadTheme(storage)) + 1) % themes.length]!),
  });
  updateToggle(button, loadTheme(storage));
  return button;
}
export function themeOptions(storage: KeyValueStorage) {
  return h(
    'div',
    { class: 'buttons', role: 'group', 'aria-label': 'Theme' },
    themes.map((m) =>
      h(
        'button',
        {
          type: 'button',
          class: 'button',
          'data-theme-choice': m,
          'aria-pressed': String(loadTheme(storage) === m),
          onclick: () => choose(storage, m),
        },
        names[m],
      ),
    ),
  );
}
