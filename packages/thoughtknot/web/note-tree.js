// What sits under what in a note that shows as a hierarchy (#3488). At first it comes from the links between the items.
// What the user puts elsewhere is kept in the options of the note, and no link and no item changes with it.

import { boxOf } from './item-size.js';
import { STRATEGY, isScreen } from './app-screens.js';
import { WAYS, renderTreeLayout } from './layout-tree.js';
import { buildGenericBands, buildStrategyBands } from './layout-tree-bands-data.js';
import { itemsIn, optionsOf, saveOptions, setOptions, sortOf } from './note-options.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { kindWithFacts, recordLinks } from './record-facts.js';
import { RANK, TIES, scoresIn } from './record-scores.js';
import { liveHere, placesShown, showsOthers } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-tree', {
  way: 'Which way it goes',
  down: 'Top down',
  across: 'Left to right',
  outline: 'Outline',
  bands: 'Banded map',
  phone: 'With little room it always shows as an outline.',
  links: 'Arrange it from the links again',
  under: 'Put under {name}',
  top: 'Put at the top',
  before: 'Put before {name}',
  after: 'Put after {name}',
  itself: 'It can not go under itself',
  own: 'This screen goes by the links. Make your own copy to put things elsewhere.',
  heading: 'In this hierarchy',
  choose: 'Put under...',
  add: 'Add a note under this',
  addBeside: 'Add a note beside this',
  toTop: 'Move to the top',
  earlier: 'Earlier',
  later: 'Later',
  find: 'Find by name',
  title: 'Put {name} under',
  none: 'There is nothing else to put it under.',
  done: '{what}. Only this note shows it so.',
  untitled: 'Untitled',
  many: '{count} items',
});

const SHOWN_MS = 10_000;
const MAX_LISTED = 40;
/** Links that say what the first one is under. In any other link the second one is under the first. */
export const UPWARD = new Set(['part_of', 'child_of', 'belongs_to', 'reports_to', 'derived_from', 'based_on']);
const nameOf = (node) => node?.title || say('untitled');
const live = (row) => !row.deleted_at;

const placesIn = ({ local }, id) =>
  placesShown(local, id).sort((a, b) => (a.order_idx || 0) - (b.order_idx || 0) || (a.id < b.id ? -1 : 1));

/**
 * The items of a note, in their order: those that have a place in it, and after them those that an area lists without one.
 * What a filter leaves out is there too.
 */
function idsIn(ctx, id) {
  const drawn = ctx.local.treeItems.get(id) ?? [];
  const all = [...drawn, ...itemsIn(ctx, id).map((node) => node.id)];
  return [...new Set([...placesIn(ctx, id).map((p) => p.child_id), ...all])];
}

/** Which of two records is the higher kind, such as an outcome and a goal for it. Then the way the link was made says nothing. */
function byKind(byId, { from_id: from, to_id: to, kind }) {
  if (!TIES.includes(kind)) return null;
  const [a, b] = [from, to].map((id) => RANK[kindWithFacts(byId.get(id))]);
  if (a === undefined || b === undefined || a === b) return null;
  return a < b ? [from, to] : [to, from];
}

/** The links between these items, as `[above, under]`. */
export function linksOn({ local }, ids) {
  const byId = new Map(local.nodes.filter((node) => ids.has(node.id)).map((node) => [node.id, node]));
  return [...local.edges, ...recordLinks(local)]
    .filter((e) => live(e) && e.from_id !== e.to_id && ids.has(e.from_id) && ids.has(e.to_id) && e.kind !== 'annotates')
    .map((e) => {
      const isUp = UPWARD.has(String(e.kind).toLowerCase().replace(/\s+/g, '_'));
      return byKind(byId, e) ?? (isUp ? [e.to_id, e.from_id] : [e.from_id, e.to_id]);
    });
}

/** Whether an item is this one, or somewhere under it. */
function isIn(up, id, top) {
  const seen = new Set();
  for (let at = id; at && !seen.has(at); at = up.get(at)) {
    if (at === top) return true;
    seen.add(at);
  }
  return false;
}

/** What each item is under, and the links. Nothing is ever under itself, also not by going round. */
export function treeOf(ctx, id) {
  const ids = new Set(idsIn(ctx, id));
  const links = linksOn(ctx, ids);
  const kept = optionsOf(ctx, id).tree.under;
  const up = new Map();
  const put = (child, above) => {
    if (ids.has(child) && ids.has(above) && !up.has(child) && !isIn(up, above, child)) up.set(child, above);
  };
  for (const [child, above] of Object.entries(kept)) put(child, above);
  for (const [above, child] of links) if (!Object.hasOwn(kept, child)) put(child, above);
  return { up, links, ids };
}

