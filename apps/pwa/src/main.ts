import demoMoods from '../../../examples/moods.txt?raw';
import demoRecipes from '../../../examples/recipes.txt?raw';
import demoTsundoku from '../../../examples/tsundoku.txt?raw';
import type { AppContext } from './context';
import { browserCoverDeps, CoverLoader } from './covers';
import { cachedSnapshot, demoSnapshot, forgetSnapshot, loadFromGitHub, type Snapshot } from './data';
import { openStore } from './db';
import { h } from './dom';
import { GitHubError } from './github';
import { buildModel, todayLocal } from './model';
import { loadRepoConfig, loadToken, type KeyValueStorage } from './settings';
import { bookView } from './views/book';
import { listsView, listView } from './views/lists';
import { logView } from './views/log';
import { nextView } from './views/next';
import { pileView } from './views/pile';
import { readingView } from './views/reading';
import { settingsView } from './views/settings';
import { statsView } from './views/stats';
import './styles.css';

const NAV: [string, string][] = [
  ['next', 'Next'],
  ['pile', 'Pile'],
  ['reading', 'Reading'],
  ['lists', 'Lists'],
  ['log', 'Log'],
  ['stats', 'Stats'],
];

function memoryStorage(): KeyValueStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

function browserStorage(): KeyValueStorage {
  try {
    localStorage.setItem('tsundoku.probe', '1');
    localStorage.removeItem('tsundoku.probe');
    return localStorage;
  } catch {
    return memoryStorage();
  }
}

function route(): { name: string; arg?: string } {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const name = parts[0] || 'next';
  const arg = parts[1] !== undefined ? decodeURIComponent(parts[1]) : undefined;
  return arg === undefined ? { name } : { name, arg };
}

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;
  const storage = browserStorage();
  const store = await openStore();
  let notice: { text: string; kind: 'info' | 'error' } | null = null;

  const setSnapshot = (snap: Snapshot) => {
    app.model = buildModel(snap, todayLocal());
  };

  const app: AppContext = {
    model: null,
    covers: new CoverLoader(browserCoverDeps(store, storage)),
    storage,
    store,
    loading: false,
    async reload() {
      const cfg = loadRepoConfig(storage);
      if (!cfg) {
        location.hash = '#/settings';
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
        setSnapshot(await loadFromGitHub(cfg, loadToken(storage), (url, init) => fetch(url, { ...init, cache: 'no-store' }), store));
      } catch (e) {
        const why = e instanceof GitHubError ? e.message : 'GitHub could not be reached.';
        notice = { text: `${why}${app.model ? ' Showing the last saved copy.' : ''}`, kind: 'error' };
      } finally {
        app.loading = false;
        render();
      }
    },
    loadDemo() {
      const snap = demoSnapshot({ tsundoku: demoTsundoku, recipes: demoRecipes, moods: demoMoods });
      void store.set('files', 'snapshot', snap);
      notice = null;
      setSnapshot(snap);
      render();
    },
    async forgetData() {
      await forgetSnapshot(store);
      app.model = null;
      notice = { text: 'The token and the saved files are gone from this browser.', kind: 'info' };
      location.hash = '#/settings';
      render();
    },
    refresh: () => render(),
  };

  function header(): HTMLElement {
    const current = route().name;
    const snap = app.model?.snapshot;
    let status = '';
    if (app.loading) status = 'loading...';
    else if (snap?.origin === 'demo') status = 'example data';
    else if (snap) status = `${navigator.onLine ? '' : 'offline, '}read ${new Date(snap.fetchedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`;
    const errors = app.model?.problems.filter((p) => p.diagnostic.level === 'error').length ?? 0;
    return h(
      'header',
      { class: 'top' },
      h('div', { class: 'brand' }, h('a', { href: '#/next' }, 'Tsundoku')),
      h(
        'nav',
        { class: 'nav', 'aria-label': 'Screens' },
        NAV.map(([id, label]) => h('a', { href: `#/${id}`, class: current === id ? 'active' : null, 'aria-current': current === id ? 'page' : null }, label)),
      ),
      h(
        'div',
        { class: 'status' },
        errors ? h('a', { href: '#/settings', class: 'badge warn', title: 'Problems in the data files' }, `${errors} error${errors === 1 ? '' : 's'}`) : null,
        h('span', { class: 'muted' }, status),
        loadRepoConfig(storage) && snap?.origin !== 'demo' ? h('button', { type: 'button', class: 'icon-button', title: 'Read the files again', 'aria-label': 'Reload', disabled: app.loading, onclick: () => void app.reload() }, '↻') : null,
        h('a', { href: '#/settings', class: `icon-button${current === 'settings' ? ' active' : ''}`, title: 'Settings', 'aria-label': 'Settings' }, '⚙'),
      ),
    );
  }

  function screen(): HTMLElement {
    const r = route();
    if (r.name === 'settings' || !app.model) {
      if (!app.model && r.name !== 'settings') {
        return h(
          'div',
          { class: 'view welcome' },
          h('h1', null, 'Tsundoku'),
          h('p', null, 'Your reading pile and log, from tsundoku.txt in your GitHub data repository. Read-only for now: record your reading with tsdku.'),
          h('div', { class: 'buttons' }, h('a', { href: '#/settings', class: 'button primary' }, 'Connect a repository'), h('button', { type: 'button', class: 'button', onclick: () => app.loadDemo() }, 'Show the example data')),
        );
      }
      return settingsView(app);
    }
    switch (r.name) {
      case 'pile':
        return pileView(app);
      case 'reading':
        return readingView(app);
      case 'lists':
        return listsView(app);
      case 'list':
        return listView(app, r.arg ?? '');
      case 'log':
        return logView(app);
      case 'stats':
        return statsView(app);
      case 'book':
        return bookView(app, r.arg ?? '');
      default:
        return nextView(app);
    }
  }

  function render(): void {
    const main = h('main', { id: 'main' }, notice ? h('p', { class: `notice ${notice.kind}`, role: 'status' }, notice.text) : null, screen());
    root.replaceChildren(header(), main);
  }

  window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
  });
  const canRead = () => Boolean(loadRepoConfig(storage) && loadToken(storage)) && app.model?.snapshot.origin !== 'demo';
  window.addEventListener('online', () => (canRead() ? void app.reload() : render()));
  window.addEventListener('offline', () => render());

  const cached = await cachedSnapshot(store);
  if (cached) setSnapshot(cached);
  render();
  if (canRead()) void app.reload();

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

void boot();
