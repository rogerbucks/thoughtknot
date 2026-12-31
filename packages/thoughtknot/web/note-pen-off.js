// The pen, the highlighter and the eraser are for the page that the user took them up on (#3337). They are put away when
// that page makes room for another one: another note, another layout, or another screen.

/** Saves the line that is being drawn, as if the pen was lifted. */
export const endLine = (ctx) => void ctx.inkController.endStroke();

/** The pen, the eraser, or the pen that adds to a drawing. */
export const isInHand = ({ inkController, local: { ink } }) =>
  Boolean(inkController?.getState().drawMode || ink?.isRubbing || ink?.isAdding);
const putAway = (ctx) => {
  const { ink } = ctx.local;
  ctx.inkController.toggleDrawMode(false);
  Object.assign(ink, { newest: null, isRubbing: false, isAdding: false });
};

/** For when the note screen itself goes out of sight. */
export function stopDrawing(ctx) {
  endLine(ctx);
  if (!isInHand(ctx)) return;
  putAway(ctx);
  ctx.renderStage();
}

/** Runs before the screen is drawn. What is in hand stays there for as long as the note and its layout are the same. */
export function keepPenFor(ctx, { id }, { layout_mode: layout }) {
  const { ink } = ctx.local;
  const view = JSON.stringify([ctx.coreBase(), id, layout]);
  if (ink.view && ink.view !== view && isInHand(ctx)) putAway(ctx);
  ink.view = view;
}
