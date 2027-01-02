// A live search (#3930): a view that shows every record of some kinds, such as all goals, and fills itself. It stands in the
// view where another note can (see "Data from", #3841), as `*live:goals,outcomes`, or `*live:risks@<topic>` for one topic.
// The filter, the order and the layout are those of the view. Nothing is copied or placed: a record that is changed here is
// changed itself, and only records that this screen was given already can show.

import { FACTS_OF, kindWithFacts } from './record-facts.js';

const LIVE = '*live:';
const SHAPE = /^\*live:([a-z_]+(?:,[a-z_]+)*)(?:@([A-Za-z0-9][\w.:-]{0,126}))?$/;

export const isLive = (from) => typeof from === 'string' && from.startsWith(LIVE);
/** The kinds that a live search can show, in the order that they are listed. */
export const LIVE_KINDS = Object.freeze(Object.keys(FACTS_OF));

/** What a live search looks for: its kinds and its topic, or null where it can't be read. The server asks this too. */
export function readLive(from) {
  const [, list, topic = null] = SHAPE.exec(isLive(from) ? from : '') ?? [];
  if (!list) return null;
  const kinds = list.split(',');
  const isGood = new Set(kinds).size === kinds.length && kinds.every((kind) => LIVE_KINDS.includes(kind));
  return isGood ? { kinds, topic } : null;
}

/** How a live search is kept. The kinds always stand in one order, so the same search is the same words. */
export const liveOf = (kinds, topic = null) =>
  `${LIVE}${LIVE_KINDS.filter((kind) => kinds.includes(kind)).join(',')}${topic ? `@${topic}` : ''}`;

const inTopic = (local, id) => {
  const area = local.nodes.find((n) => n.id === id && !n.deleted_at);
  // A topic that can't be read holds nothing here, so that the list never grows into one of all topics.
  if (!area) return () => false;
  return (node) => node.topic === area.id || (Boolean(area.topic) && node.topic === area.topic);
};

/** The records that a live search finds, as they stand in this screen now. */
export function liveNodes(local, from) {
  const { kinds, topic } = readLive(from) ?? { kinds: [], topic: null };
  const isHere = topic ? inTopic(local, topic) : () => true;
  return local.nodes.filter((node) => !node.deleted_at && kinds.includes(kindWithFacts(node)) && isHere(node));
}

const kept = new WeakMap();
/** Their places in the note that shows them. None of these is stored. */
export function livePlaces(local, from, noteId) {
  const was = kept.get(local.nodes);
  const key = `${noteId}|${from}`;
  if (was?.key === key) return was.places;
  const places = liveNodes(local, from)
    .filter((node) => node.id !== noteId)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || (a.id < b.id ? -1 : 1))
    .map((node, i) => ({
      ...{ id: `virtual-root-live-${node.id}`, parent_id: noteId, child_id: node.id, order_idx: i },
      ...{ col_span: 1, row_span: 1, rev: 0, _virtual: true },
    }));
  kept.set(local.nodes, { key, places });
  return places;
}
