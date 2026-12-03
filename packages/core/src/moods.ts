import { oppositeMood } from './book.js';
import { CONFIG } from './config.js';
import { ID_RE } from './ids.js';
import { formatCondition, matchesLine, parseFilterLine, stripComment } from './recipes.js';
import { isDerivedMoodTerm, isMoodWord, type DerivedMoodTerm } from './tokens.js';
import type { Book, Diagnostic, DiagnosticCode, EffectiveMood, MoodConfig, MoodPreset, MoodRule, State } from './types.js';

/** The configuration used without `moods.txt`: the two built-in pairs (SPEC 11.2). */
export function defaultMoodConfig(): MoodConfig {
  return { pairs: CONFIG.defaultMoodPairs.map(([a, b]) => [a, b]), rules: [], presets: [] };
}

export interface MoodsParseResult {
  config: MoodConfig;
  diagnostics: Diagnostic[];
}

/** A mood word written with or without `~`; null when it is not a valid mood word. */
function moodWord(raw: string): string | null {
  const w = raw.startsWith('~') ? raw.slice(1) : raw;
  return isMoodWord(w) ? w : null;
}

/** Parses the right side of an implication: one or more `~word`. Null when malformed. */
export function parseImpliedMoods(text: string): string[] | null {
  const words = text.split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return null;
  const out: string[] = [];
  for (const w of words) {
    if (!w.startsWith('~')) return null;
    const m = moodWord(w);
    if (m === null || isDerivedMoodTerm(m)) return null;
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

/** Parses an implication rule `CONDITIONS => ~m1 ~m2` (SPEC 11.2). */
export function parseMoodRule(text: string, line = 0): { rule: MoodRule } | { code: DiagnosticCode; message: string } {
  const at = text.indexOf('=>');
  if (at < 0) return { code: 'E_MOODS_SYNTAX', message: `expected "CONDITIONS => ~mood ...", got "${text}"` };
  const left = text.slice(0, at).trim();
  const right = text.slice(at + 2).trim();
  const conditions = parseFilterLine(left);
  if (conditions === null) return { code: 'E_MOODS_CONDITION', message: `malformed condition "${left}"` };
  if (conditions.some((c) => c.kind === 'mood')) {
    return { code: 'E_MOODS_CONDITION', message: `rules see the attributes of a book, never its moods: "${left}"` };
  }
  const moods = parseImpliedMoods(right);
  if (moods === null) return { code: 'E_MOODS_SYNTAX', message: `expected moods written as "~word" after "=>", got "${right}"` };
  return { rule: { line, conditions, moods, text: conditions.map(formatCondition).join(', ') } };
}

/** Parses `moods.txt` (SPEC 11.2). Never throws. Lines in error are ignored. */
export function parseMoods(text: string): MoodsParseResult {
  const diagnostics: Diagnostic[] = [];
  const config: MoodConfig = { pairs: [], rules: [], presets: [] };
  const err = (line: number, code: DiagnosticCode, message: string) => diagnostics.push({ line, level: 'error', code, message });
  const paired = new Map<string, number>();
  let preset: MoodPreset | null = null;
  // True after an invalid or duplicate preset header: its lines are skipped.
  let skipping = false;

  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((rawLine, idx) => {
    const line = idx + 1;
    const s = stripComment(rawLine).trim();
    if (s === '') return;

    const header = /^\[(.*)\]$/.exec(s);
    if (header) {
      const name = header[1]!.trim();
      preset = null;
      skipping = true;
      if (!ID_RE.test(name)) return err(line, 'E_MOODS_SYNTAX', `invalid preset name "${name}"`);
      const prev = config.presets.find((p) => p.name === name);
      if (prev) return err(line, 'E_DUPLICATE_PRESET', `duplicate preset "${name}" (first on line ${prev.line})`);
      preset = { name, line, prefer: [], avoid: [] };
      config.presets.push(preset);
      skipping = false;
      return;
    }

    if (s.includes('=>')) {
      const r = parseMoodRule(s, line);
      if ('rule' in r) config.rules.push(r.rule);
      else err(line, r.code, r.message);
      return;
    }

    const m = /^([a-z]+):\s*(.*)$/.exec(s);
    if (m && m[1] === 'pair') {
      const words = m[2]!.split(/\s+/).filter((w) => w !== '');
      const ws = words.map(moodWord);
      if (words.length !== 2 || ws.some((w) => w === null)) return err(line, 'E_MOODS_SYNTAX', `expected "pair: MOOD MOOD", got "${s}"`);
      const [a, b] = ws as [string, string];
      if (a === b) return err(line, 'E_MOODS_PAIR', `"${a}" cannot be the opposite of itself`);
      const reserved = [a, b].find((w) => isDerivedMoodTerm(w));
      if (reserved !== undefined) return err(line, 'E_MOODS_PAIR', `"${reserved}" is a derived term, not a mood`);
      const taken = [a, b].find((w) => paired.has(w));
      if (taken !== undefined) return err(line, 'E_MOODS_PAIR', `"${taken}" is already in a pair (line ${paired.get(taken)})`);
      paired.set(a, line);
      paired.set(b, line);
      config.pairs.push([a, b]);
      return;
    }
    if (m && (m[1] === 'prefer' || m[1] === 'avoid')) {
      if (!preset) {
        if (!skipping) err(line, 'E_MOODS_SYNTAX', `"${m[1]}:" outside a preset: open one with [name]`);
        return;
      }
      const words = m[2]!.split(/\s+/).filter((w) => w !== '');
      const terms: string[] = [];
      for (const w of words) {
        const t = moodWord(w);
        if (t === null || (w.startsWith('~') && isDerivedMoodTerm(t))) return err(line, 'E_MOODS_SYNTAX', `invalid mood term "${w}"`);
        terms.push(t);
      }
      if (terms.length === 0) return err(line, 'E_MOODS_SYNTAX', `"${m[1]}:" needs at least one mood term`);
      (m[1] === 'prefer' ? preset.prefer : preset.avoid).push(...terms);
      return;
    }
    err(line, 'E_MOODS_SYNTAX', `expected a pair, an implication, a preset header or a preset line, got "${s}"`);
  });
  return { config, diagnostics };
}

/** Why an implied mood did not become effective (SPEC 11.3, steps 3 to 5). */
export interface DroppedMood {
  mood: string;
  /** Line of the implying rule. */
  line: number;
  reason: 'suppressed' | 'manual-opposite' | 'conflict';
}

export interface MoodExplanation {
  effective: EffectiveMood[];
  dropped: DroppedMood[];
}

/** Rules whose conditions match the book: at least one condition known to be true. */
function matchingRules(book: Book, config: MoodConfig): MoodRule[] {
  return config.rules.filter((r) => matchesLine(r.conditions, book, config));
}

/**
 * Effective moods of a book (SPEC 11.3), with the source of each one and the
 * implied moods that were dropped. Manual moods first, then implied ones in
 * rule order.
 */
export function explainMoods(book: Book, config: MoodConfig): MoodExplanation {
  const manual = book.moods;
  const effective: EffectiveMood[] = manual.map((mood) => ({ mood, source: 'manual' }));
  const dropped: DroppedMood[] = [];

  // 2. Implied moods, with the first rule that gives each one.
  const implied = new Map<string, number>();
  for (const r of matchingRules(book, config)) {
    for (const m of r.moods) if (!implied.has(m)) implied.set(m, r.line);
  }

  const kept = new Map<string, number>();
  for (const [mood, line] of implied) {
    if (manual.includes(mood)) continue;
    // 3. Suppressed moods.
    if (book.suppressedMoods.includes(mood)) {
      dropped.push({ mood, line, reason: 'suppressed' });
      continue;
    }
    // 4. A manual mood always wins over its implied opposite.
    const opposite = oppositeMood(config.pairs, mood);
    if (opposite !== undefined && manual.includes(opposite)) {
      dropped.push({ mood, line, reason: 'manual-opposite' });
      continue;
    }
    kept.set(mood, line);
  }
  // 5. Both sides of a pair implied: the book is neutral on that pair.
  for (const [mood, line] of kept) {
    const opposite = oppositeMood(config.pairs, mood);
    if (opposite !== undefined && kept.has(opposite)) dropped.push({ mood, line, reason: 'conflict' });
    else effective.push({ mood, source: line });
  }
  return { effective, dropped };
}

/** Effective moods of a book with their sources (SPEC 11.3, 11.6). */
export function effectiveMoods(book: Book, config: MoodConfig): EffectiveMood[] {
  return explainMoods(book, config).effective;
}

/** Diagnostics that need the books as well as `moods.txt`: conflicts and shadowing presets (SPEC 11.2). */
export function checkMoods(state: State, config: MoodConfig): Diagnostic[] {
  const out: Diagnostic[] = [];
  const warn = (line: number, code: DiagnosticCode, message: string) => out.push({ line, level: 'warning', code, message });

  // W_IMPLIED_CONFLICT: two rules (or one) that give a book of the file both
  // sides of a pair. Once per pair of rules, on the later rule.
  const reported = new Set<string>();
  for (const book of state.books) {
    const rules = matchingRules(book, config);
    for (let i = 0; i < rules.length; i++) {
      for (let j = i; j < rules.length; j++) {
        const a = rules[i]!;
        const b = rules[j]!;
        const key = `${a.line}:${b.line}`;
        if (reported.has(key)) continue;
        const clash = a.moods.find((m) => {
          const o = oppositeMood(config.pairs, m);
          return o !== undefined && b.moods.includes(o);
        });
        if (clash === undefined) continue;
        reported.add(key);
        const o = oppositeMood(config.pairs, clash)!;
        const where = a === b ? `this rule gives both "~${clash}" and "~${o}"` : `rules on lines ${a.line} and ${b.line} give "~${clash}" and "~${o}"`;
        warn(b.line, 'W_IMPLIED_CONFLICT', `${where} to "${book.id}" and other books like it; they cancel out`);
      }
    }
  }

  // W_PRESET_SHADOWS_MOOD: a preset name that is also a mood word in use.
  const words = new Set<string>();
  for (const b of state.books) for (const m of b.moods) words.add(m);
  for (const [a, b] of config.pairs) words.add(a).add(b);
  for (const r of config.rules) for (const m of r.moods) words.add(m);
  for (const p of config.presets) for (const t of [...p.prefer, ...p.avoid]) if (!isDerivedMoodTerm(t)) words.add(t);
  for (const p of config.presets) {
    if (words.has(p.name)) warn(p.line, 'W_PRESET_SHADOWS_MOOD', `preset "${p.name}" has the name of a mood: --mood ${p.name} means the preset`);
  }
  return out.sort((x, y) => x.line - y.line);
}

/** A `--mood` term, resolved in the order of SPEC 11.4: preset, derived term, mood word. */
export type ResolvedMoodTerm =
  | { kind: 'preset'; preset: MoodPreset }
  | { kind: 'derived'; term: DerivedMoodTerm }
  | { kind: 'mood'; mood: string };

/** Resolves a mood term; null when it is none of the three. `~word` is always a mood word. */
export function resolveMoodTerm(term: string, config: MoodConfig): ResolvedMoodTerm | null {
  if (term.startsWith('~')) {
    const w = term.slice(1);
    return isMoodWord(w) && !isDerivedMoodTerm(w) ? { kind: 'mood', mood: w } : null;
  }
  const preset = config.presets.find((p) => p.name === term);
  if (preset) return { kind: 'preset', preset };
  if (isDerivedMoodTerm(term)) return { kind: 'derived', term };
  if (isMoodWord(term)) return { kind: 'mood', mood: term };
  return null;
}

export interface MoodUsage {
  mood: string;
  /** Books with the mood set by hand. */
  manual: number;
  /** Books with the mood from an implication rule. */
  implied: number;
}

/** Every mood in use, with the number of books that have it manually and by implication (`tsdku moods`). */
export function moodUsage(state: State): MoodUsage[] {
  const usage = new Map<string, MoodUsage>();
  const get = (mood: string) => {
    let u = usage.get(mood);
    if (!u) usage.set(mood, (u = { mood, manual: 0, implied: 0 }));
    return u;
  };
  for (const [a, b] of state.moods.pairs) get(a), get(b);
  for (const r of state.moods.rules) for (const m of r.moods) get(m);
  for (const b of state.books) {
    for (const e of b.effectiveMoods) {
      if (e.source === 'manual') get(e.mood).manual++;
      else get(e.mood).implied++;
    }
  }
  return [...usage.values()].sort((x, y) => (x.mood < y.mood ? -1 : x.mood > y.mood ? 1 : 0));
}

export interface RuleTrial {
  rule: MoodRule;
  /** Books that match the conditions. */
  matched: number;
  /** Each book whose effective moods would change: moods gained, and moods lost to a conflict. */
  changes: { id: string; added: string[]; removed: string[] }[];
}

/** Dry run of a new implication rule (`tsdku moods try`, SPEC 11.7). */
export function tryMoodRule(state: State, rule: MoodRule): RuleTrial {
  const config: MoodConfig = { ...state.moods, rules: [...state.moods.rules, rule] };
  let matched = 0;
  const changes: RuleTrial['changes'] = [];
  for (const b of state.books) {
    if (!matchesLine(rule.conditions, b, config)) continue;
    matched++;
    const before = b.effectiveMoods.map((e) => e.mood);
    const after = effectiveMoods(b, config).map((e) => e.mood);
    const added = after.filter((m) => !before.includes(m));
    const removed = before.filter((m) => !after.includes(m));
    if (added.length > 0 || removed.length > 0) changes.push({ id: b.id, added, removed });
  }
  return { rule, matched, changes };
}
