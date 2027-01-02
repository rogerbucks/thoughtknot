// Nothing on the screen is replaced under what the user is doing (#3398). A change that comes in waits, and is shown when
// the item, the corner or the handle is let go, or the title is left.

import { wordsFor } from './words.js';

const say = wordsFor('noteHold', { savingMoves: 'Saving what you moved. The note opens after that.' });

/** From now on the screen stays as it is. Call it before anything is measured, because a timeline can show other sizes. */
export function hold(ctx) {
  ctx.local.isHolding = true;
  ctx.timeline?.putAside(true);
}

/** Measures an item as it is in the note. */
export function measured(ctx, read) {
  if (ctx.local.isHolding) return read();
  ctx.timeline?.putAside(true);
  try {
    return read();
  } finally {
    ctx.timeline?.putAside(false);
  }
}

/** Lets go. `job` saves what was done, and that draws the screen itself. What came in and still waits is shown then. */
export async function free(ctx, job = null) {
  ctx.local.isHolding = false;
  for (const go of waiting.get(ctx.local) ?? []) go();
  waiting.delete(ctx.local);
  try {
    await job?.();
  } finally {
    if (!ctx.local.isHolding) ctx.timeline?.putAside(false);
    showWaiting(ctx);
  }
}

/** Those that wait until nothing is held. */
const waiting = new WeakMap();
const whenFree = ({ local }) =>
  local.isHolding && new Promise((go) => waiting.set(local, [...(waiting.get(local) ?? []), go]));

/**
 * Saves one drop after the other, each from what the screen shows once the one before it is saved and nothing is held.
 * From an older screen it would be refused, and the item would jump back.
 */
export function inTurn(ctx, save) {
  const { local } = ctx;
  const before = local.arranging;
  const go = async () => {
    if (before) {
      await before;
      await whenFree(ctx);
    }
    // Also when nothing is before it any more: that can have ended while this one was in the hand.
    showWaiting(ctx);
    await save();
  };
  local.drops = (local.drops || 0) + 1;
  const mine = go().finally(() => {
    // Going to the notes of another workspace starts the count again.
    local.drops = Math.max(0, (local.drops || 0) - 1);
    // The next one has nothing to wait for then.
    if (local.arranging === mine) local.arranging = null;
  });
  return (local.arranging = mine);
}

const MOST_MS = 15_000;
/**
 * What was let go is saved from the screen, so another note opens when that is done, and the user is told why it waits. A
 * server that is silent holds up nobody.
 */
export function afterDrops({ local, setStatus }, open) {
  if (!(local.drops > 0)) return open();
  setStatus?.(say('savingMoves'));
  void Promise.race([local.arranging, new Promise((go) => setTimeout(go, MOST_MS))]).then(open);
}

/** Shows what came in while something was held, if anything did. */
export function showWaiting(ctx) {
  if (ctx.local.ink.isOwed) ctx.renderStage();
}

/** A title of the note on the screen that the user has typed in. One of a note that was left is saved, and can go. */
function typedTitle({ doc, local, screen }) {
  const at = doc.activeElement;
  const isHere = screen?.lastView?.activeNode.id === local.activeContainerId;
  return isHere && at?.dataset?.typed && at.isConnected ? at : null;
}

const watched = new WeakSet();

/** Says whether the screen has to stay as it is. */
export function isHolding(ctx) {
  const title = typedTitle(ctx);
  if (title && !watched.has(title)) {
    watched.add(title);
    // The title has said by then whether it saves anything, and that draws the screen.
    const left = () => {
      watched.delete(title);
      if (title.dataset.typed !== 'saves') showWaiting(ctx);
    };
    title.addEventListener('blur', left, { once: true });
  }
  return Boolean(ctx.local.isHolding || title);
}
