import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/db';
import { cachedSnapshot, demoSnapshot, saveSnapshot, type Snapshot } from '../src/data';
import { canSwitch, destination, makeDevice, persistDevice, previewLibrary, validateCompanion } from '../src/device';
import { buildModel } from '../src/model';
import { Outbox } from '../src/outbox';

const text = '; note\r\n+ 2026-01-01 [ice] A | Ice | owned\r\n> 2026-01-02 ice\r\n& 2026-01-03 [win] Winter\r\n& 2026-01-03 win + ice';
const today = '2026-12-01';
const mock = () => ({ ...memoryStore(), persistent: true });

describe('device libraries', () => {
  it('replays the original text, dates, comments, IDs and lists after reopening', async () => {
    const store = mock();
    const next = await persistDevice(store, makeDevice(text));
    const saved = await cachedSnapshot(store);
    expect(saved).toEqual(next);
    expect(saved!.tsundoku).toBe(text);
    expect(previewLibrary(text, today)).toMatchObject({ books: 1, events: 4, lists: 1, errors: [] });
    expect(buildModel(saved!, today).state.books[0]).toMatchObject({ id: 'ice', state: 'reading' });
    expect(previewLibrary('this is not a log', today).errors.length).toBeGreaterThan(0);
  });
  it('keeps the original across demo and remote cache updates', async () => {
    const store = mock();
    const device = await persistDevice(store, makeDevice(text, true));
    const demo = demoSnapshot({ tsundoku: '', recipes: '', moods: '' });
    await saveSnapshot(store, demo);
    await saveSnapshot(store, { ...demo, origin: 'github', repo: 'a/b' });
    expect(await store.get('files', 'device')).toEqual(device);
    expect((await cachedSnapshot(store))?.origin).toBe('github');
  });
  it('rejects volatile storage, failed commits and stale editors', async () => {
    await expect(persistDevice(memoryStore(), makeDevice(text))).rejects.toThrow(/unavailable/);
    const store = mock();
    const first = await persistDevice(store, makeDevice(text));
    const next = await persistDevice(store, { ...first, dirty: true });
    await expect(persistDevice(store, first)).rejects.toThrow(/another tab/);
    await expect(
      persistDevice(
        {
          ...store,
          commit: async () => {
            throw Error('quota');
          },
        },
        next,
      ),
    ).rejects.toThrow(/quota/);
    expect(await cachedSnapshot(store)).toEqual(next);
  });
  it('validates each optional file independently', () => {
    expect(() => validateCompanion('recipes', '[winter]\nmode: weighted')).not.toThrow();
    expect(() => validateCompanion('recipes', '[winter]\nmode: typo')).toThrow(/recipes.txt/);
    expect(() => validateCompanion('moods', 'garbage')).toThrow(/moods.txt/);
  });
});
describe('outbox destinations', () => {
  const cfg = { owner: 'fake', repo: 'test', branch: 'main', folder: 'books' };
  const target = destination(cfg)!;
  it('binds pre-upgrade edits once and compares every part of the destination', async () => {
    const store = mock();
    await (await Outbox.open(store)).add(['line'], 'label');
    const snapshot: Snapshot = { ...makeDevice(''), origin: 'github', repo: 'fake/test', branch: 'main', folder: 'books' };
    const box = await Outbox.open(store, destination(snapshot));
    expect(canSwitch(box.items, target)).toBe(true);
    expect(canSwitch(box.items)).toBe(false);
    for (const key of Object.keys(cfg)) expect(canSwitch(box.items, destination({ ...cfg, [key]: 'new' }))).toBe(false);
    expect((await Outbox.open(store, 'new')).items[0]?.destination).toBe(target);
  });
  it('never sends unbound legacy items to a newly configured repository', async () => {
    const store = mock();
    await (await Outbox.open(store)).add(['line'], 'label');
    const box = await Outbox.open(store, null);
    expect(box.blocked()?.error).toContain('unknown');
    expect(canSwitch(box.items, target)).toBe(false);
  });
  it('rolls back a failed enqueue', async () => {
    const box = await Outbox.open({
      ...mock(),
      set: async () => {
        throw Error('full');
      },
    });
    await expect(box.add(['line'], 'test', new Date(), target)).rejects.toThrow('full');
    expect(box.lines()).toEqual([]);
  });
});
