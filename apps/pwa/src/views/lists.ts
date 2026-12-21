import {createList} from '../create-list';
import {launchPlan, readNext} from './plan';
import { listOrders, loadListOrder, saveListOrder, sortLists, type ListOrder } from '../appearance';
import { exportList, findBook, findList, progress, type ListExportFormat, type ReadingList } from '@zeruhur/tsundoku-core';
import { listLine, move, suggestListId } from '../actions';
import { bookRow, empty, listHref, stateBadge } from '../components';
import { progressBar } from '../charts';
import type { AppContext } from '../context';
import { download, h } from '../dom';

const ui = {
  all: false,
  /** An order being edited by drag, not saved yet. */
  order: null as { list: string; ids: string[] } | null,
  newTitle: '',
  newId: '',
  newNote: '',
};

function newListForm(app: AppContext): HTMLElement {
  const message = h('p', { class: 'form-error', role: 'alert' });
  const taken = app.model!.state.lists.map((l) => l.id);
  const id = h('input', { id: 'list-id', type: 'text', value: ui.newId, placeholder: ui.newTitle ? suggestListId(ui.newTitle, taken) : 'from the title', autocapitalize: 'off', spellcheck: 'false', autocomplete: 'off', oninput: (e: Event) => void (ui.newId = (e.target as HTMLInputElement).value) });
  const title = h('input', {
    id: 'list-title',
    type: 'text',
    value: ui.newTitle,
    required: true,
    autocomplete: 'off',
    oninput: (e: Event) => {
      ui.newTitle = (e.target as HTMLInputElement).value;
      id.placeholder = ui.newTitle ? suggestListId(ui.newTitle, taken) : 'from the title';
    },
  });
  const note = h('input', { id: 'list-note', type: 'text', value: ui.newNote, autocomplete: 'off', oninput: (e: Event) => void (ui.newNote = (e.target as HTMLInputElement).value) });
  return h(
    'details',
    { class: 'new-list' },
    h('summary', null, 'New list'),
    h(
      'form',
      {
        class: 'settings-form',
        onsubmit: async (e: Event) => {
          e.preventDefault();
          const error = await createList(app, ui.newTitle, ui.newId, ui.newNote);
          if (error) message.textContent = error;
          else Object.assign(ui, { newTitle: '', newId: '', newNote: '' });
        },
      },
      h('label', { for: 'list-title' }, 'Title'),
      title,
      h('label', { for: 'list-id' }, 'Id'),
      id,
      h('label', { for: 'list-note' }, 'Note'),
      note,
      h('p', { class: 'hint' }, 'Add books from their page, or make a list from a filter in the Pile.'),
      message,
      h('div', { class: 'buttons' }, h('button', { type: 'submit', class: 'button primary' }, 'Create')),
    ),
  );
}

export function listsView(app: AppContext): HTMLElement {
  const state = app.model!.state;
  const order = loadListOrder(app.storage);
  const lists = sortLists(state.lists.filter((l) => ui.all || l.status === 'open'), order);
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
  return h('div', { class: 'view' }, h('h1', null, 'Journeys'),
    h('div', {class:'journey-launch'},
      h('h2',null,app.planner.draft ? 'Your unfinished plan' : 'Plan your reading'),
      h('p',null,app.planner.draft ? (app.planner.draft.title || 'Untitled') + ' · ' + app.planner.draft.ids.length + ' books' : 'Follow a theme or choose books for the months ahead.'),
      h('div',{class:'buttons'},
        app.planner.draft ? h('a',{href:'#/plan',class:'button primary'},'Resume draft') : null,
        launchPlan(app,'path'),launchPlan(app,'season'))),
    h('div', { class: 'journey-launch' }, h('h2', null, 'Reading recipes'),
      h('p', null, 'Create reusable rules for choosing your next books.'),
      h('a', { class: 'button', href: '#/recipes' }, app.recipeEditor.draft ? 'Resume recipe draft' : 'Manage recipes')),
    h('h2',null,'My lists'),
    h('div', { class: 'list-tools' },
      h('select', { 'aria-label': 'Sort lists', onchange: (e: Event) => { saveListOrder(app.storage, (e.target as HTMLSelectElement).value as ListOrder); app.refresh(); } },
        listOrders.map(([v, t]) => h('option', { value: v, selected: v === order }, t))),
      toggle),
    lists.length ? rows : empty(state.lists.length ? 'No open lists.' : 'No lists yet.'), newListForm(app));
}

