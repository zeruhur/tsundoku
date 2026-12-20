import {
  generate, formatCondition, type Book, type Condition, type GenerateOptions,
  type GenerateResult, type QueueItem, type Recipe, type State,
} from '@zeruhur/tsundoku-core';
import type { KeyValueStorage } from './settings';

export const durations = ['1m', '3m', '6m', '1y'];
const key = 'tsundoku.next';

export function forgetPreferences(storage: KeyValueStorage) {
  storage.removeItem(key);
}

export function similar(book: Book): Condition[] {
  return [
    ...book.tags.map((value): Condition => ({ kind: 'tag', value, negate: false })),
    ...book.effectiveMoods.map(({ mood }): Condition => ({ kind: 'mood', value: mood, negate: false })),
  ];
}

export function explain(item: QueueItem, book: Book, mode: Recipe['mode']): string {
  if (mode === 'ordered') return 'In recipe order.';
  const draw = mode === 'drawn' ? 'Weighted draw. ' : '';
  const factor = Object.entries(item.factors).find(([name, value]) => value > 1 && /^(mood|prefer):/.test(name));
  if (factor) return draw + 'Matches ' + factor[0].split(':').slice(1).join(' · ') + '.';
  if (book.status === 'loan' && book.due) return draw + 'On loan, due ' + book.due + '.';
  if (book.status === 'owned' && book.addedOn) return draw + 'In your library since ' + book.addedOn.slice(0, 4) + '.';
  return draw + (item.reread ? 'Available to read again.' : 'Matches your recipe.');
}

/** Private to one active library. Only recipe and duration survive a page reload. */
export class Selection {
  kind: 'next' | 'season' = 'next';
  recipe = 'default';
  season = '3m';
  mood = '';
  prefer = '';
  avoid = '';
  advanced = false;
  busy = false;
  failure?: { id: string; message: string };
  picks: string[] = [];
  pins = new Set<string>();
  dismissed = new Set<string>();
  refinements: Condition[] = [];
  different: Condition[] = [];
  surprise = '';
  notice = '';
  private seed = '';
  private slots: (string | null)[] = [];

  constructor(readonly source: string, private storage: KeyValueStorage, private random = () => Math.random().toString(36).slice(2, 12)) {
    try {
      const prefs = JSON.parse(storage.getItem(key) ?? '{}')[source];
      if (typeof prefs?.recipe === 'string') this.recipe = prefs.recipe;
      if (durations.includes(prefs?.season)) this.season = prefs.season;
    } catch { /* Missing or damaged preferences have no effect on the library. */ }
  }

  remember() {
    try {
      const prefs = JSON.parse(this.storage.getItem(key) ?? '{}');
      this.storage.setItem(key, JSON.stringify({ ...prefs, [this.source]: { recipe: this.recipe, season: this.season } }));
    } catch { /* The session still works with storage disabled. */ }
  }

  reset() {
    delete this.failure;
    this.picks = [];
    this.pins.clear();
    this.dismissed.clear();
    this.refinements = [];
    this.seed = '';
    this.notice = '';
    this.round();
  }

  round() {
    this.different = [];
    this.surprise = '';
    this.slots = this.picks.map((id) => this.pins.has(id) ? id : null);
  }

  dismiss(id?: string) {
    this.round();
    this.slots = this.picks.map((pick) => {
      if (this.pins.has(pick) || (id && pick !== id)) return pick;
      this.dismissed.add(pick);
      return null;
    });
  }

  refine(cond: Condition) {
    this.round();
    const label = formatCondition(cond);
    const i = this.refinements.findIndex((c) => formatCondition(c) === label);
    if (i < 0) this.refinements.push(cond);
    else this.refinements.splice(i, 1);
  }

  vary(books: Book[]) {
    this.round();
    const authors = new Set(books.flatMap((b) => b.author));
    const tags = new Set(books.flatMap((b) => b.tags));
    for (const value of authors) this.different.push({ kind: 'author', value, negate: false });
    for (const value of tags) this.different.push({ kind: 'tag', value, negate: false });
  }

  draw() {
    this.round();
    this.surprise = this.random();
  }

  run(state: State, recipe: Recipe, options: GenerateOptions): GenerateResult {
    const opts = { ...options };
    if (recipe.mode === 'drawn' && recipe.seed === undefined) opts.seed = this.seed ||= this.random();
    if (opts.kind !== 'next') return generate(state, recipe, opts);
    if (this.surprise) {
      recipe = { ...recipe, mode: 'drawn' };
      opts.seed = this.surprise;
    }
    opts.session = { dismissed: [...this.dismissed], slots: this.slots };
    opts.prefer = [...(opts.prefer ?? []), ...this.refinements.map((c) => [c])];
    if (this.different.length) opts.avoid = [...(opts.avoid ?? []), this.different];
    const result = generate(state, recipe, opts);
    this.picks = result.queue.map((q) => q.id);
    const invalid = [...this.pins].filter((id) => !this.picks.includes(id));
    for (const id of invalid) this.pins.delete(id);
    this.notice = invalid.length ? 'No longer eligible, unpinned: ' + invalid.join(', ') : '';
    this.slots = this.picks.slice();
    return result;
  }
}
