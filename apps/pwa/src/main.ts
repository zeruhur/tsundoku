import demoMoods from '../../../examples/moods.txt?raw';
import demoRecipes from '../../../examples/recipes.txt?raw';
import demoTsundoku from '../../../examples/tsundoku.txt?raw';
import type { AppContext } from './context';
import { browserCoverDeps, CoverLoader } from './covers';
import { checkAppend } from '@zeruhur/tsundoku-core';
import { defaultProviders, throttle, withCache, type CachedResponse } from '@zeruhur/tsundoku-metadata';
import { cachedSnapshot, demoSnapshot, loadFromGitHub, loadLocalFileHandle, localSnapshot, saveSnapshot, type Snapshot } from './data';
import { destination, canSwitch, makeDevice, persistDevice, validateCompanion } from './device';
import { devicePanel, backupButton } from './views/device';
import { saveRepoConfig, saveToken, saveGoogleBooksKey } from './settings';
import { HISTORY_LIMIT } from './history';
import { openStore } from './db';
import { h } from './dom';
import { GitHubError } from './github';
import {
  hasPermission,
  isAbort,
  localFileSupported,
  pickExistingFile,
  pickNewFile,
  readLocalFile,
  requestPermission,
  writeLocalFile,
} from './localfile';
import { buildModel, todayLocal } from './model';
import { Outbox } from './outbox';
import { loadGoogleBooksKey, loadRepoConfig, loadToken, type KeyValueStorage } from './settings';
import { libraryTabs, moreView, tabBar } from './views/more';
import { addView } from './views/add';
import { importView } from './views/import';
import { libraryView } from './views/library';
import { appendToRepo, undoOnRepo, undoText, UndoRefusedError } from './writer';
import { WriteHistory } from './history';
import { bookView } from './views/book';
import { listsView, listView } from './views/lists';
import { logView } from './views/log';
import { Selection, forgetPreferences } from './selection';
import { todayView } from './views/today';
import { dismissNotice, forgetVersion, recordVisit } from './version';
import { applyTheme, clearAppearance, icon, themeToggle } from './appearance';
import { pileView } from './views/pile';
import { privacyView } from './views/privacy';
import { readingView } from './views/reading';
import { settingsView } from './views/settings';
import { statsView } from './views/stats';
import './styles.css';
import './reader.css';
import './journeys.css';
import { RecipeEditor, applyRecipeEdit, saveRepoRecipe } from './recipe-editor';
import { recipesView } from './views/recipes';
import { Planner } from './planner';
import { planView } from './views/plan';

function memoryStorage(): KeyValueStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const volatile = memoryStorage();

function browserStorage(): KeyValueStorage {
  try {
    localStorage.setItem('tsundoku.probe', '1');
    localStorage.removeItem('tsundoku.probe');
    return localStorage;
  } catch {
    return volatile;
  }
}

