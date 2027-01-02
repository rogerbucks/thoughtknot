// What the side bar lists (#3851): topics, the titled groups in them, and notes, each under what holds it. It takes what was
// read and the choices of the user, and draws nothing. Only what the screen was given is in it, so nothing here can tell of a
// note that was left out.

import { NO_TOPIC } from './all-notes.js';
import { untitled } from './common-words.js';
import { safeObj, isGroup, isItem } from './note-screen-used.js';
import { isOthers } from './other-records.js';
import { ALL_AREAS, areaLabel, isAllAreas } from './research-scope.js';
import { buildMaps } from './stage2-scope.js';
import { buildScopedMaps, isMirroredTopicNode } from './stage2-slash-actions.js';

/** How much it shows: the topic that is open, all topics, or everything opened. */
export const SHOWS = Object.freeze(['topic', 'topics', 'all']);
/** More rows than this are drawn only when they are asked for. */
export const ROWS = 300;

const inOrder = (a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1);

function readTree(local) {
  const { nodesById: stored, placementsByParent } = buildMaps(local);
  // The same lists as All research has, whatever is open now.
  const all = { ...local, rootNodeId: ALL_AREAS, activeContainerId: ALL_AREAS, activeOverride: null };
  const { nodesById, placementsByParent: places } = buildScopedMaps(all, stored, placementsByParent);
  const isListed = (id) => {
    const node = nodesById.get(id);
    return node?._virtual ? !isAllAreas(id) : isItem(node);
  };
  const [kids, holders] = [new Map(), new Map()];
  for (const [parent, list] of places) {
    if (!nodesById.has(parent)) continue;
    const ids = [...new Set([...list].sort(inOrder).flatMap((p) => (p.deleted_at ? [] : [p.child_id])))].filter(
      isListed,
    );
    kids.set(parent, ids);
    // A research grouping only points at things, so it is no place of theirs.
    if (nodesById.get(parent).kind !== 'grouping')
      for (const id of ids) holders.set(id, [...(holders.get(id) ?? []), parent]);
  }
  return {
    nodesById,
    // The other records are one row, and its page lists them.
    kidsOf: (id) => (isOthers(id) ? [] : (kids.get(id) ?? [])),
    holdersOf: (id) => holders.get(id) ?? [],
    isTopic: (id) => isMirroredTopicNode(nodesById.get(id) ?? {}),
  };
}

const trees = new WeakMap();
/** It is the same until the notes are read again. */
export function treeOf({ local }) {
  const was = trees.get(local.nodes);
  if (was?.places === local.placements) return was.tree;
  const tree = readTree(local);
  trees.set(local.nodes, { places: local.placements, tree });
  return tree;
}

/** A heading in the tree that has no page of its own, so its name only opens and closes it. */
export const isHeading = (node) => isGroup(node) || node?.id === NO_TOPIC;

export function titleIn(tree, id) {
  const node = tree.nodesById.get(id);
  const isTopic = tree.isTopic(id);
  return (
    (isTopic ? areaLabel({ id: safeObj(node.properties_json)._legacy_id ?? id, name: node.title }) : node?.title) ||
    untitled()
  );
}

/** The way down to something from the topic that it is in, as ids. `first` is the topic to take when there are several. */
export function wayDown(tree, id, first = null) {
  const ways = [[id]];
  const seen = new Set([id]);
  let found = null;
  for (const way of ways) {
    if (tree.isTopic(way[0]) && (!found || way[0] === first)) found = way;
    if (found && (found[0] === first || !first)) return found;
    for (const holder of tree.holdersOf(way[0])) {
      if (isAllAreas(holder) || seen.has(holder)) continue;
      seen.add(holder);
      ways.push([holder, ...way]);
    }
  }
  // Something in no topic has its own way down, as far as it goes.
  return found ?? ways.reduce((longest, way) => (way.length > longest.length ? way : longest));
}

/** The notes that hold something, past the groups they hold it in. */
export function placesAbove(tree, id) {
  const above = new Set();
  const seen = new Set([id]);
  for (const one of seen)
    for (const holder of tree.holdersOf(one)) {
      if (isHeading(tree.nodesById.get(holder))) seen.add(holder);
      else if (holder !== id) above.add(holder);
    }
  if (seen.has(NO_TOPIC)) above.add(ALL_AREAS);
  return [...above];
}

/** How many notes are in something, at any depth. One that is in two places inside counts once. */
function countIn(tree, id) {
  const seen = new Set([id]);
  for (const one of seen) for (const kid of tree.kidsOf(one)) seen.add(kid);
  return [...seen].filter((one) => one !== id && !isHeading(tree.nodesById.get(one))).length;
}

/**
 * The rows of the tree from the top down: `{ id, path, depth, title, node, isOpen, count, isHere }`. `isOpen` is null for what
 * holds nothing. `setOpen` has what the user opened and closed. The first row is the topic, or all topics.
 */
export function rowsOf(tree, { show, openId, topic = null, setOpen = new Map(), most = ROWS, savedIn = () => [] }) {
  const top = wayDown(tree, openId, topic)[0];
  const here = tree.isTopic(top) ? top : null;
  const head = show === 'topic' && here ? here : ALL_AREAS;
  const startsOpen = (id) => show === 'all' || (show === 'topics' && id === here) || isGroup(tree.nodesById.get(id));
  const rows = [];
  let isCut = false;
  const visit = (ids, above, depth) => {
    for (const id of ids) {
      if (above.includes(id)) continue;
      if (rows.length >= most) return void (isCut = true);
      const node = tree.nodesById.get(id);
      const kids = tree.kidsOf(id);
      const hasArrow = kids.length > 0 || isGroup(node) || savedIn(id).length > 0;
      const isOpen = hasArrow ? (setOpen.get(id) ?? startsOpen(id)) : null;
      const path = [...above, id];
      const count = (isOpen === false && countIn(tree, id)) || null;
      rows.push({
        id,
        path: path.join('/'),
        depth,
        title: titleIn(tree, id),
        node,
        isOpen,
        count,
        isHere: id === openId,
      });
      if (!isOpen) continue;
      visit(kids, path, depth + 1);
      addSaved(id, path, depth + 1);
    }
  };
  // What is saved at a level comes after what is in it.
  const addSaved = (id, above, depth) => {
    for (const saved of savedIn(id)) {
      if (rows.length >= most) return void (isCut = true);
      const path = [...above, saved.id].join('/');
      rows.push({ id: saved.id, path, depth, title: saved.title, node: null, isOpen: null, count: null, saved });
    }
  };
  visit(tree.kidsOf(head), [head], 0);
  addSaved(head, [head], 0);
  return { head, rows, isCut };
}
