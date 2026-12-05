/**
 * Reads and writes `tsundoku.txt` as a file on this device, with the File
 * System Access API: no GitHub, no account, no network. The browser asks for
 * permission again after a restart; `queryPermission` checks quietly, and
 * `requestPermission` (needs a user gesture) asks again.
 */

const TYPES: FilePickerAcceptType[] = [{ description: 'Tsundoku data file', accept: { 'text/plain': ['.txt'] } }];

export function localFileSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
}

/** Lets the user pick an existing file on this device. Throws with `name: 'AbortError'` if they cancel. */
export async function pickExistingFile(): Promise<FileSystemFileHandle> {
  const [handle] = await window.showOpenFilePicker!({ types: TYPES, excludeAcceptAllOption: false, multiple: false });
  return handle!;
}

/** Lets the user create a new, empty file on this device. Throws with `name: 'AbortError'` if they cancel. */
export async function pickNewFile(): Promise<FileSystemFileHandle> {
  const handle = await window.showSaveFilePicker!({ suggestedName: 'tsundoku.txt', types: TYPES, excludeAcceptAllOption: false });
  await writeLocalFile(handle, '');
  return handle;
}

export async function readLocalFile(handle: FileSystemFileHandle): Promise<string> {
  return (await handle.getFile()).text();
}

export async function writeLocalFile(handle: FileSystemFileHandle, text: string): Promise<void> {
  const w = await handle.createWritable();
  await w.write(text);
  await w.close();
}

/** True if the handle can be used right away, without asking the user again. */
export async function hasPermission(handle: FileSystemFileHandle, mode: FileSystemPermissionDescriptor['mode'] = 'readwrite'): Promise<boolean> {
  return (await handle.queryPermission({ mode })) === 'granted';
}

/** Asks the browser for permission again. Needs a user gesture: call only from a click handler. */
export async function requestPermission(handle: FileSystemFileHandle, mode: FileSystemPermissionDescriptor['mode'] = 'readwrite'): Promise<boolean> {
  return (await handle.requestPermission({ mode })) === 'granted';
}

/** True for the "the user closed the picker" case, never an error to show. */
export function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}