/**
 * Drag to reorder with the pointer (mouse and touch) on the handle of a row,
 * or with the arrow keys on the focused handle. The order is saved as one
 * `=` line with every member (SPEC 8.8) when the user confirms it.
 */
function sortable(container: HTMLElement, onChange: (from: number, to: number) => void): void {
  container.addEventListener('pointerdown', (e: PointerEvent) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>('.drag-handle');
    if (!handle || e.button !== 0) return;
    const row = handle.closest<HTMLElement>('li')!;
    const items = () => [...container.children] as HTMLElement[];
    const from = items().indexOf(row);
    e.preventDefault();
    row.classList.add('dragging');
    // Listen on the window: moving the row in the document drops a pointer capture.
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const others = items().filter((x) => x !== row);
      const before = others.find((x) => {
        const r = x.getBoundingClientRect();
        return ev.clientY < r.top + r.height / 2;
      });
      if (before) {
        if (row.nextElementSibling !== before) container.insertBefore(row, before);
      } else if (container.lastElementChild !== row) container.append(row);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      row.classList.remove('dragging');
      const to = items().indexOf(row);
      if (to !== from) onChange(from, to);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
  container.addEventListener('keydown', (e: KeyboardEvent) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>('.drag-handle');
    if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const from = [...container.children].indexOf(handle.closest('li')!);
    const to = from + (e.key === 'ArrowUp' ? -1 : 1);
    if (to >= 0 && to < container.children.length) onChange(from, to);
  });
}

function editForm(app: AppContext, list: ReadingList): HTMLElement {
  const message = h('p', { class: 'form-error', role: 'alert' });
  const title = h('input', { id: 'edit-title', type: 'text', value: list.title, required: true, autocomplete: 'off' });
  const note = h('input', { id: 'edit-note', type: 'text', value: list.note ?? '', autocomplete: 'off' });
  const write = async (built: ReturnType<typeof listLine>, label: string) => {
    const r = built.ok ? await app.write([built.line], label) : built;
    if (!r.ok) message.textContent = r.error;
  };
  const date = app.model!.asOf;
  return h(
    'details',
    null,
    h('summary', null, 'Edit the list'),
    h(
      'form',
      {
        class: 'settings-form',
        onsubmit: (e: Event) => {
          e.preventDefault();
          // A note is replaced only when one is given (SPEC 8.2).
          void write(listLine(list.id, date, { kind: 'rename', title: title.value }, note.value !== (list.note ?? '') ? note.value : undefined), `Rename the list ${list.title}`);
        },
      },
      h('label', { for: 'edit-title' }, 'Title'),
      title,
      h('label', { for: 'edit-note' }, 'Note'),
      note,
      message,
      h(
        'div',
        { class: 'buttons' },
        h('button', { type: 'submit', class: 'button primary' }, 'Save'),
        list.status === 'open'
          ? h('button', { type: 'button', class: 'button', onclick: () => void write(listLine(list.id, date, { kind: 'archive' }), `Archive the list ${list.title}`) }, 'Archive')
          : h('button', { type: 'button', class: 'button', onclick: () => void write(listLine(list.id, date, { kind: 'reopen' }), `Reopen the list ${list.title}`) }, 'Reopen'),
      ),
    ),
  );
}

