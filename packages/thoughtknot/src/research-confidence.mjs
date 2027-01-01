// How good the evidence behind a step is (#3573). The app works it out each time it is shown, so nobody can set it and it
// can't be out of date. It is as sure as the weakest part: a reason in the note, or a note that it rests on.
import { evidenceOf } from './evidence.mjs';

export const LEVELS = ['low', 'medium', 'high'];
/** How sure the other note is, for what the user made of it. Anything that is not settled is not sure. */
const SURE = { checked: 'high', supported: 'high', held: 'high' };

/** `stepOf` gives the step of a note. A note without one is as sure as the user's check of it makes it. */
export function sureOf(node, stepOf) {
  const step = stepOf(node);
  if (step) return SURE[step.state] ?? 'low';
  return node.trust_status === 'official' ? 'high' : 'medium';
}

/**
 * The confidence in a step, and what holds it back. Only links that the user stands behind count. What speaks
 * against the statement keeps it from being high until the user has answered it: `open` has what they have not.
 */
export function confidenceOf(db, node, links, stepOf, open) {
  const read = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const counts = links.filter((one) => one.isMine);
  const behind = counts.filter(
    (one) => (one.kind === 'supports' && !one.isFrom) || (one.kind === 'rests_on' && one.isFrom),
  );
  const parts = [
    // A private note is in the other vault, so how sure it is comes with it.
    ...behind.map(({ note, sure }) => ({
      ...{ why: 'note', title: note.title },
      level: sure ?? sureOf(read.get(note.id), stepOf),
    })),
    ...Object.values(evidenceOf(db, node)).map(({ sure }) => ({ why: 'reason', level: sure })),
  ];
  const isAgainst = open.length > 0 || counts.some((one) => one.kind === 'contradicts' && !one.isFrom);
  if (parts.length === 0) return { level: 'low', why: isAgainst ? 'against' : 'nothing' };
  if (open.length > 0) parts.push({ why: 'against', level: 'medium' });
  const weakest = LEVELS.map((level) => parts.find((one) => one.level === level)).find(Boolean);
  return weakest.level === 'high' ? { level: 'high', why: 'all' } : weakest;
}
