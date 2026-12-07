import { CONFIG, type WeightName } from './config.js';
import { isValidDate, parseDuration, type Duration } from './dates.js';
import { ID_RE } from './ids.js';
import { effectiveLength, isReread, oppositeMood } from './book.js';
import { isDerivedMoodTerm, isMoodWord, isTag } from './tokens.js';
import { FORMATS, type Book, type Diagnostic, type DiagnosticCode, type Format, type MoodConfig, type Status } from './types.js';

export type Mode = 'ordered' | 'weighted' | 'drawn';

export type Condition = { negate: boolean } & (
  | { kind: 'tag'; value: string }
  | { kind: 'mood'; value: string }
  | { kind: 'status'; value: Status }
  | { kind: 'lang'; value: string }
  | { kind: 'author'; value: string }
  | { kind: 'pages'; op: '<' | '>'; value: number }
  | { kind: 'added'; op: '<' | '>'; value: string }
  | { kind: 'reread' }
  | { kind: 'list'; value: string }
  | { kind: 'series'; value?: string }
  | { kind: 'format'; value: Format }
);

export type RereadPolicy = { kind: 'exclude' } | { kind: 'allow' } | { kind: 'quota'; n: number; m: number };

export interface WeightSpec {
  name: WeightName;
  factor: number;
  duration?: Duration;
}

export type SequenceRule =
  | { kind: 'no-consecutive'; cond: Condition; text: string }
  | { kind: 'alternate'; field: 'language' | 'status'; text: string }
  | { kind: 'every'; n: number; cond: Condition; text: string };

export type Order = { kind: 'key'; key: 'year' | 'added' | 'pages' | 'series' } | { kind: 'manual'; ids: string[] } | { kind: 'list'; list: string };

export interface Recipe {
  name: string;
  line: number;
  mode: Mode;
  /** AND of lines, OR inside a line. */
  filters: Condition[][];
  rereads: RereadPolicy;
  weights: WeightSpec[];
  sequence: SequenceRule[];
  order?: Order;
  seed?: string;
  /** Series gate (SPEC 10.4): `gate` (default) keeps only the lowest unread volume of each series. */
  series: 'gate' | 'free';
  /** Soft filters (SPEC 11.5): each matching line multiplies the score by the prefer factor or its inverse. */
  prefer: Condition[][];
  avoid: Condition[][];
}

export interface RecipeSet {
  recipes: Recipe[];
  diagnostics: Diagnostic[];
}

export const WEIGHT_NAMES: readonly WeightName[] = ['loan-due', 'age', 'recent-author', 'recent-abandon', 'reread', 'status'];

const STATUS_WORDS: Record<string, Status> = { owned: 'owned', wanted: 'wanted', loan: 'loan', '?': 'unknown' };

/** Strips a `;` comment that is not inside double quotes. */
export function stripComment(s: string): string {
  let inQuote = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ';' && !inQuote) return s.slice(0, i);
  }
  return s;
}

