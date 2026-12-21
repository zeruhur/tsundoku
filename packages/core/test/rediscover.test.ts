import { describe, it, expect } from 'vitest';
import { load, rediscover, addDays } from '../src/index.js';

const monday = '2026-12-21';
const shelf = (text: string, date = monday) => load(text, date);
const saga = [
  '+ 2018-03-01 [one] A | Dawn | owned series:saga/1',
  '+ 2018-03-01 [two] A | Day | owned series:saga/2',
  '+ 2018-03-01 [end] A | Night | owned series:saga/3',
].join('\n');
const started = saga + '\n= 2026-12-01 one *4';

describe('Rediscover', () => {
  it('omits unsupported groups, unknown dates, wanted and recently added books', () => {
    expect(rediscover(shelf(''))).toEqual({});
    const sparse = '+ [aaa] A | Unknown | owned\n+ 2010-01-01 [bbb] B | Wish | wanted\n+ 2023-12-22 [ccc] C | New | owned';
    expect(rediscover(shelf(sparse))).toEqual({});
    expect(rediscover(shelf(sparse, '2026-12-22')).forgotten?.id).toBe('ccc');
    expect(rediscover(shelf('+ 2020-02-29 [abc] A | Leap | owned','2023-02-28')).forgotten?.id).toBe('abc');
  });
  it('requires a finished earlier volume and prioritizes continuation over age', () => {
    expect(rediscover(shelf(saga))).toMatchObject({forgotten:{id:'one'}});
    expect(rediscover(shelf(saga)).unfinished).toBeUndefined();
    const state = shelf(started);
    expect(rediscover(state).unfinished?.id).toBe('two');
    expect(rediscover(state).forgotten).toBeUndefined();
    expect(rediscover(state,{exclude:['two']})).toEqual({});
    expect(rediscover(state,{unfinished:false}).forgotten?.id).toBe('two');
    expect(rediscover(state,{unfinished:false,forgotten:false})).toEqual({});
  });
  it('respects pauses, open readings, removals and midweek changes', () => {
    for (const action of ['- 2026-12-21 two pause:1m','> 2026-12-21 two']) {
      expect(rediscover(shelf(started+'\n'+action))).toEqual({});
    }
    for (const action of ['- 2026-12-22 two','= 2026-12-22 two *3']) {
      expect(rediscover(shelf(started+'\n'+action,'2026-12-23')).unfinished?.id).toBe('end');
    }
  });
  it('never resurfaces previously abandoned books or rereads', () => {
    const original = '+ 2018-01-01 [abc] A | Ash | owned\n';
    for (const history of ['> 2026-01-01 abc\nx 2026-01-02 abc','= 2026-01-01 abc *4\n^ 2026-01-02 abc']) {
      const state=shelf(original+history);
      expect(state.books[0]?.state).toBe('available');
      expect(rediscover(state)).toEqual({});
    }
  });
  it('rotates on Monday and is stable across file order and large untagged imports', () => {
    const rows = Array.from({length:2000},(_,i)=>'+ 2019-01-01 [old'+i+'] A | Book '+i+' | owned');
    const text=rows.join('\n');
    const state=shelf(text);
    const first=rediscover(state).forgotten!.id;
    expect(rediscover(shelf(rows.reverse().join('\n'),addDays(monday,6))).forgotten?.id).toBe(first);
    expect(rediscover(shelf(text,addDays(monday,7))).forgotten?.id).not.toBe(first);
    const other = state.books.find(b => b.id !== first)!;
    expect(rediscover(state, {exclude:[other.id]}).forgotten?.id).toBe(first);
    expect(rediscover(state,{exclude:[first]}).forgotten?.id).not.toBe(first);
    expect(rediscover(state,{forgotten:false})).toEqual({});
  });
});