/** The items as branches. One whose upper item is filtered out goes under the next one up that shows. */
function branchesOf(ctx, note, places, nodesById) {
  const { up, links } = treeOf(ctx, note.id);
  const shown = new Map(places.filter((p) => nodesById.has(p.child_id)).map((p) => [p.child_id, p]));
  const above = (id) => {
    let at = up.get(id);
    while (at && !shown.has(at)) at = up.get(at);
    return at ?? null;
  };
  const byParent = Map.groupBy([...shown.values()], (p) => above(p.child_id));
  const also = Map.groupBy(
    links.filter(([a, b]) => shown.has(a) && up.get(b) !== a && up.get(a) !== b),
    ([, b]) => b,
  );
  const branch = (placement) => {
    const id = placement.child_id;
    const others = [...new Set((also.get(id) ?? []).map(([a]) => a))].map((one) => nodesById.get(one)).filter(Boolean);
    const under = (byParent.get(id) ?? []).map(branch);
    return { node: nodesById.get(id), placement, also: others, isFolded: isFolded(ctx, note.id, id), under };
  };
  return (byParent.get(null) ?? []).map(branch);
}

const foldKey = (ctx, note, id) => `${ctx.coreBase()}/${note}|tree|${id}`;
const isFolded = (ctx, note, id) => ctx.local.foldedGroups.has(foldKey(ctx, note, id));

/** Opens every branch that an item is folded away in. */
function openTo(ctx, note, id) {
  const { up } = treeOf(ctx, note);
  for (let at = up.get(id); at; at = up.get(at)) ctx.local.foldedGroups.delete(foldKey(ctx, note, at));
}

export function renderTree(ctx, note, { items: places }, nodesById) {
  const { local } = ctx;
  const sought = local.lookFor.get(note.id);
  local.lookFor.delete(note.id);
  if (sought) openTo(ctx, note.id, sought);
  local.treeItems.set(
    note.id,
    places.map((p) => p.child_id),
  );
  const branches = branchesOf(ctx, note, places, nodesById);
  const isDrawing = () => ctx.inkController?.getState().drawMode;
  const callbacks = {
    onPick: (id) => void (isDrawing() || ctx.selectItem(id)),
    onOpen: (id) => void (isDrawing() || ctx.openNote(id)),
    onFold: (id) => {
      const key = foldKey(ctx, note.id, id);
      if (!local.foldedGroups.delete(key)) local.foldedGroups.add(key);
      ctx.renderStage();
    },
  };
  const way = optionsOf(ctx, note.id).tree.way;
  let model = null;
  if (way === 'bands') {
    const scores = scoresIn(local);
    if (note.id === STRATEGY) {
      const edges = [...local.edges, ...recordLinks(local)];
      model = buildStrategyBands({
        rootId: note.id,
        rootTitle: note.title,
        places,
        nodesById,
        allNodes: local.nodes,
        edges,
        placements: local.placements,
        scores,
      });
    } else model = buildGenericBands({ rootId: note.id, rootTitle: note.title, branches, scores });
  }
  return renderTreeLayout(ctx.doc, { way, branches, model }, { callbacks });
}

/** What to keep: all of it as it is now, with these items under `above`. */
function withUnder(ctx, id, moved, above) {
  const { up, links, ids } = treeOf(ctx, id);
  const linked = new Set(links.map(([, child]) => child));
  for (const one of moved) up.delete(one);
  if (above) for (const one of moved) up.set(one, above);
  // One at the top is only written down where a link would put it elsewhere.
  const told = [...new Set([...ids, ...moved])].filter((one) => up.has(one) || linked.has(one));
  const now = told.map((one) => [one, up.get(one) ?? null]);
  // What is not here now, such as an item in the Bin, can come back to where it was.
  const isAway = ([one, was]) => !moved.includes(one) && (!ids.has(one) || (was !== null && !ids.has(was)));
  const away = Object.entries(optionsOf(ctx, id).tree.under).filter(isAway);
  return ({ tree }) => ({ tree: { ...tree, under: { ...Object.fromEntries(now), ...Object.fromEntries(away) } } });
}

