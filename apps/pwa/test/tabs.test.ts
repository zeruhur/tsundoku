import { describe, expect, it } from 'vitest';
import { MORE_ITEMS, TABS, tabOf } from '../src/tabs';

describe('mobile tabs', () => {
  it('has five tabs, Add in the middle', () => {
    expect(TABS.map((t) => t.id)).toEqual(['next', 'pile', 'add', 'reading', 'more']);
  });

  it('maps each screen to its tab; a book page to none', () => {
    for (const r of ['next', 'pile', 'add', 'reading']) expect(tabOf(r)).toBe(r);
    for (const r of ['library', 'lists', 'list', 'log', 'stats', 'import', 'settings', 'privacy', 'more']) expect(tabOf(r)).toBe('more');
    expect(tabOf('book')).toBeNull();
  });

  it('More lists every screen that is not a tab', () => {
    expect(MORE_ITEMS.map((m) => m.route)).toEqual(['library', 'lists', 'log', 'stats', 'import', 'settings', 'privacy']);
    for (const m of MORE_ITEMS) expect(tabOf(m.route)).toBe('more');
  });
});
