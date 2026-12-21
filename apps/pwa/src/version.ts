import type { KeyValueStorage } from './settings';

const key = 'tsundoku.lastVersion';
/** The upgrade notice not dismissed yet: it survives the reload that follows a service worker update. */
const pendingKey = 'tsundoku.releaseNotice';

// Public releases use three numeric components. Compare them numerically and
// keep the high-water mark if an older cached page opens in another tab.
function release(value: string) {
  if (!/^\d+\.\d+\.\d+$/.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

/**
 * Records the running version and returns the upgrade notice to show, if any.
 * A notice stays until `dismissNotice` is called, so an automatic reload right
 * after the upgrade does not lose it.
 */
export function recordVisit(storage: KeyValueStorage, current: string, returning: boolean): string | null {
  const next = release(current);
  if (!next) return null;
  try {
    const saved = storage.getItem(key);
    const previous = saved && release(saved);
    if (previous) {
      const changed = next.findIndex((part, i) => part !== previous[i]);
      if (changed < 0) return storage.getItem(pendingKey) || null;
      if (next[changed]! < previous[changed]!) return null;
    }
    let notice: string | null = null;
    if (previous) notice = 'Updated from v' + saved + ' to v' + current;
    // Earlier releases kept a library snapshot but no version number.
    else if (saved === null && returning) notice = 'Tsundoku updated to v' + current;
    if (notice) storage.setItem(pendingKey, notice);
    else storage.removeItem(pendingKey);
    storage.setItem(key, current);
    return notice;
  } catch {
    // A preference failure must not prevent opening a library.
  }
  return null;
}

/** The reader closed the upgrade notice. */
export function dismissNotice(storage: KeyValueStorage): void {
  try {
    storage.removeItem(pendingKey);
  } catch {
    // Nothing to do: the notice comes back on the next visit at worst.
  }
}

/** Forget: remove the remembered version and any pending notice. */
export function forgetVersion(storage: KeyValueStorage): void {
  storage.removeItem(key);
  storage.removeItem(pendingKey);
}
