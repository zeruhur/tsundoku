import type { Snapshot } from './data';
import type { KvStore, Change } from './db';
import type { RepoConfig } from './github';
import type { PendingWrite } from './outbox';
import { buildModel } from './model';
import { parseRecipes, parseMoods, type LibraryFiles } from '@zeruhur/tsundoku-core';

export function destination(source: Snapshot | RepoConfig): string | undefined {
  if ('origin' in source && source.origin !== 'github') return;
  const repo = 'owner' in source ? source.owner + '/' + source.repo : source.repo;
  return repo ? JSON.stringify([repo, source.branch ?? '', source.folder ?? '']) : undefined;
}
export function canSwitch(items: PendingWrite[], target?: string) {
  return items.every((i) => !!target && i.destination === target);
}
export function previewLibrary(text: string | LibraryFiles, asOf: string) {
  const files = typeof text === 'string' ? { tsundoku: text, recipes: null, moods: null } : text;
  const model = buildModel({ origin: 'device', ...files, fetchedAt: '' }, asOf);
  const errors = model.problems.filter((p) => p.diagnostic.level === 'error');
  return {
    books: model.state.books.length,
    lists: model.state.lists.length,
    events: model.events.length,
    errors,
    warnings: model.problems.length - errors.length,
  };
}
export type Companion = 'recipes' | 'moods';
export function validateCompanion(key: Companion, text: string) {
  const parsed = key === 'recipes' ? parseRecipes(text) : parseMoods(text);
  const error = parsed.diagnostics.find((d) => d.level === 'error');
  if (error) throw Error(key + '.txt, line ' + error.line + ': ' + error.message);
}
export function makeDevice(text: string, dirty = false): Snapshot {
  return {
    origin: 'device',
    libraryId: crypto.randomUUID(),
    tsundoku: text,
    recipes: null,
    moods: null,
    dirty,
    fetchedAt: new Date().toISOString(),
  };
}
// The active marker carries no private text. Demo and remote snapshots cannot overwrite this record.
export async function persistDevice(store: KvStore, snapshot: Snapshot, extra: Change[] = []): Promise<Snapshot> {
  if (!store.persistent) throw Error('Browser storage is unavailable. Enable site storage before saving.');
  const next = { ...snapshot, revision: crypto.randomUUID(), fetchedAt: new Date().toISOString() };
  await store.commit(
    [
      ['files', 'device', next],
      ['files', 'deviceRevision', next.revision],
      ['files', 'snapshot', { origin: 'device' }],
      ['files', 'localFileHandle'],
      ...extra,
    ],
    ['deviceRevision', snapshot.revision],
  );
  return next;
}
