// Mind map and Network (#3649): the links between the items of a note. Letting go of an item on another one links the
// two. What is in the middle, how far out it goes and whether the rest shows are options of the note.

import { itemCount, untitled } from './common-words.js';
import { boxOf } from './item-size.js';
import { litLines, renderMindLayout, renderNetworkLayout } from './layout-links.js';
import { mindOf, ringOf } from './link-graph.js';
import { saveMany } from './note-many.js';
import { optionsOf, saveOptions, setOptions } from './note-options.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { allLinks } from './note-screen-used.js';
import { UPWARD } from './note-tree.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-links', {
  middle: 'In the middle',
  theNote: 'the note itself',
  choose: 'Choose an item...',
  chooseTitle: 'Put in the middle',
  far: 'How far out',
  far1: '1 step',
  far2: '2 steps',
  far0: 'All',
  loose: 'Show the ones that are not linked',
  hide: { one: 'Hide {count} that is not linked', other: 'Hide {count} that are not linked' },
  show: { one: 'Show {count} that is not linked', other: 'Show {count} that are not linked' },
  looseFar: 'Show the ones that are not linked to it',
  hideFar: { one: 'Hide {count} that is not linked to it', other: 'Hide {count} that are not linked to it' },
  showFar: { one: 'Show {count} that is not linked to it', other: 'Show {count} that are not linked to it' },
  heading: 'Links in this note',
  linkTo: 'Link to...',
  linkTitle: 'Link {name} to',
  unlink: 'Take away the link to {name}',
  heldInside: 'The link with {name} is in the record or table itself, and is changed there.',
  unlinkFrom: 'Take away the link from {name}',
  toMiddle: 'Put in the middle',
  noteMiddle: 'Put the note in the middle',
  dropOn: 'Link to {name}',
  dropUnder: 'Link from {name}',
  already: 'They are linked already',
  linked: '{from} now links to {to}. It is not checked yet.',
  gone: 'The link between {from} and {to} was taken away.',
  find: 'Find by name',
  none: 'There is nothing else to choose.',
  narrow: {
    one: '{count} more. Type a name to narrow it down.',
    other: '{count} more. Type a name to narrow it down.',
  },
});

const MOST_LISTED = 40;
const MODES = ['mind', 'network'];
const FAR = [1, 2, 0];
const nameOf = (node) => node?.title || untitled();
const nodeOf = ({ local }, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) ?? null;

/** The items that were drawn, in their order. What a filter leaves out is not offered, as nothing would seem to happen. */
const shownIn = (ctx, id) => (ctx.local.treeItems.get(id) ?? []).map((one) => nodeOf(ctx, one)).filter(Boolean);

/** The links between these items, each two of them once for each way. */
function arrowsOn({ local }, ids, isTurned = false) {
  const arrows = new Map();
  for (const edge of allLinks(local)) {
    if (edge.from_id === edge.to_id || !ids.has(edge.from_id) || !ids.has(edge.to_id)) continue;
    // With the note in the middle a part branches off its whole, also where the link was made from the part.
    const isUp = isTurned && UPWARD.has(String(edge.kind).toLowerCase().replace(/\s+/g, '_'));
    const [from, to] = isUp ? [edge.to_id, edge.from_id] : [edge.from_id, edge.to_id];
    const key = JSON.stringify([from, to]);
    const had = arrows.get(key);
    // Several links the same way are one line, with every arrow that one of them has.
    const isBoth = edge.direction_mode === 'bidirectional' || had?.isBoth === true;
    const hasNoWay = edge.direction_mode === 'undirected' && had?.hasNoWay !== false;
    const isChecked = edge.trust_status === 'official' && had?.isChecked !== false;
    arrows.set(key, { from, to, isChecked, hasNoWay, isBoth });
  }
  return [...arrows.values()];
}

