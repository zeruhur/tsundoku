import { describe, expect, it } from 'vitest';
import { exportList, exportListCsv, exportListMarkdown, listMemberStatus, load, parseCsvRecords } from '../src/index.js';

const ASOF = '2026-12-12';
const FILE = [
  '+ 2024-01-01 [ursula-left] Ursula K. Le Guin | The Left Hand of Darkness | 320p year:1969 owned',
  '+ 2024-01-01 [ursula-disp] Ursula K. Le Guin | The Dispossessed | 387p year:1974 wanted',
  '+ 2024-01-01 [ursula-earth] Ursula K. Le Guin | A Wizard of Earthsea | 183p year:1968 series:earthsea/1 owned',
  '+ 2024-01-01 [ursula-tombs] Ursula K. Le Guin | The Tombs of Atuan | series:earthsea/2 loan:library',
  '+ 2024-01-01 [ursula-lathe] Ursula K. Le Guin | The *Lathe* of [Heaven] | owned',
  '+ 2024-01-01 [ursula-paused] Ursula K. Le Guin | Paused Book | owned',
  '/ 2024-01-01 earthsea Earthsea Cycle',
  '= 2024-03-10 ursula-earth *4.5',
  '> 2024-04-01 ursula-tombs',
  '> 2024-05-01 ursula-paused',
  '- 2026-12-01 ursula-paused pause:3m',
  '& 2024-01-01 [le-guin] Le Guin, in order | Earthsea first, then Hainish',
  '& 2024-01-01 le-guin + ursula-earth ursula-tombs ursula-left ursula-disp ursula-lathe ursula-paused',
].join('\n');

describe('list export (SPEC 14.3)', () => {
  const state = load(FILE, ASOF);

  it('the fixture has no diagnostics', () => {
    expect(state.diagnostics).toEqual([]);
  });

  it('Markdown: title, note, progress, books in list order as a checklist', () => {
    expect(exportListMarkdown(state, 'le-guin')).toBe(
      [
        '# Le Guin, in order',
        '',
        'Earthsea first, then Hainish',
        '',
        '1 / 6 read.',
        '',
        '- [x] 1. **A Wizard of Earthsea**, Ursula K. Le Guin, 1968, Earthsea Cycle #1: read 2024-03-10, rated 4.5/5',
        '- [ ] 2. **The Tombs of Atuan**, Ursula K. Le Guin, Earthsea Cycle #2: reading',
        '- [ ] 3. **The Left Hand of Darkness**, Ursula K. Le Guin, 1969: to read, owned',
        '- [ ] 4. **The Dispossessed**, Ursula K. Le Guin, 1974: to get',
        '- [ ] 5. **The \\*Lathe\\* of \\[Heaven\\]**, Ursula K. Le Guin: to read, owned',
        '- [ ] 6. **Paused Book**, Ursula K. Le Guin: paused',
        '',
        '_Exported from Tsundoku on 2026-12-12._',
        '',
      ].join('\n'),
    );
  });

  it('CSV: one row per book in list order, with the list status', () => {
    const { header, records } = parseCsvRecords(exportListCsv(state, 'le-guin')!);
    expect(header).toEqual(['position', 'id', 'title', 'author', 'year', 'series', 'volume', 'series name', 'list status', 'state', 'status', 'last read', 'rating', 'pages']);
    expect(records.map((r) => r['id'])).toEqual(['ursula-earth', 'ursula-tombs', 'ursula-left', 'ursula-disp', 'ursula-lathe', 'ursula-paused']);
    expect(records[0]).toMatchObject({ position: '1', series: 'earthsea', volume: '1', 'series name': 'Earthsea Cycle', 'list status': 'read 2024-03-10, rated 4.5/5', 'last read': '2024-03-10', rating: '4.5', pages: '183' });
    expect(records[4]).toMatchObject({ title: 'The *Lathe* of [Heaven]' });
  });

  it('statuses: loan source, reading again, removed', () => {
    const s = load(
      [
        '+ [aaa] A | Loaned | loan:library',
        '+ [bbb] B | Again',
        '= 2024-01-01 bbb *3',
        '^ 2024-02-01 bbb',
        '> 2024-03-01 bbb',
        '+ [ccc] C | Gone',
        '- 2024-01-02 ccc',
      ].join('\n'),
      ASOF,
    );
    const by = (id: string) => listMemberStatus(s.books.find((b) => b.id === id)!);
    expect(by('aaa')).toBe('to read, on loan from library');
    expect(by('bbb')).toBe('read 2024-01-01, rated 3/5, reading again');
    expect(by('ccc')).toBe('removed');
  });

  it('an empty list, an archived list, an unknown list', () => {
    const s = load(['& 2024-01-01 [empty] Nothing here', '& 2024-01-01 [old] Old list', '& 2024-06-01 old x'].join('\n'), ASOF);
    expect(exportListMarkdown(s, 'empty')).toContain('0 / 0 read.\n\nNo books yet.');
    expect(exportListMarkdown(s, 'old')).toContain('0 / 0 read, archived on 2024-06-01.');
    expect(exportListMarkdown(s, 'nope')).toBeUndefined();
    expect(exportList(s, 'nope', 'csv')).toBeUndefined();
    expect(exportList(state, 'le-guin', 'csv')?.fileName).toBe('le-guin.csv');
    expect(exportList(state, 'le-guin', 'markdown')?.fileName).toBe('le-guin.md');
  });

  it('a member merged into another book appears as the kept book', () => {
    const s = load(['+ [keep] A | Kept', '+ [drop] A | Dropped', '& 2024-01-01 [mmm] Merged', '& 2024-01-01 mmm + drop', '< 2024-02-01 keep drop'].join('\n'), ASOF);
    expect(exportListMarkdown(s, 'mmm')).toContain('- [ ] 1. **Kept**, A: to read');
  });
});
