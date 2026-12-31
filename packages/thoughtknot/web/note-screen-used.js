// Where an item is used, and telling apart items that share a name (#3359). Links are stored by id, so a name is only a
// label and two items may have the same one.

import { findBy } from './list-index.js';
import { embedIdsIn, isShownInWords } from './note-embed-line.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';

/** Links that the app draws for itself. They are not something the user linked. */
const NOT_LINKS = new Set(['annotates', 'at_altitude']);
/** A link between two items that the user made, or an assistant proposed. */
export const isLink = (edge) => !edge.deleted_at && !NOT_LINKS.has(edge.kind);
const NOT_ITEMS = new Set(['grouping', 'ink', 'altitude_band', 'journal']);
const FIRST_WORDS = 32;
const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const titleOf = (node) => node?.title || 'Untitled';
const nameOf = (text) =>
  String(text ?? '')
    .trim()
    .toLowerCase();
export const isItem = (node) => Boolean(node) && !node.deleted_at && !node._virtual && !NOT_ITEMS.has(node.kind);

/** A vault can hold more than the screen reads. Then a count or a look for a name may miss something, so it says so. */
export const partNote = (local) =>
  Object.values(local.isCut ?? {}).some(Boolean)
    ? 'You have more notes or links than are checked here, so some may be missing.'
    : '';

