import { describe, it, expect } from 'vitest';
import { load } from '@zeruhur/tsundoku-core';
import { loadTheme, loadLayout, saveLayout, clearAppearance, discoveryEnabled, saveDiscovery } from '../src/appearance';
import { detailLines } from '../src/book-details';
import { readingBooks } from '../src/queries';

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}
describe('display preferences', () => {
  it('starts on system theme with two independent grids', () => {
    const s = storage();
    expect(loadTheme(s)).toBe('auto');
    expect(loadLayout(s, 'pile')).toBe('grid');
    saveLayout(s, 'pile', 'list');
    expect(loadLayout(s, 'pile')).toBe('list');
    expect(loadLayout(s, 'library')).toBe('grid');
    saveLayout(s, 'library', 'list');
    saveLayout(s, 'pile', 'grid');
    expect(loadLayout(s, 'library')).toBe('list');
  });
  it('ignores invalid values and clears appearance without touching other storage', () => {
    const s = storage();
    s.setItem('tsundoku.theme', 'unknown');
    s.setItem('other', 'keep');
    expect(loadTheme(s)).toBe('auto');
    s.setItem('tsundoku.theme', 'dark');
    expect(loadTheme(s)).toBe('dark');
    saveLayout(s, 'library', 'list');
    clearAppearance(s);
    expect(loadLayout(s, 'library')).toBe('grid');
    expect(loadTheme(s)).toBe('auto');
    expect(s.getItem('other')).toBe('keep');
  });
});
describe('detailed books and Today', () => {
  const state = load(
    [
      '+ 2026-01-03 [one] A | First | 124p it year:1996 owned #nature ~light',
      '= 2026-01-10 one *4.5',
      '+ [two] B | Second',
      '+ [new] C | Third | wip',
      '> 2026-01-10 new',
      '= 2026-02-01 new caught-up',
      '+ [old] D | Fourth',
      '> 2026-01-15 old',
      '- 2026-02-01 old pause:1m',
      '+ [now] E | Fifth',
      '> 2026-02-02 now',
      '+ [latest] F | Sixth',
      '> 2026-02-05 latest',
    ].join('\n'),
    '2026-02-10',
  );
  it('shows dates and ratings in the catalogue and acquisition information in the pile', () => {
    const first = state.books[0]!;
    expect(detailLines(first, 'library')).toEqual({
      meta: '1996 · 124 pages · IT',
      when: 'Read · Finished 10 Jan 2026 · ★ 4.5',
      traits: '#nature   ~light',
    });
    expect(detailLines(first, 'pile').when).toBe('owned · Added 3 Jan 2026');
  });
  it('omits unavailable metadata', () => {
    expect(detailLines(state.books[1]!, 'library')).toEqual({ meta: '', traits: '', when: 'In the pile' });
  });
  it('puts the most recently started book first, then other readings, paused readings and serials', () => {
    expect(readingBooks(state).map((x) => x.book.id)).toEqual(['latest', 'now', 'old', 'new']);
  });
});

it('remembers Rediscover and each group independently until Forget', () => {
  const s = storage();
  expect(discoveryEnabled(s, 'enabled')).toBe(true);
  saveDiscovery(s, 'forgotten', false);
  saveDiscovery(s, 'enabled', false);
  expect(discoveryEnabled(s, 'enabled')).toBe(false);
  saveDiscovery(s, 'enabled', true);
  expect(discoveryEnabled(s, 'forgotten')).toBe(false);
  expect(discoveryEnabled(s, 'unfinished')).toBe(true);
  clearAppearance(s);
  expect(discoveryEnabled(s, 'forgotten')).toBe(true);
});