/** Splits on commas outside double quotes. */
function splitOr(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuote = false;
  for (const c of s) {
    if (c === '"') inQuote = !inQuote;
    if (c === ',' && !inQuote) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/** Parses one filter or sequence condition. Returns null when malformed. */
export function parseCondition(raw: string): Condition | null {
  let s = raw.trim();
  let negate = false;
  if (s.startsWith('!')) {
    negate = true;
    s = s.slice(1).trim();
  }
  if (s === '') return null;
  if (isTag(s)) return { negate, kind: 'tag', value: s.slice(1) };
  if (s.startsWith('~')) {
    const v = s.slice(1);
    return isMoodWord(v) && !isDerivedMoodTerm(v) ? { negate, kind: 'mood', value: v } : null;
  }
  if (s in STATUS_WORDS) return { negate, kind: 'status', value: STATUS_WORDS[s]! };
  if (s === 'reread') return { negate, kind: 'reread' };
  let m = /^list:(\S+)$/.exec(s);
  if (m) return ID_RE.test(m[1]!) ? { negate, kind: 'list', value: m[1]! } : null;
  if (s === 'series') return { negate, kind: 'series' };
  m = /^series:(\S+)$/.exec(s);
  if (m) return ID_RE.test(m[1]!) ? { negate, kind: 'series', value: m[1]! } : null;
  m = /^format:(\S+)$/.exec(s);
  if (m) return (FORMATS as readonly string[]).includes(m[1]!) ? { negate, kind: 'format', value: m[1] as Format } : null;
  m = /^lang:([a-z]{2})$/.exec(s);
  if (m) return { negate, kind: 'lang', value: m[1]! };
  m = /^author:(?:"([^"]+)"|(\S+))$/.exec(s);
  if (m) return { negate, kind: 'author', value: (m[1] ?? m[2])! };
  m = /^pages([<>])(\d+)$/.exec(s);
  if (m) return { negate, kind: 'pages', op: m[1] as '<' | '>', value: Number(m[2]) };
  m = /^added([<>])(\d{4}-\d{2}-\d{2})$/.exec(s);
  if (m && isValidDate(m[2]!)) return { negate, kind: 'added', op: m[1] as '<' | '>', value: m[2]! };
  return null;
}

/**
 * Evaluates a condition. Returns null when the book has no data for it:
 * incomplete data is neutral and never excludes a book (SPEC 1.5).
 * `moods` gives the opposite pairs for `~word` (default: the built-in pairs).
 */
export function evalCondition(c: Condition, b: Book, moods?: MoodConfig): boolean | null {
  const r = evalPlain(c, b, moods);
  return r === null ? null : c.negate ? !r : r;
}

function evalPlain(c: Condition, b: Book, moods: MoodConfig | undefined): boolean | null {
  switch (c.kind) {
    case 'tag':
      return b.tags.some((t) => t.toLowerCase() === c.value.toLowerCase());
    case 'mood': {
      // Effective moods (SPEC 11.3). A paired mood is neutral when the book has
      // neither side; a mood without a pair is plain membership.
      if (b.effectiveMoods.some((m) => m.mood === c.value)) return true;
      const opposite = oppositeMood(moods?.pairs ?? CONFIG.defaultMoodPairs, c.value);
      if (opposite === undefined) return false;
      return b.effectiveMoods.some((m) => m.mood === opposite) ? false : null;
    }
    case 'status':
      if (c.value === 'unknown') return b.status === 'unknown';
      return b.status === 'unknown' ? null : b.status === c.value;
    case 'lang':
      return b.language === undefined ? null : b.language === c.value;
    case 'format':
      // A book with no format is neutral (SPEC 12.1).
      return b.formats.length === 0 ? null : b.formats.includes(c.value);
    case 'author':
      return b.author.some((a) => a.toLowerCase().includes(c.value.toLowerCase()));
    case 'pages': {
      const len = effectiveLength(b);
      if (len === undefined) return null;
      return c.op === '<' ? len < c.value : len > c.value;
    }
    case 'added':
      if (b.addedOn === null) return null;
      return c.op === '<' ? b.addedOn < c.value : b.addedOn > c.value;
    case 'reread':
      return isReread(b);
    case 'list':
      // Membership is never missing data: a non-member fails (SPEC 8.4).
      return b.lists.includes(c.value);
    case 'series':
      // Membership is never missing data, as for list:ID (SPEC 10.4).
      return c.value === undefined ? b.series !== undefined : b.series?.id === c.value;
  }
}

/** A filter line passes unless every condition is known to be false. */
export function passesFilterLine(line: Condition[], b: Book, moods?: MoodConfig): boolean {
  const results = line.map((c) => evalCondition(c, b, moods));
  if (results.some((r) => r === true)) return true;
  return results.some((r) => r === null);
}

/**
 * A line matches when at least one condition is known to be true. Used where
 * missing data must not count as a match: `prefer:`, `avoid:` and implication rules.
 */
export function matchesLine(line: Condition[], b: Book, moods?: MoodConfig): boolean {
  return line.some((c) => evalCondition(c, b, moods) === true);
}

export function passesFilters(r: Recipe, b: Book, moods?: MoodConfig): boolean {
  return r.filters.every((line) => passesFilterLine(line, b, moods));
}

export function formatCondition(c: Condition): string {
  const n = c.negate ? '!' : '';
  switch (c.kind) {
    case 'tag':
      return `${n}#${c.value}`;
    case 'mood':
      return `${n}~${c.value}`;
    case 'status':
      return n + (c.value === 'unknown' ? '?' : c.value);
    case 'lang':
      return `${n}lang:${c.value}`;
    case 'format':
      return `${n}format:${c.value}`;
    case 'author':
      return `${n}author:"${c.value}"`;
    case 'pages':
      return `${n}pages${c.op}${c.value}`;
    case 'added':
      return `${n}added${c.op}${c.value}`;
    case 'reread':
      return `${n}reread`;
    case 'list':
      return `${n}list:${c.value}`;
    case 'series':
      return `${n}series${c.value !== undefined ? `:${c.value}` : ''}`;
  }
}

/** Parses one `filter:` value: conditions separated by commas (OR), `!` to negate. Null when malformed. */
export function parseFilterLine(value: string): Condition[] | null {
  const conds = splitOr(value).map(parseCondition);
  if (conds.length === 0 || conds.some((c) => c === null)) return null;
  return conds as Condition[];
}

/** Parses `recipes.txt` (SPEC 4.8). Never throws. */
export function parseRecipes(text: string): RecipeSet {
  const diagnostics: Diagnostic[] = [];
  const recipes: Recipe[] = [];
  const err = (line: number, code: DiagnosticCode, message: string) => diagnostics.push({ line, level: 'error', code, message });
  const warn = (line: number, code: DiagnosticCode, message: string) => diagnostics.push({ line, level: 'warning', code, message });

  type Draft = Omit<Recipe, 'mode'> & { mode?: Mode; orderLine?: number; seedLine?: number };
  let cur: Draft | null = null;
  const seen = new Set<string>();
  // True after an invalid header: its directives are skipped without more errors.
  let skipping = false;

  const close = () => {
    if (!cur) return;
    const d: Draft = cur;
    cur = null;
    if (!d.mode) {
      err(d.line, 'E_RECIPE_MODE', `recipe "${d.name}" has no "mode:"`);
      return;
    }
    if (d.order && d.mode !== 'ordered') warn(d.orderLine ?? d.line, 'W_RECIPE_IGNORED', `"order:" is only used with mode ordered`);
    if (d.seed !== undefined && d.mode !== 'drawn') warn(d.seedLine ?? d.line, 'W_RECIPE_IGNORED', `"seed:" is only used with mode drawn`);
    const { orderLine: _o, seedLine: _s, ...rest } = d;
    recipes.push({ ...rest, mode: d.mode });
  };

  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((rawLine, idx) => {
    const line = idx + 1;
    const s = stripComment(rawLine).trim();
    if (s === '') return;

    const header = /^\[(.*)\]$/.exec(s);
    if (header) {
      close();
      const name = header[1]!.trim();
      if (!ID_RE.test(name)) {
        err(line, 'E_RECIPE_SYNTAX', `invalid recipe name "${name}"`);
        skipping = true;
        return;
      }
      if (seen.has(name)) {
        err(line, 'E_DUPLICATE_RECIPE', `duplicate recipe "${name}"`);
        skipping = true;
        return;
      }
      seen.add(name);
      skipping = false;
      cur = { name, line, filters: [], rereads: { kind: 'exclude' }, weights: [], sequence: [], series: 'gate', prefer: [], avoid: [] };
      return;
    }

    const m = /^([a-z-]+):\s*(.*)$/.exec(s);
    if (!m) {
      err(line, 'E_RECIPE_SYNTAX', `expected "directive: value" or "[name]", got "${s}"`);
      return;
    }
    if (!cur) {
      if (!skipping) {
        err(line, 'E_RECIPE_SYNTAX', `directive outside a recipe: open one with [name]`);
      }
      return;
    }
    const r: Draft = cur;
    const key = m[1]!;
    const value = m[2]!.trim();

    switch (key) {
      case 'mode':
        if (value === 'ordered' || value === 'weighted' || value === 'drawn') r.mode = value;
        else err(line, 'E_RECIPE_MODE', `unknown mode "${value}" (expected ordered, weighted or drawn)`);
        break;
      case 'filter':
      case 'prefer':
      case 'avoid': {
        const conds = splitOr(value).map((c) => ({ c, parsed: parseCondition(c) }));
        const bad = conds.find((x) => x.parsed === null);
        if (bad || conds.length === 0) err(line, 'E_RECIPE_CONDITION', `malformed condition "${bad?.c ?? value}"`);
        else (key === 'filter' ? r.filters : key === 'prefer' ? r.prefer : r.avoid).push(conds.map((x) => x.parsed!));
        break;
      }
      case 'rereads': {
        const q = /^quota\s+(\d+)\/(\d+)$/.exec(value);
        if (value === 'exclude' || value === 'allow') r.rereads = { kind: value };
        else if (q && Number(q[2]) >= 1 && Number(q[1]) <= Number(q[2])) r.rereads = { kind: 'quota', n: Number(q[1]), m: Number(q[2]) };
        else err(line, 'E_RECIPE_REREADS', `invalid rereads "${value}" (expected exclude, allow or quota N/M)`);
        break;
      }
      case 'weight': {
        const parts = value.split(/\s+/);
        const name = parts[0] as WeightName;
        if (!WEIGHT_NAMES.includes(name)) {
          err(line, 'E_RECIPE_WEIGHT', `unknown weight "${parts[0] ?? ''}"`);
          break;
        }
        const def = CONFIG.weights[name];
        const spec: WeightSpec = { name, factor: def.factor };
        if (def.duration) spec.duration = def.duration;
        let ok = true;
        for (const p of parts.slice(1)) {
          const f = /^x(\d+(?:\.\d+)?)$/.exec(p);
          const dur = parseDuration(p);
          if (f && Number(f[1]) > 0) spec.factor = Number(f[1]);
          else if (dur) spec.duration = dur;
          else ok = false;
        }
        if (!ok) err(line, 'E_RECIPE_WEIGHT', `malformed weight "${value}" (expected NAME [xFACTOR] [DURATION])`);
        else r.weights.push(spec);
        break;
      }
      case 'sequence': {
        const rule = parseSequence(value);
        if (!rule) err(line, 'E_RECIPE_SEQUENCE', `malformed sequence rule "${value}"`);
        else r.sequence.push(rule);
        break;
      }
      case 'order': {
        const parts = value.split(/\s+/);
        if (parts[0] === 'year' || parts[0] === 'added' || parts[0] === 'pages' || parts[0] === 'series') {
          if (parts.length === 1) r.order = { kind: 'key', key: parts[0] };
          else err(line, 'E_RECIPE_ORDER', `unexpected text after "order: ${parts[0]}"`);
        } else if (parts[0] === 'manual' && parts.length > 1 && parts.slice(1).every((id) => ID_RE.test(id))) {
          r.order = { kind: 'manual', ids: parts.slice(1) };
        } else if (parts[0] === 'list' && parts.length === 2 && ID_RE.test(parts[1]!)) {
          r.order = { kind: 'list', list: parts[1]! };
        } else err(line, 'E_RECIPE_ORDER', `invalid order "${value}" (expected year, added, pages, series, manual id1 id2 ... or list ID)`);
        r.orderLine = line;
        break;
      }
      case 'seed':
        if (value === '') err(line, 'E_RECIPE_SYNTAX', `empty seed`);
        else {
          r.seed = value;
          r.seedLine = line;
        }
        break;
      case 'series':
        if (value === 'gate' || value === 'free') r.series = value;
        else err(line, 'E_RECIPE_SERIES', `invalid series "${value}" (expected gate or free)`);
        break;
      default:
        err(line, 'E_RECIPE_DIRECTIVE', `unknown directive "${key}:"`);
    }
  });
  close();
  diagnostics.sort((a, b) => a.line - b.line);
  return { recipes, diagnostics };
}

function parseSequence(value: string): SequenceRule | null {
  const text = value.replace(/\s+/g, ' ');
  if (text === 'alternate language') return { kind: 'alternate', field: 'language', text };
  if (text === 'alternate status') return { kind: 'alternate', field: 'status', text };
  let m = /^no-consecutive (.+)$/.exec(text);
  if (m) {
    const cond = parseCondition(m[1]!);
    return cond ? { kind: 'no-consecutive', cond, text } : null;
  }
  m = /^every (\d+) (.+)$/.exec(text);
  if (m && Number(m[1]) >= 1) {
    const cond = parseCondition(m[2]!);
    return cond ? { kind: 'every', n: Number(m[1]), cond, text } : null;
  }
  return null;
}

export const DEFAULT_RECIPE_TEXT = `[default]
mode: weighted
rereads: exclude
weight: loan-due
weight: recent-author
weight: recent-abandon
weight: status
`;

/** The built-in `default` recipe (SPEC 4.7). */
export const DEFAULT_RECIPE: Recipe = parseRecipes(DEFAULT_RECIPE_TEXT).recipes[0]!;

/** The built-in `list` recipe for a thematic list (SPEC 8.4). */
export function listRecipe(listId: string): Recipe {
  return { name: 'list', line: 0, mode: 'ordered', filters: [], rereads: { kind: 'exclude' }, weights: [], sequence: [], order: { kind: 'list', list: listId }, series: 'gate', prefer: [], avoid: [] };
}

/** A copy of the recipe with the extra filter line `list:ID`, as `--list ID` does (SPEC 8.4). */
export function withListFilter(recipe: Recipe, listId: string): Recipe {
  return { ...recipe, filters: [...recipe.filters, [{ negate: false, kind: 'list', value: listId }]] };
}

/** Finds a recipe by name; `default` falls back to the built-in recipe. */
export function findRecipe(set: RecipeSet | undefined, name = 'default'): Recipe | undefined {
  const r = set?.recipes.find((x) => x.name === name);
  if (r) return r;
  return name === 'default' ? DEFAULT_RECIPE : undefined;
}
