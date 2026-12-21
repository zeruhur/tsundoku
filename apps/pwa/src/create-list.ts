import type { AppContext } from './context';
import { listLine, suggestListId } from './actions';
import { listHref } from './components';

/** Creates a list, optionally with members (SPEC 8.1, 8.6). Returns an error or null. */
export async function createList(app: AppContext, title: string, id: string, note: string, members: string[] = []): Promise<string | null> {
  const state = app.model!.state;
  const listId = id.trim() || suggestListId(title, state.lists.map((l) => l.id));
  const date = app.model!.asOf;
  const create = listLine(listId, date, { kind: 'new', title }, note);
  if (!create.ok) return create.error;
  const lines = [create.line];
  if (members.length > 0) {
    const add = listLine(listId, date, { kind: 'add', ids: members });
    if (!add.ok) return add.error;
    lines.push(add.line);
  }
  const r = await app.write(lines, `New list ${title.trim()}`);
  if (!r.ok) return r.codes.includes('E_DUPLICATE_LIST') ? `${r.error}: choose another id` : r.error;
  location.hash = listHref(listId);
  return null;
}
