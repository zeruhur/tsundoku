import { describe, expect, it } from 'vitest';
import { formatLine, load, parse, parseLine } from '../src/index.js';

describe('cover token (SPEC 2.3, 9.5)', () => {
  it('parses https URLs on + and @, and writes them after isbn and asin', () => {
    const e = parseLine('+ 2026-01-01 [abc] A | B | #x cover:https://example.org/c.jpg?size=m isbn:9780441013593 100p', 1);
    expect(e.diagnostics).toEqual([]);
    expect(formatLine(e.event!)).toBe('+ 2026-01-01 [abc] A | B | 100p isbn:9780441013593 cover:https://example.org/c.jpg?size=m #x');
    const u = parseLine('@ 2026-01-02 abc cover:https://example.org/d.png', 1);
    expect(u.event).toMatchObject({ tokens: [{ kind: 'cover', value: 'https://example.org/d.png' }] });
  });

  it('rejects other schemes as unknown tokens', () => {
    for (const t of ['cover:http://example.org/c.jpg', 'cover:ftp://x/y', 'cover:https://', 'cover:']) {
      expect(parseLine(`@ 2026-01-02 abc ${t}`, 1).diagnostics.map((d) => d.code), t).toEqual(['W_UNKNOWN_TOKEN']);
    }
  });

  it('-cover removes it, only on @', () => {
    expect(parseLine('+ [abc] A | B | -cover', 1).diagnostics.map((d) => d.code)).toEqual(['W_UNKNOWN_TOKEN']);
    const s = load(['+ 2026-01-01 [abc] A | B | cover:https://example.org/c.jpg', '@ 2026-01-02 abc -cover'].join('\n'), '2026-12-02');
    expect(s.books[0]!.cover).toBeUndefined();
    const kept = load('+ 2026-01-01 [abc] A | B | cover:https://example.org/c.jpg', '2026-12-02');
    expect(kept.books[0]!.cover).toBe('https://example.org/c.jpg');
  });

  it('round-trips', () => {
    for (const l of ['@ 2026-01-02 abc -cover', '@ 2026-01-02 abc cover:https://example.org/c.jpg']) {
      const e = parse(l).events[0]!;
      expect(formatLine(e)).toBe(l);
    }
  });
});
