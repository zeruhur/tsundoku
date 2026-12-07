import { importKindleCatalog, localImportLines, planLocalImport, type ImportResult, type ImportStatus, type LocalProposal } from '@zeruhur/tsundoku-core';
import type { AppContext } from '../context';
import { h } from '../dom';

type NewProposal = Extract<LocalProposal, { kind: 'new' }>;

/** The screen's state, kept across re-renders while the app is open. */
const ui = {
  status: 'owned' as ImportStatus,
  busy: '',
  error: '',
  done: '',
  kindle: null as { file: string; result: ImportResult } | null,
  recursive: false,
  countWords: false,
  dateFromFile: false,
  folder: null as { files: number; proposals: LocalProposal[]; checked: Set<string> } | null,
  /** The files last picked, to read them again with other options. */
  picked: [] as File[],
};

const STATUSES: [ImportStatus, string][] = [
  ['owned', 'Owned'],
  ['wanted', 'Wanted'],
  ['unknown', 'Unknown (?)'],
];

function statusSelect(app: AppContext): HTMLElement[] {
  return [
    h('label', { for: 'import-status' }, 'Status of the new books'),
    h('select', { id: 'import-status', onchange: (e: Event) => { ui.status = (e.target as HTMLSelectElement).value as ImportStatus; app.refresh(); } }, STATUSES.map(([v, t]) => h('option', { value: v, selected: v === ui.status }, t))),
  ];
}

async function write(app: AppContext, lines: string[], label: string, books: number): Promise<void> {
  ui.error = '';
  const r = await app.write(['', ...lines], label);
  if (!r.ok) ui.error = r.error;
  else {
    ui.done = `${books} ${books === 1 ? 'book' : 'books'} added.`;
    ui.kindle = null;
    ui.folder = null;
    ui.picked = [];
  }
  app.refresh();
}

async function readKindle(app: AppContext, file: File): Promise<void> {
  ui.busy = 'Reading the catalog...';
  ui.error = ui.done = '';
  app.refresh();
  try {
    const { decodeText } = await import('../importing');
    const xml = decodeText(new Uint8Array(await file.arrayBuffer()));
    ui.kindle = { file: file.name, result: importKindleCatalog(xml, app.model!.state, { importDate: app.model!.asOf, status: ui.status }) };
  } catch (e) {
    ui.error = `Could not read ${file.name}: ${(e as Error).message}`;
  }
  ui.busy = '';
  app.refresh();
}

function kindleSection(app: AppContext): HTMLElement {
  const k = ui.kindle;
  const input = h('input', {
    id: 'kindle-file',
    type: 'file',
    accept: '.xml,text/xml,application/xml',
    onchange: (e: Event) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) void readKindle(app, f);
    },
  });
  const preview: (HTMLElement | null)[] = [];
  if (k) {
    const s = k.result.summary;
    preview.push(
      h('p', { role: 'status' }, `${k.file}: ${s.rows} items, ${s.added} new, ${s.merged} already in the file, ${s.skipped} skipped${s.doubtful.length ? `, ${s.doubtful.length} to check` : ''}.`),
      Object.keys(s.skippedByShelf).length ? h('p', { class: 'muted' }, `Skipped: ${Object.entries(s.skippedByShelf).map(([k2, v]) => `${k2} ${v}`).join(', ')}`) : null,
      ...s.warnings.map((w) => h('p', { class: 'form-error' }, w)),
      s.doubtful.length
        ? h('details', null, h('summary', null, `To check after the import (${s.doubtful.length})`), h('ul', null, s.doubtful.map((d) => h('li', null, `${d.title}: ${d.reason}`))))
        : null,
      k.result.lines.length
        ? h('details', null, h('summary', null, `Lines to add (${s.lines})`), h('pre', { class: 'lines' }, k.result.lines.join('\n')))
        : h('p', null, 'Nothing to add: every book is already in the file.'),
      k.result.lines.length
        ? h(
            'div',
            { class: 'buttons' },
            h('button', { type: 'button', class: 'button primary', onclick: () => void write(app, k.result.lines, `Import ${s.added} books from Kindle for PC`, s.added) }, `Add ${s.added} ${s.added === 1 ? 'book' : 'books'}`),
            h('button', { type: 'button', class: 'button', onclick: () => { ui.kindle = null; app.refresh(); } }, 'Cancel'),
          )
        : null,
    );
  }
  return h(
    'section',
    { class: 'settings-form' },
    h('h2', null, 'Kindle for PC'),
    h(
      'p',
      { class: 'hint' },
      'Choose KindleSyncMetadataCache.xml, the catalog of the books bought on the account. On Windows it is in %LOCALAPPDATA%\\Amazon\\Kindle\\Cache (open Kindle for PC once to create it). Books bought get the status below; Kindle Unlimited, Prime Reading and loans get ? and are listed to check.',
    ),
    h('label', { for: 'kindle-file' }, 'Catalog file'),
    input,
    ...preview,
  );
}

async function readFolder(app: AppContext, files: File[]): Promise<void> {
  ui.picked = files;
  ui.error = ui.done = '';
  ui.folder = null;
  try {
    const { describeAll, ebookFiles } = await import('../importing');
    const ebooks = ebookFiles(files, ui.recursive);
    ui.busy = `Reading 0 of ${ebooks.length} files...`;
    app.refresh();
    const books = await describeAll(ebooks, { countWords: ui.countWords, dateFromFile: ui.dateFromFile }, (done, total) => {
      ui.busy = `Reading ${done} of ${total} files...`;
      const status = document.getElementById('import-busy');
      if (status) status.textContent = ui.busy;
    });
    const proposals = planLocalImport(books, app.model!.state, { importDate: app.model!.asOf, status: ui.status });
    const checked = new Set(proposals.filter((p): p is NewProposal => p.kind === 'new' && p.confident).map((p) => p.source));
    ui.folder = { files: ebooks.length, proposals, checked };
  } catch (e) {
    ui.error = `Could not read the files: ${(e as Error).message}`;
  }
  ui.busy = '';
  app.refresh();
}