export function safeObj(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** The same list as the server's, so that nothing is offered that it would refuse. */
const NOTE_KINDS = new Set(['note', 'items', 'page', 'container']);
export const isNote = ({ kind, properties_json: props }) =>
  NOTE_KINDS.has(kind) && (kind !== 'items' || Boolean(safeObj(props)._legacy_collection));

/** Whether items can be put in a note. The first one makes a plain note able to hold others, and only the user can. */
export function canTakeItems(ctx, node) {
  if (!node || node.deleted_at || node._virtual || node.kind === 'grouping') return false;
  return node.role === 'container' || (node.role === 'element' && isNote(node) && Boolean(ctx.userApi?.()));
}

/** A titled group: a heading with items under it (#3366). */
export const isGroup = (node) => node?.kind === 'section' && node.role === 'container';

/** The live places an item has. A research grouping only points at things, so being in one is not a place. */
export function placesOf(local, id) {
  return findBy(local.placements, 'child_id', id).filter((p) => {
    if (p.deleted_at) return false;
    const [parent] = findBy(local.nodes, 'id', p.parent_id);
    return !parent || (!parent.deleted_at && parent.kind !== 'grouping');
  });
}

export const holdersOf = (local, id) =>
  [...new Set(placesOf(local, id).map((p) => p.parent_id))]
    .map((one) => findBy(local.nodes, 'id', one)[0])
    .filter(Boolean);

/** The note that an item is shown in. A group is a part of a note, so it is the one around the group. */
export function noteAround(local, id, holder = holdersOf(local, id)[0]) {
  const seen = new Set();
  let at = holder;
  while (isGroup(at) && !seen.has(at.id)) {
    seen.add(at.id);
    at = holdersOf(local, at.id)[0] ?? at;
  }
  return at;
}

/** Says where an item is, so two with the same name can be told apart. */
export function whereItIs(local, id) {
  const [holder] = holdersOf(local, id);
  return holder ? `in ${holder.title || 'an untitled note'}` : '';
}

/** The notes from the top down to this one, such as "Garden plan / Jobs". */
export function pathOf(local, node) {
  const names = [titleOf(node)];
  const seen = new Set([node.id]);
  for (let at = holdersOf(local, node.id)[0]; at && !seen.has(at.id); at = holdersOf(local, at.id)[0]) {
    seen.add(at.id);
    names.unshift(titleOf(at));
  }
  return names.join(' / ');
}

/** Other items with the same name, whatever the case. An item with no name of its own has none. */
export function namesakes(local, name, exceptId = null) {
  const wanted = nameOf(name);
  if (!wanted) return [];
  return local.nodes.filter((n) => n.id !== exceptId && isItem(n) && nameOf(n.title) === wanted);
}

function firstWords(node) {
  let content = node.content_json;
  try {
    if (typeof content === 'string') content = JSON.parse(content);
  } catch {
    content = null;
  }
  const block = Array.isArray(content?.blocks) ? content.blocks.find((b) => b?.text)?.text : null;
  const words = String(content?.text || content?.note || content?.summary || content?.body || block || '').trim();
  return words.length > FIRST_WORDS ? `${words.slice(0, FIRST_WORDS).trim()}…` : words;
}

function dayOf(node) {
  return region().dayOfInstant(node.created_at || node.updated_at);
}

/** Where an item is, and what else sets it apart when another with its name is there too. */
export function tellApart(local, node) {
  const where = whereItIs(local, node.id);
  const twins = namesakes(local, node.title, node.id).filter((n) => whereItIs(local, n.id) === where);
  if (twins.length === 0) return where;
  const words = firstWords(node);
  const own = words && !twins.some((n) => firstWords(n) === words) ? words : dayOf(node);
  return [where, own].filter(Boolean).join(', ');
}

/** The same, for a place that has no room to say it when nothing else has the name. */
export const tellApartIfNeeded = (local, node) =>
  namesakes(local, node.title, node.id).length > 0 ? tellApart(local, node) : '';

const placed = new WeakMap();
/** The notes that show an item in their words. Read once for each time that the notes are read. */
function placedIn({ nodes }, id) {
  if (!placed.has(nodes)) {
    const by = new Map();
    for (const node of nodes.filter(isItem)) {
      for (const one of embedIdsIn(node.content_json)) if (one !== node.id) by.set(one, [...(by.get(one) ?? []), node]);
    }
    placed.set(nodes, by);
  }
  return placed.get(nodes).get(id) ?? [];
}

/** The notes an item is shown in, as an item or in their words, and its links in both directions. */
export function usesOf(local, id) {
  const item = (one) => {
    const [node] = findBy(local.nodes, 'id', one);
    return isItem(node) ? node : null;
  };
  const links = (from, to) =>
    findBy(local.edges, from, id)
      .filter((e) => isLink(e) && e[to] !== id)
      .map((e) => ({ kind: e.kind, node: item(e[to]) }))
      .filter((l) => l.node);
  const shownIn = holdersOf(local, id);
  const linksTo = links('from_id', 'to_id');
  const linkedFrom = links('to_id', 'from_id');
  const linked = linksTo.length + linkedFrom.length;
  const inText = placedIn(local, id);
  const count = Math.max(0, shownIn.length - 1) + inText.length + linked;
  return { shownIn, inText, linksTo, linkedFrom, linked, count };
}

function inWords({ shownIn, inText, linked }) {
  const words = [];
  if (shownIn.length > 1) words.push(`shown in ${counted(shownIn.length, 'note')}`);
  if (inText.length > 0) words.push(`in the words of ${counted(inText.length, 'note')}`);
  if (linked > 0) words.push(counted(linked, 'link'));
  return words.join(', ');
}

/** The way down from a note to an item in it: each note on the way, with what it holds of it. */
function wayTo({ placements }, holder, id) {
  const ways = [[id]];
  const seen = new Set([id]);
  for (const way of ways) {
    for (const { parent_id: above, child_id: held, deleted_at: isGone } of placements) {
      if (isGone || held !== way[0] || seen.has(above)) continue;
      if (above === holder) return way.map((one, i) => [i === 0 ? holder : way[i - 1], one]);
      seen.add(above);
      ways.push([above, ...way]);
    }
  }
  return [];
}

/**
 * Brings an item of a note in sight that a tab, a filter or a folded group hides, until another one is chosen. It can be
 * in a note or a group inside that one.
 */
export function reveal({ local }, holder, id) {
  for (const [above, held] of wayTo(local, holder, id)) {
    local.activeTabByContainer.set(above, held);
    // A calendar turns to its month (`note-dates.js`).
    local.lookFor?.set(above, held);
    const { fits, groups } = local.itemsIn.get(above) ?? {};
    const isFolded = groups?.some((group) => group.isFolded && group.nodes.some((node) => node.id === held));
    if (isFolded || (fits && !fits.has(held))) local.newItems.add(held);
  }
}

/** Opens the note that holds an item, with the item selected. One that is in no note opens by itself. */
export function goToItem(ctx, id, holder = holdersOf(ctx.local, id)[0]) {
  const { local } = ctx;
  if (!holder) return void ctx.openNote(id);
  const note = noteAround(local, id, holder);
  if (note.id !== local.activeContainerId) ctx.openNote(note.id);
  reveal(ctx, note.id, id);
  Object.assign(local, { selectedNodeId: id, bringIntoView: id, returnTop: null });
  ctx.renderStage();
}

function lineFor(ctx, { key, title, hint, here = false, run }) {
  const row = mk(ctx.doc, 'button', 'tk-nm-row tk-used-row');
  row.type = 'button';
  row.dataset.k = key;
  row.append(mk(ctx.doc, 'span', 'tk-bin-title', title), mk(ctx.doc, 'span', 'tk-bin-hint', hint));
  if (here) row.setAttribute('aria-current', 'true');
  row.onclick = () => {
    ctx.screen.panels.close({ refocus: false });
    run();
  };
  return row;
}

/** Lists every place and link of an item. Each line goes there. */
export function openUsed(ctx, node, anchor) {
  const { doc, local, screen } = ctx;
  const body = screen.body.used;
  const { shownIn, inText, linksTo, linkedFrom, linked } = usesOf(local, node.id);
  body.textContent = '';
  body.append(mk(doc, 'p', 'tk-nm-note', `"${titleOf(node)}"`));
  const section = (heading, lines) => {
    if (lines.length > 0) body.append(menuHeading(doc, heading), ...lines);
  };
  section(
    `Shown in ${counted(shownIn.length, 'note')}`,
    shownIn.map((holder) => {
      const here = holder.id === local.activeContainerId;
      const path = pathOf(local, holder);
      const hint = here ? 'You are here' : path === titleOf(holder) ? 'at the top' : path;
      return lineFor(ctx, {
        key: `used-in-${holder.id}`,
        title: titleOf(holder),
        hint,
        here,
        run: () => goToItem(ctx, node.id, holder),
      });
    }),
  );
  section(
    `In the words of ${counted(inText.length, 'note')}`,
    inText.map((holder) => {
      const here = holder.id === local.activeContainerId;
      const hint = here ? 'You are here' : (whereItIs(local, holder.id) ?? '');
      const run = () => ctx.openNote(holder.id);
      return lineFor(ctx, { key: `used-text-${holder.id}`, title: titleOf(holder), hint, here, run });
    }),
  );
  const linkLines = (links, way) =>
    links.map((link, i) =>
      lineFor(ctx, {
        key: `used-${way}-${i}`,
        title: titleOf(link.node),
        hint: [String(link.kind || 'related').replaceAll('_', ' '), whereItIs(local, link.node.id)]
          .filter(Boolean)
          .join(', '),
        run: () => goToItem(ctx, link.node.id),
      }),
    );
  section('Links to', linkLines(linksTo, 'to'));
  section('Linked from', linkLines(linkedFrom, 'from'));
  if (linked === 0)
    body.append(mk(doc, 'p', 'tk-nm-note', partNote(local) ? 'No links found.' : 'Nothing links to this yet.'));
  const part = partNote(local);
  if (part) body.append(mk(doc, 'p', 'tk-nm-note', part));
  screen.panels.open('used', anchor);
}

/** The row in a menu that opens the list. */
export function usedRow(ctx, node, key) {
  const uses = usesOf(ctx.local, node.id);
  const run = () => openUsed(ctx, node, ctx.screen.moreButton());
  return menuRow(ctx.doc, { key, label: 'Where it is used', hint: inWords(uses) || 'only here', run });
}

/** A small count on each item that is in another note too or has links. */
export function markUsed(ctx) {
  const { doc, local, ui } = ctx;
  for (const old of ui.treeHost.querySelectorAll?.('.tk-used') || []) old.remove?.();
  for (const el of ui.treeHost.querySelectorAll?.('[data-node-id]') || []) {
    const id = el.dataset.nodeId;
    const head = [...(el.children || [])].find((c) => /tk-(?:element|container)-head/.test(c.className || ''));
    const node = head && id !== local.activeContainerId ? findBy(local.nodes, 'id', id)[0] : null;
    if (!isItem(node) || isShownInWords(el)) continue;
    const uses = usesOf(local, id);
    if (uses.count === 0) continue;
    const button = barButton(doc, {
      key: `used-${id}`,
      label: `Where "${titleOf(node)}" is used: ${inWords(uses)}`,
      text: String(uses.count),
      iconName: 'link',
      cls: 'tk-used',
      menu: true,
      run: (b) => openUsed(ctx, node, b),
    });
    Object.assign(button.dataset, { panel: 'used', each: '1' });
    head.appendChild(button);
  }
}

/** Says once for each note that is opened that a change to it shows in the other notes too. */
export function warnShared(ctx, node) {
  const { local } = ctx;
  const { shownIn } = usesOf(local, node.id);
  if (shownIn.length < 2 || local.warnedAbout === node.id) return;
  local.warnedAbout = node.id;
  ctx.setStatus(`This note is in ${shownIn.length} notes. What you change here shows in all of them.`);
}

/** The first other item with this name, and how to find it, for a message after a rename. */
export function describeNamesake(ctx, id, title) {
  const [other, ...rest] = namesakes(ctx.local, title, id);
  if (!other) return null;
  const inside = placesOf(ctx.local, other.id).some((p) => p.parent_id === id);
  const where = inside ? 'inside this note' : tellApart(ctx.local, other);
  const what = rest.length > 0 ? `${rest.length + 1} other items are` : 'Another item is';
  return {
    message: `${what} called "${title}"${rest.length === 0 && where ? `, ${where}` : ''}. Both names can stay.`,
    more: [{ label: 'Show', run: () => goToItem(ctx, other.id) }],
  };
}
