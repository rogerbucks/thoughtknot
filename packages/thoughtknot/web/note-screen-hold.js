// Nothing on the screen is replaced under what the user is doing (#3398). A change that comes in waits, and is shown when
// the item, the corner or the handle is let go, or the title is left.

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
  try {
    await job?.();
  } finally {
    if (!ctx.local.isHolding) ctx.timeline?.putAside(false);
    showWaiting(ctx);
  }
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
