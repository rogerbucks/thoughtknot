// A view that was changed in another window (#3851) does not change under the hands of the user here. It stays as it is and
// says so, until the user presses Show or changes something in it. What both windows changed is then kept.

import { canHaveViews, deltasNow, isOf, openView, shownNote } from './note-views.js';

const LISTS = ['views', 'viewDrafts', 'noteOptions', 'viewOverrides'];
const FIELDS = ['default_layout', 'default_chrome', 'nesting_style'];

/** What the open note shows with, as one text, in the same order every time. */
function lookOf(ctx, id) {
  const note = shownNote(
    ctx,
    ctx.local.nodes.find((n) => n.id === id),
  );
  const row = ctx.local.noteOptions.find(isOf(id));
  const { zoom: _zoom, v: _v, of: _of, ...deltas } = deltasNow(ctx, id, row);
  const inOrder = Object.entries(deltas).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([openView(ctx, id).id, FIELDS.map((key) => note[key] ?? null), inOrder]);
}

/**
 * Looks at what was just read before it is shown. Where the open view is another one than it was, and not by what was done
 * here, the old one stays in `all`. Changes that were made here are in `local` by now, so they make no difference.
 */
export function holdOthers(ctx, all) {
  const { local } = ctx;
  const id = local.activeContainerId;
  // A note that is opened shows as it is by now.
  const takes = local.takesAll || local.pendingFocusContainerId;
  Object.assign(local, { takesAll: false, isHeld: false });
  if (takes || !ctx.userApi() || !canHaveViews(ctx, id) || !all.nodes.some((n) => n.id === id)) return;
  const then = { ...ctx, local: { ...local, ...all } };
  if (lookOf(ctx, id) === lookOf(then, id)) return;
  for (const key of LISTS) all[key] = [...all[key].filter((row) => !isOf(id)(row)), ...local[key].filter(isOf(id))];
  const was = local.nodes.find((n) => n.id === id);
  const kept = Object.fromEntries(FIELDS.map((key) => [key, was[key]]));
  all.nodes = all.nodes.map((n) => (n.id === id ? { ...n, ...kept } : n));
  local.isHeld = true;
}

/** From the next reading on, everything is taken as it is. For Show, and after what changes a view in another way. */
export const takeAll = ({ local }) => void (local.takesAll = true);
