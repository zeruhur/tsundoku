import { explainMoods, findBook, finishedCount, isReread, seriesName, type State, type Book, type Reading } from '@zeruhur/tsundoku-core';
import { bookHref, coverImg, empty, lengthText, listHref, section, stateBadge, statusText } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { addToList, bookActions, duplicates } from './book-actions';

function readingText(r: Reading, book: Book): string {
  const pauses = r.pauses?.length ? `, paused ${r.pauses.map((p) => `${p.from} to ${p.until}`).join(', ')}` : '';
  const span = `${r.start ?? 'unknown start'} to ${r.end ?? 'now'}${pauses}`;
  switch (r.outcome) {
    case 'open':
      return `reading since ${r.start ?? 'an unknown date'}${book.state === 'paused' ? `, paused until ${book.pausedUntil}` : pauses}`;
    case 'finished':
      return `finished ${r.end}${r.rating !== undefined ? ` *${r.rating}` : ''} (${span})`;
    case 'abandoned':
      return `abandoned ${r.end} (${span})`;
    case 'caught-up':
      return `caught up ${r.end}${r.rating !== undefined ? ` *${r.rating}` : ''} (${span})`;
  }
}

function facts(book: Book, state: State): [string, string | HTMLElement][] {
  const out: [string, string | HTMLElement][] = [];
  const len = lengthText(book);
  if (len) out.push(['Length', len]);
  if (book.language) out.push(['Language', book.language]);
  if (book.year !== undefined) out.push(['First published', String(book.year)]);
  if (book.series) out.push(['Series', `${seriesName(state, book.series.id)}, volume ${book.series.number}`]);
  out.push(['Status', statusText(book)]);
  if (book.formats.length > 0) out.push(['Format', book.formats.join(', ')]);
  if (book.wip) out.push(['Work in progress', 'yes']);
  if (book.isbn) out.push(['ISBN', book.isbn]);
  if (book.asin) out.push(['ASIN', book.asin]);
  if (book.url) out.push(['On the web', h('a', { href: book.url, rel: 'noopener noreferrer', target: '_blank' }, book.url)]);
  out.push(['Added', book.addedOn ?? 'unknown date']);
  if (book.pausedUntil) out.push(['Paused until', book.pausedUntil]);
  return out;
}

export function bookView(app: AppContext, id: string): HTMLElement {
  const state = app.model!.state;
  const book = findBook(state, id);
  if (book && book.id !== id) {
    // A merged id opens its book (SPEC 13.8).
    location.replace(bookHref(book.id));
  }
  if (!book) return h('div', { class: 'view' }, h('h1', null, 'Book not found'), empty(`There is no book "${id}".`));

  const credit = h('p', { class: 'credit' });
  const cover = coverImg(app, book, 'large', (c) => (credit.textContent = c ?? ''));

  const { effective, dropped } = explainMoods(book, state.moods);
  const ruleText = (line: number) => state.moods.rules.find((r) => r.line === line)?.text ?? `rule at line ${line}`;
  const moods = effective.length
    ? h(
        'div',
        { class: 'chips' },
        effective.map((m) => h('span', { class: `chip${m.source === 'manual' ? ' on' : ''}`, title: m.source === 'manual' ? 'set on the book' : `from moods.txt: ${ruleText(m.source)}` }, `~${m.mood}`)),
      )
    : null;
  const droppedText = dropped.length || book.suppressedMoods.length ? h('p', { class: 'muted' }, `Not applied: ${[...new Set([...dropped.map((d) => d.mood), ...book.suppressedMoods])].map((m) => `~${m}`).join(' ')}`) : null;

  const readings = book.readings.length ? h('ul', { class: 'plain' }, book.readings.map((r) => h('li', null, readingText(r, book), r.note ? h('span', { class: 'note' }, ` · ${r.note}`) : null))) : empty('Not read yet.');
  const notes = book.notes.filter((n) => !book.readings.some((r) => r.note === n.text));
  const lists = state.lists.filter((l) => l.members.includes(book.id));

  return h(
    'div',
    { class: 'view book' },
    h(
      'div',
      { class: 'book-head' },
      h('div', null, cover, credit),
      h(
        'div',
        null,
        h('h1', null, book.title),
        h('p', { class: 'author' }, book.author.join(' & ')),
        h('p', null, stateBadge(book), finishedCount(book) > 1 ? h('span', { class: 'badge' }, `read ${finishedCount(book)} times`) : null, isReread(book) ? h('span', { class: 'badge' }, 'reread candidate') : null),
        h('dl', { class: 'facts' }, facts(book, state).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
        book.tags.length ? h('div', { class: 'chips' }, book.tags.map((t) => h('span', { class: 'chip tag' }, `#${t}`))) : null,
        moods,
        droppedText,
        bookActions(app, book),
      ),
    ),
    (() => {
      const d = duplicates(app, state, book);
      return d ? section('Possible duplicates', d) : null;
    })(),
    section('Readings', readings),
    section(
      'Lists',
      lists.length ? h('ul', { class: 'plain' }, lists.map((l) => h('li', null, h('a', { href: listHref(l.id) }, l.title), ` (${l.members.indexOf(book.id) + 1} of ${l.members.length})`))) : h('p', { class: 'muted' }, 'In no list.'),
      addToList(app, state, book),
    ),
    notes.length ? section('Notes', h('ul', { class: 'plain' }, notes.map((n) => h('li', null, `${n.date ?? ''} ${n.text}`.trim())))) : null,
    h('p', { class: 'muted' }, `Id ${book.id}, line ${book.line} of tsundoku.txt${book.aliases.length ? `; merged: ${book.aliases.join(', ')}` : ''}`),
  );
}