function proposalRow(app: AppContext, p: NewProposal): HTMLElement {
  const checked = ui.folder!.checked;
  return h(
    'li',
    null,
    h(
      'label',
      { class: 'check proposal' },
      h('input', {
        type: 'checkbox',
        checked: checked.has(p.source),
        onchange: (e: Event) => {
          if ((e.target as HTMLInputElement).checked) checked.add(p.source);
          else checked.delete(p.source);
          app.refresh();
        },
      }),
      h('span', null, h('code', null, p.line), h('span', { class: 'book-meta' }, `from ${p.source}${p.reasons.length ? ` (${p.reasons.join('; ')})` : ''}`)),
    ),
  );
}

function folderSection(app: AppContext): HTMLElement {
  const pick = (dir: boolean) =>
    h('input', {
      id: dir ? 'folder-dir' : 'folder-files',
      type: 'file',
      multiple: true,
      ...(dir ? { webkitdirectory: true } : { accept: '.epub,.pdf,.mobi,.azw,.azw3' }),
      onchange: (e: Event) => {
        const files = [...((e.target as HTMLInputElement).files ?? [])];
        if (files.length) void readFolder(app, files);
      },
    });
  const option = (key: 'recursive' | 'countWords' | 'dateFromFile', label: string) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui[key], onchange: (e: Event) => void (ui[key] = (e.target as HTMLInputElement).checked) }), ` ${label}`);

  const f = ui.folder;
  const preview: (HTMLElement | null)[] = [];
  if (f) {
    const fresh = f.proposals.filter((p): p is NewProposal => p.kind === 'new');
    const confident = fresh.filter((p) => p.confident);
    const doubtful = fresh.filter((p) => !p.confident);
    const known = f.proposals.filter((p) => p.kind === 'duplicate').length;
    const unusable = f.proposals.filter((p): p is Extract<LocalProposal, { kind: 'unusable' }> => p.kind === 'unusable');
    const chosen = fresh.filter((p) => f.checked.has(p.source));
    preview.push(
      h('p', { role: 'status' }, `${f.files} ${f.files === 1 ? 'file' : 'files'}: ${confident.length} new, ${doubtful.length} doubtful, ${known} already in the file, ${unusable.length} not readable.`),
      confident.length ? h('h3', null, 'New') : null,
      confident.length ? h('ul', { class: 'proposals' }, confident.map((p) => proposalRow(app, p))) : null,
      doubtful.length ? h('h3', null, 'Doubtful: check author and title before adding') : null,
      doubtful.length ? h('ul', { class: 'proposals' }, doubtful.map((p) => proposalRow(app, p))) : null,
      unusable.length
        ? h('details', null, h('summary', null, `Not readable (${unusable.length})`), h('ul', null, unusable.map((u) => h('li', null, `${u.source}${u.reasons.length ? ` (${u.reasons.join('; ')})` : ''}${u.asin ? `; add it by hand with asin:${u.asin}` : ''}`))))
        : null,
      fresh.length
        ? h(
            'div',
            { class: 'buttons' },
            h(
              'button',
              { type: 'button', class: 'button primary', disabled: chosen.length === 0, onclick: () => void write(app, localImportLines(chosen, app.model!.asOf, app.model!.state), `Import ${chosen.length} books from a folder`, chosen.length) },
              `Add ${chosen.length} ${chosen.length === 1 ? 'book' : 'books'}`,
            ),
            h('button', { type: 'button', class: 'button', onclick: () => { ui.folder = null; app.refresh(); } }, 'Cancel'),
          )
        : h('p', null, 'Nothing to add.'),
    );
  }
  return h(
    'section',
    { class: 'settings-form' },
    h('h2', null, 'Ebook files'),
    h('p', { class: 'hint' }, 'Choose a folder of EPUB, PDF, MOBI or AZW files (Kindle for PC keeps them in My Kindle Content), or the files themselves. They are read in this browser and never uploaded; only the new lines are saved.'),
    option('recursive', 'look in every subfolder'),
    option('countWords', 'count the words of EPUB files (slower)'),
    option('dateFromFile', 'date of each book from its file'),
    h('label', { for: 'folder-dir' }, 'Folder'),
    pick(true),
    h('label', { for: 'folder-files' }, 'Or files'),
    pick(false),
    ui.picked.length && !ui.busy ? h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button', onclick: () => void readFolder(app, ui.picked) }, 'Read again with these options')) : null,
    ...preview,
  );
}

export function importView(app: AppContext): HTMLElement {
  return h(
    'div',
    { class: 'view' },
    h('p', null, h('a', { href: '#/add' }, 'Add a book')),
    h('h1', null, 'Import'),
    h('div', { class: 'settings-form' }, ...statusSelect(app)),
    ui.busy ? h('p', { id: 'import-busy', role: 'status' }, ui.busy) : null,
    ui.error ? h('p', { class: 'form-error', role: 'alert' }, ui.error) : null,
    ui.done ? h('p', { class: 'notice', role: 'status' }, ui.done) : null,
    kindleSection(app),
    folderSection(app),
  );
}
