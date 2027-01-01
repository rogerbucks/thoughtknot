// What waits in Review because of the research steps (#3573): what speaks against a note, what rests on something that
// failed, and what an assistant suggests. They are answered in the note itself, where both sides show.
import { challengesOf } from './research-challenges.mjs';
import { listRecheck } from './research-recheck.mjs';
import { suggestedIn } from './research-guard.mjs';
import { SUGGESTED, readSuggestion } from './research-shape.mjs';
import { hasSteps } from './research-steps.mjs';

const SAYS = {
  refuted: 'was refuted',
  inconclusive: 'was inconclusive',
  withdrawn: 'was withdrawn',
  challenged: 'is challenged',
  changed: 'says something else now',
  deleted: 'was deleted',
};
const named = (title) => `“${title || 'Untitled'}”`;

/** The notes that hold a suggestion. With the steps off it can't be taken over, so nothing waits. */
function suggestionCards(db) {
  if (!hasSteps({ db })) return [];
  const rows = db.prepare(
    `SELECT id, title, content_json, updated_at FROM nodes WHERE deleted_at IS NULL
      AND CASE WHEN json_valid(content_json) THEN json_type(content_json, '$.${SUGGESTED}') END = 'object'`,
  );
  return rows.all().flatMap(({ id, title, content_json, updated_at }) => {
    if (!readSuggestion(suggestedIn(content_json))) return [];
    const note = { id, title: title || 'Untitled' };
    const label = `An assistant suggests a research step for ${named(title)}`;
    return [
      {
        id: `suggestion/${id}`,
        kind: 'suggestion',
        label,
        note,
        why: null,
        who: null,
        job: null,
        at: updated_at,
        // After what has changed: it counts for nothing until taken, and 50 of them would push the rest off the list.
        weight: 3.5,
      },
    ];
  });
}

/** `research` tells of the research notes that private ones speak about, for the review of Private. */
export function researchCards(db, research = null) {
  const titleOf = db.prepare('SELECT title FROM nodes WHERE id = ?').pluck();
  const all = challengesOf(db).flatMap((one) => {
    const about = research?.of(one.note);
    if (!about) return [one];
    // Its title and the decisions on it are in Research, and they can open an answered one again.
    const now = about.now ? challengesOf(db, one.note, about.now).find(({ id }) => id === one.id) : one;
    return now ? [{ ...now, about }] : [];
  });
  const against = all
    .filter((one) => one.state !== 'answered')
    .map((one) => {
      const about = one.about && { about: { id: one.about.id, isGone: one.about.isGone, from: one.from } };
      const note = { id: one.note, title: one.about?.title || titleOf.get(one.note) || 'Untitled', ...about };
      const isToCheck = one.state === 'check';
      const label = `${named(one.source)} ${isToCheck ? 'may speak' : 'speaks'} against ${named(note.title)}`;
      const says = { why: one.why || null, who: one.who, job: null, at: one.at };
      return { id: `challenge/${one.id}`, kind: 'challenge', label, note, ...says, weight: isToCheck ? 2.5 : 0.2 };
    });
  const again = [...listRecheck(db), ...(research?.recheck() ?? [])].map(({ note, causes }) => ({
    ...{ id: `recheck/${note.id}`, kind: 'recheck', label: `Look at ${named(note.title)} again`, note, weight: 0.3 },
    ...{ why: null, who: null, job: null, at: '' },
    causes: causes.map(({ title, why }) => `It rests on ${named(title)}, which ${SAYS[why]}.`),
  }));
  return [...against, ...again, ...suggestionCards(db)];
}
