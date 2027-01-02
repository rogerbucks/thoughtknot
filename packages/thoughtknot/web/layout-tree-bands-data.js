// Pure data classifier for the Strategy Map and banded hierarchy layout (#4037). Zero DOM.
import {
  buildGenericBands,
  cardFromNode,
  dedupeEdges,
  edgeAdder,
  isVisibleNode,
  kindOf,
  linkedPillarIds,
  readRec,
} from './layout-tree-bands-core.js';
import { recordLinks } from './record-facts.js';
import { wordsFor } from './words.js';
import { WB_REACHED, wbArr, wbKey, wbStr } from './workback-graph.js';

const say = wordsFor('treeBandsData', { strategy: 'Strategy' });

export { buildGenericBands };

/** Orders primary outcomes left-to-right to keep `feeds_into` links non-crossing. */
function orderPrimaryOutcomes(primaries, primaryEdges, subCountByPrimary, pillarLinksByPrimary) {
  const byId = new Map(primaries.map((o) => [o.id, o]));
  const inEdges = new Map(primaries.map((o) => [o.id, []]));
  const linked = new Set();
  for (const e of primaryEdges) {
    inEdges.get(e.to)?.push(e.from);
    linked.add(e.from);
    linked.add(e.to);
  }
  const standalone = primaries.filter((o) => !linked.has(o.id));
  const connected = primaries.filter((o) => linked.has(o.id));
  const placed = new Set(standalone.map((o) => o.id));
  const ordered = [...standalone];
  const hubs = connected
    .filter((o) => inEdges.get(o.id).length > 0)
    .sort((a, b) => inEdges.get(b.id).length - inEdges.get(a.id).length);
  for (const hub of hubs) {
    if (placed.has(hub.id)) continue;
    const feeders = inEdges
      .get(hub.id)
      .filter((id) => !placed.has(id))
      .map((id) => byId.get(id))
      .filter(Boolean);
    const heavy = (o) => (subCountByPrimary.get(o.id) || 0) + (pillarLinksByPrimary.get(o.id) || 0) > 0;
    const sorted = [...feeders.filter((o) => !heavy(o)), ...feeders.filter(heavy)];
    const split = Math.ceil(feeders.length / 2);
    for (const f of [...sorted.slice(0, split), hub, ...sorted.slice(split)]) {
      if (placed.has(f.id)) continue;
      placed.add(f.id);
      ordered.push(f);
    }
  }
  for (const o of connected) if (!placed.has(o.id)) ordered.push(o);
  return ordered;
}

/** Classifies outcomes into primary vs sub-outcomes and builds `feeds_into` edges without truncation. */
export function classifyOutcomeGraph(outcomes = [], pillars = []) {
  const list = outcomes.filter((o) => o?.id);
  const outcomeIds = new Set(list.map((o) => o.id));
  const norm = list.map((raw) => {
    const rec = readRec(raw);
    return {
      raw,
      id: raw.id,
      level: wbKey(rec.level),
      feedsInto: wbArr(rec.feeds_into),
      pillars: linkedPillarIds(raw, rec),
    };
  });
  const isSub = (o) =>
    o.level === 'sub' || (o.level !== 'primary' && o.feedsInto.some((t) => outcomeIds.has(t) && t !== o.id));
  let [subItems, primaryItems] = [[], []];
  for (const o of norm) (isSub(o) ? subItems : primaryItems).push(o);
  if (primaryItems.length === 0 && norm.length > 0) [primaryItems, subItems] = [norm, []];
  const primarySet = new Set(primaryItems.map((o) => o.id));
  const byId = new Map(norm.map((o) => [o.id, o]));
  const resolvePrimary = (id) => {
    const seen = new Set();
    for (let cur = id; cur && !seen.has(cur);) {
      if (primarySet.has(cur)) return cur;
      seen.add(cur);
      cur = byId.get(cur)?.feedsInto.find((t) => outcomeIds.has(t) && !seen.has(t)) ?? null;
    }
    return null;
  };
  const primaryEdges = primaryItems.flatMap((o) =>
    o.feedsInto.filter((t) => primarySet.has(t) && t !== o.id).map((to) => ({ from: o.id, to })),
  );
  const subEdges = subItems.flatMap((s) =>
    s.feedsInto.filter((t) => outcomeIds.has(t) && t !== s.id).map((to) => ({ from: s.id, to })),
  );
  const subCountByPrimary = new Map();
  for (const s of subItems) {
    const pId = resolvePrimary(s.id);
    if (pId) subCountByPrimary.set(pId, (subCountByPrimary.get(pId) || 0) + 1);
  }
  const pillarIds = new Set(pillars.map((p) => p.id));
  const pillarLinksByPrimary = new Map();
  for (const o of primaryItems) {
    const count = o.pillars.filter((pid) => pillarIds.size === 0 || pillarIds.has(pid)).length;
    if (count > 0) pillarLinksByPrimary.set(o.id, count);
  }
  const ordered = orderPrimaryOutcomes(primaryItems, primaryEdges, subCountByPrimary, pillarLinksByPrimary);
  return {
    primary: ordered.map((o) => o.raw),
    sub: subItems.map((o) => o.raw),
    primaryEdges,
    subEdges,
    resolvePrimary,
  };
}

