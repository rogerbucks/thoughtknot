// The bar for a selected drawing on the note screen, and the list of the drawings in a note (#3382).

import { copyLink, linkButton } from './note-link.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { INK_COLORS, colorOf, inkDots } from './note-screen-ink-dots.js';
import { inColour, ownColour } from './ink-pens.js';
import { inkStyleButton } from './note-pens.js';
import { alignButton } from './note-align.js';
import { addingButtons, countOf, joinButton, moreButton } from './note-ink-join.js';
import { splitFirst } from './note-ink-split.js';
import { tidyFirst } from './note-tidy.js';
import { openFull } from './note-screen-ink-full.js';
import {
  letGoOfInk,
  linesOn,
  pickInk,
  pickedLines,
  remove,
  rowOf,
  saveEach,
  whenSaved,
} from './note-screen-ink-pick.js';
import { plainWords } from './note-words.js';

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

const recolor = (ctx, name) =>
  whenSaved(ctx, () => saveEach(ctx, inColour(INK_COLORS[name]), `The drawing is ${name} now.`));

/** The buttons for a selected drawing. */
export function inkButtons(ctx) {
  const { doc, local } = ctx;
  const { ink } = local;
  if (ink.isRubbing) {
    const say = mk(doc, 'span', 'tk-hl-say', 'Drag over what should go');
    say.setAttribute('role', 'status');
    const done = () => ((ink.isRubbing = false), ctx.drawMarks());
    return [say, barButton(doc, { key: 'ink-rubbed', label: 'Done', text: 'Done', run: done })];
  }
  if (ink.isAdding) return addingButtons(ctx);
  const now = colorOf(pickedLines(ctx).map(({ id }) => ownColour(rowOf(local, id))));
  const dots = inkDots(doc, { now, run: (name) => void recolor(ctx, name) });
  const rub = () => ((ink.isRubbing = true), ctx.timeline?.redraw(), ctx.drawMarks());
  const isMany = ink.also.length > 0;
  // What is about the lines of one drawing waits until there is one.
  const own = isMany
    ? [joinButton(ctx)]
    : [
        tidyFirst(ctx, openFull),
        splitFirst(ctx, openFull),
        barButton(doc, { key: 'ink-rub', label: 'Erase part of it', iconName: 'rub', run: rub }),
        barButton(doc, { key: 'ink-full', label: 'Full view', iconName: 'open', run: () => void openFull(ctx) }),
        ...linkButton(ctx, 'ink-link', () => copyLink(ctx, local.activeContainerId, ink.picked)),
      ];
  const gone = isMany ? 'Delete the drawings' : 'Delete the drawing';
  return [
    ...(isMany ? [countOf(ctx)] : []),
    ...dots,
    inkStyleButton(ctx, 'ink-style'),
    ...own,
    alignButton(ctx, 'ink-align'),
    moreButton(ctx),
    barButton(doc, { key: 'ink-delete', label: gone, iconName: 'bin', run: () => remove(ctx) }),
    barButton(doc, {
      key: 'ink-close',
      label: 'Unselect',
      iconName: 'close',
      run: () => (letGoOfInk(ctx), ctx.drawMarks()),
    }),
  ];
}

/** Every drawing in a note, for the keyboard and for one that is hard to press. */
export function inkRows(ctx, body, node) {
  const { local, doc } = ctx;
  const all = drawingsIn(ctx, node);
  if (all.length === 0) return;
  body.appendChild(menuHeading(doc, 'Select a drawing'));
  for (const { id, label } of all) {
    const lines = local.inkStrokes.filter((one) => one.ink_node_id === id && !one.deleted_at).length;
    const pick = async () => {
      ctx.screen.panels.close({ refocus: false });
      await pickInk(ctx, id);
      ctx.ui.inkBox.scrollIntoView?.({ block: 'center' });
    };
    body.appendChild(menuRow(doc, { key: `ink-pick-${id}`, label, hint: count(lines, 'line'), run: pick }));
  }
}

/** The drawings of a note that are on the screen now. */
export function drawingsIn(ctx, node) {
  const { local } = ctx;
  if (!ctx.userApi() || !ctx.ui.inkBox) return [];
  const words = (local.marks ?? []).filter((one) => one.drawing && one.place && one.node_id === node.id);
  // Also those from before a drawing kept its shape.
  const isInk = (id) => local.nodes.some((one) => one.id === id && one.kind === 'ink' && !one.deleted_at);
  const isPicture = ({ kind, to_id: to, from_id: id, deleted_at: gone }) =>
    kind === 'annotates' && to === node.id && !gone && isInk(id) && !words.some((one) => one.drawing === id);
  const pictures = [...new Set(local.edges.filter(isPicture).map((edge) => edge.from_id))].filter(
    (id) => linesOn(ctx, id).length > 0,
  );
  return [
    ...words.map((one) => ({ id: one.drawing, label: `On "${plainWords(one.words, 40)}"` })),
    ...pictures.map((id, i) => ({ id, label: pictures.length > 1 ? `Picture ${i + 1}` : 'Picture' })),
  ].filter(({ id }) => linesOn(ctx, id).length > 0);
}
