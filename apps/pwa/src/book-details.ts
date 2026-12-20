import { lastFinished, lastRating, type Book } from '@zeruhur/tsundoku-core';
import type { ShelfName } from './appearance';
import { lengthText, statusText } from './components';

const states = {
  available: 'In the pile',
  reading: 'Reading',
  paused: 'Paused',
  waiting: 'Waiting for chapters',
  removed: 'Removed',
  read: 'Read',
};
const date = (s: string) =>
  new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export function detailLines(b: Book, section: ShelfName) {
  const library = section === 'library';
  const finished = lastFinished(b),
    stars = lastRating(b);
  const notes = [
    library && states[b.state],
    library && finished && 'Finished ' + date(finished),
    library && stars != null && '★ ' + stars,
    !library && statusText(b),
    (!library || !finished) && b.addedOn && 'Added ' + date(b.addedOn),
  ];
  const meta = [b.year, lengthText(b), b.language?.toUpperCase(), ...b.formats];
  return {
    meta: meta.filter(Boolean).join(' · '),
    when: notes.filter(Boolean).join(' · '),
    traits: [...b.tags.map((t) => '#' + t), ...b.effectiveMoods.map((m) => '~' + m.mood)].join('   '),
  };
}
