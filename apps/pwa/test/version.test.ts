import { expect, it } from 'vitest';
import { dismissNotice, forgetVersion, recordVisit } from '../src/version';

function storage(last: string | null = null) {
  const m = new Map<string, string>();
  if (last !== null) m.set('tsundoku.lastVersion', last);
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

it('opens quietly on first use and announces an upgrade until dismissed', () => {
  const s = storage();
  expect(recordVisit(s, '1.0.0', false)).toBeNull();
  expect(recordVisit(s, '1.0.0', true)).toBeNull();
  expect(recordVisit(s, '1.0.1', true)).toBe('Updated from v1.0.0 to v1.0.1');
  dismissNotice(s);
  expect(recordVisit(s, '1.0.1', true)).toBeNull();
});

it('keeps the notice across the reload that follows a service worker update', () => {
  const s = storage('1.0.0');
  expect(recordVisit(s, '1.0.1', true)).toBe('Updated from v1.0.0 to v1.0.1');
  // The new worker takes control and the page reloads before the reader dismisses the notice.
  expect(recordVisit(s, '1.0.1', true)).toBe('Updated from v1.0.0 to v1.0.1');
  dismissNotice(s);
  expect(recordVisit(s, '1.0.1', true)).toBeNull();
});

it('migrates returning readers without inventing their previous release', () => {
  const s = storage();
  expect(recordVisit(s, '1.0.0', true)).toBe('Tsundoku updated to v1.0.0');
  dismissNotice(s);
  expect(recordVisit(s, '1.0.0', true)).toBeNull();
});

it('handles skipped releases, numeric ordering, and older offline copies', () => {
  const s = storage('0.9.0');
  expect(recordVisit(s, '1.9.0', true)).toContain('v0.9.0');
  expect(recordVisit(s, '1.10.0', true)).toContain('v1.10.0');
  expect(recordVisit(s, '1.2.0', true)).toBeNull();
  dismissNotice(s);
  expect(recordVisit(s, '1.10.0', true)).toBeNull();
});

it('ignores malformed and inaccessible storage', () => {
  const s = storage('junk');
  expect(recordVisit(s, '1.0.0', true)).toBeNull();
  expect(s.getItem('tsundoku.lastVersion')).toBe('1.0.0');
  s.setItem = () => { throw Error('quota'); };
  expect(recordVisit(s, '1.1.0', true)).toBeNull();
});

it('forgets the version and any pending notice', () => {
  const s = storage('1.0.0');
  expect(recordVisit(s, '1.0.1', true)).not.toBeNull();
  forgetVersion(s);
  expect(s.m.size).toBe(0);
  expect(recordVisit(s, '1.0.1', false)).toBeNull();
});