function buildTopicCards(allNodes, edges = [], placements = []) {
  const visible = allNodes.filter(isVisibleNode);
  const topics = visible.filter((n) => kindOf(n) === 'topics');
  const topicIds = new Set(topics.map((t) => t.id));
  const childrenByTopic = new Map([...topicIds].map((id) => [id, new Set()]));
  for (const p of placements)
    if (!p?.deleted_at && topicIds.has(p.parent_id)) childrenByTopic.get(p.parent_id).add(p.child_id);
  for (const e of edges) if (!e?.deleted_at && topicIds.has(e.from_id)) childrenByTopic.get(e.from_id).add(e.to_id);
  const items = visible.filter((n) => kindOf(n) !== 'topics');
  return topics.map((t) => {
    const nameKey = wbStr(t.title).toLowerCase();
    let openCount = 0;
    for (const item of items) {
      const irec = readRec(item);
      const belongs =
        item.topic === t.id ||
        (nameKey && wbStr(item.topic).toLowerCase() === nameKey) ||
        irec.area === t.id ||
        childrenByTopic.get(t.id)?.has(item.id);
      if (belongs && !WB_REACHED.has(wbKey(irec.status))) openCount += 1;
    }
    return cardFromNode(t, null, {
      kind: 'topics',
      tone: openCount > 0 ? 'brand' : 'muted',
      isOngoing: false,
      isTopic: true,
      openCount,
    });
  });
}

function collectStrategyRecords({ places, nodesById, allNodes }) {
  const fromPlaces = (places ?? []).map((p) => nodesById?.get?.(p.child_id)).filter(isVisibleNode);
  const base = fromPlaces.length > 0 ? fromPlaces : (allNodes ?? []).filter(isVisibleNode);
  const groups = { outcomes: [], pillars: [], goals: [], other: [] };
  for (const node of base) {
    const k = kindOf(node);
    if (k === 'outcomes') groups.outcomes.push(node);
    else if (k === 'strategic_goals') groups.pillars.push(node);
    else if (k === 'goals') groups.goals.push(node);
    else if (k !== 'topics') groups.other.push(node);
  }
  return groups;
}

function mapOutcomePillars(outcomes, pillars, allEdges, pillarById) {
  const outcomePillars = new Map(outcomes.map((o) => [o.id, new Set()]));
  for (const o of outcomes)
    for (const pid of linkedPillarIds(o)) if (pillarById.has(pid)) outcomePillars.get(o.id).add(pid);
  for (const p of pillars) {
    const rec = readRec(p);
    for (const oid of [...wbArr(rec.outcome_id), ...wbArr(rec.outcome_ids)])
      if (outcomePillars.has(oid)) outcomePillars.get(oid).add(p.id);
  }
  for (const e of allEdges) {
    if (pillarById.has(e.from_id) && outcomePillars.has(e.to_id)) outcomePillars.get(e.to_id).add(e.from_id);
    if (pillarById.has(e.to_id) && outcomePillars.has(e.from_id)) outcomePillars.get(e.from_id).add(e.to_id);
  }
  return outcomePillars;
}

