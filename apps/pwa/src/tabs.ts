/**
 * Mobile navigation: which tab a screen belongs to. No DOM here, so it can be
 * tested; the tab bar and the More screen are drawn in views/more.ts.
 */

export type TabId = 'next' | 'pile' | 'add' | 'reading' | 'more';

export const TABS: { id: TabId; label: string; href: string }[] = [
  { id: 'next', label: 'Next', href: '#/next' },
  { id: 'pile', label: 'Pile', href: '#/pile' },
  { id: 'add', label: 'Add', href: '#/add' },
  { id: 'reading', label: 'Reading', href: '#/reading' },
  { id: 'more', label: 'More', href: '#/more' },
];

/** Screens reached from the More tab. */
export const MORE_ITEMS: { route: string; label: string; hint: string }[] = [
  { route: 'library', label: 'Library', hint: 'Every book, read first' },
  { route: 'lists', label: 'Lists', hint: 'Thematic lists and their progress' },
  { route: 'log', label: 'Log', hint: 'Every line of the file, newest first' },
  { route: 'stats', label: 'Stats', hint: 'Goal of the year, charts, year in review' },
  { route: 'import', label: 'Import', hint: 'Kindle for PC catalog, ebook files' },
  { route: 'settings', label: 'Settings', hint: 'Data, export, problems, undo' },
  { route: 'privacy', label: 'Privacy', hint: 'What is kept where' },
];

/** The tab shown as active for a screen; a book page belongs to no tab. */
export function tabOf(route: string): TabId | null {
  if (route === 'next' || route === 'pile' || route === 'add' || route === 'reading') return route;
  if (route === 'book') return null;
  return 'more';
}
