import { DuplicateIndex, load, type Book } from '@zeruhur/tsundoku-core';
import { lookupIsbn, searchBooks, toIsbn13, type Candidate, type MergedRecord } from '@zeruhur/tsundoku-metadata';
import { addLine, bookLine } from '../actions';
import { bookHref } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { canScan, scanIsbn } from '../scan';

/** The form is kept while the app is open, so a re-render does not lose it. */
const ui = {
  query: '',
  author: '',
  title: '',
  status: 'owned',
  format: '',
  tokens: '',
  note: '',
  id: '',
  date: '',
  found: null as { text: string; candidates: Candidate[]; warnings: string[] } | null,
  /** A line confirmed by a second click although the book looks already known. */
  confirmed: '',
};

function reset(): void {
  Object.assign(ui, { query: '', author: '', title: '', status: 'owned', format: '', tokens: '', note: '', id: '', date: '', found: null, confirmed: '' });
}

/** Notation-safe text: ` | ` would split the line. */
function clean(s: string): string {
  return s.replace(/ \| /g, ' / ').replace(/\s+/g, ' ').trim();
}

/** Tokens from a looked-up record, as `tsdku add --isbn` writes them. */
function tokensOf(v: { pages?: number; language?: string; year?: number; isbn13?: string }): string {
  return [v.pages !== undefined ? `${v.pages}p` : '', v.language ?? '', v.year !== undefined ? `year:${v.year}` : '', v.isbn13 ? `isbn:${v.isbn13}` : ''].filter(Boolean).join(' ');
}

function fill(r: MergedRecord | Candidate, isbn?: string): void {
  ui.title = clean(r.title ?? '');
  ui.author = clean((r.authors ?? []).join(' & '));
  const isbn13 = r.isbn13 ?? (isbn ? toIsbn13(isbn) : undefined);
  ui.tokens = tokensOf({ ...(r.pages !== undefined ? { pages: r.pages } : {}), ...(r.language ? { language: r.language } : {}), ...(r.year !== undefined ? { year: r.year } : {}), ...(isbn13 ? { isbn13 } : {}) });
}

/** A book of the file with the same ISBN, ASIN, or author and title, as the importers check (SPEC 6.5). */
function alreadyKnown(app: AppContext, line: string, date: string): Book | undefined {
  const added = load(line, date).books[0];
  if (!added) return undefined;
  return DuplicateIndex.of(app.model!.state, (b) => b).find({ isbn: added.isbn, asin: added.asin, author: added.author[0] ?? '', titles: [added.title] });
}

function looksLikeIsbn(s: string): boolean {
  return /^[\d\s-]+[\dXx]$/.test(s.trim()) && toIsbn13(s) !== undefined;
}

function describe(c: Candidate): string {
  const bits = [c.year !== undefined ? `${c.year}${c.yearUncertain ? '?' : ''}` : '', c.pages !== undefined ? `${c.pages} pages` : '', c.language ?? ''].filter(Boolean);
  return bits.join(', ');
}