/** Puts items under another one or at the top, and beside a given one there. Their branches come along. */
async function putUnder(ctx, from, nodes, { above, after, before }, what) {
  const { doc, hostEl, local } = ctx;
  const { up } = treeOf(ctx, from);
  const all = nodes.map((n) => n.id);
  // What is under another one that moves goes along with that, and stays under it.
  const ids = all.filter((id) => !all.some((other) => other !== id && isIn(up, id, other)));
  const change = withUnder(ctx, from, ids, above);
  const by = after ?? before;
  if (by) {
    const kept = new Map(placesIn(ctx, from).map((p) => [p.child_id, p]));
    const to = (id) => (kept.has(id) ? { id: kept.get(id).id } : { item: id });
    const shown = idsIn(ctx, from);
    const until = shown.slice(0, Math.max(...[by, ...ids].map((id) => shown.indexOf(id))) + 1);
    const places = ids.flatMap((id) => kept.get(id) ?? []);
    const body = {
      ...{
        in: showsOthers(local, from) ? local.dataFrom.id : from,
        last: ids[0],
        places: places.map(({ id, rev }) => ({ id, rev })),
      },
      items: ids.filter((id) => !kept.has(id)),
      [after ? 'after' : 'before']: to(by),
      // What an area only lists has no place yet, and gets the one that it shows in.
      ...(until.every((id) => kept.has(id)) ? {} : { order: until.map(to) }),
    };
    await ctx.userApi()(`${ctx.coreBase()}/groups/order`, { method: 'POST', body });
    await ctx.loadStage();
  }
  if (above) local.foldedGroups.delete(foldKey(ctx, from, above));
  await saveOptions(ctx, from, change);
  showUndoToast({ doc, hostEl, message: say('done', { what }), onUndo: undoThis(ctx), durationMs: SHOWN_MS });
}

/** Whether the pointer is in the hierarchy that these are in. A hold does nothing else there than letting go at once. */
export const isInTree = (what, under) =>
  Boolean(what.from) && under?.closest?.('.tk-tree')?.closest('[data-node-id]')?.dataset.nodeId === what.from;

/** The hierarchy under the pointer: an item to go under, one to go beside, or free space for the top. */
export function treeUnder(ctx, what, under, { x, y }) {
  if (!isInTree(what, under)) return null;
  const tree = under.closest('.tk-tree');
  const ids = what.nodes.map((n) => n.id);
  const { up } = treeOf(ctx, what.from);
  const item =
    under.closest('.tk-mini') ??
    under.closest('.tk-band-card') ??
    under.closest('.tk-tree-line')?.querySelector('.tk-mini');
  const spot = { isWide: false, isAfter: true, isDeeper: false };
  // A screen of the app's own keeps nothing, so a move there would only seem to work.
  if (isScreen(what.from)) return { ...spot, lit: tree, box: boxOf(tree), tree: { say: say('own'), isRefused: true } };
  if (!item) {
    if (ids.every((id) => !up.has(id))) return null;
    return { ...spot, lit: tree, box: boxOf(tree), tree: { above: null, say: say('top') } };
  }
  const { nodeId: id } = item.dataset;
  if (ids.includes(id)) return null;
  const node = ctx.local.nodes.find((n) => n.id === id);
  const name = nameOf(node);
  if (ids.some((one) => isIn(up, id, one)))
    return { ...spot, lit: item, box: boxOf(item), tree: { say: say('itself'), isRefused: true } };
  const box = boxOf(item);
  // Side by side only where it goes down and there is room for that.
  const isWide = globalThis.getComputedStyle?.(item).getPropertyValue('--tk-beside').trim() === '1';
  const isTurned = isWide && globalThis.getComputedStyle?.(tree).direction === 'rtl';
  const part = isWide ? (x - box.left) / (box.width || 1) : (y - box.top) / (box.height || 1);
  // Nothing has a place of its own among what a live search finds.
  const hasOrder = sortOf(ctx, what.from).length === 0 && !liveHere(ctx.local, what.from);
  const isEdge = (part < 0.22 || part > 0.78) && hasOrder;
  if (isEdge) {
    const isAfter = part > 0.5 !== isTurned;
    const way = isAfter ? 'after' : 'before';
    const where = { above: up.get(id) ?? null, [way]: id, say: say(way, { name }) };
    return { ...spot, isWide, isAfter: part > 0.5, box, tree: where };
  }
  if (ids.every((one) => up.get(one) === id)) return null;
  return { ...spot, lit: item, box, tree: { above: id, say: say('under', { name }) } };
}

const whole = (nodes) => (nodes.length === 1 ? nameOf(nodes[0]) : say('many', { count: nodes.length }));

