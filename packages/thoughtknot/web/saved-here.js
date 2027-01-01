// What the user saved at a level (#3851): a note, a picture or a view from further down, under a name of its own. It is a
// pointer and never a copy, so it shows what is there now, and taking it away leaves the thing itself as it is. It is for the
// user alone: no assistant hears of one, though the app beside an assistant shows them, as it shows the views.

import { untitled } from './common-words.js';
import { nameOf } from './note-view-jobs.js';
import { openViewId, parse, viewsOf } from './note-views.js';
import { change, make, remove } from './note-views-save.js';
import { sideJob } from './side-bar-jobs.js';
import { isHeading, titleIn, treeOf, wayDown } from './side-bar-tree.js';
import { wordsFor } from './words.js';

const say = wordsFor('savedHere', {
  kept: '“{name}” is saved in {level}.',
  off: '“{name}” is taken off this list. The thing itself is as it was.',
});
const OWNER = 'app:pointer';
/** The id of its row in the side bar starts with this, so that it is never taken for that of a note. */
const MARK = 'saved:';
export const isSaved = (id) => String(id ?? '').startsWith(MARK);

/** What is saved at a level, in order: `{ id, row, to, of, view, title, where }`. What is not there any more is passed by. */
export function savedIn(ctx, level) {
  const tree = treeOf(ctx);
  return (ctx.local.savedHere ?? [])
    .flatMap((row) => {
      if (row.target_container_id !== level) return [];
      const { to, of = null, at = 0 } = parse(row.deltas_json);
      if (!tree.nodesById.has(to)) return [];
      const view = of ? viewsOf(ctx, to).find((one) => one.id === of) : null;
      if (of && !view) return [];
      const own = titleIn(tree, to);
      return [{ id: `${MARK}${row.id}`, row, to, of, at, view, title: row.name || (view ? nameOf(view) : own) || untitled(), where: own }]; // prettier-ignore
    })
    .sort((a, b) => a.at - b.at || (a.row.id < b.row.id ? -1 : 1));
}

/** Whether what a pointer goes to is what is open now. */
export const isOpenNow = (ctx, { to, of }) =>
  to === ctx.local.activeContainerId && (!of || of === openViewId(ctx, to)) && !ctx.local.zoomed;

/**
 * The levels that can hold a thing, the nearest one first: what it is in, and every note and topic above that. `from` is the
 * note that it was pressed in, because it can be in several. A group has no page, so it is no level.
 */
export function levelsFor(ctx, id, from = null) {
  const tree = treeOf(ctx);
  const { rootNodeId, nodes } = ctx.local;
  const isIn = from && from !== id && tree.nodesById.has(from);
  const way = isIn ? wayDown(tree, from, rootNodeId) : wayDown(tree, id, rootNodeId).slice(0, -1);
  const stored = new Map(nodes.map((node) => [node.id, node]));
  const isLevel = (one) =>
    stored.has(one) && one !== id && !isHeading(stored.get(one)) && stored.get(one).kind !== 'grouping';
  return way.filter(isLevel).reverse();
}

/** Keeps a pointer at a level. The same thing saved there again gets the new name, and no second row. */
export async function keepAt(ctx, level, { to, of = null, name }) {
  const was = savedIn(ctx, level);
  const same = was.find((one) => one.to === to && one.of === of);
  if (same) await change(ctx, same.row, { name });
  else {
    const at = Math.max(0, ...was.map((one) => one.at)) + 1;
    await make(ctx, level, OWNER, { v: 1, to, of, at }, { name });
  }
  return say('kept', { name, level: titleIn(treeOf(ctx), level) });
}

export const saveAt = (ctx, level, what) => sideJob(ctx, () => keepAt(ctx, level, what));

export const takeOff = (ctx, { row, title }) =>
  sideJob(ctx, async () => {
    await remove(ctx, row);
    return say('off', { name: title });
  });

export const renameSaved = (ctx, id, text, was) => {
  const row = (ctx.local.savedHere ?? []).find((one) => `${MARK}${one.id}` === id);
  const name = text.trim();
  if (row && name && name !== was) void sideJob(ctx, async () => void (await change(ctx, row, { name })));
};
