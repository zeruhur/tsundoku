import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/db';
import { clearLocalFileHandle, loadLocalFileHandle, localSnapshot, saveLocalFileHandle } from '../src/data';
import { hasPermission, isAbort, readLocalFile, requestPermission, writeLocalFile } from '../src/localfile';

/** A FileSystemFileHandle that keeps its "file" in memory, for tests. No real browser API involved. */
function fakeHandle(name: string, text = ''): FileSystemFileHandle & { granted: 'read' | 'readwrite' | 'denied'; text: string } {
  const handle = {
    kind: 'file' as const,
    name,
    granted: 'readwrite' as 'read' | 'readwrite' | 'denied',
    text,
    async getFile() {
      return { text: async () => handle.text } as File;
    },
    async createWritable() {
      const self = handle;
      return {
        async write(data: string) {
          self.text = data;
        },
        async close() {},
      } as unknown as FileSystemWritableFileStream;
    },
    async queryPermission(d?: { mode?: 'read' | 'readwrite' }) {
      if (handle.granted === 'denied') return 'denied';
      if (d?.mode === 'readwrite' && handle.granted === 'read') return 'prompt';
      return 'granted';
    },
    async requestPermission(d?: { mode?: 'read' | 'readwrite' }) {
      if (handle.granted === 'denied') return 'denied';
      handle.granted = d?.mode ?? 'readwrite';
      return 'granted';
    },
    async isSameEntry() {
      return true;
    },
    // Required by the "WebWorker" lib's augmentation of FileSystemFileHandle; unused here.
    async createSyncAccessHandle() {
      throw new Error('not used in these tests');
    },
  };
  return handle;
}

describe('readLocalFile / writeLocalFile', () => {
  it('reads and writes the handle it is given', async () => {
    const handle = fakeHandle('tsundoku.txt', '+ 2026-01-01 [a] A | A\n');
    expect(await readLocalFile(handle)).toBe('+ 2026-01-01 [a] A | A\n');
    await writeLocalFile(handle, '+ 2026-01-01 [a] A | A\n> 2026-01-02 a\n');
    expect(handle.text).toBe('+ 2026-01-01 [a] A | A\n> 2026-01-02 a\n');
  });
});

describe('hasPermission / requestPermission', () => {
  it('checks without asking, and asks only when told to', async () => {
    const handle = fakeHandle('tsundoku.txt');
    handle.granted = 'read';
    expect(await hasPermission(handle, 'read')).toBe(true);
    expect(await hasPermission(handle, 'readwrite')).toBe(false);
    expect(await requestPermission(handle, 'readwrite')).toBe(true);
    expect(await hasPermission(handle, 'readwrite')).toBe(true);
  });

  it('reports denied permission as false, not an error', async () => {
    const handle = fakeHandle('tsundoku.txt');
    handle.granted = 'denied';
    expect(await hasPermission(handle)).toBe(false);
    expect(await requestPermission(handle)).toBe(false);
  });
});

describe('isAbort', () => {
  it('recognizes only the AbortError the pickers throw when the user cancels', () => {
    expect(isAbort(new DOMException('cancelled', 'AbortError'))).toBe(true);
    expect(isAbort(new DOMException('other', 'NotFoundError'))).toBe(false);
    expect(isAbort(new Error('boom'))).toBe(false);
  });
});

describe('localSnapshot', () => {
  it('builds a snapshot with no repository and no recipes or moods', () => {
    const snap = localSnapshot('+ 2026-01-01 [a] A | A\n', new Date('2026-03-01T10:00:00Z'));
    expect(snap).toEqual({ origin: 'local', fetchedAt: '2026-03-01T10:00:00.000Z', tsundoku: '+ 2026-01-01 [a] A | A\n', recipes: null, moods: null });
  });
});

describe('local file handle persistence', () => {
  it('remembers and forgets the picked handle across reloads', async () => {
    const store = memoryStore();
    expect(await loadLocalFileHandle(store)).toBeUndefined();
    const handle = fakeHandle('tsundoku.txt');
    await saveLocalFileHandle(store, handle);
    expect(await loadLocalFileHandle(store)).toBe(handle);
    await clearLocalFileHandle(store);
    expect(await loadLocalFileHandle(store)).toBeUndefined();
  });
});