export function dropInTree(ctx, { nodes, from }, { tree }) {
  if (tree.isRefused) return { say: tree.say, run: null };
  return { say: tree.say, run: () => putUnder(ctx, from, nodes, tree, `${whole(nodes)}: ${tree.say}`) };
}

function chooseAbove(ctx, body, from, node, run) {
  const { doc } = ctx;
  const { up } = treeOf(ctx, from);
  body.textContent = '';
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'search', placeholder: say('find') });
  input.setAttribute('aria-label', say('find'));
  const list = mk(doc, 'div', 'tk-nm-list');
  const can = idsIn(ctx, from)
    .map((id) => ctx.local.nodes.find((n) => n.id === id))
    .filter((n) => n && !isIn(up, n.id, node.id) && up.get(node.id) !== n.id);
  const draw = () => {
    list.textContent = '';
    const q = input.value.trim().toLowerCase();
    const found = can.filter((n) => nameOf(n).toLowerCase().includes(q)).slice(0, MAX_LISTED);
    for (const n of found) {
      const what = `${nameOf(node)}: ${say('under', { name: nameOf(n) })}`;
      const go = () => run(() => putUnder(ctx, from, [node], { above: n.id }, what));
      list.append(menuRow(doc, { key: `under-${n.id}`, label: nameOf(n), run: go }));
    }
    if (found.length === 0) list.append(mk(doc, 'p', 'tk-nm-note', say('none')));
  };
  input.oninput = draw;
  draw();
  body.append(menuHeading(doc, say('title', { name: nameOf(node) })), input, list);
  input.focus?.();
}

/** The rows in the menu of an item of a hierarchy, for what a drag does. `create` makes a new item in the open note. */
export function treeRows(ctx, body, { el, node, from, run, create }) {
  const { doc, local } = ctx;
  if (!el?.closest?.('.tk-tree') || !ctx.userApi() || isScreen(from)) return;
  const { up } = treeOf(ctx, from);
  const row = (key, label, go) => body.append(menuRow(doc, { key: `item-tree-${key}`, label, run: go }));
  body.append(menuHeading(doc, say('heading')));
  // A new item goes in the note that is open.
  const add = (above) => () =>
    run(async () => {
      let made = null;
      await create(ctx, 'create_element', { kind: 'note' }, (id) => (made = id));
      if (!made) return;
      if (above) local.foldedGroups.delete(foldKey(ctx, from, above));
      await saveOptions(ctx, from, withUnder(ctx, from, [made], above));
    });
  if (from === local.activeContainerId) {
    row('add', say('add'), add(node.id));
    row('beside', say('addBeside'), add(up.get(node.id) ?? null));
  }
  // What a drop beside another one does.
  // Not one that a filter leaves out, because then nothing would seem to happen.
  const beside = (local.treeItems.get(from) ?? []).filter((id) => (up.get(id) ?? null) === (up.get(node.id) ?? null));
  const at = beside.indexOf(node.id);
  const step = (key, by, way) => {
    const next = ctx.local.nodes.find((n) => n.id === by);
    if (!next || liveHere(local, from) || sortOf(ctx, from).length > 0) return;
    const what = `${nameOf(node)}: ${say(way, { name: nameOf(next) })}`;
    row(key, say(key), () =>
      run(() => putUnder(ctx, from, [node], { above: up.get(node.id) ?? null, [way]: by }, what)),
    );
  };
  step('earlier', beside[at - 1], 'before');
  step('later', beside[at + 1], 'after');
  row('under', say('choose'), () => chooseAbove(ctx, body, from, node, run));
  const what = `${nameOf(node)}: ${say('top')}`;
  if (up.has(node.id)) row('top', say('toTop'), () => run(() => putUnder(ctx, from, [node], { above: null }, what)));
}

/** The ways to show it, under the layouts in the picker. */
export function treeWays(ctx, body, note) {
  const { doc } = ctx;
  const { way: now, under } = optionsOf(ctx, note.id).tree;
  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('way'));
  for (const way of WAYS) {
    const run = () => void setOptions(ctx, note.id, ({ tree }) => ({ tree: { ...tree, way } }));
    seg.append(menuRow(doc, { key: `tree-${way}`, label: say(way), checked: way === now, run }));
  }
  body.append(menuHeading(doc, say('way')), seg, mk(doc, 'p', 'tk-nm-note', say('phone')));
  if (Object.keys(under).length === 0) return;
  const run = () => void setOptions(ctx, note.id, ({ tree }) => ({ tree: { ...tree, under: {} } }));
  body.append(menuRow(doc, { key: 'tree-links', label: say('links'), run }));
}
