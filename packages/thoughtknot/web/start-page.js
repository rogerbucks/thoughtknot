// What the app opens with (#3930): a note, a topic or a view that the user chose, and Strategy until then. It is a pin in the
// side bar with a mark on it, so it stays in its own vault and no assistant hears of it. A private note opens first only when
// the private notes are opened, and never beside an assistant, where there are no private notes.

import { STRATEGY, screenViews } from './app-screens.js';
import { liveNodes } from './live-search.js';
import { asNew, change, make } from './note-views-save.js';
import { openViewId, parse, setOpenView, viewsOf } from './note-views.js';
import { sideJob } from './side-bar-jobs.js';
import { isStart, marked, pinFor, pinsOf, startPin } from './side-bar-pins.js';
import { wordsFor } from './words.js';

const say = wordsFor('startPage', {
  choose: 'Open here at start',
  stop: 'Open Strategy at start instead',
  on: 'ThoughtKnot opens here from now on.',
  off: 'ThoughtKnot opens on Strategy from now on.',
});

/** Makes a note, a topic or one view of it the start page, or goes back to Strategy when it is already. */
export const toggleStart = (ctx, id, of = null) =>
  sideJob(ctx, async () => {
    const keep = (pin, start) => change(ctx, pin.row, { deltas_json: { ...parse(pin.row.deltas_json), start } });
    if (isStart(ctx, id, of)) {
      for (const pin of marked(ctx)) await keep(pin, 0);
      return say('off');
    }
    const before = marked(ctx);
    const view = of && viewsOf(ctx, id).find((one) => one.id === of);
    if (view?.isOld) of = (await asNew(ctx, id, view)).id;
    const pin = pinFor(ctx, id, of);
    const at = Math.max(0, ...pinsOf(ctx).map((one) => one.at)) + 1;
    // All one step, so Undo brings the one before it back. When this one goes later, it is Strategy again.
    for (const old of before) await keep(old, 0);
    await (pin ? keep(pin, 1) : make(ctx, id, 'app:pin', { v: 1, of, at, start: 1 }));
    return say('on');
  });

/** The line for it in a menu: its name, and what it does. */
export const startLine = (ctx, id, of = null) => [
  say(isStart(ctx, id, of) ? 'stop' : 'choose'),
  () => toggleStart(ctx, id, of),
];

/** Whether there is anything to see in it. Who starts with nothing is better off in the notes, where the welcome is. */
const hasAny = (ctx, id) => screenViews(id).some((view) => liveNodes(ctx.local, view.look.from).length > 0);

/**
 * Chooses the note to open with, once for each vault, when its notes are there. A note that was asked for goes first. The host
 * says how: `all`, `chosen` for only what the user chose, or nothing, such as after the page was read again by itself.
 */
export function beginAt(ctx) {
  const { local } = ctx;
  const base = ctx.coreBase();
  const begun = (ctx.begun ??= new Set());
  if (begun.has(base)) return;
  begun.add(base);
  const how = ctx.startsWith?.(ctx.getZone());
  if (!how || local.pendingFocusContainerId || local.nodes.length === 0) return;
  const pin = startPin(ctx);
  if (pin) {
    if (pin.of && pin.of !== openViewId(ctx, pin.id)) setOpenView(ctx, pin.id, pin.of);
    local.pendingFocusContainerId = pin.id;
  } else if (how === 'all' && ctx.getZone() !== 'private' && hasAny(ctx, STRATEGY)) {
    local.pendingFocusContainerId = STRATEGY;
  }
}
