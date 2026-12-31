// Letting go of a dragged item in another group (#3346). It sets the field that the note is grouped by, or swaps the tag.
// Where that can't be, the label under the pointer says why.

import { canHaveFields, dayOf, formulaOf } from './field-values.js';
import { boxOf } from './item-size.js';
import { lanesIn, placeAround } from './note-embed-line.js';
import { dayUnder, dropOnDay } from './note-dates.js';
import { blanksOf, hasFormula, rawOf } from './note-fields-data.js';
import { dropInLinks, linkUnder } from './note-links.js';
import { dropOnHill, hillUnder } from './note-measures.js';
import { TAGS } from './note-groups.js';
import { counted, saveMany, setOnMany } from './note-many.js';
import { groupOf, groupedBy, groupsIn, optionsOf, saveOptions } from './note-options.js';
import { CHECKED, NAME } from './note-rules.js';
import { dropInBox } from './note-boxes.js';
import { dropInTree, treeUnder } from './note-tree.js';
import { extractNodeTags } from './tags-ui.js';

const ITEM = '[data-node-id]';
const holder = (el) => el.parentElement?.closest(ITEM) ?? null;

/** The heading that this is, or that the item stands under. `from` is the note that shows the groups. */
function headAt(from, under) {
  const head = under.closest('.tk-g-row, .tk-g-head');
  if (head && head.closest(ITEM)?.dataset.nodeId === from) return head;
  // Anywhere in a lane is in that lane, also where it has no item.
  const lane = under.closest('.tk-lane');
  if (lane && lane.closest(ITEM)?.dataset.nodeId === from) return lane.children[0];
  let el = under.closest(ITEM);
  while (el && holder(el)?.dataset.nodeId !== from) el = holder(el);
  if (!el) return null;
  const line = el.tagName === 'TR' ? el : (el.closest('.tk-slot') ?? el);
  const all = [...line.parentElement.children];
  return all.slice(0, all.indexOf(line)).findLast((one) => one.dataset.group !== undefined) ?? null;
}

/** The key of the group that an item is lifted from. An item with two tags stands in two of them. */
export const laneOf = (from, el) => headAt(from, el)?.dataset.group ?? null;

/** The group under the pointer, when it is another one than the item came from. */
export function laneUnder(ctx, what, under, at) {
  const other =
    dayUnder(what, under, at.x) ??
    hillUnder(what, under, at.x) ??
    linkUnder(ctx, what, under) ??
    treeUnder(ctx, what, under, at);
  if (other) return other;
  if (!under || what.lane === null || !ctx.ui.treeHost.contains(under)) return null;
  // The same note can be a board in the words and something else below them.
  if (placeAround(under, what.from) !== (what.box ?? null)) return null;
  const head = headAt(what.from, under);
  const groups = what.box ? lanesIn(what.box)?.groups : groupsIn(ctx, what.from);
  const group = head && groups?.find((one) => one.key === head.dataset.group);
  if (!group || group.key === what.lane) return null;
  return { group, lit: head.closest('.tk-lane'), box: boxOf(head), isWide: false, isAfter: true, isDeeper: false };
}

/** A date in another month, on the same day where that month has it. One without a date yet starts on the first. */
function dateIn(raw, { year, month }) {
  const [y, , d] = dayOf(raw) === null ? [null, null, '1'] : raw.trim().split('-');
  const inYear = year ?? y;
  const last = new Date(Date.UTC(Number(inYear), month, 0)).getUTCDate();
  return `${inYear}-${String(month).padStart(2, '0')}-${String(Math.min(Number(d), last)).padStart(2, '0')}`;
}

/** Why an item can't be put in this group, or nothing when it can. */
function whyNot({ field, part }, group, nodes) {
  if (field === NAME) return 'Change its name to move it';
  if (field === CHECKED) return 'Use the tick box to move it';
  if (field === TAGS) return null;
  if (formulaOf(field)) return `${field.name} is worked out by a formula`;
  if (nodes.some((node) => !canHaveFields(node))) return 'This has no fields';
  if (nodes.some((node) => hasFormula(node, field))) return `${field.name} is worked out by a formula here`;
  if (group.key === '') return null;
  if (part && part !== 'month') return `This goes by a part of ${field.name}`;
  if (group.value === undefined) return `"${group.name}" is not one value`;
  if (part === 'month' && nodes.some((node) => dayOf(rawOf(node, field)) === null)) return 'It has no date yet';
  return null;
}

/** Swaps the tag of the group it came from for the one of this group. Its other tags stay. */
function retag(ctx, what, group, isAdded) {
  const { nodes, lane } = what;
  const isGoing = (node) => !isAdded && lane !== '' && extractNodeTags(node).includes(lane);
  // Of selected items from other groups, no tag goes that the label doesn't name.
  const where = nodes.every(isGoing) ? '' : ' where it is';
  const add = group.key === '' ? null : group.key;
  const say = [add && `Add #${add}`, !isAdded && lane !== '' && `${add ? 'take' : 'Take'} off #${lane}${where}`]
    .filter(Boolean)
    .join(', ');
  // Without a tag to put on or take off, nothing would happen.
  if (!say) return { say: 'It keeps its tags', run: null };
  const save = async () => {
    for (const node of nodes) {
      const url = `${ctx.coreBase()}/nodes/${encodeURIComponent(node.id)}/tags`;
      if (add) await ctx.api(url, { method: 'POST', body: { tags: [add] } });
      if (isGoing(node)) await ctx.api(`${url}/${encodeURIComponent(lane)}`, { method: 'DELETE' });
    }
  };
  return { say, run: () => saveMany(ctx, save, `${say}: done on ${counted(nodes.length)}.`) };
}

/** A board that chose its lanes by itself keeps them once it is used, also when the last value goes. */
async function keepLanes(ctx, id, field) {
  const isKept = groupOf(ctx, id) || optionsOf(ctx, id).lanes === field.id;
  if (field.kind === 'choice' && !isKept) await saveOptions(ctx, id, () => ({ lanes: field.id }));
}

/** What letting go in a group does, in words. `run` is null when it can't go there, and then `say` tells why. */
export function dropInLane(ctx, what, lane, isAdded) {
  const { group } = lane;
  if (lane.hill) return dropOnHill(ctx, what, lane);
  if (lane.links) return dropInLinks(ctx, what, lane);
  if (lane.tree) return dropInTree(ctx, what, lane);
  if (!group) return dropOnDay(ctx, what, lane);
  const by = what.box ? lanesIn(what.box)?.by : groupedBy(ctx, what.from);
  if (!by) return null;
  if (by.layout) return dropInBox(ctx, what, by, group);
  const { nodes } = what;
  const why = whyNot(by, group, nodes);
  if (why) return { say: why, run: null };
  const { field } = by;
  if (field === TAGS) return retag(ctx, what, group, isAdded);
  const how = counted(nodes.length);
  if (group.key === '') {
    const run = async () => {
      // An emptied field stays with its items, as when it is emptied by hand.
      for (const { id } of nodes) blanksOf(ctx, id).add(field.id);
      await keepLanes(ctx, what.from, field);
      return setOnMany(ctx, nodes, field, () => null, `Cleared ${field.name} on ${how}.`);
    };
    return { say: `Clear ${field.name}`, run };
  }
  const valueFor = (node) => (field.kind === 'date' ? dateIn(rawOf(node, field), group.value) : group.value);
  const run = async () => {
    await keepLanes(ctx, what.from, field);
    return setOnMany(ctx, nodes, field, valueFor, `Set ${field.name} to ${group.name} on ${how}.`);
  };
  return { say: `Set ${field.name} to ${group.name}`, run };
}