const foldKey = (ctx, note, id) => `${ctx.coreBase()}/${note}|mind|${id}`;
const changed =
  (change) =>
  ({ linked }) => ({ linked: { ...linked, ...change } });
const fits = (ctx, id, change) => setOptions(ctx, id, changed(change));

/** Shows so many steps. An item further out that was gone to no longer stays in sight for that. */
function goFar(ctx, id, far) {
  ctx.local.newItems.clear();
  void fits(ctx, id, { far });
}

/** What sits above the branches of an item: what is in the middle, how far they go, and whether the rest shows. */
function barFor(ctx, note, { middle, apart, far }) {
  const { doc } = ctx;
  const { isHidden } = optionsOf(ctx, note.id).linked;
  const bar = mk(doc, 'div', 'tk-read-bar tk-linked-bar');
  const button = (key, text, run, given = {}) => {
    const el = barButton(doc, { key: `${key}-${note.id}`, label: text, text, run, ...given });
    bar.append(el);
    return el;
  };
  if (middle) {
    button('mind-note', say('noteMiddle'), () => void fits(ctx, note.id, { centre: null }));
    for (const steps of FAR) {
      const el = button(`mind-far-${steps}`, say(`far${steps}`), () => goFar(ctx, note.id, steps));
      el.setAttribute('aria-pressed', String(steps === far));
    }
  }
  if (apart > 0) {
    const text = say(`${isHidden ? 'show' : 'hide'}${middle ? 'Far' : ''}`, { count: apart });
    button('mind-loose', text, () => void fits(ctx, note.id, { isHidden: !isHidden }));
  }
  return bar.children.length > 0 ? bar : null;
}

/** Opens the branches above an item, so that it is in sight. */
function openTo(ctx, note, branches, id) {
  const isHere = ({ id: at, under }) => {
    if (at === id) return true;
    const isUnder = under.some(isHere);
    if (isUnder) ctx.local.foldedGroups.delete(foldKey(ctx, note, at));
    return isUnder;
  };
  branches.some(isHere);
}

