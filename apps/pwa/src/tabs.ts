export const TABS = [
  { id: 'today', label: 'Today', href: '#/today' },
  { id: 'pile', label: 'Pile', href: '#/pile' },
  { id: 'add', label: 'Add', href: '#/add' },
  { id: 'journeys', label: 'Journeys', href: '#/journeys' },
  { id: 'library', label: 'Library', href: '#/library' },
] as const;
export type TabId = (typeof TABS)[number]['id'];

export const LIBRARY_LINKS = [
  ['library', 'Catalogue'],
  ['log', 'Reading log'],
  ['stats', 'Stats'],
] as const;

export const MORE_ITEMS: { route: string; label: string; hint: string }[] = [
  { route: 'library', label: 'Library', hint: 'Every book, read first' },
  { route: 'lists', label: 'Lists', hint: 'Thematic lists and their progress' },
  { route: 'log', label: 'Log', hint: 'Every line of the file, newest first' },
  { route: 'stats', label: 'Stats', hint: 'Goal of the year, charts, year in review' },
  { route: 'import', label: 'Import', hint: 'Kindle for PC catalog, ebook files' },
  { route: 'settings', label: 'Settings', hint: 'Data, export, problems, undo' },
  { route: 'privacy', label: 'Privacy', hint: 'What is kept where' },
];

export function tabOf(route: string): TabId | null {
  switch (route) {
    case 'next':
    case 'reading':
      return 'today';
    case 'recipes':
    case 'plan':
    case 'lists':
    case 'list':
      return 'journeys';
    case 'log':
    case 'stats':
      return 'library';
    case 'import':
      return 'add';
    default:
      return TABS.find((t) => t.id === route)?.id ?? null;
  }
}