export function listView(app: AppContext, id: string): HTMLElement {
  const state = app.model!.state;
  const list = findList(state, id);
  if (!list) return h('div', { class: 'view' }, h('h1', null, 'List not found'), empty(`There is no list "${id}".`));
  if (ui.order && (ui.order.list !== list.id || ui.order.ids.length !== list.members.length || ui.order.ids.some((m) => !list.members.includes(m)))) ui.order = null;
  const order = ui.order?.ids ?? list.members;
  const changed = ui.order !== null && order.some((m, i) => m !== list.members[i]);
  const p = progress(list, state);
  const message = h('p', { class: 'form-error', role: 'alert' });

  const members = h('ol', { class: 'rows numbered sortable' });
  order.forEach((mid, i) => {
    const b = findBook(state, mid);
    if (!b) return;
    members.append(
      h(
        'li',
        null,
        h(
          'div',
          { class: 'member' },
          h('button', { type: 'button', class: 'drag-handle', title: 'Drag, or use the arrow keys, to move', 'aria-label': `Move ${b.title}, position ${i + 1} of ${order.length}` }, '⠿'),
          bookRow(app, b, h('div', null, stateBadge(b))),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-button',
              title: 'Remove from the list',
              'aria-label': `Remove ${b.title} from the list`,
              onclick: async () => {
                const built = listLine(list.id, app.model!.asOf, { kind: 'remove', ids: [b.id] });
                const r = built.ok ? await app.write([built.line], `Remove ${b.title} from the list ${list.title}`) : built;
                if (!r.ok) message.textContent = r.error;
              },
            },
            '×',
          ),
        ),
      ),
    );
  });
  sortable(members, (from, to) => {
    ui.order = { list: list.id, ids: move(order, from, to) };
    app.refresh();
    // Keep the keyboard on the moved book.
    (document.querySelectorAll<HTMLElement>('.sortable .drag-handle')[to])?.focus();
  });

  const saveOrder = changed
    ? h(
        'div',
        { class: 'buttons sticky-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'button primary',
            onclick: async () => {
              const built = listLine(list.id, app.model!.asOf, { kind: 'order', ids: order });
              const r = built.ok ? await app.write([built.line], `Reorder the list ${list.title}`) : built;
              if (!r.ok) message.textContent = r.error;
              else {
                ui.order = null;
                app.refresh();
              }
            },
          },
          'Save the order',
        ),
        h('button', { type: 'button', class: 'button', onclick: () => { ui.order = null; app.refresh(); } }, 'Undo'),
      )
    : null;

  const toGet = p.toRead.wanted.map((x) => findBook(state, x)?.title ?? x);
  return h(
    'div',
    { class: 'view' },
    h('p', null, h('a', { href: '#/journeys' }, 'Journeys')),
    h('h1', null, list.title),
    list.note ? h('p', null, list.note) : null,
    h('p', { class: 'muted' }, `${p.label} read${list.status === 'archived' ? ` · archived${list.archivedOn ? ` on ${list.archivedOn}` : ''}` : ''}`),
    progressBar(p.done.length, p.total, `${list.title}: ${p.label}`),
    message,
    list.members.length ? h('div',{class:'buttons'},readNext(app,list.id),launchPlan(app,'path',list.id),launchPlan(app,'season',list.id)) : null,
    saveOrder,
    list.members.length ? members : empty('No books in this list yet. Add them from their page.'),
    toGet.length ? h('p', { class: 'muted' }, `Still to get: ${toGet.join(', ')}`) : null,
    exportButtons(app, list),
    editForm(app, list),
  );
}

/** Export of one list (SPEC 14.3): built in the browser from the data on screen. */
function exportButtons(app: AppContext, list: ReadingList): HTMLElement {
  const save = (format: ListExportFormat) => {
    const r = exportList(app.model!.state, list.id, format);
    if (r) download(r.fileName, format === 'csv' ? 'text/csv' : 'text/markdown', r.text);
  };
  return h(
    'section',
    { class: 'list-export' },
    h('h2', null, 'Export'),
    h('p', { class: 'hint' }, 'Markdown to read or share (the books as a checklist), CSV for a spreadsheet.'),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'button', onclick: () => save('markdown') }, 'Markdown'),
      h('button', { type: 'button', class: 'button', onclick: () => save('csv') }, 'CSV'),
    ),
  );
}
