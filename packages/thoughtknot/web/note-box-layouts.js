// What Steps, Named boxes, Matrix and Pyramid add to a note once its items are drawn (#3637). The items are the same as
// in a list, with all that belongs to them. Boxes and cells are the lanes of a board, put in other places.

import { isShownInWords } from './note-embed-line.js';
import { ownBody, slotsOf } from './note-lanes.js';
import { groupedBy, groupsIn, optionsOf } from './note-options.js';
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-box-layouts', {
  sides: 'Across: {x}. Up: {y}.',
});

const itemsOf = (body) => slotsOf(body).filter((el) => el.classList?.contains('tk-slot'));
const headOf = (slot) => slot.querySelector('.tk-container-head, .tk-element-head, .tk-ext-ref-head');

/** Puts its number on each item. */
export function numberItems(doc, body) {
  const { number } = region();
  for (const [i, slot] of itemsOf(body).entries()) {
    const head = headOf(slot);
    head?.insertBefore(mk(doc, 'span', 'tk-step-no', number(i + 1)), head.firstChild);
  }
}

/** Each level is a little wider than the one before it, or narrower in a funnel. */
function dressPyramid(ctx, body, id) {
  const { isFunnel } = optionsOf(ctx, id);
  const slots = itemsOf(body);
  for (const [i, slot] of slots.entries()) {
    const part = slots.length < 2 ? 1 : i / (slots.length - 1);
    slot.style.setProperty?.('--tk-level', String(isFunnel ? 1 - part : part));
  }
}

const dressBoxes = (ctx, body, id) => void (body.dataset.set = optionsOf(ctx, id).boxes.set);

/** Where it goes when there is room for all columns. */
function putAt({ style }, column, row) {
  style.setProperty?.('--tk-column', String(column));
  style.setProperty?.('--tk-row', String(row));
}

/** The cells in their rows and columns, with the names of those beside them. A narrow screen has only the cells. */
function dressMatrix(ctx, body, id) {
  const { doc } = ctx;
  const { x, y } = groupedBy(ctx, id);
  const [wide, high] = [x.choices.length, y.choices.length];
  body.style.setProperty?.('--tk-cols', String(wide));
  body.classList.toggle('is-large', wide > 4);
  const byKey = new Map(groupsIn(ctx, id).map((group) => [group.key, group]));
  for (const lane of body.children) {
    const { cell, rate, rated } = byKey.get(lane.dataset.lane) ?? {};
    if (!cell) continue;
    putAt(lane, cell[0] + 2, high - cell[1]);
    if (!rate) continue;
    lane.dataset.rate = rate;
    // The name of the cell says it already, for reading aloud.
    const word = mk(doc, 'span', 'tk-cell-rate', rated);
    word.setAttribute('aria-hidden', 'true');
    const fold = lane.children[0].children[0];
    fold.insertBefore(word, [...fold.children].at(-1));
  }
  const label = (name, column, row) => {
    const el = mk(doc, 'span', 'tk-axis', name);
    // Each cell says it as well.
    el.setAttribute('aria-hidden', 'true');
    // Like a lane without items, for what looks through these.
    el.dataset.lane = 'axis';
    putAt(el, column, row);
    return el;
  };
  body.append(
    ...y.choices.map(({ name }, j) => label(name, 1, high - j)),
    ...x.choices.map(({ name }, i) => label(name, i + 2, high + 1)),
  );
  body.parentElement.insertBefore(mk(doc, 'p', 'tk-read-bar', say('sides', { x: x.name, y: y.name })), body);
}

const DRESS = Object.freeze({
  steps: ({ doc }, body) => numberItems(doc, body),
  pyramid: dressPyramid,
  boxes: dressBoxes,
  matrix: dressMatrix,
});

/** Adds what belongs to these layouts, in every note on the screen that shows as one. */
export function showBoxLayouts(ctx) {
  for (const [mode, dress] of Object.entries(DRESS))
    for (const frame of ctx.ui.treeHost.querySelectorAll?.(`.layout-${mode}`) ?? []) {
      const { nodeId: id } = frame.dataset;
      const body = ownBody(frame);
      if (!body || isShownInWords(frame) || frame.classList.contains('is-folded')) continue;
      if (['boxes', 'matrix'].includes(mode) && !groupsIn(ctx, id)) continue;
      dress(ctx, body, id);
    }
}
