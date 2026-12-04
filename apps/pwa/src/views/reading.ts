import { diffDays } from '@zeruhur/tsundoku-core';
import { bookRow, empty } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { readingBooks } from '../queries';

export function readingView(app: AppContext): HTMLElement {
  const { state, asOf } = app.model!;
  const rows = readingBooks(state);
  const list = h('div', { class: 'rows' });
  for (const { book, since } of rows) {
    let detail: string;
    if (book.state === 'waiting') detail = since ? `caught up on ${since}, waiting for new chapters` : 'waiting for new chapters';
    else if (book.state === 'paused') detail = `${since ? `since ${since}, ` : ''}paused until ${book.pausedUntil}`;
    else if (since) {
      const days = diffDays(since, asOf);
      detail = `since ${since} (${days === 0 ? 'today' : days === 1 ? '1 day' : `${days} days`})`;
    } else detail = 'start date unknown';
    list.append(bookRow(app, book, h('div', { class: 'book-meta' }, detail)));
  }
  return h('div', { class: 'view' }, h('h1', null, 'Reading'), rows.length ? list : empty('Nothing being read right now.'));
}
