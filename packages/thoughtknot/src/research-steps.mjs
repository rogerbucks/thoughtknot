// The step of a note in research (#3573, docs/design/research-steps.md): whether it is a hypothesis, a finding or a thesis,
// and what the user made of it. It is kept in the note itself, as `research`, so it has the same history, baseline and Undo.
// Only the user can change it. research-guard.mjs sees to that, whichever way a change comes in.
import { nowUtcZ } from './core-repo-helpers.mjs';
import { openMissing } from './research-challenge-guard.mjs';
import { heldIn, needMe } from './research-guard.mjs';
import { isMyStep } from './research-mine.mjs';
import { LIKELIHOODS, STEPS, needResearch } from './research-shape.mjs';
import { Refusal } from './schema.mjs';
import { savingSettings } from './settings-log.mjs';

const SWITCH = 'research_steps';

/** Whether this workspace offers the steps. What is kept in the notes stays when it is turned off. */
export const hasSteps = ({ db }) =>
  db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(SWITCH) === 'on';

export function needSteps(studioDb) {
  if (!hasSteps(studioDb)) throw new Refusal('forbidden', 'Research steps are off in this workspace.');
}

export function setSteps(studioDb, isOn) {
  needMe();
  if (typeof isOn !== 'boolean') throw new Refusal('schema', 'Turn the research steps on or off.');
  const read = () => ({ isOn: hasSteps(studioDb) });
  savingSettings(studioDb, { group: 'research', read }, () =>
    studioDb.db
      .prepare(
        'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      .run(SWITCH, isOn ? 'on' : 'off'),
  );
  studioDb.writeImmediate((db) => openMissing(db));
}

const PARTS = ['step', 'refute', 'limits', 'result', 'likelihood'];

/** The parts after a change. What no longer fits goes, and the history has it. */
function changed(before, change, statement) {
  const at = nowUtcZ();
  const next = { ...before };
  for (const [part, value] of Object.entries(change)) {
    if (!PARTS.includes(part)) throw new Refusal('schema', `A step has no "${part}".`);
    if (value === null || value === '') delete next[part];
    else if (part === 'step' || part === 'limits') next[part] = value;
    else if (part === 'refute') next.refute = [{ text: value, at }];
    else next[part] = [{ ...(value.why ? { why: value.why } : {}), is: value.is, statement, at }];
  }
  if (next.step === undefined) return null;
  if (next.step !== before.step) for (const part of ['result', 'likelihood']) if (!change[part]) delete next[part];
  if (next.step !== 'hypothesis') delete next.refute;
  if (next.step === 'finding') delete next.likelihood;
  else delete next.limits;
  // How likely it is says nothing any more once the user has settled it.
  const isSettled = next.step === 'hypothesis' && next.result?.[0].statement === statement;
  const isWithdrawn = next.result?.[0].is === 'withdrawn';
  if ((isSettled || isWithdrawn) && !change.likelihood) delete next.likelihood;
  return next;
}

/**
 * Changes what the user says of a note: its step, "What would refute it", its limitations, its result or its likelihood.
 * A result and a likelihood are kept with the statement that they are about, which is the title of the note now.
 */
export function setResearch(repo, { id, rev, change }, ctx = {}) {
  needMe();
  needSteps(repo.studioDb);
  const node = repo.getNode(id);
  if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
  const { research: _before, ...content } = JSON.parse(node.content_json || '{}');
  // What someone else wrote with an older app does not become the user's by a change beside it.
  const before = isMyStep(repo.studioDb.db, node) ? (heldIn(node.content_json) ?? {}) : {};
  const next = changed(before, change ?? {}, node.title);
  if (next) needResearch(next);
  const all = next ? { ...content, research: next } : content;
  // Each change is an entry of its own, so an earlier result is never lost in a later one.
  return repo.updateNode(id, rev, { content_json: all }, { ...ctx, coalesceWindowMs: 0 });
}

/** What the user said of a statement, and whether the note still says that. */
const about = ([one] = [], title) => (one ? { ...one, isOfNow: one.statement === title } : null);

/**
 * The step of a note as it is shown. `hasEvidence` is whether anything for or against it is joined to it. Null for a note
 * without one, and for one that the user did not write.
 */
export function stepOf({ db }, node, { hasEvidence = false } = {}) {
  const held = heldIn(node.content_json);
  if (!held || !STEPS[held.step] || !isMyStep(db, node)) return null;
  const result = about(held.result, node.title);
  const { open } = STEPS[held.step];
  const start = held.step === 'hypothesis' && hasEvidence ? 'testing' : open;
  return {
    step: held.step,
    state: result?.isOfNow ? result.is : start,
    result,
    likelihood: about(held.likelihood, node.title),
    refute: held.refute?.[0] ?? null,
    limits: held.limits ?? null,
  };
}

export { LIKELIHOODS, STEPS };
