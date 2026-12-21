import { CONFIG } from './config.js';
import { addDuration, compareDates, diffDays, durationInMonths, subtractDuration, type Duration } from './dates.js';
import { rngFromSeed } from './prng.js';
import { oppositeMood } from './book.js';
import { resolveMoodTerm } from './moods.js';
import { evalCondition, formatCondition, matchesLine, passesFilterLine, passesFilters, type Condition, type Recipe, type SequenceRule, type WeightSpec } from './recipes.js';
import { effectiveLength, finishedCount, isReread, lastFinished, lastRating } from './state.js';
import type { DerivedMoodTerm } from './tokens.js';
import type { Book, MoodConfig, State } from './types.js';

export type GenerateKind = 'next' | 'season' | 'path';

export interface GenerateOptions {
  kind: GenerateKind;
  /** Mood terms (SPEC 11.4): preset names, derived terms, mood words. Unknown terms are ignored. */
  mood?: string[];
  /** Extra soft filters (`--prefer`, `--avoid`, SPEC 11.5), added to the recipe's. */
  prefer?: Condition[][];
  avoid?: Condition[][];
  /** Length of a `season`, in months. */
  months?: number;
  /** Window for the pace (default 6 months). */
  window?: Duration;
  /** Overrides the recipe's seed for `drawn`. */
  seed?: string;
  /** Reference date; defaults to `state.asOf`. */
  asOf?: string;
  /** Pace to use when there is no history (pages per month). Default 500. */
  pace?: number;
  /** Explicit seasonal plan, independent of the historical pace. */
  paceOverride?: number;
  /** Total pages set aside across the entire season. */
  reservePages?: number;
  /** Number of candidates for `next` (default 3). */
  count?: number;
  /** Transient Next choices. Slots are zero-based, with null for an open slot. */
  session?: { dismissed: readonly string[]; slots: readonly (string | null)[] };
}

export interface QueueItem {
  id: string;
  title: string;
  author: string[];
  pages?: number;
  score: number;
  /** Factor of every weight and mood term that changed the score. */
  factors: Record<string, number>;
  reread: boolean;
}

export interface DroppedRule {
  rule: string;
  /** 1-based queue position at which the rule was dropped. */
  position: number;
}

export interface Pace {
  pagesPerMonth: number;
  source: 'history' | 'given' | 'default' | 'override';
}

