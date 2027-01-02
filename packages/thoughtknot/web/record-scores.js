// How far goals, outcomes and targets are, as one percentage that is worked out and never typed (#3930). Each score also says
// what it was worked out from, for "Show me why". Nothing of it is stored: it follows the records.
//
//   a target     how far its value now is from where it started to where it has to be
//   a goal       its progress, or all of it once it is done
//   an outcome   the average of the goals, outcomes and targets that are part of it. So does a strategic goal.
//
// What has no score counts for nothing, rather than for zero, and is named.

import { SCORED, kindWithFacts, objectOf, recordLinks } from './record-facts.js';

const DONE = new Set(['done', 'closed', 'complete', 'completed', 'achieved', 'met']);

const AMOUNT = /^\s*(>=|<=|≥|≤|>|<)?\s*([^\d\s.,+-]{0,3})\s*([+-]?\d[\d,]*(?:\.\d+)?)\s*(\D{0,20})$/;

/**
 * An amount that was written in words, such as "≥ 40%" or "1,200 kg": its number, its unit and its sign. Null where there is
 * more than one number in it or none, because a guess would look like a fact.
 */
export function readAmount(raw) {
  const [, sign = '', before = '', digits, after = ''] = AMOUNT.exec(String(raw ?? '')) ?? [];
  if (!digits || (digits.includes(',') && !/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits))) return null;
  const limit = ['<', '<=', '≤'].includes(sign) ? 'most' : sign && 'least';
  return { number: Number(digits.replaceAll(',', '')), unit: `${before}${after}`.trim().toLowerCase(), limit };
}

const whole = (share) => Math.round(Math.min(1, Math.max(0, share)) * 100);

/** Zero is an amount too, and no words are not. */
export const isFilled = (value) => String(value ?? '').trim() !== '';

/** The score of a target, or why it has none. */
function ofTarget(record) {
  const used = {
    ...{ start: record.baseline, now: record.current },
    goal: isFilled(record.threshold) ? record.threshold : record.target,
  };
  const [start, now, goal] = [used.start, used.now, used.goal].map(readAmount);
  if (!now || !goal) return { value: null, how: 'noNumbers', used };
  if (now.unit !== goal.unit || (start && start.unit !== goal.unit)) return { value: null, how: 'units', used };
  // "At most 5" is met by anything under it, wherever it started.
  const isMost = goal.limit === 'most';
  const meets = ({ number }) => (isMost ? number <= goal.number : number >= goal.number);
  if (goal.limit && meets(now)) return { value: 100, how: isMost ? 'within' : 'reached', used };
  // What started on the right side of its limit and then crossed it has no way to go, only an amount that it is off.
  if (start && !(goal.limit && meets(start))) {
    if (start.number === goal.number) return { value: now.number === goal.number ? 100 : null, how: 'sameStart', used };
    return { value: whole((now.number - start.number) / (goal.number - start.number)), how: 'fromStart', used };
  }
  if (isMost) return { value: whole(Math.max(0, goal.number) / now.number), how: 'over', used };
  if (goal.limit && goal.number <= 0) return { value: 0, how: 'toGoal', used };
  if (goal.number <= 0) return { value: null, how: 'noNumbers', used };
  return { value: whole(now.number / goal.number), how: 'toGoal', used };
}

function ofGoal(record) {
  const raw = record.progress;
  const progress = raw === null || raw === undefined || raw === '' ? NaN : Number(String(raw).replace(/%$/, ''));
  return Number.isFinite(progress) ? { value: whole(progress / 100), how: 'progress' } : null;
}

/** What is higher up first. A link or a place between two of them says that the lower one is part of the higher one. */
const RANK = { strategic_goals: 0, outcomes: 1, goals: 2, outcome_specs: 3 };
/** The links that a user makes between two items. Another kind says something else, such as what has to be done first. */
const TIES = ['link', 'links_to', 'relates_to', 'supports', 'part_of'];

/** What is part of what, as pairs of ids: what records say themselves, and then the links and places that the user made. */
function pairsIn(local, records) {
  const rank = (id) => RANK[kindWithFacts(records.get(id))];
  const said = recordLinks(local).filter(({ kind }) => kind === 'part_of');
  const made = [
    ...(local.edges ?? []).filter((edge) => !edge.deleted_at && TIES.includes(edge.kind)),
    ...(local.placements ?? [])
      .filter((place) => !place.deleted_at)
      .map(({ child_id, parent_id }) => ({ from_id: child_id, to_id: parent_id })),
  ];
  const isBoth = ({ from_id, to_id }) => records.has(from_id) && records.has(to_id);
  return [
    ...said.filter(isBoth).map(({ from_id, to_id }) => [from_id, to_id]),
    ...made
      .filter((tie) => isBoth(tie) && rank(tie.from_id) !== rank(tie.to_id))
      .map(({ from_id, to_id }) => (rank(from_id) > rank(to_id) ? [from_id, to_id] : [to_id, from_id])),
  ];
}

const known = new WeakMap();

/** The score of each record that can have one, by its id: `{ value, how, parts, used }`. Without a value it says why. */
export function scoresIn(local) {
  const { nodes } = local;
  if (!nodes) return new Map();
  const had = known.get(nodes);
  if (had && had.edges === local.edges && had.placements === local.placements) return had.scores;
  const records = new Map();
  for (const node of nodes) if (!node.deleted_at && SCORED.includes(kindWithFacts(node))) records.set(node.id, node);
  const partsOf = new Map();
  for (const [part, whole_] of pairsIn(local, records)) {
    if (!partsOf.has(whole_)) partsOf.set(whole_, new Set());
    partsOf.get(whole_).add(part);
  }
  const scores = new Map();
  const workOut = (id, above) => {
    if (scores.has(id)) return scores.get(id);
    const node = records.get(id);
    const record = objectOf(node.content_json);
    const kind = kindWithFacts(node);
    const way = new Set(above).add(id);
    // Two that are part of each other would never end.
    const parts = [...(partsOf.get(id) ?? [])].filter((one) => !way.has(one));
    const isDone = DONE.has(String(record.status ?? '').toLowerCase());
    let score = null;
    if (kind === 'outcome_specs') score = ofTarget(record);
    else if (isDone) score = { value: 100, how: 'done' };
    else if (kind === 'goals') score = ofGoal(record);
    if (!score) {
      const all = parts.map((one) => ({ id: one, value: workOut(one, way).value }));
      const counted = all.filter((one) => one.value !== null);
      const sum = counted.reduce((total, one) => total + one.value, 0);
      const value = counted.length > 0 ? Math.round(sum / counted.length) : null;
      score = { value, how: all.length > 0 ? 'average' : 'nothing', parts: all };
    }
    scores.set(id, score);
    return score;
  };
  for (const id of records.keys()) workOut(id, []);
  known.set(nodes, { scores, edges: local.edges, placements: local.placements });
  for (const [id, { value }] of scores) ofNode.set(records.get(id), value);
  return scores;
}

const ofNode = new WeakMap();
/** The score of a record that was worked out last, or null. */
export const scoreOf = (node) => (node && ofNode.get(node)) ?? null;
