// The step of a note in research (#3573, docs/design/research-steps.md): whether it is a hypothesis, a finding or a thesis,
// and what the user made of it. It is kept in the note itself, as `research`, so it has the same history, baseline and Undo.
// Only the user can change it. research-guard.mjs sees to that, whichever way a change comes in.
import { isDeepStrictEqual } from 'node:util';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { heldIn, isByMe } from './research-guard.mjs';
import { LIKELIHOODS, STEPS, needResearch } from './research-shape.mjs';
import { Refusal } from './schema.mjs';
import { savingSettings } from './settings-log.mjs';
import { BY_SIGNED_IN } from './who-writes.mjs';

const SWITCH = 'research_steps';

/** Whether this workspace offers the steps. What is kept in the notes stays when it is turned off. */
export const hasSteps = ({ db }) =>
  db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(SWITCH) === 'on';

function needMe() {
  if (!isByMe()) throw new Refusal('forbidden', 'Only you can change this, in the browser where you signed in.');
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
  if (next.step === 'hypothesis' && next.result && !change.likelihood) delete next.likelihood;
  return next;
}

/**
 * Changes what the user says of a note: its step, "What would refute it", its limitations, its result or its likelihood.
 * A result and a likelihood are kept with the statement that they are about, which is the title of the note now.
 */
export function setResearch(repo, { id, rev, change }, ctx = {}) {
  needMe();
  if (!hasSteps(repo.studioDb)) throw new Refusal('forbidden', 'Research steps are off in this workspace.');
  const node = repo.getNode(id);
  if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
  const { research: _before, ...content } = JSON.parse(node.content_json || '{}');
  const next = changed(heldIn(node.content_json) ?? {}, change ?? {}, node.title);
  if (next) needResearch(next);
  const all = next ? { ...content, research: next } : content;
  // Each change is an entry of its own, so an earlier result is never lost in a later one.
  return repo.updateNode(id, rev, { content_json: all }, { ...ctx, coalesceWindowMs: 0 });
}

const contentSides = ({ diff_json: raw }) => {
  const diff = JSON.parse(raw || 'null');
  if (!Array.isArray(diff)) return diff?.content_json === undefined ? null : [null, diff.content_json];
  const one = diff.find(({ path }) => path === '/content_json');
  return one ? [one.before, one.after] : null;
};

/**
 * Whether the user wrote what a note holds as its step. An app from before this guard lets anyone write it, so the change
 * log tells. What the log doesn't know of counts as not theirs.
 */
export function isMine(db, node) {
  const now = heldIn(node.content_json);
  if (!now) return true;
  const rows = db.prepare(
    `SELECT r.diff_json, (${BY_SIGNED_IN} OR r.actor_kind = 'human') AS isUser FROM revisions r
     WHERE r.table_name = 'nodes' AND r.record_id = ? AND r.diff_json LIKE '%research%' ORDER BY r.rev_id DESC`,
  );
  for (const row of rows.iterate(node.id)) {
    const sides = contentSides(row)?.map(heldIn);
    if (!sides || isDeepStrictEqual(...sides)) continue;
    return isDeepStrictEqual(sides[1], now) && row.isUser === 1;
  }
  return false;
}

/** What the user said of a statement, and whether the note still says that. */
const about = ([one] = [], title) => (one ? { ...one, isOfNow: one.statement === title } : null);

/**
 * The step of a note as it is shown. `hasEvidence` is whether anything for or against it is joined to it. Null for a note
 * without one, and for one that the user did not write.
 */
export function stepOf({ db }, node, { hasEvidence = false } = {}) {
  const held = heldIn(node.content_json);
  if (!held || !STEPS[held.step] || !isMine(db, node)) return null;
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