export interface GenerateResult {
  kind: GenerateKind;
  recipe: string;
  mode: Recipe['mode'];
  asOf: string;
  queue: QueueItem[];
  /** Counts for the interactive Next view only, before and after dismissals. */
  selection?: { eligible: number; remaining: number; blockedBySeries: number };
  droppedRules: DroppedRule[];
  /** Seed used for `drawn`. */
  seed?: string;
  pace?: Pace;
  /** For `season`: pages to fill and pages in the queue. */
  targetPages?: number;
  totalPages?: number;
  warnings: string[];
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Median effective length of the pool (available books), used for books without a length (SPEC 10.2). */
export function poolMedianPages(state: State): number {
  const pool = state.books.filter((b) => b.state === 'available' && effectiveLength(b) !== undefined).map((b) => effectiveLength(b)!);
  return median(pool) ?? CONFIG.fallbackPages;
}

/**
 * Pages per month over the window ending at `asOf` (SPEC 4.6). Uses effective
 * length (SPEC 10.2). Returns null when the window has no finished reading
 * with a known length.
 */
export function computePace(state: State, window: Duration = CONFIG.defaultPaceWindow, asOf = state.asOf): number | null {
  const start = subtractDuration(asOf, window);
  const med = poolMedianPages(state);
  let sum = 0;
  let withPages = 0;
  for (const b of state.books) {
    for (const r of b.readings) {
      if (r.outcome !== 'finished' || r.end === null || r.end <= start || r.end > asOf) continue;
      const len = effectiveLength(b);
      if (len !== undefined) withPages++;
      sum += len ?? med;
    }
  }
  if (withPages === 0) return null;
  return sum / durationInMonths(window);
}

/** The preview and the editor use the same pace, including fractional history. */
export function seasonBudget(state: State, opts: Omit<GenerateOptions, 'kind'>) {
  const { paceOverride, pace: fallback, reservePages = 0, months = 1 } = opts;
  for (const n of [paceOverride, fallback]) {
    if (n !== undefined && (!Number.isFinite(n) || n <= 0)) throw new RangeError('Pace must be positive and finite.');
  }
  if (!Number.isSafeInteger(reservePages) || reservePages < 0) throw new RangeError('Reserve whole pages, zero or more.');
  const history = paceOverride === undefined ? computePace(state, opts.window, opts.asOf) : null;
  let pace: Pace;
  if (paceOverride !== undefined) pace = { pagesPerMonth: paceOverride, source: 'override' };
  else if (history !== null) pace = { pagesPerMonth: history, source: 'history' };
  else if (fallback !== undefined) pace = { pagesPerMonth: fallback, source: 'given' };
  else pace = { pagesPerMonth: CONFIG.defaultPace, source: 'default' };
  const total = pace.pagesPerMonth * months;
  if (!Number.isFinite(total)) throw new RangeError('Season budget is too large.');
  return { pace, total, reserved: reservePages, target: Math.max(0, total - reservePages) };
}

const norm = (a: string) => a.trim().toLowerCase();

interface Context {
  asOf: string;
  moods: MoodConfig;
  /** Author -> most recent finished reading date, over every book. */
  authorLastFinished: Map<string, string>;
  /** Author -> ids of books with a finished reading. */
  authorFinishedBooks: Map<string, Set<string>>;
}

function buildContext(state: State, asOf: string): Context {
  const authorLastFinished = new Map<string, string>();
  const authorFinishedBooks = new Map<string, Set<string>>();
  for (const b of state.books) {
    const last = lastFinished(b);
    if (last === undefined) continue;
    for (const a of b.author.map(norm)) {
      const prev = authorLastFinished.get(a);
      if (prev === undefined || last > prev) authorLastFinished.set(a, last);
      if (!authorFinishedBooks.has(a)) authorFinishedBooks.set(a, new Set());
      authorFinishedBooks.get(a)!.add(b.id);
    }
  }
  return { asOf, moods: state.moods, authorLastFinished, authorFinishedBooks };
}

/** Factor of one weight for one book (SPEC 4.3). 1 when the book lacks the data. */
export function weightFactor(w: WeightSpec, b: Book, ctx: Context): number {
  const since = (d: Duration) => subtractDuration(ctx.asOf, d);
  switch (w.name) {
    case 'loan-due': {
      if (b.status !== 'loan' || b.due === undefined) return 1;
      const limit = addDuration(ctx.asOf, w.duration ?? CONFIG.weights['loan-due'].duration!);
      return b.due <= limit ? w.factor : 1;
    }
    case 'age': {
      if (b.addedOn === null || b.addedOn > ctx.asOf) return 1;
      const years = diffDays(b.addedOn, ctx.asOf) / 365.2425;
      return Math.min(1 + CONFIG.ageIncrementPerYear * years, w.factor);
    }
    case 'recent-author': {
      const from = since(w.duration ?? CONFIG.weights['recent-author'].duration!);
      const hit = b.author.map(norm).some((a) => {
        const last = ctx.authorLastFinished.get(a);
        return last !== undefined && last > from && last <= ctx.asOf;
      });
      return hit ? w.factor : 1;
    }
    case 'recent-abandon': {
      const from = since(w.duration ?? CONFIG.weights['recent-abandon'].duration!);
      const hit = b.readings.some((r) => r.outcome === 'abandoned' && r.end !== null && r.end > from && r.end <= ctx.asOf);
      return hit ? w.factor : 1;
    }
    case 'reread': {
      if (!isReread(b)) return 1;
      const last = lastFinished(b);
      const from = since(w.duration ?? CONFIG.weights.reread.duration!);
      if (last === undefined || last > from) return 1;
      const rating = lastRating(b);
      return rating === undefined ? 1 : rating / CONFIG.rereadRatingDivisor;
    }
    case 'status':
      return CONFIG.statusFactors[b.status];
  }
}

/** Whether a book matches a derived term (SPEC 4.5): true, false (opposite) or null (no data). */
export function derivedMatch(term: DerivedMoodTerm, b: Book, ctx: Context): boolean | null {
  switch (term) {
    case 'short':
    case 'long': {
      const len = effectiveLength(b);
      if (len === undefined) return null;
      const isShort = len < CONFIG.shortLongThreshold;
      return term === 'short' ? isShort : !isShort;
    }
    case 'familiar':
    case 'new': {
      const familiar =
        finishedCount(b) >= 1 ||
        b.author.map(norm).some((a) => [...(ctx.authorFinishedBooks.get(a) ?? [])].some((id) => id !== b.id));
      return term === 'familiar' ? familiar : !familiar;
    }
  }
}

/**
 * Whether a book matches a mood word or derived term: true, false (it has the
 * opposite) or null (neither, or no data). Moods are the effective moods (SPEC 11.3).
 */
export function moodMatch(term: string, b: Book, ctx: Context): boolean | null {
  const r = resolveMoodTerm(term, { ...ctx.moods, presets: [] });
  if (r === null || r.kind === 'preset') return null;
  if (r.kind === 'derived') return derivedMatch(r.term, b, ctx);
  if (b.effectiveMoods.some((m) => m.mood === r.mood)) return true;
  const opposite = oppositeMood(ctx.moods.pairs, r.mood);
  return opposite !== undefined && b.effectiveMoods.some((m) => m.mood === opposite) ? false : null;
}

/** Soft filters for one generation: the recipe's lines plus the command line's (SPEC 11.5). */
export interface SoftFilters {
  prefer: Condition[][];
  avoid: Condition[][];
}

export function scoreBook(
  b: Book,
  recipe: Recipe,
  mood: string[],
  ctx: Context,
  soft: SoftFilters = { prefer: recipe.prefer, avoid: recipe.avoid },
): { score: number; factors: Record<string, number> } {
  let score = 1;
  const factors: Record<string, number> = {};
  const apply = (label: string, f: number) => {
    if (f === 1) return;
    factors[label] = (factors[label] ?? 1) * f;
    score *= f;
  };
  for (const w of recipe.weights) apply(w.name, weightFactor(w, b, ctx));
  // Mood (SPEC 11.4): a preset applies its prefer and avoid terms without
  // opposites; a word or derived term raises matches and lowers opposites.
  for (const term of mood) {
    const r = resolveMoodTerm(term, ctx.moods);
    if (r === null) continue;
    if (r.kind === 'preset') {
      for (const t of r.preset.prefer) if (moodMatch(t, b, ctx) === true) apply(`mood:${r.preset.name}:${t}`, CONFIG.mood.match);
      for (const t of r.preset.avoid) if (moodMatch(t, b, ctx) === true) apply(`mood:${r.preset.name}:-${t}`, CONFIG.mood.opposite);
      continue;
    }
    const label = r.kind === 'derived' ? r.term : r.mood;
    const m = moodMatch(label, b, ctx);
    apply(`mood:${label}`, m === null ? 1 : m ? CONFIG.mood.match : CONFIG.mood.opposite);
  }
  // Prefer and avoid (SPEC 11.5): each matching line counts once.
  for (const line of soft.prefer) if (matchesLine(line, b, ctx.moods)) apply(`prefer:${line.map(formatCondition).join(', ')}`, CONFIG.prefer.match);
  for (const line of soft.avoid) if (matchesLine(line, b, ctx.moods)) apply(`avoid:${line.map(formatCondition).join(', ')}`, CONFIG.prefer.opposite);
  return { score, factors };
}

interface Candidate {
  book: Book;
  score: number;
  factors: Record<string, number>;
  reread: boolean;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Ordered mode: missing values go last, ties broken by id. */
function orderCandidates(cands: Candidate[], recipe: Recipe, warnings: string[], state: State): Candidate[] {
  const order = recipe.order ?? { kind: 'key', key: 'added' };
  if (order.kind === 'list') {
    // Members in list order; non-members last, by id (SPEC 8.4).
    const list = state.lists.find((l) => l.id === order.list);
    if (!list) warnings.push(`unknown list "${order.list}" in "order: list"`);
    const pos = new Map((list?.members ?? []).map((id, i) => [id, i]));
    return [...cands].sort((x, y) => {
      const a = pos.get(x.book.id);
      const b = pos.get(y.book.id);
      if (a !== undefined && b !== undefined) return a - b;
      if (a !== undefined) return -1;
      if (b !== undefined) return 1;
      return cmpStr(x.book.id, y.book.id);
    });
  }
  if (order.kind === 'manual') {
    const byId = new Map(cands.map((c) => [c.book.id, c]));
    const out: Candidate[] = [];
    for (const id of order.ids) {
      const c = byId.get(id);
      if (c) out.push(c);
      else warnings.push(`"${id}" in the manual order is not in the pool after filters`);
    }
    return out;
  }
  if (order.key === 'series') {
    // By series id, then volume number; books without a series go last, by id (SPEC 10.4).
    return [...cands].sort((x, y) => {
      const a = x.book.series;
      const b = y.book.series;
      if (a === undefined && b === undefined) return cmpStr(x.book.id, y.book.id);
      if (a === undefined) return 1;
      if (b === undefined) return -1;
      if (a.id !== b.id) return cmpStr(a.id, b.id);
      if (a.number !== b.number) return a.number - b.number;
      return cmpStr(x.book.id, y.book.id);
    });
  }
  const key = (b: Book): string | number | undefined =>
    order.key === 'year' ? b.year : order.key === 'pages' ? effectiveLength(b) : (b.addedOn ?? undefined);
  return [...cands].sort((x, y) => {
    const a = key(x.book);
    const b = key(y.book);
    if (a === undefined && b !== undefined) return 1;
    if (b === undefined && a !== undefined) return -1;
    if (a !== undefined && b !== undefined && a !== b) return a < b ? -1 : 1;
    return cmpStr(x.book.id, y.book.id);
  });
}

function weightedOrder(cands: Candidate[]): Candidate[] {
  return [...cands].sort((x, y) => {
    if (x.score !== y.score) return y.score - x.score;
    const a = x.book.addedOn;
    const b = y.book.addedOn;
    if (a !== b) {
      if (a === null) return -1;
      if (b === null) return 1;
      return cmpStr(a, b);
    }
    return cmpStr(x.book.id, y.book.id);
  });
}

/** Efraimidis-Spirakis weighted sampling without replacement. */
function drawnOrder(cands: Candidate[], seed: string): Candidate[] {
  const rng = rngFromSeed(seed);
  const keyed = [...cands]
    .sort((x, y) => cmpStr(x.book.id, y.book.id))
    .map((c) => ({ c, key: Math.pow(rng(), 1 / c.score) }));
  keyed.sort((x, y) => y.key - x.key || cmpStr(x.c.book.id, y.c.book.id));
  return keyed.map((k) => k.c);
}

interface Rule {
  text: string;
  ok: (queue: Candidate[], c: Candidate) => boolean;
  quotaWindow?: number;
}

function toRule(r: SequenceRule, moods: MoodConfig): Rule {
  switch (r.kind) {
    case 'no-consecutive':
      return {
        text: `sequence: ${r.text}`,
        ok: (q, c) => {
          const prev = q[q.length - 1];
          return !(prev && evalCondition(r.cond, prev.book, moods) === true && evalCondition(r.cond, c.book, moods) === true);
        },
      };
    case 'alternate':
      return {
        text: `sequence: ${r.text}`,
        ok: (q, c) => {
          const prev = q[q.length - 1];
          if (!prev) return true;
          const get = (b: Book) => (r.field === 'language' ? b.language : b.status === 'unknown' ? undefined : b.status);
          const a = get(prev.book);
          const b = get(c.book);
          return a === undefined || b === undefined || a !== b;
        },
      };
    case 'every':
      return {
        text: `sequence: ${r.text}`,
        ok: (q, c) => {
          if (q.length + 1 < r.n) return true;
          const window = [...q.slice(q.length - (r.n - 1)), c];
          return window.some((x) => evalCondition(r.cond, x.book, moods) === true);
        },
      };
  }
}

function quotaRule(n: number, m: number): Rule {
  return {
    quotaWindow: m,
    text: `rereads: quota ${n}/${m}`,
    ok: (q, c) => {
      if (!c.reread) return true;
      const window = q.slice(Math.max(0, q.length - (m - 1)));
      return window.filter((x) => x.reread).length + 1 <= n;
    },
  };
}

/**
 * Builds the queue one book at a time (SPEC 4.1 step 6). When no candidate
 * satisfies every active rule, the weakest one (the last declared still
 * active) is dropped for the rest of the queue. `seriesOk` is a hard,
 * never-dropped filter (the series gate, SPEC 10.4): a book placed in the
 * queue counts as read for it, so it is recomputed every step.
 */
function buildQueue(
  ordered: Candidate[],
  rules: Rule[],
  done: (queue: Candidate[]) => boolean,
  seriesOk: (queue: Candidate[], c: Candidate) => boolean = () => true,
  slots: readonly (Candidate | undefined)[] = [],
): { queue: Candidate[]; dropped: DroppedRule[] } {
  const remaining = [...ordered];
  const active = [...rules];
  const queue: Candidate[] = [];
  const dropped: DroppedRule[] = [];
  while (remaining.length > 0 && !done(queue)) {
    const eligible = remaining.filter((c) => seriesOk(queue, c));
    if (eligible.length === 0) break;
    // Reserve later slots. If the pool runs out, close gaps from the left.
    const fixed = slots[queue.length];
    const later = slots.slice(queue.length + 1).filter((c): c is Candidate => !!c && remaining.includes(c));
    const reserved = fixed && remaining.includes(fixed);
    const choices = reserved ? [fixed] : later.length ? eligible.filter((c) => !later.includes(c)) : eligible;
    if (!choices.length) choices.push(later[0]!);
    // Check adjacent reserved picks too, so we can choose a compatible
    // replacement before weakening a sequence rule or a reread quota.
    const fits = (c: Candidate) => {
      if (!active.every((r) => r.ok(queue, c))) return false;
      if (reserved || !later.length) return true;
      // A pinned reread may be separated from this slot by an open slot.
      // Empty slots count toward window length but never as rereads.
      if (c.reread) {
        const rule = active.find((r) => r.quotaWindow);
        if (rule) {
          const planned = [...queue, c, ...slots.slice(queue.length + 1)];
          for (let i = queue.length + 1; i < planned.length && i < queue.length + rule.quotaWindow!; i++) {
            const pin = planned[i];
            if (!pin?.reread) continue;
            const window = planned.slice(Math.max(0, i - rule.quotaWindow! + 1), i);
            if (!rule.ok(window.filter((x): x is Candidate => !!x), pin)) return false;
          }
        }
      }
      const prefix = [...queue, c];
      for (const next of slots.slice(prefix.length)) {
        if (!next || next === c || !remaining.includes(next)) break;
        if (!active.every((r) => r.ok(prefix, next))) return false;
        prefix.push(next);
      }
      return true;
    };
    let idx = -1;
    for (;;) {
      idx = choices.findIndex(fits);
      if (idx >= 0 || active.length === 0) break;
      const rule = active.pop()!;
      dropped.push({ rule: rule.text, position: queue.length + 1 });
    }
    const chosen = choices[idx < 0 ? 0 : idx]!;
    queue.push(chosen);
    remaining.splice(remaining.indexOf(chosen), 1);
  }
  return { queue, dropped };
}

/**
 * The series gate (SPEC 10.4): a book is blocked when another book of the
 * same series with a lower volume number exists in the file and is not
 * `read` or `removed`. While building a queue (`season`, `path`), books
 * already placed count as read; `next` offers alternatives, not a queue.
 */
function seriesGate(state: State, recipe: Recipe, kind: GenerateKind): (queue: Candidate[], book: Book) => boolean {
  if (recipe.series === 'free') return () => true;
  return (queue, book) => {
    if (!book.series) return true;
    const { id, number } = book.series;
    const queuedIds = new Set(kind === 'next' ? [] : queue.map((x) => x.book.id));
    return !state.books.some((b) => b.series?.id === id && b.series.number < number && b.state !== 'read' && b.state !== 'removed' && !queuedIds.has(b.id));
  };
}

/** Books eligible for a list starter: every state except `removed` (SPEC 8.6). */
function starterPool(state: State): Book[] {
  return state.books.filter((b) => b.state !== 'removed');
}

/**
 * Ids matching one `filter:` line, ordered by year, then addedOn, then id
 * (`list new --from`, SPEC 8.6). Missing years go last; unknown addedOn sorts first.
 */
export function starterFromConditions(state: State, conditions: Condition[]): string[] {
  return starterPool(state)
    .filter((b) => passesFilterLine(conditions, b, state.moods))
    .sort((x, y) => {
      if (x.year !== y.year) {
        if (x.year === undefined) return 1;
        if (y.year === undefined) return -1;
        return x.year - y.year;
      }
      return compareDates(x.addedOn, y.addedOn) || cmpStr(x.id, y.id);
    })
    .map((b) => b.id);
}

/**
 * Ids matching a recipe's filters (`list new --from-recipe`, SPEC 8.6): its
 * order when the mode is `ordered`, otherwise score descending as in `weighted`.
 * No mood, no sequence rules, no capacity, no rereads directive.
 */
export function starterFromRecipe(state: State, recipe: Recipe, asOf = state.asOf): string[] {
  const ctx = buildContext(state, asOf);
  const cands: Candidate[] = starterPool(state)
    .filter((b) => passesFilters(recipe, b, state.moods))
    .map((b) => ({ book: b, ...scoreBook(b, recipe, [], ctx), reread: isReread(b) }));
  const ordered = recipe.mode === 'ordered' ? orderCandidates(cands, recipe, [], state) : weightedOrder(cands);
  return ordered.map((c) => c.book.id);
}

/** Generates a queue from the current state and a recipe (SPEC 4). Pure and deterministic. */
export function generate(state: State, recipe: Recipe, opts: GenerateOptions): GenerateResult {
  const asOf = opts.asOf ?? state.asOf;
  const mood = opts.mood ?? [];
  const warnings: string[] = [];
  const ctx = buildContext(state, asOf);

  // 1-2. Pool and filters.
  const pool = state.books.filter((b) => b.state === 'available');
  const filtered = pool.filter((b) => passesFilters(recipe, b, state.moods) && (recipe.rereads.kind !== 'exclude' || !isReread(b)));

  const session = opts.kind === 'next' ? opts.session : undefined;
  const gate = seriesGate(state, recipe, opts.kind);
  const dismissed = new Set(session?.dismissed);
  // 3-4. Score, mood, prefer and avoid.
  const soft: SoftFilters = { prefer: [...recipe.prefer, ...(opts.prefer ?? [])], avoid: [...recipe.avoid, ...(opts.avoid ?? [])] };
  const cands: Candidate[] = filtered.map((b) => ({ book: b, ...scoreBook(b, recipe, mood, ctx, soft), reread: isReread(b) }));

  // 5. Selection.
  let seed: string | undefined;
  let ordered: Candidate[];
  switch (recipe.mode) {
    case 'ordered':
      ordered = orderCandidates(cands, recipe, warnings, state);
      break;
    case 'weighted':
      ordered = weightedOrder(cands);
      break;
    case 'drawn':
      seed = opts.seed ?? recipe.seed ?? '';
      ordered = drawnOrder(cands, seed);
      break;
  }

  // 6. Sequence, with capacity.
  const rules: Rule[] = [];
  if (recipe.rereads.kind === 'quota') rules.push(quotaRule(recipe.rereads.n, recipe.rereads.m));
  rules.push(...recipe.sequence.map((r) => toRule(r, state.moods)));

  const median = poolMedianPages(state);
  let pace: Pace | undefined;
  let targetPages: number | undefined;
  let done: (q: Candidate[]) => boolean;
  if (opts.kind === 'next') {
    const count = opts.count ?? CONFIG.nextCount;
    done = (q) => q.length >= count;
  } else if (opts.kind === 'season') {
    const budget = seasonBudget(state, opts);
    pace = budget.pace;
    const target = budget.target;
    targetPages = target;
    done = (q) => q.reduce((s, c) => s + (effectiveLength(c.book) ?? median), 0) >= target;
  } else {
    done = () => false;
  }

  // Apply the session after ranking so seeded draws consume exactly the
  // same random numbers as the CLI. Next picks never unlock later volumes.
  const eligible = session ? ordered.filter((c) => gate([], c.book)) : ordered;
  const available = session ? eligible.filter((c) => !dismissed.has(c.book.id)) : eligible;
  const slots = session?.slots.slice(0, opts.count ?? CONFIG.nextCount).map((id, index, ids) => {
    if (!id || ids.indexOf(id) !== index) return undefined;
    return available.find((c) => c.book.id === id);
  });
  const { queue, dropped } = buildQueue(available, rules, done, session ? undefined : (q, c) => gate(q, c.book), slots);

  const result: GenerateResult = {
    kind: opts.kind,
    recipe: recipe.name,
    mode: recipe.mode,
    asOf,
    queue: queue.map((c) => {
      const item: QueueItem = { id: c.book.id, title: c.book.title, author: c.book.author, score: round(c.score), factors: roundAll(c.factors), reread: c.reread };
      const len = effectiveLength(c.book);
      if (len !== undefined) item.pages = len;
      return item;
    }),
    droppedRules: dropped,
    warnings,
  };
  if (session) result.selection = { eligible: eligible.length, remaining: available.length, blockedBySeries: filtered.length - eligible.length };
  if (seed !== undefined) result.seed = seed;
  if (pace) result.pace = { ...pace, pagesPerMonth: round(pace.pagesPerMonth) };
  if (targetPages !== undefined) {
    result.targetPages = round(targetPages);
    result.totalPages = queue.reduce((s, c) => s + (effectiveLength(c.book) ?? median), 0);
  }
  return result;
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function roundAll(r: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v)]));
}

