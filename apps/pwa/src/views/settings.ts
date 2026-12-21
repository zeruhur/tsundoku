import { devicePanel, companionPanel, backupButton } from './device';
import { themeOptions, discoveryEnabled, discoveryLabels, saveDiscovery, type DiscoverySetting } from '../appearance';
import {layoutSwitch} from './layout';
import { exportCsv, exportGoodreads, exportJson, formatDiagnostic } from '@zeruhur/tsundoku-core';
import { download } from '../dom';
import type { AppContext } from '../context';
import { h } from '../dom';
import { githubTokenCreateUrl, loadGoogleBooksKey, loadRepoConfig, loadToken, parseRepoInput, saveGoogleBooksKey } from '../settings';

export function settingsView(app: AppContext, group?: string): HTMLElement {
  const cfg = loadRepoConfig(app.storage);
  const hasToken = loadToken(app.storage) !== '';
  const message = h('p', { class: 'form-error', role: 'alert' });

  const repo = h('input', { id: 'repo', type: 'text', value: cfg ? `${cfg.owner}/${cfg.repo}` : '', placeholder: 'owner/tsundoku-data', autocapitalize: 'off', spellcheck: 'false', required: true });
  const branch = h('input', { id: 'branch', type: 'text', value: cfg?.branch ?? '', placeholder: 'default branch', autocapitalize: 'off', spellcheck: 'false' });
  const folder = h('input', { id: 'folder', type: 'text', value: cfg?.folder ?? '', placeholder: 'repository root', autocapitalize: 'off', spellcheck: 'false' });
  // The token is never shown back: an empty field keeps the saved one.
  const token = h('input', { id: 'token', type: 'password', value: '', placeholder: hasToken ? 'saved; leave empty to keep it' : 'github_pat_...', autocomplete: 'off', spellcheck: 'false' });

  const form = h(
    'form',
    {
      class: 'settings-form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const parsed = parseRepoInput(repo.value, branch.value, folder.value);
        if (!parsed) {
          message.textContent = 'Write the repository as owner/name, for example zeruhur/tsundoku-data.';
          return;
        }
        if (!token.value && !hasToken) {
          message.textContent = 'Paste a token: the data repository is private.';
          return;
        }
        void app.connectRepo(parsed,token.value.trim() || loadToken(app.storage));
        token.value='';
      },
    },
    h('h2', null, 'GitHub repository'),
    h('label', { for: 'repo' }, 'Data repository'),
    repo,
    h('label', { for: 'branch' }, 'Branch'),
    branch,
    h('label', { for: 'folder' }, 'Folder of tsundoku.txt'),
    folder,
    h('label', { for: 'token' }, 'GitHub token'),
    token,
    h(
      'div',
      { class: 'buttons' },
      h(
        'button',
        {
          type: 'button',
          class: 'button',
          onclick: () => {
            const parsed = parseRepoInput(repo.value, branch.value, folder.value);
            if (!parsed) {
              message.textContent = 'Write the repository first (owner/name), then press this.';
              return;
            }
            message.textContent = '';
            window.open(githubTokenCreateUrl(parsed.owner), '_blank', 'noopener,noreferrer');
          },
        },
        'Create the token on GitHub',
      ),
    ),
    h(
      'p',
      { class: 'hint' },
      '"Create the token on GitHub" opens a fine-grained token already named and set to read and write Contents: under Repository access, choose only this repository, then press Generate token at the bottom and paste it here. With a read-only token the app shows everything but cannot save. The token is kept only in this browser and sent only to api.github.com.',
    ),
    message,
    h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button primary' }, 'Save and load')),
  );

  const snap = app.model?.snapshot;
  const status = snap
    ? h(
        'p',
        null,
        snap.origin==='device' ? 'Using the library stored in this browser.' : snap.origin === 'demo'
          ? 'Showing the example data bundled with the app.'
          : snap.origin === 'local'
            ? `Reading ${app.localFileName ?? 'a file'} on this device, last read ${new Date(snap.fetchedAt).toLocaleString()}.`
            : `Loaded from ${snap.repo} (${snap.branch || 'default branch'}, ${snap.folder || 'root'}) on ${new Date(snap.fetchedAt).toLocaleString()}.`,
      )
    : h('p', null, 'No data loaded yet.');

  const problems = app.model?.problems ?? [];
  const problemList = problems.length
    ? h(
        'details',
        { class: 'problems' },
        h('summary', null, `${problems.filter((p) => p.diagnostic.level === 'error').length} errors, ${problems.filter((p) => p.diagnostic.level === 'warning').length} warnings in the data files`),
        h('ul', { class: 'plain mono' }, problems.map((p) => h('li', null, `${p.file}: ${formatDiagnostic(p.diagnostic)}`))),
      )
    : null;

  const maintenance = app.outbox.items.length > 0 || problems.length > 0;
  const initial = group || (maintenance ? 'maintenance' : !app.model ? 'data' : 'appearance');
  const panel = (id: string, label: string, ...children: (HTMLElement | null)[]) =>
    h('details', { class: 'setting-group', open: initial === id }, h('summary', null, label), children);
  return h(
    'div',
    { class: 'view preferences' },
    h('h1', null, 'Settings'),
    status,
    h('p',{class:'hint'},app.outbox.items.length+' pending GitHub changes'+(app.outbox.items.length?' · Resolve them in Maintenance before switching.':'')),
    panel(
      'appearance',
      'Appearance',
      h('h2', null, 'Theme'),
      themeOptions(app.storage),
      h('div', { class: 'displaybar' }, 'Pile', layoutSwitch(app.storage, 'pile')),
      h('div', { class: 'displaybar' }, 'Library', layoutSwitch(app.storage, 'library')),
      h('h2', null, 'Rediscover'),
      h('p', { class: 'hint' }, 'One extra book per group each week, when available.'),
      ...(Object.keys(discoveryLabels) as DiscoverySetting[]).map((key) =>
        h('label', { class: 'check' }, h('input', {
          type: 'checkbox', checked: discoveryEnabled(app.storage, key),
          onchange: (e: Event) => saveDiscovery(app.storage, key, (e.target as HTMLInputElement).checked),
        }), discoveryLabels[key]),
      ),
    ),
    panel(
      'data',
      'Data & Sync',
      devicePanel(app),
      companionPanel(app),
      localFileSection(app),
      form,
      googleBooksSection(app),
      h('h2', null, 'Other data'),
      h(
        'div',
        { class: 'buttons' },
        h(
          'button',
          {
            type: 'button',
            class: 'button',
            onclick: () => {
              void app.loadDemo();
            },
          },
          'Show the example data',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'button danger',
            onclick: () => {
              if (
                app.outbox.items.length > 0 &&
                !confirm(
                  `${app.outbox.items.length} change${app.outbox.items.length === 1 ? ' is' : 's are'} not saved on GitHub yet and will be lost. Forget anyway?`,
                )
              )
                return;
              if (app.planner.draft && !confirm('Forget the unsaved journey too?')) return;
              if (app.device && !confirm('Permanently erase the device library and optional files too? Download a backup first.')) return;
              void app.forgetData().catch(e=>{message.textContent=String(e);});
            },
          },
          'Forget the token, the local file and the saved files',
        ),
      ),
    ),
    panel(
      'import',
      'Import & Export',
      app.model
        ? h('a', { href: '#/import', class: 'button' }, 'Import Kindle catalogue or ebook files')
        : h('p', null, 'Open a library in Data & Sync to import or export books.'),
      snap ? h('h2', null, 'Backup') : null,
      snap ? h('p', { class: 'hint' }, 'A full backup keeps the original log, recipes and moods together for restore.') : null,
      snap ? backupButton(app, snap) : null,
      exportSection(app),
    ),
    panel(
      'maintenance',
      'Maintenance',
      outboxSection(app),
      historySection(app),
      problemList,
      !maintenance && !app.history.items.length ? h('p', null, 'No pending changes, recent edits or file problems.') : null,
    ),
    panel(
      'about',
      'About & Privacy',
      h('p', { class: 'muted' }, `Tsundoku PWA v${__APP_VERSION__}`, ' · ', h('a', { href: '#/privacy' }, 'Privacy')),
      app.model ? h('a', { href: '#/more' }, 'All shortcuts') : null,
    ),
  );
}

