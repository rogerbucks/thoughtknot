// What waits in Review because of the research steps (#3573): what speaks against a note, and what rests on something that
// failed. They are answered in the note itself, where both sides show.
import { challengesOf } from './research-challenges.mjs';
import { listRecheck } from './research-recheck.mjs';

const SAYS = {
  refuted: 'was refuted',
  inconclusive: 'was inconclusive',
  withdrawn: 'was withdrawn',
  challenged: 'is challenged',
  changed: 'says something else now',
  deleted: 'was deleted',
};
const named = (title) => `“${title || 'Untitled'}”`;

export function researchCards(db) {
  const titleOf = db.prepare('SELECT title FROM nodes WHERE id = ?').pluck();
  const against = challengesOf(db)
    .filter((one) => one.state !== 'answered')
    .map((one) => {
      const note = { id: one.note, title: titleOf.get(one.note) || 'Untitled' };
      const isToCheck = one.state === 'check';
      const label = `${named(one.source)} ${isToCheck ? 'may speak' : 'speaks'} against ${named(note.title)}`;
      const says = { why: one.why || null, who: one.who, job: null, at: one.at };
      return { id: `challenge/${one.id}`, kind: 'challenge', label, note, ...says, weight: isToCheck ? 2.5 : 0.2 };
    });
  const again = listRecheck(db).map(({ note, causes }) => ({
    ...{ id: `recheck/${note.id}`, kind: 'recheck', label: `Look at ${named(note.title)} again`, note, weight: 0.3 },
    ...{ why: null, who: null, job: null, at: '' },
    causes: causes.map(({ title, why }) => `It rests on ${named(title)}, which ${SAYS[why]}.`),
  }));
  return [...against, ...again];
}
