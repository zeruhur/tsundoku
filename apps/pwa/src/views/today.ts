import { rediscover, type Book } from '@zeruhur/tsundoku-core';
import { discoveryEnabled, discoveryLabels } from '../appearance';
import { bookHref, bookRow, coverImg, lengthText } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { readingBooks } from '../queries';
import type { Selection } from '../selection';
import { nextView } from './next';

function dateText(date: string, format: Intl.DateTimeFormatOptions) {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-GB', format);
}
export function todayView(app: AppContext, selection: Selection) {
  const { state, asOf } = app.model!;
  const readings = readingBooks(state);
  const active = readings.filter((x) => x.book.state === 'reading');
  const folds = h('div', { class: 'folds' });
  const root = h(
    'div',
    { class: 'today' },
    h(
      'div',
      { class: 'headline' },
      h('h1', null, 'Today'),
      h('time', { datetime: asOf }, dateText(asOf, { weekday: 'long', day: 'numeric', month: 'long' })),
    ),
  );
  for (const [i, { book, since }] of active.entries()) {
    const started = since
      ? 'Since ' +
        dateText(since, {
          day: 'numeric',
          month: 'short',
          ...(since.slice(0, 4) !== asOf.slice(0, 4) ? { year: 'numeric' } : {}),
        })
      : null;
    if (i) {
      root.append(bookRow(app, book, started));
      continue;
    }
    const cover = coverImg(app, book, 'large');
    cover.className = 'leadcover';
    root.append(
      h(
        'a',
        { class: 'hero', href: bookHref(book.id) },
        cover,
        h(
          'div',
          { class: 'description' },
          h('small', null, 'NOW READING'),
          h('h2', null, book.title),
          h('div', null, book.author.join(' & ')),
          h('p', null, [lengthText(book), started].filter(Boolean).join(' · ')),
          h('strong', null, 'Open book →'),
        ),
      ),
    );
  }
  for (const [status, label] of [
    ['paused', 'Paused'],
    ['waiting', 'Waiting for chapters'],
  ] as const) {
    const group = readings.filter((x) => x.book.state === status);
    if (group.length)
      folds.append(
        h(
          'details',
          null,
          h('summary', null, label + ' (' + group.length + ')'),
          group.map(({ book, since }) =>
            bookRow(app, book, book.pausedUntil ? 'Paused until ' + book.pausedUntil : since ? 'Caught up on ' + since : null),
          ),
        ),
      );
  }
  if (active.length && folds.childElementCount) root.append(folds);
  const extra = h('section', { class: 'rediscover', 'aria-label': 'Rediscover' });
  const update = (ids: string[]) => {
    extra.replaceChildren();
    extra.hidden = true;
    if (!discoveryEnabled(app.storage, 'enabled')) return;
    const { forgotten, unfinished } = rediscover(state, {
      exclude: [...ids, ...selection.dismissed, ...selection.pins],
      forgotten: discoveryEnabled(app.storage, 'forgotten'),
      unfinished: discoveryEnabled(app.storage, 'unfinished'),
    });
    if (!forgotten && !unfinished) return;
    extra.hidden = false;
    const groups = h('div', { class: 'discover-groups' });
    extra.append(h('h2', null, 'Rediscover'), groups);
    function group(label: string, book: Book, reason: string) {
      groups.append(h('div', null, h('h3', null, label), bookRow(app, book, h('div', { class: 'reason' }, reason))));
    }
    if (forgotten) group(discoveryLabels.forgotten, forgotten,
      'Unread since you added it in ' + dateText(forgotten.addedOn!, { month: 'long', year: 'numeric' }));
    if (unfinished?.series) {
      const { id, number } = unfinished.series;
      group(discoveryLabels.unfinished, unfinished,
        'Continue ' + (state.seriesNames[id] ?? id) + ' · Volume ' + number + (unfinished.status === 'wanted' ? ' · Wanted' : ''));
    }
  };
  root.append(nextView(app, selection, update));
  if (!active.length && folds.childElementCount) root.append(folds);
  root.append(extra);
  return root;
}
