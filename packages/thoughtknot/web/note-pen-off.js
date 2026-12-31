// The pen, the highlighter and the eraser are for the page that the user took them up on (#3337). They are put away when
// that page makes room for another one: another note, another layout, or another screen.

/** Saves the line that is being drawn, as if the pen was lifted. */
export const endLine = (ctx) => void ctx.inkController.endStroke();

const putAway = (ctx) => {
  const { ink } = ctx.local;
  ctx.inkController.toggleDrawMode(false);
  Object.assign(ink, { view: null, newest: null, isRubbing: false, isAdding: false });
};

/** For when the note screen itself goes out of sight. It is drawn again when it is back. */
export function stopDrawing(ctx) {
  endLine(ctx);
  putAway(ctx);
}

/** Runs before the screen is drawn. What is in hand stays there for as long as the note and its layout are the same. */
export function keepPenFor(ctx, { id }, { layout_mode: layout }) {
  const { ink } = ctx.local;
  const isInUse = ctx.inkController.getState().drawMode || ink.isRubbing || ink.isAdding;
  const view = isInUse ? JSON.stringify([ctx.coreBase(), id, layout]) : null;
  if (ink.view && view && ink.view !== view) putAway(ctx);
  else ink.view = view;
}
