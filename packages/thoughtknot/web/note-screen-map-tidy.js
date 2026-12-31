// Tidies up a canvas (#3430): all of its items, or those that are selected. Items keep their sizes, those under one
// drawing stay as they are to each other and take it along, and all of it is one step of Undo.

import { tidyBoxes } from './canvas-tidy.js';
import { makeWay } from './item-map.js';
import { leftOutOn, spotOf } from './item-place.js';
import { optionsOf, saveOptions } from './note-options.js';
import { holdPlaces } from './note-screen-glide.js';
import { groupsOn, idIn, keyOf, mapFor, mapNow, saveOnMap } from './note-screen-map.js';
import { linksOn } from './note-tree.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-tidy', {
  title: 'Tidy up the canvas',
  titleSome: { one: 'Tidy up the selected item', other: 'Tidy up the {count} selected items' },
  hierarchy: 'From the top down',
  hierarchyIs: 'along the links',
  cluster: 'Linked items together',
  tidy_grid: 'In a grid',
  align_distribute: 'Line up and space out',
  done: { one: 'Tidied up {count} item.', other: 'Tidied up {count} items.' },
  already: 'This is tidy already.',
  notHere: 'A canvas can only be tidied in ThoughtKnot itself.',
  not: 'Show this note as a Canvas first, and then tidy it up.',
});
/** Between two items, before the space that the user chose for this canvas. */
const GAP = 32;
const { max, min, round } = Math;

/** The items that are selected in this note, if that is more than one. */
const picked = ({ local }, id) =>
  local.picked?.holder === id && local.picked.ids.length > 1 ? local.picked.ids : null;

const around = (boxes) => ({
  ...{ l: min(...boxes.map((o) => o.l)), t: min(...boxes.map((o) => o.t)) },
  ...{ r: max(...boxes.map((o) => o.r)), b: max(...boxes.map((o) => o.b)) },
});

/** Where the items of each group go, clear of the others. */
function tidied(ctx, id, kind, groups, others) {
  const groupOf = new Map(groups.flatMap(({ slots }, i) => slots.map((slot) => [idIn(slot), i])));
  const links = linksOn(ctx, new Set(groupOf.keys())).map((ends) => ends.map((one) => groupOf.get(one)));
  const all = groups.map(({ slots }) => around(slots.map(spotOf)));
  return makeWay(tidyBoxes(kind, all, links, GAP * optionsOf(ctx, id).space), others);
}

/** Lines that the user led another way go where they fit best again, because their items will be somewhere else. */
async function freeLines(ctx, id, only) {
  const { past } = optionsOf(ctx, id).links;
  const isIts = (key) => !only || key.split('|').some((one) => only.includes(one));
  if (!Object.keys(past).some(isIts)) return;
  const left = Object.fromEntries(Object.entries(past).filter(([key]) => !isIts(key)));
  await saveOptions(ctx, id, ({ links }) => ({ links: { ...links, past: left } }));
}

export async function tidyMap(ctx, kind) {
  const { activeContainerId: id } = ctx.local;
  if (!mapFor(ctx, id)) return void ctx.setStatus(say('not'));
  if (!ctx.userApi()) return void ctx.setStatus(say('notHere'));
  const only = picked(ctx, id);
  const body = await mapNow(ctx, id);
  const isMeant = ({ slots }) => !only || slots.some((slot) => only.includes(idIn(slot)));
  const every = groupsOn(ctx, body);
  const groups = every.filter(isMeant);
  if (groups.length === 0) return;
  const others = every.filter((group) => !isMeant(group)).flatMap(({ slots }) => slots.map(spotOf));
  const to = tidied(ctx, id, kind, groups, [...others, ...leftOutOn(body)]);
  const own = new Map();
  groups.forEach(({ slots }, i) => {
    const from = around(slots.map(spotOf));
    const [dx, dy] = [to[i].l - from.l, to[i].t - from.t];
    for (const slot of slots) {
      const { l, t } = spotOf(slot);
      if (round(dx) !== 0 || round(dy) !== 0) own.set(keyOf(slot), { x: round(l + dx), y: round(t + dy) });
    }
  });
  if (own.size === 0) return void ctx.setStatus(say('already'));
  await freeLines(ctx, id, only);
  // Giving the lines back drew the note again.
  holdPlaces(ctx);
  await saveOnMap(ctx, await mapNow(ctx, id), own, { message: say('done', { count: own.size }) });
}

/** What to choose from, in the panel of the layout of a canvas. */
export function tidyWays(ctx, id) {
  const some = picked(ctx, id);
  return {
    title: some ? say('titleSome', { count: some.length }) : say('title'),
    ways: ['hierarchy', 'cluster', 'tidy_grid', 'align_distribute'].map((kind) => ({
      kind,
      label: say(kind),
      hint: kind === 'hierarchy' ? say('hierarchyIs') : null,
    })),
  };
}