/** No GitHub, no account: a tsundoku.txt file on this device (SPEC 7.4). */
function localFileSection(app: AppContext): HTMLElement {
  if (!app.localFileSupported) {
    return h(
      'section',
      { class: 'section' },
      h('h2', null, 'Local file'),
      h('p', { class: 'hint' }, 'Direct file access is unavailable here. Use On this device to import and download text files.'),
    );
  }
  const message = h('p', { class: 'form-error', role: 'alert' });
  const pick = (mode: 'open' | 'new') =>
    void app.connectLocalFile(mode).then((r) => {
      if (!r.ok) {
        message.textContent = r.error;
      }
    });
  if (app.localFileStatus === 'connected') {
    return h(
      'section',
      { class: 'section' },
      h('h2', null, 'Local file'),
      h('p', null, `Reading ${app.localFileName ?? 'a file'} on this device. No GitHub account is involved.`),
      h(
        'div',
        { class: 'buttons' },
        h('button', { type: 'button', class: 'button', onclick: () => pick('open') }, 'Use a different file'),
        h('button', { type: 'button', class: 'button', onclick: () => void app.disconnectLocalFile() }, 'Disconnect this file'),
      ),
      message,
    );
  }
  if (app.localFileStatus === 'needs-permission') {
    return h(
      'section',
      { class: 'section' },
      h('h2', null, 'Local file'),
      h('p', { class: 'hint' }, `This browser needs your permission again for ${app.localFileName ?? 'the file you picked before'}.`),
      h(
        'div',
        { class: 'buttons' },
        h(
          'button',
          {
            type: 'button',
            class: 'button primary',
            onclick: () =>
              void app.reconnectLocalFile().then((r) => {
                if (!r.ok) {
                  message.textContent = r.error;
                }
              }),
          },
          'Reconnect',
        ),
        h('button',{class:'button',onclick:()=>void app.disconnectLocalFile()},'Disconnect this file'),
      ),
      message,
    );
  }
  return h(
    'section',
    { class: 'section' },
    h('h2', null, 'Local file'),
    h('p', { class: 'hint' }, 'An alternative to GitHub: read and write tsundoku.txt on this device, with no account and no sign-in. Works only in Chrome and Edge for now.'),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'button', onclick: () => pick('open') }, 'Open a file on this device'),
      h('button', { type: 'button', class: 'button', onclick: () => pick('new') }, 'Start a new, empty file'),
    ),
    message,
  );
}

