import { effectiveLength, type Book } from '@zeruhur/tsundoku-core';
import type { AppContext } from './context';
import { h, type Child } from './dom';

export function bookHref(id: string): string {
  return `#/book/${encodeURIComponent(id)}`;
}

export function listHref(id: string): string {
  return `#/list/${encodeURIComponent(id)}`;
}

export function coverImg(app: AppContext, book: Book, size: 'small' | 'medium' | 'large' = 'medium', onCredit?: (credit: string | undefined) => void): HTMLImageElement {
  const img = h('img', { class: `cover cover-${size}`, width: size === 'small' ? 48 : size === 'medium' ? 96 : 180, height: size === 'small' ? 72 : size === 'medium' ? 144 : 270, decoding: 'async' });
  const cb: { id: string; title: string; author: string[]; isbn?: string; cover?: string } = { id: book.id, title: book.title, author: book.author };
  if (book.isbn) cb.isbn = book.isbn;
  if (book.cover) cb.cover = book.cover;
  app.covers.attach(img, cb, onCredit);
  return img;
}

export function lengthText(book: Book): string | null {
  if (book.pages !== undefined) return `${book.pages} pages`;
  if (book.words !== undefined) return `${book.words.toLocaleString('en')} words (about ${effectiveLength(book)} pages)`;
  return null;
}

const STATE_LABEL: Record<Book['state'], string> = {
  available: 'in the pile',
  reading: 'reading',
  read: 'read',
  paused: 'paused',
  removed: 'removed',
  waiting: 'waiting for new chapters',
};

const STATUS_LABEL: Record<Book['status'], string> = { owned: 'owned', wanted: 'wanted', loan: 'on loan', unknown: 'status unknown' };

export function stateBadge(book: Book): HTMLElement {
  return h('span', { class: `badge state-${book.state}` }, STATE_LABEL[book.state]);
}

export function statusText(book: Book): string {
  if (book.status === 'loan') return `on loan${book.loanSource ? ` from ${book.loanSource}` : ''}${book.due ? `, due ${book.due}` : ''}`;
  if (book.status === 'wanted') return `wanted${book.via ? ` (via ${book.via})` : ''}`;
  return STATUS_LABEL[book.status];
}

/** A row with a small cover, title, author and extra details. */
export function bookRow(app: AppContext, book: Book, ...extra: Child[]): HTMLElement {
  const meta = [book.author.join(' & '), lengthText(book)].filter(Boolean).join(' · ');
  return h(
    'a',
    { class: 'book-row', href: bookHref(book.id) },
    coverImg(app, book, 'small'),
    h('div', { class: 'book-row-text' }, h('div', { class: 'book-title' }, book.title), h('div', { class: 'book-meta' }, meta), extra),
  );
}

/** A tile for grids: cover, title, author. */
export function bookTile(app: AppContext, book: Book, extra?: string): HTMLElement {
  return h('a', { class: 'book-tile', href: bookHref(book.id) }, coverImg(app, book, 'medium'), h('div', { class: 'book-title' }, book.title), h('div', { class: 'book-meta' }, book.author.join(' & ')), extra ? h('div', { class: 'book-meta' }, extra) : null);
}

/** A tile that selects the book instead of opening it (batch edits). */
export function selectTile(app: AppContext, book: Book, selected: boolean, onToggle: (on: boolean) => void, extra?: string): HTMLElement {
  const el: HTMLButtonElement = h(
    'button',
    {
      type: 'button',
      class: `book-tile selectable${selected ? ' selected' : ''}`,
      'aria-pressed': selected ? 'true' : 'false',
      onclick: () => {
        const on = el.getAttribute('aria-pressed') !== 'true';
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
        el.classList.toggle('selected', on);
        onToggle(on);
      },
    },
    h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
    coverImg(app, book, 'medium'),
    h('div', { class: 'book-title' }, book.title),
    h('div', { class: 'book-meta' }, book.author.join(' & ')),
    extra ? h('div', { class: 'book-meta' }, extra) : null,
  );
  return el;
}

export function empty(text: string): HTMLElement {
  return h('p', { class: 'empty' }, text);
}

export function section(title: string, ...children: Child[]): HTMLElement {
  return h('section', { class: 'section' }, h('h2', null, title), children);
}
