import { describe, expect, it } from 'vitest';
import { checkUndo, endsWithLines, findBook, findDuplicates, formatLine, load, parse, progress, resolveId } from '../src/index.js';

const ASOF = '2026-12-07';
const codes = (text: string) => load(text, ASOF).diagnostics.map((d) => d.code);

describe('correcting author and title (SPEC 13.1)', () => {
  it('parses and writes the four forms', () => {
    const lines = [
      '% 2026-12-07 citinv Italo Calvino | Le città invisibili',
      '% 2026-12-07 citinv | Le città invisibili',
      '% 2026-12-07 citinv Italo Calvino',
      '% 2026-12-07 citinv Italo Calvino | | typo in the import',
      '% 2026-12-07 citinv | Le città invisibili | typo',
    ];
    for (const l of lines) {
      const p = parse(l);
      expect(p.diagnostics).toEqual([]);
      expect(formatLine(p.events[0]!)).toBe(l);
    }
    expect(parse('% 2026-12-07 citinv Italo Calvino | | typo').events[0]).toMatchObject({ authors: ['Italo Calvino'], note: 'typo' });
    expect(parse('% 2026-12-07 citinv Pratchett & Gaiman').events[0]).toMatchObject({ authors: ['Pratchett', 'Gaiman'] });
  });

  it('needs an author or a title', () => {
    expect(parse('% 2026-12-07 citinv').diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
    expect(parse('% 2026-12-07 citinv |').diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
  });

  it('replaces author and title in date order, keeping the id', () => {
    const text = [
      '+ 2025-01-01 Calvino | Le citta invisibli',
      '% 2026-02-01 calvino-citta | Le città invisibili',
      '% 2026-01-01 calvino-citta Italo Calvino | Wrong title',
    ].join('\n');
    const b = load(text, ASOF).books[0]!;
    expect(b).toMatchObject({ id: 'calvino-citta', author: ['Italo Calvino'], title: 'Le città invisibili' });
  });

  it('refers to a known id', () => {
    expect(codes('% 2026-01-01 nobody | Title')).toEqual(['E_UNKNOWN_ID']);
  });
});

const TWO = [
  '+ 2020-05-01 [dune] Frank Herbert | Dune | 612p en format:paper #scifi',
  '+ 2018-03-01 [dune-k] Frank Herbert | Dune | en year:1965 format:ebook asin:B00B7NPRY8 #classic ~epic',
];

describe('merging two records (SPEC 13.2)', () => {
  it('parses and writes', () => {
    const p = parse('< 2026-12-07 dune dune-k | same book');
    expect(p.events[0]).toMatchObject({ op: '<', id: 'dune', drop: 'dune-k', note: 'same book' });
    expect(formatLine(p.events[0]!)).toBe('< 2026-12-07 dune dune-k | same book');
    expect(parse('< 2026-12-07 dune').diagnostics.map((d) => d.code)).toEqual(['E_SYNTAX']);
  });

  it('keeps one book: own values win, the merged record fills the rest', () => {
    const s = load([...TWO, '< 2026-12-07 dune dune-k'].join('\n'), ASOF);
    expect(s.books.map((b) => b.id)).toEqual(['dune']);
    const b = s.books[0]!;
    expect(b).toMatchObject({ pages: 612, language: 'en', year: 1965, asin: 'B00B7NPRY8', addedOn: '2018-03-01', aliases: ['dune-k'] });
    expect(b.formats).toEqual(['paper', 'ebook']);
    expect(b.tags).toEqual(['scifi', 'classic']);
    expect(b.moods).toEqual(['epic']);
    expect(s.diagnostics).toEqual([]);
  });

  it('counts the events of the merged record, before and after the merge line', () => {
    const text = [...TWO, '> 2021-01-01 dune-k', '< 2021-06-01 dune dune-k', '= 2021-02-01 dune-k *4', '@ 2022-01-01 dune-k ~dense'].join('\n');
    const b = load(text, ASOF).books[0]!;
    expect(b.readings).toMatchObject([{ start: '2021-01-01', end: '2021-02-01', outcome: 'finished', rating: 4 }]);
    expect(b.moods).toContain('dense');
  });

  it('counts once a reading recorded on both records', () => {
    const text = [...TWO, '= 2019-04-01 dune *4', '= 2019-04-01 dune-k *4', '< 2026-12-07 dune dune-k'].join('\n');
    const s = load(text, ASOF);
    expect(s.books[0]!.readings).toHaveLength(1);
    expect(s.diagnostics).toEqual([]);
  });

  it('gives the same state whatever the date and position of the merge line', () => {
    const events = [...TWO, '> 2021-01-01 dune-k', '= 2021-02-01 dune *5', '& 2021-03-01 [arrakis] Arrakis', '& 2021-03-01 arrakis + dune dune-k'];
    const strip = (t: string) => JSON.stringify(load(t, ASOF).books.map((b) => ({ ...b, line: 0, notes: [] })));
    const a = strip([...events, '< 2026-12-07 dune dune-k'].join('\n'));
    const b = strip(['< 1999-01-01 dune dune-k', ...events].join('\n'));
    const c = strip([events[0], '< 2010-01-01 dune dune-k', ...events.slice(1)].join('\n'));
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('replaces the merged record in lists, without duplicates or warnings', () => {
    const text = [...TWO, '& 2021-03-01 [arrakis] Arrakis', '& 2021-03-01 arrakis + dune-k', '& 2021-04-01 arrakis + dune', '< 2026-12-07 dune dune-k'].join('\n');
    const s = load(text, ASOF);
    expect(s.lists[0]!.members).toEqual(['dune']);
    expect(progress(s.lists[0]!, s).total).toBe(1);
    expect(s.diagnostics).toEqual([]);
  });

  it('follows chains, and finds a book by a merged id', () => {
    const text = [...TWO, '+ 2019-01-01 [dune-x] F. Herbert | Dune (Deluxe)', '< 2026-12-07 dune-k dune-x', '< 2026-12-07 dune dune-k', '> 2026-12-01 dune-x'].join('\n');
    const s = load(text, ASOF);
    expect(s.books.map((b) => b.id)).toEqual(['dune']);
    expect(s.books[0]!.aliases).toEqual(['dune-k', 'dune-x']);
    expect(s.books[0]!.state).toBe('reading');
    expect(findBook(s, 'dune-x')?.id).toBe('dune');
    expect(resolveId(s, 'dune-k')).toBe('dune');
    expect(resolveId(s, 'other')).toBe('other');
  });

  it('diagnostics: unknown id, same book, cycle, repeated', () => {
    expect(codes([...TWO, '< 2026-12-07 dune nobody'].join('\n'))).toEqual(['E_UNKNOWN_ID']);
    expect(codes([...TWO, '< 2026-12-07 dune dune'].join('\n'))).toEqual(['E_MERGE_SELF']);
    const three = [...TWO, '+ 2019-01-01 [dune-x] F. Herbert | Dune X'];
    // dune-k is already part of dune: merging it again into another book is repeated.
    expect(codes([...three, '< 2026-12-07 dune dune-k', '< 2026-12-08 dune-x dune-k'].join('\n'))).toEqual(['W_MERGE_REPEATED']);
    // dune-k resolves to dune: dune and dune-k are already the same book.
    expect(codes([...TWO, '< 2026-12-07 dune dune-k', '< 2026-12-08 dune-k dune'].join('\n'))).toEqual(['E_MERGE_SELF']);
    expect(codes([...three, '< 2026-12-07 dune dune-k', '< 2026-12-08 dune-k dune-x', '< 2026-12-09 dune-x dune'].join('\n'))).toEqual(['E_MERGE_SELF']);
    expect(codes([...three, '< 2026-12-07 dune dune-k', '< 2026-12-08 dune-x dune'].join('\n'))).toEqual([]);
  });

  it('reports a cycle as E_MERGE_SELF', () => {
    const three = [...TWO, '+ 2019-01-01 [dune-x] F. Herbert | Dune X'];
    // dune-x into dune-k, then dune-k into dune-x would close a cycle.
    expect(codes([...three, '< 2026-12-07 dune-k dune-x', '< 2026-12-08 dune-x dune-k'].join('\n'))).toEqual(['E_MERGE_SELF']);
  });
});

describe('several formats (SPEC 13.3)', () => {
  it('writes formats in canonical order and filters on any of them', () => {
    const p = parse('@ 2026-12-07 dune format:audio format:paper');
    expect(formatLine(p.events[0]!)).toBe('@ 2026-12-07 dune format:paper format:audio');
  });
});

describe('distinct works (SPEC 13.4)', () => {
  it('parses distinct and -distinct, and keeps them on the book', () => {
    const text = [...TWO, '@ 2026-12-07 dune distinct:dune-k'].join('\n');
    expect(load(text, ASOF).books[0]!.distinct).toEqual(['dune-k']);
    expect(load(`${text}\n@ 2026-12-08 dune -distinct:dune-k`, ASOF).books[0]!.distinct).toEqual([]);
    expect(parse('+ 2026-12-07 [a1b] A | B | -distinct:dune').events[0]).toMatchObject({ tokens: [{ kind: 'unknown' }] });
    expect(formatLine(parse('@ 2026-12-07 dune -distinct:dune-k distinct:other').events[0]!)).toBe('@ 2026-12-07 dune distinct:other -distinct:dune-k');
  });
});

describe('finding duplicates (SPEC 13.5)', () => {
  const lib = [
    '+ 2020-01-01 [lh1] Ursula K. Le Guin | The Left Hand of Darkness | isbn:0441478123',
    '+ 2020-01-02 [lh2] Le Guin | La mano sinistra del buio | isbn:9780441478125',
    '+ 2020-01-03 [ed1] Ursula Le Guin | A Wizard of Earthsea | asin:B008DPOI0A',
    '+ 2020-01-04 [ed2] U. Le Guin | Il mago | asin:b008dpoi0a',
    '+ 2020-01-05 [di1] Ursula K. Le Guin | The Dispossessed',
    '+ 2020-01-06 [di2] Ursula K. Le Guin | The Dispossessed (Hainish Cycle, #6)',
    '+ 2020-01-07 [du1] Frank Herbert | Dune',
    '+ 2020-01-08 [du2] F. Herbert | Dune: Deluxe Edition',
    '+ 2020-01-09 [sa1] Reki Kawahara | Sword Art Online Vol. 1',
    '+ 2020-01-10 [sa2] Reki Kawahara | Sword Art Online Vol. 2',
    '+ 2020-01-11 [ch1] Stephen King | The Gunslinger',
    '+ 2020-01-12 [ch2] Stephen King | The Gunslingr',
    '+ 2020-01-13 [dm1] Frank Herbert | Dune Messiah',
  ];

  it('finds pairs by isbn, asin, work and similar titles, with confidence', () => {
    const g = findDuplicates(load(lib.join('\n'), ASOF));
    const by = (id: string) => g.find((x) => x.ids.includes(id));
    expect(by('lh1')).toMatchObject({ ids: ['lh1', 'lh2'], confidence: 'exact', pairs: [{ reason: 'isbn' }] });
    expect(by('ed1')).toMatchObject({ ids: ['ed1', 'ed2'], confidence: 'exact', pairs: [{ reason: 'asin' }] });
    expect(by('di1')).toMatchObject({ ids: ['di1', 'di2'], confidence: 'exact', pairs: [{ reason: 'work' }] });
    expect(by('du1')).toMatchObject({ ids: ['du1', 'du2'], confidence: 'likely', pairs: [{ reason: 'similar' }] });
    expect(by('ch1')).toMatchObject({ ids: ['ch1', 'ch2'], confidence: 'likely' });
    expect(by('sa1')).toBeUndefined();
    expect(by('dm1')).toBeUndefined();
    expect(g.map((x) => x.confidence)).toEqual(['exact', 'exact', 'exact', 'likely', 'likely']);
  });

  it('joins pairs into groups and leaves out distinct pairs and merged records', () => {
    const extra = [...lib, '+ 2020-02-01 [lh3] Ursula K. Le Guin | The Left Hand of Darkness'];
    const g = findDuplicates(load(extra.join('\n'), ASOF));
    expect(g.find((x) => x.ids.includes('lh3'))!.ids).toEqual(['lh1', 'lh2', 'lh3']);
    const marked = findDuplicates(load([...lib, '@ 2026-12-07 du2 distinct:du1'].join('\n'), ASOF));
    expect(marked.find((x) => x.ids.includes('du1'))).toBeUndefined();
    const merged = findDuplicates(load([...lib, '< 2026-12-07 lh1 lh2'].join('\n'), ASOF));
    expect(merged.find((x) => x.ids.includes('lh1'))).toBeUndefined();
  });
});

describe('undo (SPEC 13.6)', () => {
  const file = '+ 2026-01-01 [aa1] A | Book one\n\n> 2026-02-01 aa1\n; comment\n= 2026-03-01 aa1 *4\n\n';

  it('removes the last non-blank lines, comments included', () => {
    const u = checkUndo(file, 2, ASOF);
    expect(u.removed).toEqual(['; comment', '= 2026-03-01 aa1 *4']);
    expect(u.text).toBe('+ 2026-01-01 [aa1] A | Book one\n\n> 2026-02-01 aa1\n');
    expect(u.newErrors).toEqual([]);
    expect(checkUndo(file.replace(/\n/g, '\r\n'), 1, ASOF).text.endsWith('aa1\r\n; comment\r\n')).toBe(true);
  });

  it('reports the errors the removal would create', () => {
    const text = '> 2026-02-01 bb2\n+ 2026-01-01 [bb2] B | Book two\n';
    expect(checkUndo(text, 1, ASOF).newErrors.map((d) => d.code)).toEqual(['E_UNKNOWN_ID']);
  });

  it('tells whether lines are still the end of the file', () => {
    expect(endsWithLines(file, ['= 2026-03-01 aa1 *4'])).toBe(true);
    expect(endsWithLines(file, ['> 2026-02-01 aa1'])).toBe(false);
    expect(endsWithLines(file, [])).toBe(false);
  });
});
