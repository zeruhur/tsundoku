import { expect, it } from 'vitest';
import { recordVisit } from '../src/version';

function storage(value: string | null = null) {
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
    removeItem: () => { value = null; },
  };
}

it('opens quietly on first use and announces an upgrade only once', () => {
  const s = storage();
  expect(recordVisit(s, '1.0.0', false)).toBeNull();
  expect(recordVisit(s, '1.0.0', true)).toBeNull();
  expect(recordVisit(s, '1.0.1', true)).toBe('Updated from v1.0.0 to v1.0.1');
  expect(recordVisit(s, '1.0.1', true)).toBeNull();
});

it('migrates returning readers without inventing their previous release', () => {
  const s = storage();
  expect(recordVisit(s, '1.0.0', true)).toBe('Tsundoku updated to v1.0.0');
  expect(recordVisit(s, '1.0.0', true)).toBeNull();
});

it('handles skipped releases, numeric ordering, and older offline copies', () => {
  const s = storage('0.9.0');
  expect(recordVisit(s, '1.9.0', true)).toContain('v0.9.0');
  expect(recordVisit(s, '1.10.0', true)).toContain('v1.10.0');
  expect(recordVisit(s, '1.2.0', true)).toBeNull();
  expect(recordVisit(s, '1.10.0', true)).toBeNull();
});

it('ignores malformed and inaccessible storage', () => {
  const s = storage('junk');
  expect(recordVisit(s, '1.0.0', true)).toBeNull();
  expect(s.getItem()).toBe('1.0.0');
  s.setItem = () => { throw Error('quota'); };
  expect(recordVisit(s, '1.1.0', true)).toBeNull();
});
