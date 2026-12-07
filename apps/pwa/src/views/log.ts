import { bookHref, empty, listHref } from '../components';
import type { AppContext } from '../context';
import { h } from '../dom';
import { logEntries } from '../log';

const PAGE = 100;
const ui = { shown: PAGE, text: '' };

export function logView(app: AppContext): HTMLElement {
  const { events, state } = app.model!;
  const all = logEntries(events, state);
  const body = h('div', null);
  const render = () => {
    const q = ui.text.trim().toLowerCase();
    const rows = q ? all.filter((e) => e.title.toLowerCase().includes(q) || e.action.toLowerCase().includes(q) || (e.note ?? '').toLowerCase().includes(q)) : all;
    const shown = rows.slice(0, ui.shown);
    const list = h('div', { class: 'log' });
    let month = '';
    for (const e of shown) {
      const m = e.date ? e.date.slice(0, 7) : 'no date';
      if (m !== month) {
        month = m;
        list.append(h('h2', { class: 'log-month' }, m));
      }
      list.append(
        h(
          'div',
          { class: 'log-row' },
          h('span', { class: 'log-date' }, e.date ? e.date.slice(8) : ''),
          h('span', { class: 'log-text' }, e.target.kind === 'book' || e.target.kind === 'list' ? h('a', { href: e.target.kind === 'book' ? bookHref(e.target.id) : listHref(e.target.id) }, e.title) : h('strong', {}, e.title), ` ${e.action}`, e.note ? h('span', { class: 'note' }, ` · ${e.note}`) : null),
        ),
      );
    }
    const more = rows.length > shown.length ? h('button', { type: 'button', class: 'button', onclick: () => { ui.shown += PAGE; render(); } }, `Show more (${rows.length - shown.length} left)`) : null;
    body.replaceChildren(rows.length ? list : empty('No events.'), ...(more ? [more] : []));
  };
  const search = h('input', { type: 'search', value: ui.text, placeholder: 'Search the log', 'aria-label': 'Search the log', oninput: (e: Event) => { ui.text = (e.target as HTMLInputElement).value; ui.shown = PAGE; render(); } });
  render();
  return h('div', { class: 'view' }, h('h1', null, 'Log'), h('div', { class: 'controls' }, search), body);
}