/** Independent of GitHub and the local file: used only for looking up and searching books (SPEC 9.1). */
function googleBooksSection(app: AppContext): HTMLElement {
  const hasKey = loadGoogleBooksKey(app.storage) !== '';
  const key = h('input', { id: 'google-key', type: 'password', value: '', placeholder: hasKey ? 'saved; leave empty to keep it' : 'optional', autocomplete: 'off', spellcheck: 'false' });
  return h(
    'form',
    {
      class: 'settings-form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (key.value) saveGoogleBooksKey(app.storage, key.value.trim());
        key.value = '';
        app.refresh();
      },
    },
    h('h2', null, 'Searching for books'),
    h(
      'p',
      { class: 'hint' },
      'Looking up a book by ISBN, or by title and author, already works through Open Library and Google Books: no key needed. A Google Books API key is optional, and only helps with heavy use, when Google Books starts refusing requests.',
    ),
    h('label', { for: 'google-key' }, 'Google Books API key (optional)'),
    key,
    h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button' }, 'Save')),
  );
}

/** Writes waiting for GitHub, and the ones that need a decision. */
function outboxSection(app: AppContext): HTMLElement | null {
  const items = app.outbox.items;
  if (items.length === 0) return null;
  const blocked = app.outbox.blocked();
  return h(
    'section',
    { class: 'section outbox' },
    h('h2', null, 'Not saved on GitHub yet'),
    h(
      'p',
      { class: 'muted' },
      blocked
        ? blocked.refused
          ? "GitHub's copy of tsundoku.txt changed and makes this change invalid (for example the book was started with tsdku). Discard it, or retry after fixing the file."
          : 'Saving failed. Check the repository and the token, then retry.'
        : navigator.onLine
          ? 'Being saved.'
          : 'Offline: these changes are kept in this browser and saved when the connection returns.',
    ),
    h(
      'ul',
      { class: 'plain' },
      items.map((i) =>
        h(
          'li',
          null,
          h('div', null, i.label, i.error !== undefined ? h('span', { class: 'badge warn' }, i.refused ? 'refused' : 'failed') : null),
          h('div', { class: 'mono' }, i.lines.map((l) => h('div', null, l))),
          i.error !== undefined ? h('div', { class: 'form-error' }, i.error) : null,
          i.error !== undefined ? h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button', onclick: () => void app.discard(i.key) }, 'Discard')) : null,
        ),
      ),
    ),
    blocked || navigator.onLine ? h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button primary', onclick: () => void app.flush(true) }, 'Retry now')) : null,
  );
}