/** Draws a note as a mind map or as a network. */
export function renderLinks(ctx, note, { mode, items: places }, nodesById) {
  const { doc, local } = ctx;
  const shown = new Map(places.filter((p) => nodesById.has(p.child_id)).map((p) => [p.child_id, p]));
  const ids = [...shown.keys()];
  local.treeItems.set(note.id, ids);
  const { centre: wanted, far, isHidden } = optionsOf(ctx, note.id).linked;
  // One that was just added or gone to stays in sight until another one is chosen.
  const sought = local.lookFor.get(note.id);
  local.lookFor.delete(note.id);
  if (shown.has(sought)) local.newItems.add(sought);
  const looseOf = (all) => all.filter((id) => !isHidden || local.newItems.has(id)).map((id) => item(id));
  const centre = mode === 'mind' && shown.has(wanted) ? wanted : null;
  const arrows = arrowsOn(ctx, new Set(ids), mode === 'mind' && !centre);
  const item = (id) => ({ node: nodesById.get(id), placement: shown.get(id) });
  const isDrawing = () => ctx.inkController?.getState().drawMode;
  const callbacks = {
    canLink: Boolean(ctx.userApi()),
    onPick: (id) => void (isDrawing() || ctx.selectItem(id)),
    onOpen: (id) => void (isDrawing() || ctx.openNote(id)),
    onFold: (id) => {
      const key = foldKey(ctx, note.id, id);
      if (!local.foldedGroups.delete(key)) local.foldedGroups.add(key);
      ctx.renderStage();
    },
  };
  const wrap = (el, bar) => {
    if (bar) el.insertBefore(bar, el.firstChild);
    return el;
  };
  if (mode === 'network') {
    const { ring, apart } = ringOf(ids, arrows);
    const nth = new Map(ring.map((id, i) => [id, i]));
    const lines = new Map();
    for (const { from, to, isChecked, hasNoWay, isBoth } of arrows) {
      const [a, b] = nth.get(from) < nth.get(to) ? [from, to] : [to, from];
      const key = JSON.stringify([a, b]);
      const had = lines.get(key) ?? { from: nth.get(a), to: nth.get(b), isFrom: false, isTo: false, isChecked: true };
      if (!hasNoWay && (to === b || isBoth)) had.isTo = true;
      if (!hasNoWay && (to === a || isBoth)) had.isFrom = true;
      lines.set(key, { ...had, isChecked: had.isChecked && isChecked });
    }
    const told = new Map(ring.map((id) => [id, { to: new Set(), from: new Set(), beside: new Set() }]));
    for (const { from, to, hasNoWay, isBoth } of arrows) {
      told.get(from)[hasNoWay ? 'beside' : 'to'].add(to);
      told.get(to)[hasNoWay ? 'beside' : 'from'].add(from);
      if (isBoth) told.get(to).to.add(from);
      if (isBoth) told.get(from).from.add(to);
    }
    const nodesIn = (set) => [...set].map((id) => nodesById.get(id));
    const data = {
      ring: ring.map((id) => ({
        ...item(id),
        to: nodesIn(told.get(id).to),
        from: nodesIn(told.get(id).from),
        beside: nodesIn(told.get(id).beside),
      })),
      lines: [...lines.values()],
      loose: looseOf(apart),
    };
    return wrap(renderNetworkLayout(doc, data, { callbacks }), barFor(ctx, note, { apart: apart.length }));
  }
  let steps = far;
  let mind = mindOf({ ids, arrows, centre, far });
  if (mind.farther.some((id) => local.newItems.has(id))) {
    steps = 0;
    mind = mindOf({ ids, arrows, centre });
  }
  if (sought) openTo(ctx, note.id, [...mind.start, ...mind.end], sought);
  const branch = ({ id, also, under }) => ({
    ...item(id),
    also: also.map((one) => ({ ...one, title: nodesById.get(one.id).title })),
    isFolded: local.foldedGroups.has(foldKey(ctx, note.id, id)),
    under: under.map(branch),
  });
  const data = {
    middle: centre ? item(centre) : { note },
    start: mind.start.map(branch),
    end: mind.end.map(branch),
    loops: mind.loops.map((loop) => loop.map((id) => nodesById.get(id))),
    hasMore: mind.hasMore,
    farther: mind.farther.length,
    loose: looseOf(mind.apart),
  };
  return wrap(
    renderMindLayout(doc, data, { callbacks }),
    barFor(ctx, note, { middle: centre, apart: mind.apart.length, far: steps }),
  );
}

/** Puts the middle of each mind map in view, or what was in view before it was drawn again. */
export function showLinkLayouts(ctx) {
  const { local, ui } = ctx;
  local.mindSeen ??= new Map();
  for (const scroll of ui.treeHost.querySelectorAll?.('.tk-mind-scroll') ?? []) {
    const { nodeId: id } = scroll.closest('[data-node-id]').dataset;
    const key = `${ctx.coreBase()}/${id}|${optionsOf(ctx, id).linked.centre}`;
    if (local.mindSeen.has(key)) scroll.scrollLeft = local.mindSeen.get(key);
    else {
      const [box, all] = [scroll.querySelector('.tk-mind-middle'), scroll].map((el) => el.getBoundingClientRect());
      scroll.scrollLeft += box.left + box.width / 2 - all.left - all.width / 2;
    }
    scroll.onscroll = () => local.mindSeen.set(key, scroll.scrollLeft);
  }
}

/** The lines of what is selected stand out. */
export function litPicked({ local, ui }) {
  litLines(ui.treeHost, new Set([...(local.picked?.ids ?? []), local.selectedNodeId]));
}

/** The links between two items, whichever way they go. */
const linksBetween = ({ local }, a, b) =>
  allLinks(local).filter((e) => (e.from_id === a && e.to_id === b) || (e.from_id === b && e.to_id === a));