/** Recheck an edited order against the current library. Never silently reorder it. */
export function reviewPlan(state: State, recipe: Recipe, ids: readonly string[]) {
  const median = poolMedianPages(state);
  const knownLengths = state.books.some(b => b.state === 'available' && effectiveLength(b) !== undefined);
  const byId = new Map(state.books.map(b => [b.id, b]));
  const manual = recipe.mode === 'ordered' && recipe.order?.kind === 'manual' ? new Set(recipe.order.ids) : null;
  const pool = state.books.filter(b => b.state === 'available' && (!manual || manual.has(b.id))
    && passesFilters(recipe, b, state.moods) && (recipe.rereads.kind !== 'exclude' || !isReread(b)));
  const eligible = new Set(pool.map(b => b.id));
  const seen = new Set<string>();
  const gate = seriesGate(state, recipe, 'path');
  const prefix: Candidate[] = [];
  const rules = recipe.sequence.map(r => toRule(r, state.moods));
  if (recipe.rereads.kind === 'quota') rules.unshift(quotaRule(recipe.rereads.n, recipe.rereads.m));
  const errors: string[] = [];
  const warnings: string[] = [];
  let known = 0, estimated = 0;
  const rows = ids.map((id, i) => {
    const book = byId.get(id);
    if (!book) {
      errors.push(`Book "${id}" is missing or was merged. Remove it or replace it.`);
      return {id, book, pages: 0, estimate: false};
    }
    const length = effectiveLength(book);
    const pages = length ?? median;
    const estimate = book.pages === undefined;
    if (estimate) estimated += pages;
    else known += pages;
    if (!eligible.has(id)) errors.push(`${book.title} is no longer eligible. Remove it or replace it.`);
    if (seen.has(id)) errors.push(`${book.title} occurs more than once.`);
    if (!gate(prefix, book)) errors.push(`${book.title} needs an earlier volume first.`);
    const c = { book, reread: isReread(book), score: 1, factors: {} };
    for (const rule of rules) if (!rule.ok(prefix, c)) warnings.push(`Position ${i+1} breaks ${rule.text}.`);
    if (eligible.has(id)) prefix.push(c);
    seen.add(id);
    return {id,book,pages,estimate};
  });
  const blocked = pool.filter(b => !seen.has(b.id) && !gate(prefix,b));
  return {rows, known, estimated, pages:known + estimated, median, knownLengths, errors, warnings, blocked,
    alternatives:pool.filter(b => !seen.has(b.id))};
}
