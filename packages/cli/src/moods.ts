import { explainMoods, findBook, moodUsage, oppositeMood, parseMoodRule, tryMoodRule, type MoodConfig, type MoodPreset } from '@zeruhur/tsundoku-core';
import { CliError, loadState, out, type Ctx } from './cli.js';

function presetText(p: MoodPreset): string {
  const term = (t: string) => (['short', 'long', 'familiar', 'new'].includes(t) ? t : `~${t}`);
  const parts: string[] = [];
  if (p.prefer.length > 0) parts.push(`prefer ${p.prefer.map(term).join(' ')}`);
  if (p.avoid.length > 0) parts.push(`avoid ${p.avoid.map(term).join(' ')}`);
  return parts.join('; ');
}

function ruleText(config: MoodConfig, line: number): string {
  const r = config.rules.find((x) => x.line === line);
  return r ? `rule at line ${line} (${r.text})` : `rule at line ${line}`;
}

/** `tsdku moods`, `moods book ID`, `moods try "CONDITIONS => ~mood..."` (SPEC 11.7). */
export function cmdMoods(ctx: Ctx, rest: string[]): number {
  const [sub, arg, ...extra] = rest;

  if (sub === undefined) {
    const { state } = loadState(ctx);
    const usage = moodUsage(state);
    const config = state.moods;
    if (ctx.json) {
      out(ctx, JSON.stringify({ moods: usage, pairs: config.pairs, rules: config.rules.map((r) => ({ line: r.line, conditions: r.text, moods: r.moods })), presets: config.presets }, null, 2));
      return 0;
    }
    if (usage.length === 0) out(ctx, 'no moods');
    const width = Math.max(0, ...usage.map((u) => u.mood.length + 1));
    for (const u of usage) {
      const opposite = oppositeMood(config.pairs, u.mood);
      out(ctx, `${`~${u.mood}`.padEnd(width)}  ${u.manual} manual, ${u.implied} implied${opposite !== undefined ? `  (opposite ~${opposite})` : ''}`);
    }
    out(ctx, `pairs: ${config.pairs.length > 0 ? config.pairs.map(([a, b]) => `${a}/${b}`).join(', ') : 'none'}`);
    out(ctx, `rules: ${config.rules.length}`);
    if (config.presets.length === 0) out(ctx, 'presets: none');
    else {
      out(ctx, 'presets:');
      for (const p of config.presets) out(ctx, `  ${p.name}  ${presetText(p)}`);
    }
    return 0;
  }

  if (sub === 'book') {
    if (arg === undefined || extra.length > 0) throw new CliError('usage: tsdku moods book ID', 2);
    const { state } = loadState(ctx);
    const book = findBook(state, arg);
    if (!book) throw new CliError(`unknown id "${arg}"`);
    const { effective, dropped } = explainMoods(book, state.moods);
    if (ctx.json) {
      out(ctx, JSON.stringify({ id: book.id, effective, dropped, suppressed: book.suppressedMoods }, null, 2));
      return 0;
    }
    out(ctx, `${book.id}  ${book.author.join(' & ')} | ${book.title}`);
    if (effective.length === 0 && dropped.length === 0 && book.suppressedMoods.length === 0) out(ctx, 'no moods');
    for (const e of effective) out(ctx, `~${e.mood}  ${e.source === 'manual' ? 'manual' : `implied by ${ruleText(state.moods, e.source)}`}`);
    for (const d of dropped) {
      const why =
        d.reason === 'suppressed'
          ? 'suppressed'
          : d.reason === 'manual-opposite'
            ? `dropped: the manual ~${oppositeMood(state.moods.pairs, d.mood)} wins`
            : `dropped: its opposite is implied too, so the book is neutral`;
      out(ctx, `~${d.mood}  ${why} (${ruleText(state.moods, d.line)})`);
    }
    for (const m of book.suppressedMoods) {
      if (!dropped.some((d) => d.mood === m && d.reason === 'suppressed')) out(ctx, `~${m}  suppressed`);
    }
    return 0;
  }

  if (sub === 'try') {
    if (arg === undefined || extra.length > 0) throw new CliError('usage: tsdku moods try "CONDITIONS => ~mood ..."', 2);
    const parsed = parseMoodRule(arg);
    if (!('rule' in parsed)) throw new CliError(`${parsed.code}: ${parsed.message}`, 2);
    const { state } = loadState(ctx);
    const trial = tryMoodRule(state, parsed.rule);
    if (ctx.json) {
      out(ctx, JSON.stringify({ conditions: trial.rule.text, moods: trial.rule.moods, matched: trial.matched, changes: trial.changes }, null, 2));
      return 0;
    }
    out(ctx, `rule: ${trial.rule.text} => ${trial.rule.moods.map((m) => `~${m}`).join(' ')}`);
    out(ctx, `matches ${trial.matched} book${trial.matched === 1 ? '' : 's'}, changes ${trial.changes.length}`);
    for (const c of trial.changes) {
      const parts: string[] = [];
      if (c.added.length > 0) parts.push(`gains ${c.added.map((m) => `~${m}`).join(' ')}`);
      if (c.removed.length > 0) parts.push(`loses ${c.removed.map((m) => `~${m}`).join(' ')}`);
      out(ctx, `  ${c.id}  ${parts.join(', ')}`);
    }
    return 0;
  }

  throw new CliError(`unknown moods command "${sub}" (book, try)`, 2);
}
