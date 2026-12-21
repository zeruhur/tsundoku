import type { KeyValueStorage } from './settings';

const key = 'tsundoku.lastVersion';

// Public releases use three numeric components. Compare them numerically and
// keep the high-water mark if an older cached page opens in another tab.
function release(value: string) {
  if (!/^\d+\.\d+\.\d+$/.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function recordVisit(storage: KeyValueStorage, current: string, returning: boolean): string | null {
  const next = release(current);
  if (!next) return null;
  try {
    const saved = storage.getItem(key);
    const previous = saved && release(saved);
    if (previous) {
      const changed = next.findIndex((part, i) => part !== previous[i]);
      if (changed < 0 || next[changed]! < previous[changed]!) return null;
    }
    storage.setItem(key, current);
    if (previous) return 'Updated from v' + saved + ' to v' + current;
    // Earlier releases kept a library snapshot but no version number.
    if (saved === null && returning) return 'Tsundoku updated to v' + current;
  } catch {
    // A preference failure must not prevent opening a library.
  }
  return null;
}
