// What the user pinned to the side bar (#3851): a note, or one view of it. A pin only takes the user there. It is for the user
// alone: no assistant hears of one, though the app beside an assistant shows them, as it shows the views. A pin goes with the note or the view that it is of.

import { untitled } from './common-words.js';
import { barButton, mk } from './note-screen-menus.js';
import { nameOf } from './note-view-jobs.js';
import { viewSign } from './note-tabs.js';
import { openViewId, parse, viewsOf } from './note-views.js';
import { asNew, change, make, remove } from './note-views-save.js';
import { sideJob } from './side-bar-jobs.js';
import { titleIn, treeOf } from './side-bar-tree.js';
import { goTo } from './side-bar-way.js';
import { wordsFor } from './words.js';

const say = wordsFor('sidePins', {
  pinned: 'Pinned',
  inNote: '{name}, in {note}',
  on: 'Pinned to the side bar.',
  off: 'Taken off the side bar.',
  moved: 'Moved {what}.',
  first: 'Opens at start',
});

/** The pins in their order: `{ row, id, of, view, title, note }`. One whose note or view is not there is passed by. */
export function pinsOf(ctx) {
  const tree = treeOf(ctx);
  return (ctx.local.pins ?? [])
    .flatMap((row) => {
      const { of = null, at = 0 } = parse(row.deltas_json);
      const id = row.target_container_id;
      if (!tree.nodesById.has(id)) return [];
      const view = of ? viewsOf(ctx, id).find((one) => one.id === of) : null;
      if (of && !view) return [];
      const note = titleIn(tree, id);
      return [{ row, id, of, at, view, title: (view ? nameOf(view) : note) || untitled(), note }];
    })
    .sort((a, b) => a.at - b.at || (a.row.id < b.row.id ? -1 : 1));
}

export const pinFor = (ctx, id, of = null) => pinsOf(ctx).find((pin) => pin.id === id && pin.of === of) ?? null;

/** The mark of the start page (start-page.js). The newest mark counts, so that Undo of a choice brings back the one before it. */
export const markOf = (pin) => Number(parse(pin.row.deltas_json).start) || 0;
export const marked = (ctx) =>
  pinsOf(ctx)
    .filter((pin) => markOf(pin) > 0)
    .sort((a, b) => markOf(b) - markOf(a));
export const startPin = (ctx) => marked(ctx)[0] ?? null;
export const isStart = (ctx, id, of = null) => {
  const pin = startPin(ctx);
  return Boolean(pin) && pin.id === id && pin.of === of;
};

/** Pins a note, or one view of it, or takes that pin away. */
export const togglePin = (ctx, id, of = null) =>
  sideJob(ctx, async () => {
    // A view from before there were tabs becomes one like the others first, or nothing could be kept of it.
    const view = of && viewsOf(ctx, id).find((one) => one.id === of);
    if (view?.isOld) of = (await asNew(ctx, id, view)).id;
    const pin = pinFor(ctx, id, of);
    if (pin) await remove(ctx, pin.row);
    else await make(ctx, id, 'app:pin', { v: 1, of, at: Math.max(0, ...pinsOf(ctx).map((one) => one.at)) + 1 });
    return say(pin ? 'off' : 'on');
  });

/** Puts a pin one place up or down, `by` -1 or 1. */
export const movePin = (ctx, { row }, by) =>
  sideJob(ctx, async () => {
    const pins = pinsOf(ctx);
    const at = pins.findIndex((pin) => pin.row.id === row.id);
    const [near, far] = [pins[at + by], pins[at + 2 * by]];
    if (at < 0 || !near) return null;
    const next = far ? (near.at + far.at) / 2 : near.at + by;
    await change(ctx, pins[at].row, { deltas_json: { ...parse(pins[at].row.deltas_json), at: next } });
    return say('moved', { what: `"${pins[at].title}"` });
  });

/** Draws the pins above the tree. `dots` gives the button for the menu of one. */
export function drawPins(ctx, dots) {
  const { doc, side, local } = ctx;
  const host = side.pins;
  const pins = pinsOf(ctx);
  host.textContent = '';
  host.hidden = pins.length === 0;
  if (host.hidden) return;
  const list = mk(doc, 'ul', 'tk-side-list');
  list.setAttribute('aria-label', say('pinned'));
  for (const pin of pins) {
    const { id, of, view, title, note } = pin;
    const item = mk(doc, 'li', 'tk-side-row');
    const label = view ? say('inNote', { name: title, note }) : title;
    const run = () => goTo(ctx, id, { view: of });
    const name = barButton(doc, {
      ...{ key: `side-pin-${pin.row.id}`, label, text: title, cls: 'tk-side-name', run },
      ...(view ? {} : { iconName: 'pin' }),
    });
    if (view) {
      name.prepend(viewSign(doc, view));
      name.querySelector('.tk-nb-text')?.append(mk(doc, 'small', '', note));
    }
    if (isStart(ctx, id, of)) name.querySelector('.tk-nb-text')?.append(mk(doc, 'small', '', say('first')));
    if (id === local.activeContainerId && (!of || of === openViewId(ctx, id)))
      name.setAttribute('aria-current', 'true');
    item.append(name, ...dots(pin));
    list.append(item);
  }
  host.append(mk(doc, 'h2', 'tk-side-head-text', say('pinned')), list);
}