/** The last writes done in this browser; the most recent can be undone (SPEC 13.6). */
function historySection(app: AppContext): HTMLElement | null {
  const items = [...app.history.items].reverse();
  if (items.length === 0) return null;
  const message = h('p', { class: 'form-error', role: 'alert' });
  return h(
    'section',
    { class: 'section' },
    h('h2', null, 'Last changes from this browser'),
    h('p', { class: 'muted' }, 'Only the most recent change can be undone, and only while its lines are still the last lines of tsundoku.txt.'),
    h(
      'ul',
      { class: 'plain' },
      items.map((i, n) =>
        h(
          'li',
          null,
          h('div', null, i.label, h('span', { class: 'muted' }, ` ${new Date(i.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}${i.saved ? '' : ', not saved yet'}`)),
          h('div', { class: 'mono' }, i.lines.map((l) => h('div', null, l))),
          n === 0
            ? h(
                'div',
                { class: 'buttons' },
                h('button', {
                  type: 'button',
                  class: 'button',
                  onclick: async () => {
                    const r = await app.undo();
                    if (!r.ok) message.textContent = r.error;
                  },
                }, 'Undo'),
              )
            : null,
        ),
      ),
    ),
    message,
  );
}

/** Exports of the loaded data (SPEC 14.3): built in the browser, nothing is sent anywhere. */
function exportSection(app: AppContext): HTMLElement | null {
  const model = app.model;
  if (!model) return null;
  const stamp = model.asOf;
  const g = exportGoodreads(model.state);
  return h(
    'section',
    null,
    h('h2', null, 'Export'),
    h('p', { class: 'hint' }, 'Use these reports for analysis or other apps. For restore, choose Download full backup above.'),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'button', onclick: () => download(`tsundoku-${stamp}.json`, 'application/json', exportJson(model.state)) }, 'JSON'),
      h('button', { type: 'button', class: 'button', onclick: () => download(`tsundoku-${stamp}.csv`, 'text/csv', exportCsv(model.state)) }, 'CSV'),
      h('button', { type: 'button', class: 'button', onclick: () => download(`tsundoku-goodreads-${stamp}.csv`, 'text/csv', g.csv) }, 'Goodreads CSV'),
    ),
    h('p', { class: 'hint' }, `The Goodreads CSV can be imported by Goodreads and by StoryGraph.${g.left.length > 0 ? ` ${g.left.length} removed books never finished are left out.` : ''}`),
  );
}
