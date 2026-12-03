import { formatDiagnostic } from '@zeruhur/tsundoku-core';
import type { AppContext } from '../context';
import { h } from '../dom';
import { loadRepoConfig, loadToken, parseRepoInput, saveRepoConfig, saveToken } from '../settings';

export function settingsView(app: AppContext): HTMLElement {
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
        saveRepoConfig(app.storage, parsed);
        if (token.value) saveToken(app.storage, token.value.trim());
        token.value = '';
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
      'A fine-grained personal access token limited to the data repository, with Contents permission (read-only is enough for now; writing will need read and write). It is kept only in this browser and sent only to api.github.com.',
    ),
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
    problemList,
    form,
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
            saveToken(app.storage, '');
            void app.forgetData();
          },
        },
        'Forget the token and the saved files',
      ),
    ),
  );
}