function route(): { name: string; arg?: string } {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const name = parts[0] || 'today';
  const arg = parts[1] !== undefined ? decodeURIComponent(parts[1]) : undefined;
  return arg === undefined ? { name } : { name, arg };
}

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;
  const storage = browserStorage();
  applyTheme(storage);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(storage));
  const store = await openStore();
  const cached = await cachedSnapshot(store);
  let upgrade: string | null = null;
  let updateReady = false;
  const outbox = await Outbox.open(store, (cached && destination(cached)) ?? null);
  const history = await WriteHistory.open(store);
  /** Time of the last write: the header offers Undo for 10 seconds (SPEC 13.6). */
  let lastWriteAt = 0;
  const UNDO_WINDOW_MS = 10_000;
  let notice: { text: string; kind: 'info' | 'error' } | null = null;
  const lookupCache = new Map<string, CachedResponse>();
  let localHandle = await loadLocalFileHandle(store);

  const plans = new Map<string, Planner>();
  const editors = new Map<string, RecipeEditor>();
  let savingRecipes = false;
  let selection: Selection | undefined;
  let localId = await store.get<string>('files', 'selectionSource');
  const setSnapshot = (snap: Snapshot) => {
    const source =
      snap.origin === 'github'
        ? (destination(snap) ?? 'github')
        : snap.origin === 'device'
          ? 'device:' + snap.libraryId
          : snap.origin === 'demo'
            ? 'demo'
            : 'local:' + localId;
    if (selection?.source !== source) {
      selection = new Selection(source, storage);
      app.planner = plans.get(source) ?? new Planner();
      plans.set(source, app.planner);
      app.recipeEditor = editors.get(source) ?? new RecipeEditor();
      editors.set(source, app.recipeEditor);
    }
    app.model = buildModel(
      snap,
      todayLocal(),
      snap.origin === 'github' && canSwitch(outbox.items, destination(snap)) ? outbox.lines() : [],
    );
  };
  const rebuild = () => {
    if (app.model) setSnapshot(app.model.snapshot);
  };
  const browserFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) =>
    fetch(url, { ...init, cache: 'no-store' });

  /** Sends one queued write and keeps the file as saved. */
  const send = async (item: { destination?: string; key: string; lines: string[]; label: string }) => {
    const cfg = loadRepoConfig(storage);
    if (
      !cfg ||
      !item.destination ||
      destination(cfg) !== item.destination ||
      !app.model ||
      destination(app.model.snapshot) !== item.destination
    )
      throw new GitHubError('Reconnect the original repository, branch and folder in Settings.', 400);
    const saved = await appendToRepo(cfg, loadToken(storage), item.lines, {
      fetch: browserFetch,
      asOf: todayLocal(),
      ...(app.model?.moods ? { moods: app.model.moods.config } : {}),
      message: `${item.label} (Tsundoku app)`,
    });
    const base = app.model?.snapshot;
    const snap: Snapshot = {
      origin: 'github',
      repo: `${cfg.owner}/${cfg.repo}`,
      branch: cfg.branch,
      folder: cfg.folder,
      fetchedAt: new Date().toISOString(),
      tsundoku: saved.text,
      recipes: base?.recipes ?? null,
      moods: base?.moods ?? null,
      sha: saved.sha,
    };
    await saveSnapshot(store, snap);
    if (app.model) app.model = { ...app.model, snapshot: snap };
    await history.markSaved(item.key);
  };

  function guard(target?: string) {
    if (app.loading || outbox.sending) throw Error('Wait for the current operation to finish.');
    if (!canSwitch(outbox.items, target)) throw Error('Resolve pending GitHub changes in Maintenance before switching libraries.');
  }
  function detach() {
    localHandle = undefined;
    app.localFileName = undefined;
    app.localFileStatus = 'none';
    lastWriteAt = 0;
    notice = null;
  }
  function report(e: unknown) {
    notice = { text: e instanceof Error ? e.message : 'Storage unavailable.', kind: 'error' };
    render();
  }
  async function commitDevice(snap: Snapshot, records = history.items) {
    const next = await persistDevice(store, snap, [['queue', 'history', records]]);
    app.device = next;
    history.items = records;
    setSnapshot(next);
  }
  const app: AppContext = {
    device: await store.get<Snapshot>('files', 'device'),
    async useDevice(files, expected) {
      guard();
      const old = app.device;
      if (files !== undefined && old?.revision !== expected) throw Error('Library changed. Preview the import again.');
      const snap = files === undefined && old ? old : { ...makeDevice(files?.tsundoku ?? ''), ...files, revision: old?.revision };
      if (files !== undefined && buildModel(snap, todayLocal()).problems.some((p) => p.diagnostic.level === 'error'))
        throw Error('Fix file errors before importing.');
      app.loading = true;
      try {
        await commitDevice(snap, app.model?.snapshot.origin === 'device' && files === undefined ? history.items : []);
        if (old && files !== undefined) { plans.delete('device:' + old.libraryId); editors.delete('device:' + old.libraryId); }
        detach();
        location.hash = '#/today';
      } finally {
        app.loading = false;
      }
      render();
    },
    async markBackup(snap) {
      if (snap !== app.device || !snap.dirty || app.loading) return;
      if (app.model?.snapshot.origin === 'device') {
        await commitDevice({ ...snap, dirty: false });
        render();
      }
    },
    async companion(key, text, source) {
      if (source !== app.model?.snapshot || app.loading) throw Error('Library changed. Select the file again.');
      if (text !== null) validateCompanion(key, text);
      const next = { ...source, [key]: text };
      if (source.origin === 'device') await commitDevice({ ...next, dirty: true });
      else if (source.origin === 'local') {
        await saveSnapshot(store, next);
        setSnapshot(next);
      }
      render();
    },
    async connectRepo(cfg, token) {
      try {
        guard(destination(cfg));
        if (!navigator.onLine) throw Error('Go online to connect a repository.');
      } catch (e) {
        report(e);
        return;
      }
      app.loading = true;
      try {
        const snap = await loadFromGitHub(cfg, token, browserFetch, null);
        const same = app.model && destination(app.model.snapshot) === destination(cfg);
        const records = same ? history.items : [];
        await store.commit([
          ['files', 'snapshot', snap],
          ['files', 'localFileHandle'],
          ['queue', 'history', records],
        ]);
        history.items = records;
        saveRepoConfig(storage, cfg);
        saveToken(storage, token);
        detach();
        setSnapshot(snap);
        location.hash = '#/today';
      } catch (e) {
        report(e);
        return;
      } finally {
        app.loading = false;
        render();
      }
      void app.flush(true);
    },
    model: null,
    planner: new Planner(),
    recipeEditor: new RecipeEditor(),
    selectRecipe(name) {
      if (!selection) return;
      selection.recipe = name;
      selection.reset();
      selection.remember();
      location.hash = '#/today';
    },
    async saveRecipe(edit, editor) {
      const snap = app.model?.snapshot;
      if (!snap || app.recipeEditor !== editor || app.loading || outbox.sending)
        throw Error('Wait for the current operation or reopen the active library.');
      app.loading = savingRecipes = true;
      render();
      try {
        let recipes: string;
        if (snap.origin === 'github') {
          const cfg = loadRepoConfig(storage);
          if (!cfg || destination(cfg) !== destination(snap)) throw Error('Reconnect the original repository in Settings.');
          if (!navigator.onLine) throw Error('Go online to save recipes to GitHub. Your draft is still here.');
          recipes = await saveRepoRecipe(cfg, loadToken(storage), edit, browserFetch);
        } else recipes = applyRecipeEdit(snap.recipes ?? '', edit);
        const next = { ...snap, recipes };
        if (snap.origin === 'device') await commitDevice({ ...next, dirty: true });
        else {
          try { await saveSnapshot(store, next); }
          catch (e) {
            if (snap.origin !== 'github') throw e;
            notice = { text: 'Recipe saved on GitHub, but the browser cache could not be updated. Reload when online.', kind: 'error' };
          }
          setSnapshot(next);
        }
      } finally {
        app.loading = savingRecipes = false;
        render();
        void app.flush();
      }
    },
    covers: new CoverLoader(browserCoverDeps(store, storage)),
    storage,
    store,
    outbox,
    history,
    loading: false,
    localFileSupported: localFileSupported(),
    localFileStatus: 'none',
    async reload() {
      if (app.loading || outbox.sending || app.model?.snapshot.origin === 'device' || app.model?.snapshot.origin === 'demo') return;
      if (localHandle) {
        app.loading = true;
        notice = null;
        render();
        try {
          if (!(await hasPermission(localHandle, 'read'))) {
            app.localFileStatus = 'needs-permission';
            notice = { text: 'This browser needs permission again for the local file. Open Settings and press Reconnect.', kind: 'info' };
            return;
          }
          const old = app.model?.snapshot;
          const snap = { ...localSnapshot(await readLocalFile(localHandle)), recipes: old?.recipes ?? null, moods: old?.moods ?? null };
          await saveSnapshot(store, snap);
          setSnapshot(snap);
        } catch {
          notice = { text: `Could not read the local file.${app.model ? ' Showing the last saved copy.' : ''}`, kind: 'error' };
        } finally {
          app.loading = false;
          render();
        }
        return;
      }
      const cfg = loadRepoConfig(storage);
      if (!cfg) {
        location.hash = '#/settings';
        return;
      }
      if ((app.model && destination(app.model.snapshot) !== destination(cfg)) || !canSwitch(outbox.items, destination(cfg))) {
        report(Error('Repository changed. Reconnect in Settings.'));
        return;
      }
      if (!navigator.onLine) {
        notice = { text: 'Offline: showing the last saved copy.', kind: 'info' };
        render();
        return;
      }
      app.loading = true;
      notice = null;
      render();
      try {
        setSnapshot(await loadFromGitHub(cfg, loadToken(storage), browserFetch, store));
        if (outbox.items.length > 0) void app.flush();
      } catch (e) {
        const why = e instanceof GitHubError ? e.message : 'GitHub could not be reached.';
        notice = { text: `${why}${app.model ? ' Showing the last saved copy.' : ''}`, kind: 'error' };
      } finally {
        app.loading = false;
        render();
      }
    },
    async loadDemo() {
      try {
        guard();
        const snap = demoSnapshot({ tsundoku: demoTsundoku, recipes: demoRecipes, moods: demoMoods });
        await store.commit([
          ['files', 'snapshot', snap],
          ['files', 'localFileHandle'],
          ['queue', 'history', []],
        ]);
        history.items = [];
        detach();
        setSnapshot(snap);
        location.hash = '#/today';
        render();
      } catch (e) {
        report(e);
      }
    },
    async forgetData() {
      if (app.loading || outbox.sending) return report(Error('Wait for the current operation to finish.'));
      await store.commit([
        ['files', 'selectionSource'],
        ['files', 'device'],
        ['files', 'deviceRevision'],
        ['files', 'snapshot'],
        ['files', 'localFileHandle'],
        ['queue', 'pending', []],
        ['queue', 'history', []],
      ]);
      app.device = undefined;
      storage.removeItem('tsundoku.repo');
      saveToken(storage, '');
      saveGoogleBooksKey(storage, '');
      selection = undefined;
      plans.clear();
      editors.clear();
      app.recipeEditor = new RecipeEditor();
      app.planner = new Planner();
      forgetPreferences(storage);
      clearAppearance(storage);
      forgetVersion(storage);
      upgrade = null;
      applyTheme(storage);

      outbox.items = [];
      localHandle = undefined;
      app.localFileStatus = 'none';
      app.localFileName = undefined;
      history.items = [];
      app.model = null;
      notice = { text: 'The token, the local file and the saved files are gone from this browser.', kind: 'info' };
      location.hash = '#/settings';
      render();
    },
    async connectLocalFile(mode) {
      try {
        guard();
        const handle = mode === 'new' ? await pickNewFile() : await pickExistingFile();
        guard();
        const same = localHandle && localId && (await handle.isSameEntry(localHandle));
        const id = same ? localId : crypto.randomUUID();
        const snap = localSnapshot(await readLocalFile(handle));
        if (same) {
          snap.recipes = app.model?.snapshot.recipes ?? null;
          snap.moods = app.model?.snapshot.moods ?? null;
        }
        const records = same ? history.items : [];
        await store.commit([
          ['files', 'snapshot', snap],
          ['files', 'selectionSource', id],
          ['files', 'localFileHandle', handle],
          ['queue', 'history', records],
        ]);
        history.items = records;
        lastWriteAt = 0;
        localId = id;
        localHandle = handle;
        app.localFileStatus = 'connected';
        app.localFileName = handle.name;
        notice = null;
        setSnapshot(snap);
        render();
        return { ok: true };
      } catch (e) {
        if (isAbort(e)) return { ok: true };
        return { ok: false, error: `Could not open the file: ${(e as Error).message}` };
      }
    },
    async reconnectLocalFile() {
      if (!localHandle) return { ok: false, error: 'no file was picked before' };
      try {
        if (!(await requestPermission(localHandle, 'readwrite'))) return { ok: false, error: 'permission was not given' };
        app.localFileStatus = 'connected';
        await app.reload();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: `Could not reconnect: ${(e as Error).message}` };
      }
    },
    async disconnectLocalFile() {
      if (app.loading) return;
      await store.commit([
        ['files', 'localFileHandle'],
        ['files', 'snapshot'],
        ['queue', 'history', []],
      ]);
      history.items = [];
      lastWriteAt = 0;
      localHandle = undefined;
      app.localFileStatus = 'none';
      app.localFileName = undefined;
      if (app.model?.snapshot.origin === 'local') {
        selection = undefined;
        app.model = null;
        location.hash = '#/settings';
      }
      render();
    },
    refresh: () => render(),
    async write(lines, label) {
      const model = app.model;
      if (!model) return { ok: false, error: 'no data loaded', codes: [] };
      if (app.loading) return { ok: false, error: 'Wait for loading to finish.', codes: [] };
      const check = checkAppend(model.text, lines, todayLocal(), model.moods?.config);
      if (check.problems.length > 0)
        return { ok: false, error: check.problems.map((d) => d.message).join('; '), codes: check.problems.map((d) => d.code) };
      if (model.snapshot.origin === 'device') {
        try {
          const record = { key: crypto.randomUUID(), lines, label, createdAt: new Date().toISOString(), saved: true };
          await commitDevice({ ...model.snapshot, tsundoku: check.text, dirty: true }, [...history.items, record].slice(-HISTORY_LIMIT));
          noteWrite();
          render();
          return { ok: true, warnings: check.warnings };
        } catch (e) {
          return { ok: false, error: 'Not saved. ' + (e as Error).message, codes: [] };
        }
      }
      if (model.snapshot.origin === 'demo') {
        // The example data has no repository: the change stays in this browser.
        const snap: Snapshot = { ...model.snapshot, tsundoku: check.text };
        const records = [
          ...history.items,
          { key: crypto.randomUUID(), lines, label, createdAt: new Date().toISOString(), saved: true },
        ].slice(-HISTORY_LIMIT);
        try {
          await store.commit([
            ['files', 'snapshot', snap],
            ['queue', 'history', records],
          ]);
          history.items = records;
        } catch (e) {
          return { ok: false, error: 'Could not save example. ' + (e as Error).message, codes: [] };
        }
        noteWrite();
        setSnapshot(snap);
        render();
        return { ok: true, warnings: check.warnings };
      }
      if (model.snapshot.origin === 'local') {
        if (!localHandle) return { ok: false, error: 'the local file is not connected', codes: [] };
        const handle = localHandle;
        try {
          if (!(await hasPermission(handle, 'readwrite')) && !(await requestPermission(handle, 'readwrite'))) {
            app.localFileStatus = 'needs-permission';
            renderHeader();
            return { ok: false, error: 'Permission denied. Reconnect in Settings.', codes: [] };
          }
          if ((await readLocalFile(handle)) !== model.snapshot.tsundoku || app.model !== model)
            throw Error('File changed. Reload before editing.');
          await writeLocalFile(handle, check.text);
        } catch (e) {
          return { ok: false, error: `could not write the file: ${(e as Error).message}`, codes: [] };
        }
        const snap: Snapshot = { ...model.snapshot, tsundoku: check.text, fetchedAt: new Date().toISOString() };
        const records = [
          ...history.items,
          { key: crypto.randomUUID(), lines, label, createdAt: new Date().toISOString(), saved: true },
        ].slice(-HISTORY_LIMIT);
        try {
          await store.commit([
            ['files', 'snapshot', snap],
            ['queue', 'history', records],
          ]);
          history.items = records;
        } catch {
          notice = { kind: 'error', text: 'File written, but browser cache unavailable. Reopen the file to verify.' };
          setSnapshot(snap);
          render();
          return { ok: false, error: notice.text, codes: [] };
        }
        noteWrite();
        setSnapshot(snap);
        render();
        return { ok: true, warnings: check.warnings };
      }
      const cfg = loadRepoConfig(storage);
      const target = destination(model.snapshot);
      if (!cfg || !target || destination(cfg) !== target || !canSwitch(outbox.items, target))
        return { ok: false, error: 'Reconnect the original repository before editing.', codes: [] };
      if (!store.persistent) return { ok: false, error: 'Browser storage is required for pending GitHub changes.', codes: [] };
      let item;
      try {
        item = await outbox.add(lines, label, new Date(), target);
      } catch (e) {
        return { ok: false, error: 'Could not queue change. ' + (e as Error).message, codes: [] };
      }
      try {
        await history.record(item);
      } catch {
        notice = { kind: 'error', text: 'Change queued. Undo history could not be saved.' };
      }
      noteWrite();
      rebuild();
      render();
      void app.flush();
      return { ok: true, warnings: check.warnings };
    },
    async undo() {
      if (app.loading) return { ok: false, error: 'Wait for loading to finish.', codes: [] };
      const last = history.last();
      const model = app.model;
      if (!last || !model) return { ok: false, error: 'nothing to undo', codes: [] };
      lastWriteAt = 0;
      try {
        if (outbox.items.some((i) => i.key === last.key)) {
          if (outbox.sending && outbox.items[0]?.key === last.key)
            return { ok: false, error: 'being saved right now: try again in a moment', codes: [] };
          await outbox.discard(last.key);
        } else if (model.snapshot.origin === 'device') {
          const text = undoText(model.text, last.lines, todayLocal(), model.moods?.config);
          await commitDevice({ ...model.snapshot, tsundoku: text, dirty: true }, history.items.slice(0, -1));
        } else if (model.snapshot.origin === 'demo') {
          const snap: Snapshot = {
            ...model.snapshot,
            tsundoku: undoText(model.snapshot.tsundoku, last.lines, todayLocal(), model.moods?.config),
          };
          await saveSnapshot(store, snap);
          model.snapshot = snap;
        } else if (model.snapshot.origin === 'local') {
          // The file on this device, read again: it may have changed since it was loaded.
          if (!localHandle) return { ok: false, error: 'the local file is not connected', codes: [] };
          if (!(await hasPermission(localHandle, 'readwrite')) && !(await requestPermission(localHandle, 'readwrite')))
            return { ok: false, error: 'permission to write to the local file was not given', codes: [] };
          const text = undoText(await readLocalFile(localHandle), last.lines, todayLocal(), model.moods?.config);
          await writeLocalFile(localHandle, text);
          const snap: Snapshot = { ...model.snapshot, tsundoku: text, fetchedAt: new Date().toISOString() };
          await saveSnapshot(store, snap);
          model.snapshot = snap;
        } else {
          const cfg = loadRepoConfig(storage);
          if (!cfg || destination(cfg) !== destination(model.snapshot))
            return { ok: false, error: 'no repository in the settings', codes: [] };
          if (!navigator.onLine) return { ok: false, error: 'offline: a saved change can be undone only online', codes: [] };
          const saved = await undoOnRepo(cfg, loadToken(storage), last.lines, {
            fetch: browserFetch,
            asOf: todayLocal(),
            ...(model.moods ? { moods: model.moods.config } : {}),
            message: `Undo: ${last.label} (Tsundoku app)`,
          });
          const snap: Snapshot = {
            ...model.snapshot,
            origin: 'github',
            fetchedAt: new Date().toISOString(),
            tsundoku: saved.text,
            sha: saved.sha,
          };
          await saveSnapshot(store, snap);
          model.snapshot = snap;
        }
        if (model.snapshot.origin !== 'device') await history.remove(last.key);
        rebuild();
        notice = { text: `Undone: ${last.label}.`, kind: 'info' };
        render();
        return { ok: true, warnings: [] };
      } catch (e) {
        const error =
          e instanceof UndoRefusedError || e instanceof GitHubError
            ? e.message
            : model.snapshot.origin === 'device'
              ? (e as Error).message
              : model.snapshot.origin === 'local'
                ? `could not undo on the file: ${(e as Error).message}`
                : 'GitHub could not be reached.';
        notice = { text: `Not undone: ${error}`, kind: 'error' };
        render();
        return { ok: false, error, codes: [] };
      }
    },
    async discard(key) {
      await outbox.discard(key);
      if (!outbox.blocked() && notice?.kind === 'error') notice = null;
      rebuild();
      render();
      void app.flush();
    },
    async flush(retry = false) {
      if (savingRecipes || outbox.items.length === 0 || outbox.sending || app.model?.snapshot.origin !== 'github') return;
      if (!navigator.onLine) {
        render();
        return;
      }
      // Only the header changes while sending: the screens already show the queued lines.
      const flushing = outbox.flush(send, { retry });
      renderHeader();
      const r = await flushing;
      rebuild();
      if (r.stopped === 'blocked') {
        notice = { text: `Not saved: ${outbox.blocked()?.label}. See Settings.`, kind: 'error' };
        render();
      } else renderHeader();
    },
    metadata() {
      // Open Library and Google Books answer with CORS; one request at a time, answers kept while the app is open.
      const store = {
        get: async (k: string) => lookupCache.get(k),
        set: async (k: string, v: CachedResponse) => void lookupCache.set(k, v),
      };
      return {
        fetch: withCache(
          throttle((url, init) => fetch(url, init), 300),
          store,
        ),
        providers: defaultProviders(loadGoogleBooksKey(storage) || undefined),
      };
    },
  };

  function noteWrite(): void {
    lastWriteAt = Date.now();
    setTimeout(() => renderHeader(), UNDO_WINDOW_MS + 50);
  }

  function header(): HTMLElement {
    const current = route().name;
    const snap = app.model?.snapshot;
    const errors = app.model?.problems.filter((p) => p.diagnostic.level === 'error').length ?? 0;
    const waiting = outbox.items.length;
    const blocked = outbox.blocked();
    const reconnect = snap?.origin === 'local' && app.localFileStatus === 'needs-permission';
    let source = '';
    if (app.loading) source = 'Loading';
    else if (snap?.origin === 'demo') source = 'Demo';
    else if (snap?.origin === 'device') source = 'Device';
    else if (snap?.origin === 'local') source = reconnect ? 'Reconnect' : 'Local';
    else if (snap) source = navigator.onLine ? 'GitHub' : 'Offline';

    let pending = '';
    if (blocked) pending = 'Not saved';
    else if (outbox.sending) pending = 'Saving';
    else if (waiting) pending = waiting + (navigator.onLine ? ' queued' : ' queued offline');
    const status = snap ? 'Last read ' + new Date(snap.fetchedAt).toLocaleString() : source;
    const issues = errors ? errors + (errors === 1 ? ' error' : ' errors') : '';
    const alert = Boolean(blocked || errors || reconnect);
    const sync = [pending || source, issues].filter(Boolean).join(' · ');
    const canReload = snap?.origin === 'github' || snap?.origin === 'local';
    const undo = Date.now() - lastWriteAt < UNDO_WINDOW_MS && history.last();
    return h(
      'header',
      { class: 'top' },
      h(
        'div',
        { class: 'mast' },
        h('a', { class: 'logo', href: '#/today' }, icon('Pile'),
          h('span', { class: 'wordmark' }, 'Tsundoku', h('small', null, 'v' + __APP_VERSION__))),
        app.model ? tabBar(current) : null,
        h(
          'div',
          { class: 'tools' },
          sync
            ? h(
                'a',
                {
                  href: errors || waiting ? '#/settings/maintenance' : '#/settings/data',
                  class: 'sync' + (alert ? ' warn' : waiting || !navigator.onLine ? ' pending' : ''),
                  title: blocked?.error ?? status,
                },
                sync,
              )
            : null,
          undo
            ? h('button', { type: 'button', class: 'tool', title: 'Undo: ' + undo.label, onclick: () => void app.undo() }, 'Undo')
            : null,
          canReload
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'tool reload',
                  title: 'Read the file again',
                  'aria-label': 'Reload',
                  disabled: app.loading,
                  onclick: () => void app.reload(),
                },
                '↻',
              )
            : null,
          themeToggle(storage),
          h('a', { href: '#/settings', class: 'tool', title: 'Settings', 'aria-label': 'Settings' }, icon('settings')),
        ),
      ),
    );
  }

  function screen(): HTMLElement {
    const r = route();
    if (r.name === 'privacy') return privacyView();
    if (r.name === 'settings' || !app.model) {
      if (!app.model && r.name !== 'settings') {
        return h(
          'div',
          { class: 'view welcome' },
          h('h1', null, 'Tsundoku'),
          h('p', null, 'Keep a reading pile and log. Start offline or bring an existing library.'),
          devicePanel(app),
          h('h2', null, 'Other ways to start'),
          h(
            'div',
            { class: 'buttons' },
            h('a', { href: '#/settings/data', class: 'button' }, 'Connect a GitHub repository'),
            app.localFileSupported
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'button',
                    onclick: () =>
                      void app.connectLocalFile('open').then((r) => {
                        if (r.ok) location.hash = '#/today';
                        else {
                          notice = { text: r.error, kind: 'error' };
                          render();
                        }
                      }),
                  },
                  'Open a file on this device',
                )
              : null,
            h('button', { type: 'button', class: 'button', onclick: () => app.loadDemo() }, 'Show the example data'),
          ),
          h('p', { class: 'muted' }, h('a', { href: '#/privacy' }, 'Privacy')),
        );
      }
      return settingsView(app, r.arg);
    }
    switch (r.name) {
      case 'add':
        return addView(app);
      case 'pile':
        return pileView(app);
      case 'reading':
        return readingView(app);
      case 'library':
        return libraryTabs(r.name, libraryView(app));
      case 'import':
        return importView(app);
      case 'recipes':
        return recipesView(app);
      case 'plan':
        return planView(app);
      case 'journeys':
      case 'lists':
        return listsView(app);
      case 'list':
        return listView(app, r.arg ?? '');
      case 'log':
        return libraryTabs(r.name, logView(app));
      case 'stats':
        return libraryTabs(r.name, statsView(app));
      case 'book':
        return bookView(app, r.arg ?? '');
      case 'more':
        return moreView();
      default:
        return todayView(app, selection!);
    }
  }

  function renderHeader(): void {
    const old = root.querySelector('header.top');
    if (old) old.replaceWith(header());
    else render();
  }

  function releaseNotice() {
    if (updateReady) return h('p', { class: 'notice info', role: 'status' },
      'An update is ready. Save your changes and reload to use it.');
    if (!upgrade) return null;
    const dismiss = h('button', { type: 'button', class: 'button', onclick: () => {
      upgrade = null;
      dismissNotice(storage);
      banner.remove();
    } }, 'Dismiss');
    const banner = h('aside', { class: 'release-notice' },
      h('strong', { role: 'status' }, upgrade),
      h('a', { href: 'https://github.com/zeruhur/tsundoku/blob/main/CHANGELOG.md', target: '_blank', rel: 'noopener noreferrer' },
        'What’s new'), dismiss);
    return banner;
  }

  function render(): void {
    const main = h(
      'main',
      { id: 'main' },
      h('div', { id: 'release' }, releaseNotice()),
      notice ? h('p', { class: `notice ${notice.kind}`, role: 'status' }, notice.text) : null,
      app.device?.dirty && app.model?.snapshot.origin === 'device' && route().name !== 'settings'
        ? h('aside', { class: 'backup-reminder' }, 'Changes since your last backup', backupButton(app, app.device))
        : null,
      screen(),
    );
    root.replaceChildren(header(), main);
  }

  const hasDraft = () => [...plans.values()].some((p) => p.draft) || [...editors.values()].some(e => e.draft);
  window.addEventListener('beforeunload', (event) => {
    if (!hasDraft()) return;
    event.preventDefault();
    event.returnValue = true;
  });
  window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
  });
  const canRead = () =>
    Boolean(loadRepoConfig(storage) && loadToken(storage)) && (!app.model || app.model.snapshot.origin === 'github') && !localHandle;
  window.addEventListener('online', () => (canRead() ? void app.reload() : render()));
  // Back to the front (a phone may have lost the connection in the background): send what is waiting.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && outbox.items.length > 0) void app.flush();
  });
  window.addEventListener('offline', () => render());

  // Read only the installed bundle version. No remote version check is needed.
  upgrade = recordVisit(storage, __APP_VERSION__, Boolean((cached || localHandle) && storage !== volatile));
  if (cached && (!localHandle || cached.origin === 'local')) setSnapshot(cached.origin === 'device' ? app.device! : cached);
  render();
  if (localHandle) {
    app.localFileName = localHandle.name;
    app.localFileStatus = (await hasPermission(localHandle, 'read').catch(() => false)) ? 'connected' : 'needs-permission';
    render();
    if (app.localFileStatus === 'connected') void app.reload();
  } else if (canRead()) void app.reload();

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    // A new version takes over as soon as it is installed (skipWaiting, claim).
    // The page that is open then reloads, unless the user is typing in a field.
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloading) return;
      const el = document.activeElement;
      if (hasDraft() || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        updateReady = true;
        // Leave the active form and caret intact while an update waits.
        root.querySelector('#release')?.replaceChildren(releaseNotice()!);
        return;
      }
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        // An installed app can stay open for days: look for a new version each time it comes back to the front.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
        });
      })
      .catch(() => undefined);
  }
}

void boot().catch(() => {
  document
    .getElementById('app')
    ?.replaceChildren(
      h(
        'p',
        { class: 'notice error', role: 'alert' },
        'Could not open browser storage. Check site permissions and reload. Keep existing data until you have a backup.',
      ),
      h('button', { class: 'button', onclick: () => location.reload() }, 'Reload'),
    );
});