function placeGoalsInColumns({
  goals,
  other,
  scores,
  pillarById,
  outcomeById,
  allEdges,
  outcomePillars,
  resolvePrimary,
  addEdge,
}) {
  const groupCols = new Map();
  const unlinked = [];
  for (const g of goals) {
    const rec = readRec(g);
    const card = cardFromNode(g, scores);
    const linkedIds = allEdges.map((e) => (e.from_id === g.id ? e.to_id : e.to_id === g.id ? e.from_id : null));
    const directPillar =
      linkedPillarIds(g, rec).find((id) => pillarById.has(id)) || linkedIds.find((id) => pillarById.has(id));
    const directOutcomes = [...wbArr(rec.outcome_id), ...wbArr(rec.outcome_ids), ...linkedIds].filter((id) =>
      outcomeById.has(id),
    );
    if (directPillar) {
      pillarById.get(directPillar).items.push(card);
      addEdge(directPillar, g.id, 'contains');
      for (const oid of directOutcomes) addEdge(oid, g.id, 'feeds');
      continue;
    }
    const firstOutcome = directOutcomes[0];
    if (!firstOutcome) {
      unlinked.push(card);
      continue;
    }
    const pid =
      [...(outcomePillars.get(firstOutcome) ?? [])][0] ??
      [...(outcomePillars.get(resolvePrimary(firstOutcome)) ?? [])][0];
    if (pid && pillarById.has(pid)) {
      pillarById.get(pid).items.push(card);
      addEdge(pid, g.id, 'contains');
    } else {
      const anchorId = resolvePrimary(firstOutcome) || firstOutcome;
      if (!groupCols.has(anchorId)) {
        const title = wbStr(outcomeById.get(anchorId)?.title || anchorId);
        groupCols.set(anchorId, {
          id: `*group:${anchorId}`,
          title,
          kind: 'outcomes',
          isGroup: true,
          anchorId,
          items: [],
        });
      }
      groupCols.get(anchorId).items.push(card);
    }
    addEdge(firstOutcome, g.id, 'feeds');
  }
  for (const node of other) unlinked.push(cardFromNode(node, scores));
  return { columns: [...pillarById.values(), ...groupCols.values()], unlinked };
}

function addRenderedRecordEdges({ rootId, primary, topics, sub, columns, allEdges, builtEdges, addEdge }) {
  const renderedIds = new Set([
    rootId,
    ...[...primary, ...topics, ...sub].map((c) => c.id),
    ...columns.flatMap((c) => [c.id, ...c.items.map((i) => i.id)]),
  ]);
  for (const e of allEdges)
    if (renderedIds.has(e.from_id) && renderedIds.has(e.to_id))
      addEdge(e.from_id, e.to_id, wbStr(e.kind || 'links_to'));
  return dedupeEdges(builtEdges);
}

/** Builds the 4-band Strategy Map model from Strategy records, Topics, edges, and scores. */
export function buildStrategyBands({
  rootId = '*screen:strategy',
  rootTitle = say('strategy'),
  places = [],
  nodesById = new Map(),
  allNodes = [],
  edges = [],
  placements = [],
  scores = new Map(),
} = {}) {
  const visibleAll = (allNodes ?? []).filter(isVisibleNode);
  const { outcomes, pillars, goals, other } = collectStrategyRecords({ places, nodesById, allNodes: visibleAll });
  const graph = classifyOutcomeGraph(outcomes, pillars);
  const [primary, sub, topics] = [
    graph.primary.map((n) => cardFromNode(n, scores)),
    graph.sub.map((n) => cardFromNode(n, scores)),
    buildTopicCards(visibleAll, edges, placements),
  ];
  const pillarById = new Map(
    pillars.map((p) => [p.id, cardFromNode(p, scores, { items: [], isGroup: false, isPillar: true })]),
  );
  const allOutcomes = [...graph.primary, ...graph.sub];
  const outcomeById = new Map(allOutcomes.map((o) => [o.id, o]));
  const nodeIds = new Set(visibleAll.map((n) => n.id));
  const allEdges = [...(edges ?? []), ...recordLinks({ nodes: visibleAll })].filter(
    (e) => e && !e.deleted_at && nodeIds.has(e.from_id) && nodeIds.has(e.to_id) && e.from_id !== e.to_id,
  );
  const outcomePillars = mapOutcomePillars(allOutcomes, pillars, allEdges, pillarById);
  const builtEdges = [];
  const addEdge = edgeAdder(builtEdges);
  for (const p of primary) addEdge(rootId, p.id, 'root');
  for (const e of [...graph.primaryEdges, ...graph.subEdges]) addEdge(e.from, e.to, 'feeds');
  for (const [oid, pids] of outcomePillars) {
    const targetOid = outcomeById.has(oid) ? oid : graph.resolvePrimary(oid);
    for (const pid of pids) addEdge(targetOid || oid, pid, 'supports');
  }
  const { columns, unlinked } = placeGoalsInColumns({
    goals,
    other,
    scores,
    pillarById,
    outcomeById,
    allEdges,
    outcomePillars,
    resolvePrimary: graph.resolvePrimary,
    addEdge,
  });
  return {
    root: {
      id: rootId,
      title: rootTitle,
      isRoot: true,
      count: primary.length + sub.length + pillars.length + goals.length + other.length,
    },
    primary,
    topics,
    sub,
    columns,
    unlinked,
    edges: addRenderedRecordEdges({ rootId, primary, topics, sub, columns, allEdges, builtEdges, addEdge }),
    isStrategy: true,
  };
}