/** Makes these links, given as `[from, to]` items, as one step. */
function linkAll(ctx, pairs) {
  const save = async () => {
    for (const [from, to] of pairs) {
      const body = { from_id: from.id, to_id: to.id, kind: 'relates_to' };
      await ctx.userApi()(`${ctx.coreBase()}/edges`, { method: 'POST', body });
    }
  };
  const side = (i) => {
    const all = [...new Set(pairs.map((pair) => pair[i]))];
    return all.length === 1 ? nameOf(all[0]) : itemCount(all.length);
  };
  return saveMany(ctx, save, say('linked', { from: side(0), to: side(1) }));
}

/** Takes away the links from one item to another as one step. They show as one line, whatever their kinds are. */
function unlink(ctx, edges) {
  const save = async () => {
    for (const { id } of edges)
      await ctx.userApi()(`${ctx.coreBase()}/edges/${encodeURIComponent(id)}`, { method: 'DELETE' });
  };
  const [from, to] = [edges[0].from_id, edges[0].to_id].map((id) => nameOf(nodeOf(ctx, id)));
  return saveMany(ctx, save, say('gone', { from, to }));
}

/** Whether the pointer is among the links that these items are in. */
export const isInLinks = (what, under) =>
  Boolean(what.from) && under?.closest?.('.tk-linked')?.closest('[data-node-id]')?.dataset.nodeId === what.from;

/** The item under the pointer that these would be linked with. */
export function linkUnder(ctx, what, under) {
  if (!isInLinks(what, under)) return null;
  const item = under.closest('.tk-mini') ?? under.closest('.tk-net-one, .tk-tree-line')?.querySelector('.tk-mini');
  const node = item && nodeOf(ctx, item.dataset.nodeId);
  if (!node || what.nodes.some((one) => one.id === node.id)) return null;
  const links = { node, isMind: Boolean(under.closest('.tk-mind')) };
  return { links, lit: item, box: boxOf(item), isWide: false, isAfter: true, isDeeper: false };
}

/** What letting go there does. In a mind map it becomes a branch of what it is dropped on, so the link goes to it. */
export function dropInLinks(ctx, { nodes }, { links: { node, isMind } }) {
  const fresh = nodes.filter((one) => linksBetween(ctx, one.id, node.id).length === 0);
  if (fresh.length === 0) return { say: say('already'), run: null };
  const pairs = fresh.map((one) => (isMind ? [node, one] : [one, node]));
  return { say: say(isMind ? 'dropUnder' : 'dropOn', { name: nameOf(node) }), run: () => linkAll(ctx, pairs) };
}

/** Fills a menu with items to choose from, by name. */
export function chooseItem(ctx, body, { title, key, can, run }) {
  const { doc } = ctx;
  body.textContent = '';
  const input = mk(doc, 'input', 'tk-nm-input');
  Object.assign(input, { type: 'search', placeholder: say('find') });
  input.setAttribute('aria-label', say('find'));
  const list = mk(doc, 'div', 'tk-nm-list');
  const draw = () => {
    list.textContent = '';
    const q = input.value.trim().toLowerCase();
    const found = can.filter((node) => nameOf(node).toLowerCase().includes(q));
    for (const node of found.slice(0, MOST_LISTED))
      list.append(menuRow(doc, { key: `${key}-${node.id}`, label: nameOf(node), run: () => run(node) }));
    const left = found.length - MOST_LISTED;
    if (found.length === 0) list.append(mk(doc, 'p', 'tk-nm-note', say('none')));
    if (left > 0) list.append(mk(doc, 'p', 'tk-nm-note', say('narrow', { count: left })));
  };
  input.oninput = draw;
  draw();
  body.append(menuHeading(doc, title), input, list);
  input.focus?.();
}

