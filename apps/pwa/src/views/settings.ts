import { exportCsv, exportGoodreads, exportJson, formatDiagnostic } from '@zeruhur/tsundoku-core';
import type { AppContext } from '../context';
import { h } from '../dom';
import { loadGoogleBooksKey, loadRepoConfig, loadToken, parseRepoInput, saveGoogleBooksKey, saveRepoConfig, saveToken } from '../settings';

export function settingsView(app: AppContext): HTMLElement {
  const cfg = loadRepoConfig(app.storage);
  const hasToken = loadToken(app.storage) !== '';
  const message = h('p', { class: 'form-error', role: 'alert' });

  const repo = h('input', { id: 'repo', type: 'text', value: cfg ? `${cfg.owner}/${cfg.repo}` : '', placeholder: 'owner/tsundoku-data', autocapitalize: 'off', spellcheck: 'false', required: true });
  const branch = h('input', { id: 'branch', type: 'text', value: cfg?.branch ?? '', placeholder: 'default branch', autocapitalize: 'off', spellcheck: 'false' });
  const folder = h('input', { id: 'folder', type: 'text', value: cfg?.folder ?? '', placeholder: 'repository root', autocapitalize: 'off', spellcheck: 'false' });
  // The token is never shown back: an empty field keeps the saved one.
  const token = h('input', { id: 'token', type: 'password', value: '', placeholder: hasToken ? 'saved; leave empty to keep it' : 'github_pat_...', autocomplete: 'off', spellcheck: 'false' });
  const hasKey = loadGoogleBooksKey(app.storage) !== '';
  const googleKey = h('input', { id: 'google-key', type: 'password', value: '', placeholder: hasKey ? 'saved; leave empty to keep it' : 'optional', autocomplete: 'off', spellcheck: 'false' });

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
        saveRepoConfig(app.storage, parsed);
        if (token.value) saveToken(app.storage, token.value.trim());
        if (googleKey.value) saveGoogleBooksKey(app.storage, googleKey.value.trim());
        token.value = '';
        googleKey.value = '';
        location.hash = '#/next';
        void app.reload();
      },
    },
    h('label', { for: 'repo' }, 'Data repository'),
    repo,
    h('label', { for: 'branch' }, 'Branch'),
    branch,
    h('label', { for: 'folder' }, 'Folder of tsundoku.txt'),
    folder,
    h('label', { for: 'token' }, 'GitHub token'),
    token,
    h(
      'p',
      { class: 'hint' },
      'A fine-grained personal access token limited to the data repository, with Contents permission: read and write to save from the app, read-only to only look. It is kept only in this browser and sent only to api.github.com.',
    ),
    h('label', { for: 'google-key' }, 'Google Books API key'),
    googleKey,
    h('p', { class: 'hint' }, 'Optional, for looking up books: without a key Google Books often refuses requests, and Open Library answers alone. Kept only in this browser.'),
    message,
    h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button primary' }, 'Save and load')),
  );

  const snap = app.model?.snapshot;
  const status = snap
    ? h('p', null, snap.origin === 'demo' ? 'Showing the example data bundled with the app.' : `Loaded from ${snap.repo} on ${new Date(snap.fetchedAt).toLocaleString()}.`)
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

  return h(
    'div',
    { class: 'view' },
    h('h1', null, 'Settings'),
    status,
    outboxSection(app),
    historySection(app),
    problemList,
    form,
    exportSection(app),
    h('h2', null, 'Other data'),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'button', onclick: () => { app.loadDemo(); location.hash = '#/next'; } }, 'Show the example data'),
      h(
        'button',
        {
          type: 'button',
          class: 'button danger',
          onclick: () => {
            if (app.outbox.items.length > 0 && !confirm(`${app.outbox.items.length} change${app.outbox.items.length === 1 ? ' is' : 's are'} not saved on GitHub yet and will be lost. Forget anyway?`)) return;
            saveToken(app.storage, '');
            saveGoogleBooksKey(app.storage, '');
            void app.forgetData();
          },
        },
        'Forget the token and the saved files',
      ),
    ),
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

/** Saves a text as a file through a temporary link. */
function download(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    h('p', { class: 'hint' }, 'A copy of what the app shows, built in this browser. tsundoku.txt stays the source of truth.'),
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
