import { describe, expect, it } from 'vitest';
import { MORE_ITEMS, TABS, tabOf, LIBRARY_LINKS } from '../src/tabs';

describe('reader navigation', () => {
  it('uses the same five destinations on both layouts', () => {
    expect(TABS.map((t) => t.label)).toEqual(['Today', 'Pile', 'Add', 'Journeys', 'Library']);
    for (const t of TABS) expect(tabOf(t.href.slice(2))).toBe(t.id);
  });
  it('retains the old shortcuts and groups subpages', () => {
    expect(MORE_ITEMS.map((m) => m.route)).toEqual(['library', 'lists', 'log', 'stats', 'import', 'settings', 'privacy']);
    for (const r of ['next', 'reading']) expect(tabOf(r)).toBe('today');
    for (const r of ['lists', 'list', 'plan', 'recipes']) expect(tabOf(r)).toBe('journeys');
    for (const [id] of LIBRARY_LINKS) expect(tabOf(id)).toBe('library');
    expect(tabOf('import')).toBe('add');
  });
  it('keeps global controls and book details independent of a shelf', () => {
    for (const r of ['settings', 'more', 'book', 'privacy']) expect(tabOf(r)).toBeNull();
  });
});
