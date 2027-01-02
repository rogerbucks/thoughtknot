// Shared card normalizer, edge helpers, and generic Hierarchy band builder (#4037). Zero DOM.
import { choiceName } from './known-names.js';
import { factsOfRecord, kindWithFacts, objectOf } from './record-facts.js';
import { wordsFor } from './words.js';
import { WB_BLOCKED, WB_REACHED, wbArr, wbIsoDate, wbKey, wbStr } from './workback-graph.js';

const sayStatus = wordsFor('treeBandsStatus', { on_track: 'on track', off_track: 'off track' });

const PILLAR_KEYS = [
  'strategic_goal_id',
  'strategic_goal_ids',
  'pillar_id',
  'pillarId',
  'pillar_ids',
  'linked_pillars',
];
const STATUS_TONES = [
  ['risk', new Set(['critical', 'off_track', 'red'])],
  ['warn', new Set(['watch', 'watching', 'mitigating', 'amber', 'warning', 'behind', 'paused'])],
  ['brand', new Set(['active', 'in_progress', 'open', 'ready', 'proposed'])],
  ['ok', new Set(['on_track', 'healthy', 'green'])],
];

export const isVisibleNode = (node) =>
  Boolean(node?.id) &&
  !node.deleted_at &&
  !node._virtual &&
  wbKey(node.zone || node.vault) !== 'private' &&
  objectOf(node.properties_json)._private !== true;

export const readRec = (item) => {
  if (!item || typeof item !== 'object') return {};
  if (item.content_json !== undefined || item.properties_json !== undefined) {
    return { ...factsOfRecord(objectOf(item.content_json)), ...objectOf(item.properties_json) };
  }
  return item;
};

export const kindOf = (item) => kindWithFacts(item) || wbStr(item?.kind);

const toneOfStatus = (status) => {
  const k = wbKey(status);
  if (!k) return 'muted';
  if (WB_REACHED.has(k)) return 'ok';
  if (WB_BLOCKED.has(k)) return 'risk';
  return STATUS_TONES.find(([, set]) => set.has(k))?.[0] ?? 'muted';
};

const formatStatus = (rawStatus) => {
  if (!rawStatus) return '';
  const key = wbKey(rawStatus);
  if (key === 'on_track' || key === 'off_track') return sayStatus(key);
  return String(choiceName(rawStatus));
};

export const cardFromNode = (item, scores, extra = {}) => {
  const rec = readRec(item);
  const rawStatus = wbStr(rec.status || rec.lifecycle_status || rec.state);
  const val = scores?.get?.(item.id)?.value;
  return {
    id: item.id,
    kind: kindOf(item),
    code: wbStr(rec.code || rec._legacy_code),
    title: wbStr(item.title || rec.title || rec.name || item.id),
    summary: wbStr(rec.summary || rec.why),
    status: formatStatus(rawStatus),
    tone: toneOfStatus(rawStatus),
    isOngoing: wbKey(rec.mission_type) === 'ongoing',
    targetDate: wbIsoDate(rec.target_date || rec.due || rec.deadline) || wbStr(rec.horizon),
    score: typeof val === 'number' && Number.isFinite(val) ? val : null,
    ...extra,
  };
};

export const linkedPillarIds = (item, rec = readRec(item)) => PILLAR_KEYS.flatMap((k) => wbArr(rec[k]));

export const edgeAdder = (list) => (from, to, kind) => {
  if (from && to && from !== to) list.push({ id: `${from}->${to}:${kind}`, from, to, kind });
};

export const dedupeEdges = (edges) => {
  const seen = new Set();
  return edges.filter((e) => {
    const key = `${e.from}|${e.to}|${e.kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

function flattenUnder(list, parentId, scores, addEdge) {
  const out = [];
  for (const b of list ?? []) {
    if (!b?.node) continue;
    out.push(cardFromNode(b.node, scores));
    addEdge(parentId, b.node.id, 'contains');
    if (b.under?.length) out.push(...flattenUnder(b.under, b.node.id, scores, addEdge));
  }
  return out;
}

/** Builds a banded model for any regular note using Hierarchy (`way: 'bands'`). */
export function buildGenericBands({ rootId = 'root', rootTitle = '', branches = [], scores = new Map() } = {}) {
  const hasLinks = branches.some((b) => (b.under?.length ?? 0) > 0 || (b.also?.length ?? 0) > 0);
  const alsoTargets = new Set();
  const edges = [];
  const addEdge = edgeAdder(edges);
  const walkAlso = (list) => {
    for (const b of list ?? []) {
      for (const other of b.also ?? [])
        if (other?.id) (alsoTargets.add(b.node.id), addEdge(other.id, b.node.id, 'also'));
      walkAlso(b.under);
    }
  };
  walkAlso(branches);
  const [primary, sub, columns, unlinked] = [[], [], [], []];
  for (const b of branches) {
    if (!b?.node) continue;
    if (hasLinks && !(b.under?.length || b.also?.length || alsoTargets.has(b.node.id))) {
      unlinked.push(cardFromNode(b.node, scores));
      continue;
    }
    primary.push(cardFromNode(b.node, scores));
    addEdge(rootId, b.node.id, 'root');
    for (const child of b.under ?? []) {
      if (!child?.node) continue;
      if (!child.under?.length) {
        sub.push(cardFromNode(child.node, scores));
        addEdge(b.node.id, child.node.id, 'feeds');
      } else {
        columns.push({
          ...cardFromNode(child.node, scores),
          isGroup: false,
          items: flattenUnder(child.under, child.node.id, scores, addEdge),
        });
        addEdge(b.node.id, child.node.id, 'supports');
      }
    }
  }
  const count = primary.length + sub.length + columns.reduce((s, c) => s + 1 + c.items.length, 0) + unlinked.length;
  return {
    root: { id: rootId, title: rootTitle, isRoot: true, count },
    primary,
    topics: [],
    sub,
    columns,
    unlinked,
    edges: dedupeEdges(edges),
    isStrategy: false,
  };
}
