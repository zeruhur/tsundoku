import { describePace, goalProgress, stats, yearOf, type GoalTarget } from '@zeruhur/tsundoku-core';
import { goalLines } from '../actions';
import { barChart, progressBar } from '../charts';
import { bookHref, empty, listHref, section } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';

const ui = { year: 'all' };

function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Goal of the selected year, or of the current year (SPEC 14.2), with a form to change it. */
function goalSection(app: AppContext, year: number): HTMLElement {
  const { state, asOf } = app.model!;
  const p = goalProgress(state, year);
  const current = state.goals.find((g) => g.year === year);
  const thisYear = year === yearOf(asOf);
  const row = (t: GoalTarget, unit: 'books' | 'pages') => {
    const pace = year > yearOf(asOf) ? 'not started' : thisYear ? describePace(t, unit) : t.done >= t.target ? 'reached' : 'not reached';
    const week = thisYear && t.perWeek > 0 ? `, ${t.perWeek} ${unit} a week to reach it` : '';
    return h(
      'div',
      { class: 'goal' },
      h('p', null, h('strong', null, `${t.done.toLocaleString('en')} / ${t.target.toLocaleString('en')} ${unit}`), ` (${Math.round(t.ratio * 100)}%): ${pace}${week}`),
      progressBar(Math.min(t.done, t.target), t.target, `${unit} goal ${year}`),
    );
  };
  const books = h('input', { id: 'goal-books', type: 'number', min: '0', step: '1', inputmode: 'numeric', value: current?.books !== undefined ? String(current.books) : '', placeholder: 'none' });
  const pages = h('input', { id: 'goal-pages', type: 'number', min: '0', step: '100', inputmode: 'numeric', value: current?.pages !== undefined ? String(current.pages) : '', placeholder: 'none' });
  const message = h('p', { class: 'form-error', role: 'alert' });
  const form = h(
    'details',
    { class: 'goal-form' },
    h('summary', null, p ? `Change the goal for ${year}` : `Set a goal for ${year}`),
    h(
      'form',
      {
        onsubmit: async (e: Event) => {
          e.preventDefault();
          const built = goalLines(year, asOf, current, books.value, pages.value);
          if (!built.ok) {
            message.textContent = built.error;
            return;
          }
          if (built.lines.length === 0) {
            message.textContent = 'Nothing changed.';
            return;
          }
          const r = await app.write(built.lines, `Goal for ${year}`);
          if (!r.ok) message.textContent = r.error;
        },
      },
      h('label', { for: 'goal-books' }, 'Books (finished readings, rereads included)'),
      books,
      h('label', { for: 'goal-pages' }, 'Pages'),
      pages,
      h('p', { class: 'hint' }, 'Leave a field empty to have no goal of that kind.'),
      message,
      h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button primary' }, 'Save goal')),
    ),
  );
  return section(`Goal ${year}`, p?.books ? row(p.books, 'books') : null, p?.pages ? row(p.pages, 'pages') : null, form);
}

