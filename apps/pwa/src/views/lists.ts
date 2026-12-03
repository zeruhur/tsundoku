import { findBook, findList, progress } from '@zeruhur/tsundoku-core';
import { bookRow, empty, listHref, stateBadge } from '../components';
import { progressBar } from '../charts';
import type { AppContext } from '../context';
import { h } from '../dom';

const ui = { all: false };

export function listsView(app: AppContext): HTMLElement {
  const state = app.model!.state;
  const lists = state.lists.filter((l) => ui.all || l.status === 'open');
  const rows = h('div', { class: 'rows' });
  for (const l of lists) {
    const p = progress(l, state);
    rows.append(
      h(
        'a',
        { class: 'list-row', href: listHref(l.id) },
        h('div', { class: 'book-title' }, l.title, l.status === 'archived' ? h('span', { class: 'badge' }, 'archived') : null),
        l.note ? h('div', { class: 'book-meta' }, l.note) : null,
        h('div', { class: 'book-meta' }, `${p.label} read${p.reading.length ? `, ${p.reading.length} being read` : ''}`),
        progressBar(p.done.length, p.total, `${l.title}: ${p.label}`),
      ),
    );
  }
  const toggle = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui.all, onchange: (e: Event) => { ui.all = (e.target as HTMLInputElement).checked; app.refresh(); } }), ' show archived lists');
  return h('div', { class: 'view' }, h('h1', null, 'Lists'), toggle, lists.length ? rows : empty(state.lists.length ? 'No open lists.' : 'No lists yet. Create one with "tsdku list new".'));
}

export function listView(app: AppContext, id: string): HTMLElement {
  const state = app.model!.state;
  const list = findList(state, id);
  if (!list) return h('div', { class: 'view' }, h('h1', null, 'List not found'), empty(`There is no list "${id}".`));
  const p = progress(list, state);
  const members = h('ol', { class: 'rows numbered' });
  for (const mid of list.members) {
    const b = findBook(state, mid);
    if (b) members.append(h('li', null, bookRow(app, b, h('div', null, stateBadge(b)))));
  }
  const toGet = p.toRead.wanted.map((x) => findBook(state, x)?.title ?? x);
  return h(
    'div',
    { class: 'view' },
    h('p', null, h('a', { href: '#/lists' }, 'Lists')),
    h('h1', null, list.title),
    list.note ? h('p', null, list.note) : null,
    h('p', { class: 'muted' }, `${p.label} read${list.status === 'archived' ? ` · archived${list.archivedOn ? ` on ${list.archivedOn}` : ''}` : ''}`),
    progressBar(p.done.length, p.total, `${list.title}: ${p.label}`),
    list.members.length ? members : empty('No books in this list yet.'),
    toGet.length ? h('p', { class: 'muted' }, `Still to get: ${toGet.join(', ')}`) : null,
  );
}