export function addView(app: AppContext): HTMLElement {
  const today = app.model!.asOf;
  const message = h('p', { class: 'form-error', role: 'alert' });
  const info = h('p', { class: 'muted', role: 'status' });
  const results = h('div', { class: 'rows' });

  const field = (id: keyof typeof ui, label: string, attrs: Record<string, string | boolean> = {}) => {
    const input = h('input', { id: `add-${id}`, type: 'text', value: String(ui[id] ?? ''), autocomplete: 'off', ...attrs, oninput: (e: Event) => void ((ui as Record<string, unknown>)[id] = (e.target as HTMLInputElement).value) });
    return [h('label', { for: `add-${id}` }, label), input];
  };
  const select = (id: 'status' | 'format', label: string, options: [string, string][]) => [
    h('label', { for: `add-${id}` }, label),
    h('select', { id: `add-${id}`, onchange: (e: Event) => void (ui[id] = (e.target as HTMLSelectElement).value) }, options.map(([v, t]) => h('option', { value: v, selected: v === ui[id] }, t))),
  ];

  const showResults = () => {
    results.replaceChildren();
    if (!ui.found) return;
    if (ui.found.candidates.length === 0) results.append(h('p', { class: 'empty' }, `Nothing found for "${ui.found.text}".`));
    for (const c of ui.found.candidates) {
      results.append(
        h(
          'button',
          { type: 'button', class: 'book-row candidate', onclick: () => { fill(c); ui.found = null; app.refresh(); } },
          c.coverUrl ? h('img', { class: 'cover cover-small', src: c.coverUrl, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'cover cover-small' }),
          h('div', { class: 'book-row-text' }, h('div', { class: 'book-title' }, c.title), h('div', { class: 'book-meta' }, [c.authors.join(' & ') || 'no author', describe(c), c.provider === 'openlibrary' ? 'Open Library' : 'Google Books'].filter(Boolean).join(' · '))),
        ),
      );
    }
    for (const w of new Set(ui.found.warnings)) results.append(h('p', { class: 'muted' }, w));
  };

  const find = async (text: string) => {
    message.textContent = '';
    ui.query = text;
    if (!text.trim()) return;
    if (!navigator.onLine) {
      message.textContent = 'Offline: looking up books needs a connection. Fill the form by hand.';
      return;
    }
    info.textContent = 'Looking up...';
    try {
      if (looksLikeIsbn(text)) {
        const { result, warnings } = await lookupIsbn(text, app.metadata());
        if (!result) {
          ui.found = null;
          ui.tokens = `isbn:${toIsbn13(text)}`;
          message.textContent = `No record found for ISBN ${text.trim()}${warnings.length ? ` (${[...new Set(warnings)].join('; ')})` : ''}. Write author and title by hand.`;
          app.refresh();
          return;
        }
        fill(result, text);
        ui.found = null;
        app.refresh();
      } else {
        const { result, warnings } = await searchBooks({ text }, app.metadata());
        ui.found = { text, candidates: result, warnings };
        info.textContent = '';
        showResults();
      }
    } catch (e) {
      info.textContent = '';
      message.textContent = `The lookup failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  const query = h('input', { type: 'search', value: ui.query, placeholder: 'ISBN, or title and author', 'aria-label': 'ISBN, or title and author', autocomplete: 'off', oninput: (e: Event) => void (ui.query = (e.target as HTMLInputElement).value) });
  const lookupForm = h(
    'form',
    { class: 'controls', onsubmit: (e: Event) => { e.preventDefault(); void find(query.value); } },
    query,
    h('button', { type: 'submit', class: 'button' }, 'Look up'),
    canScan()
      ? h('button', {
          type: 'button',
          class: 'button',
          onclick: async () => {
            const isbn = await scanIsbn();
            if (isbn) await find(isbn);
          },
        }, 'Scan')
      : null,
  );

  const save = async (start: boolean) => {
    message.textContent = '';
    const date = ui.date || today;
    const tokens = [ui.tokens, ui.status, ui.format ? `format:${ui.format}` : ''].filter(Boolean).join(' ');
    const add = addLine({ date, author: ui.author, title: ui.title, tokens, note: ui.note, id: ui.id });
    if (!add.ok) {
      message.textContent = add.error;
      return;
    }
    const id = add.event.op === '+' ? add.event.id! : '';
    const known = alreadyKnown(app, add.line, date);
    if (known && ui.confirmed !== add.line) {
      ui.confirmed = add.line;
      message.replaceChildren('Already in the file: ', h('a', { href: bookHref(known.id) }, `${known.author.join(' & ')}, ${known.title}`), ` (${known.state}). Press the button again to add it anyway.`);
      return;
    }
    const lines = [add.line];
    if (start) {
      const s = bookLine(id, date, { kind: 'start' });
      if (s.ok) lines.push(s.line);
    }
    const r = await app.write(lines, `${start ? 'Add and start' : 'Add'} ${ui.title.trim()}`);
    if (!r.ok) {
      message.textContent = r.codes.includes('E_DUPLICATE_ID') ? `${r.error}. Give the book its own id under "Id and date".` : r.error;
      return;
    }
    reset();
    location.hash = bookHref(id);
  };

  const form = h(
    'form',
    { class: 'settings-form', onsubmit: (e: Event) => { e.preventDefault(); void save(false); } },
    ...field('author', 'Author', { placeholder: 'Ursula K. Le Guin; several with &', required: true }),
    ...field('title', 'Title', { required: true }),
    ...select('status', 'Status', [['owned', 'Owned'], ['wanted', 'Wanted'], ['?', 'Unknown']]),
    ...select('format', 'Format', [['', 'Not set'], ['paper', 'Paper'], ['ebook', 'Ebook'], ['audio', 'Audio']]),
    ...field('tokens', 'Other tokens', { placeholder: '320p it year:1969 #essay ~light series:earthsea/1', autocapitalize: 'off', spellcheck: 'false' }),
    h('p', { class: 'hint' }, 'As in tsundoku.txt: pages, language, year, ISBN, tags, moods, series, loan:SOURCE due:DATE.'),
    ...field('note', 'Note'),
    h('details', null, h('summary', null, 'Id and date'), ...field('id', 'Id', { placeholder: 'derived from author and title', autocapitalize: 'off', spellcheck: 'false' }), ...field('date', 'Date added', { type: 'date', max: today, placeholder: today })),
    message,
    h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button primary' }, 'Add to the pile'), h('button', { type: 'button', class: 'button', onclick: () => void save(true) }, 'Add and start reading'), h('button', { type: 'button', class: 'button', onclick: () => { reset(); app.refresh(); } }, 'Clear')),
  );

  showResults();
  return h('div', { class: 'view' }, h('h1', null, 'Add a book'), h('p', { class: 'muted' }, 'Many books at once: ', h('a', { href: '#/import' }, 'import from Kindle for PC or ebook files'), '.'), lookupForm, info, results, form);
}