export function statsView(app: AppContext): HTMLElement {
  const { state, asOf } = app.model!;
  const all = stats(state);
  const years = all.years.map((y) => y.year).sort((a, b) => b - a);
  if (ui.year !== 'all' && !years.includes(Number(ui.year))) ui.year = 'all';
  const s = ui.year === 'all' ? all : stats(state, { year: Number(ui.year) });
  const t = s.totals;
  const rating = (r: number | null) => (r === null ? '-' : String(r));

  const yearSel = h(
    'select',
    { 'aria-label': 'Year', onchange: (e: Event) => { ui.year = (e.target as HTMLSelectElement).value; app.refresh(); } },
    h('option', { value: 'all', selected: ui.year === 'all' }, 'All years'),
    years.map((y) => h('option', { value: String(y), selected: String(y) === ui.year }, String(y))),
  );

  const tiles = h(
    'div',
    { class: 'tiles' },
    [
      ['books read', t.booksFinished],
      ['readings', t.readingsFinished],
      ['pages', t.pages.toLocaleString('en')],
      ['abandoned', t.booksAbandoned],
      ['average rating', rating(t.avgRatingBooks)],
      ['pace', s.pace === null ? '-' : `${s.pace} p/month`],
    ].map(([label, value]) => h('div', { class: 'tile' }, h('div', { class: 'tile-value' }, String(value)), h('div', { class: 'tile-label' }, String(label)))),
  );

  // Monthly: the selected year, or the last 24 months up to today.
  const byPeriod = new Map(s.v2.monthly.map((m) => [m.period, m]));
  const end = ui.year === 'all' ? asOf.slice(0, 7) : `${ui.year}-12`;
  const start = ui.year === 'all' ? addMonths(end, -23) : `${ui.year}-01`;
  const months: string[] = [];
  for (let p = start; p <= end; p = addMonths(p, 1)) months.push(p);
  const monthly = barChart(
    months.map((p) => ({ label: p.slice(5) === '01' || months.length <= 12 ? p.slice(2).replace('-', '/') : p.slice(5), value: byPeriod.get(p)?.finished ?? 0, title: `${p}: ${byPeriod.get(p)?.finished ?? 0} finished, ${byPeriod.get(p)?.pages ?? 0} pages` })),
    { caption: ui.year === 'all' ? 'Books finished per month, last 24 months' : `Books finished per month in ${ui.year}` },
  );
  const pages = barChart(
    months.map((p) => ({ label: p.slice(5), value: byPeriod.get(p)?.pages ?? 0 })),
    { caption: 'Pages per month', unit: 'pages' },
  );
  const ratings = barChart(s.v2.ratingDistribution.map((r) => ({ label: r.key, value: r.value })), { caption: 'Ratings' });
  const perYear = barChart(
    [...all.years].sort((a, b) => a.year - b.year).map((y) => ({ label: String(y.year), value: y.booksFinished })),
    { caption: 'Books read per year' },
  );
  const pileAge = barChart(s.v2.pileAge.map((r) => ({ label: r.key.replace(' months', 'm').replace(' years', 'y').replace('under ', '<').replace('over ', '>').replace(' to ', '-'), value: r.value, title: `${r.key}: ${r.value}` })), { caption: 'Age of the books in the pile' });

  const topAuthors = s.v2.topAuthors.slice(0, 10);
  const oldest = s.v2.oldestInPile;
  const lists = s.v2.lists;

  return h(
    'div',
    { class: 'view' },
    h('h1', null, 'Statistics'),
    h('div', { class: 'controls' }, yearSel),
    tiles,
    goalSection(app, ui.year === 'all' ? yearOf(asOf) : Number(ui.year)),
    section('By month', monthly, pages),
    section('Ratings', s.v2.ratingDistribution.some((r) => r.value > 0) ? ratings : empty('No ratings yet.')),
    ui.year === 'all' && all.years.length > 1 ? section('By year', perYear) : null,
    section(
      'Reading habits',
      h(
        'dl',
        { class: 'facts' },
        h('dt', null, 'Days to finish (median)'),
        h('dd', null, s.v2.daysToFinish.median === null ? '-' : String(s.v2.daysToFinish.median)),
        h('dt', null, 'Pages per day (median)'),
        h('dd', null, s.v2.pagesPerDay.median === null ? '-' : String(s.v2.pagesPerDay.median)),
        h('dt', null, 'Books in the pile'),
        h('dd', null, `${s.pool.available}${s.pool.meanDaysInPool === null ? '' : `, waiting ${s.pool.meanDaysInPool} days on average`}`),
      ),
    ),
    topAuthors.length ? section('Top authors', h('ol', { class: 'plain' }, topAuthors.map((a) => h('li', null, `${a.key}: ${a.value} read, ${a.pages} pages`)))) : null,
    section('The pile', pileAge, oldest.length ? h('p', { class: 'muted' }, 'Waiting the longest:') : null, h('ol', { class: 'plain' }, oldest.map((b) => h('li', null, h('a', { href: bookHref(b.id) }, b.title), ` since ${b.addedOn} (${Math.round(b.days / 30)} months)`)))),
    lists.length ? section('Lists', h('ul', { class: 'plain' }, lists.map((l) => h('li', null, h('a', { href: listHref(l.list) }, l.title), `: ${l.done} / ${l.total}`)))) : null,
    s.pool.loansDueSoon.length ? section('Loans due soon', h('ul', { class: 'plain' }, s.pool.loansDueSoon.map((l) => h('li', null, h('a', { href: bookHref(l.id) }, l.title), ` due ${l.due}`)))) : null,
    h('p', { class: 'muted' }, `As of ${asOf}.`),
  );
}