/** The rows in the menu of an item of a mind map or network, for what a drag does and for taking a link away. */
export function linkRows(ctx, body, { el, node, from, run }) {
  const { doc } = ctx;
  if (!el?.closest?.('.tk-linked')) return;
  const isUser = Boolean(ctx.userApi());
  const isMind = Boolean(el.closest('.tk-mind'));
  if (!isUser && !isMind) return;
  const row = (key, label, go) => body.append(menuRow(doc, { key: `item-links-${key}`, label, run: go }));
  body.append(menuHeading(doc, say('heading')));
  if (isMind) {
    const isMiddle = optionsOf(ctx, from).linked.centre === node.id;
    const go = () => run(() => saveOptions(ctx, from, changed({ centre: isMiddle ? null : node.id })));
    row('middle', say(isMiddle ? 'noteMiddle' : 'toMiddle'), go);
  }
  if (!isUser) return;
  const beside = shownIn(ctx, from).filter((one) => one.id !== node.id);
  const can = beside.filter((one) => linksBetween(ctx, node.id, one.id).length === 0);
  if (can.length > 0) {
    const title = say('linkTitle', { name: nameOf(node) });
    const link = (other) => run(() => linkAll(ctx, [[node, other]]));
    row('to', say('linkTo'), () => chooseItem(ctx, body, { title, key: 'link-to', can, run: link }));
  }
  for (const other of beside) {
    const links = linksBetween(ctx, node.id, other.id);
    // What a record or a data table says itself is changed there.
    const own = links.filter((edge) => ctx.local.edges.includes(edge));
    if (links.length > own.length) body.append(mk(doc, 'p', 'tk-nm-note', say('heldInside', { name: nameOf(other) })));
    for (const [from, edges] of Map.groupBy(own, (edge) => edge.from_id)) {
      const word = from === node.id ? 'unlink' : 'unlinkFrom';
      row(`off-${edges[0].id}`, say(word, { name: nameOf(other) }), () => run(() => unlink(ctx, edges)));
    }
  }
}

/** What is in the middle, how far out it goes and whether the rest shows, under the layouts in the picker. */
export function linkWays(ctx, body, note, mode) {
  const { doc } = ctx;
  const { centre, far, isHidden } = optionsOf(ctx, note.id).linked;
  const row = (given) => menuRow(doc, given);
  const set = (change) => () => void fits(ctx, note.id, change);
  if (mode === 'mind') {
    const its = shownIn(ctx, note.id);
    const middle = its.find((node) => node.id === centre);
    const isNote = !middle;
    const pick = () => {
      const can = its.filter((node) => node.id !== centre);
      const run = (node) => void fits(ctx, note.id, { centre: node.id });
      chooseItem(ctx, body, { title: say('chooseTitle'), key: 'mind-middle', can, run });
    };
    body.append(
      menuHeading(doc, say('middle')),
      row({ key: 'mind-middle-note', label: nameOf(note), hint: say('theNote'), checked: isNote, run: set({ centre: null }) }), // prettier-ignore
      ...(middle ? [row({ key: 'mind-middle-item', label: nameOf(middle), checked: true, run: pick })] : []),
      row({ key: 'mind-middle-choose', label: say('choose'), run: pick }),
    );
    if (middle) {
      const seg = mk(doc, 'div', 'tk-nm-seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', say('far'));
      for (const steps of FAR)
        seg.append(row({ key: `mind-far-${steps}`, label: say(`far${steps}`), checked: steps === far, run: () => goFar(ctx, note.id, steps) })); // prettier-ignore
      body.append(menuHeading(doc, say('far')), seg);
    }
    if (isNote) return;
  }
  body.append(
    row({
      key: 'links-loose',
      label: say(mode === 'mind' ? 'looseFar' : 'loose'),
      checked: !isHidden,
      run: set({ isHidden: !isHidden }),
    }),
  );
}

export const isLinked = (mode) => MODES.includes(mode);
