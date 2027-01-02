// Works back from goals (#3930): what has to be done first, and by when. The sums are those of the planner (workback-planner.js),
// which assistants use too. This reads the records of the screen for it.

import { objectOf } from './record-facts.js';
import { allLinks } from './note-screen-used.js';
import { computeWorkbackPlan } from './workback-planner.js';
import { WB_BLOCKED, WB_GOAL_STORES, WB_MET, wbArr, wbKey } from './workback-graph.js';

const KINDS = [...WB_GOAL_STORES, 'outcome_specs', 'now', 'schedule', 'risks', 'issues', 'decisions', 'items'];
/** The names that a record keeps the ids of others under. */
const ID_KEYS = [
  ...['depends_on', 'needs', 'prerequisites', 'requires', 'feeds_into', 'unlocks', 'enables', 'affects', 'blocks'],
];
const FOR_KEYS = ['goal_ids', 'goal_id', 'outcome_ids', 'outcome_id'];
const UP_KEYS = ['strategic_goal_id', 'outcome_id', 'goal_id', 'parent_id'];

const kindOf = (node) => objectOf(node.properties_json)._legacy_collection ?? node.kind;

/** A risk that is small and quiet is nothing to do first. The planner would take it for a step on the way. */
const isQuietRisk = (kind, { severity, impact, status }) =>
  kind === 'risks' && !['high', 'critical'].includes(wbKey(severity || impact)) && !WB_BLOCKED.has(wbKey(status));

/** The records by kind, with the ids that this screen knows them by. */
function storesOf(nodes) {
  const records = nodes.filter((node) => !node.deleted_at && KINDS.includes(kindOf(node)));
  const idOf = new Map();
  for (const node of records)
    for (const id of [objectOf(node.properties_json)._legacy_id, node.id]) if (id) idOf.set(id, node.id);
  const here = (content, keys) => [
    ...new Set(keys.flatMap((key) => wbArr(content[key])).flatMap((id) => idOf.get(id) ?? [])),
  ];
  const stores = {};
  for (const node of records) {
    const content = objectOf(node.content_json);
    const kind = kindOf(node);
    const ids = Object.fromEntries(
      ID_KEYS.map((key) => [key, here(content, [key])]).filter(([, all]) => all.length > 0),
    );
    // A goal is part of the way to its outcome. Anything else says which goals it is for.
    if (WB_GOAL_STORES.includes(kind)) ids.enables = [...(ids.enables ?? []), ...here(content, UP_KEYS)];
    else if (!isQuietRisk(kind, content)) ids.goal_ids = here(content, FOR_KEYS);
    const bare = Object.fromEntries(
      Object.entries(content).filter(([key]) => ![...ID_KEYS, ...FOR_KEYS].includes(key)),
    );
    (stores[kind] ??= []).push({ ...bare, ...ids, id: node.id, title: node.title });
  }
  return stores;
}

/** The goals and outcomes that are not reached yet, the ones with a date first. */
export function openGoals(local) {
  const stores = storesOf(local.nodes);
  const all = WB_GOAL_STORES.flatMap((kind) => stores[kind] ?? []);
  return all.filter((one) => !WB_MET.has(wbKey(one.status || one.lifecycle_status || one.state)));
}

/** The plan back from these goals. `dates` tries another date for some of them, and saves nothing. */
export function workBack(local, goalIds, { dates = {}, today }) {
  // A step that was added from here says what it came from. Its goals say what it is for, and the two would go round.
  const isStep = new Set(
    local.nodes.filter((node) => objectOf(node.content_json).source === 'workback_proposal').map(({ id }) => id),
  );
  const relations = allLinks(local)
    .filter((link) => !link._virtual && !(link.kind === 'derived_from' && isStep.has(link.from_id)))
    .map((link) => ({ from: link.from_id, to: link.to_id, type: link.kind }));
  const plan = computeWorkbackPlan({ goalIds, stores: storesOf(local.nodes), relations, targetDates: dates, today });
  return { ...plan, first: firstOf(plan) };
}

/** How many goals it helps, where an outcome that it only helps through one of its goals is not counted again. */
function helpsOf(plan, id) {
  const ids = plan.sharedPrerequisites.find((one) => one.id === id)?.unlocksGoalIds ?? [];
  const wayTo = new Map(plan.chains.map((chain) => [chain.goalId, chain.nodeIds]));
  return ids.filter((goal) => !ids.some((other) => other !== goal && wayTo.get(goal)?.includes(other))).length;
}

/** What to do first, in the order to read it: each thing once, and only what can be done now. */
function firstOf(plan) {
  const first = { blocked: [], shared: [], next: [], unclear: [] };
  for (const node of plan.nodes) {
    const { state } = node.readiness;
    const helps = helpsOf(plan, node.id);
    const needsDate = plan.adviceByCategory.clarify_unknowns.some((one) => one.id === node.id);
    if (state === 'blocked') first.blocked.push({ node });
    else if (state === 'actionable' && helps > 1) first.shared.push({ node, helps });
    else if (state === 'actionable') first.next.push({ node });
    if (state === 'unknown' || needsDate) first.unclear.push({ node });
  }
  const byStart = (a, b) => (a.node.latestStart || '9').localeCompare(b.node.latestStart || '9');
  for (const list of Object.values(first)) list.sort(byStart);
  return first;
}
