// What the user chooses about slides (#3337, section 12): where one starts, what stays together, what is skipped and in what
// order they come. It is for the user alone, it is kept with the places of the items, and each is one step of Undo.

import { choiceOf, choicePatch, keptWith } from './note-show-plan.js';
import { clearSlide } from './note-show-slides.js';
import { menuHeading, menuRow } from './note-screen-menus.js';
import { placeIn, putInOrder, whenDrawn } from './note-screen-order.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SHOWN_MS = 10_000;

const withChoice = (places, change) =>
  places.map((place) => ({ id: place.id, rev: place.rev, patch: choicePatch(place, change) }));

/** Saves a choice for items, all of them or none, in one step of Undo. They can be in several notes. */
async function saveChoice(ctx, places, change, message) {
  const { doc, hostEl } = ctx;
  const [first, ...others] = [...new Set(places.map((p) => p.parent_id))].map((id) => ({
    in: id,
    places: withChoice(
      places.filter((p) => p.parent_id === id),
      change,
    ),
  }));
  const body = { ...first, ...(others.length > 0 ? { others } : {}) };
  try {
    await ctx.userApi()(`${ctx.coreBase()}/groups/size`, { method: 'POST', body });
  } finally {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage();
  }
  await ctx.onChecked().catch(() => {});
  showUndoToast({ doc, hostEl, durationMs: SHOWN_MS, onUndo: undoThis(ctx), message });
}

/** The panel of one item. Pressing a choice again takes it off. */
function fillItem(ctx, { from, id }) {
  const { doc, screen } = ctx;
  const body = screen.body.slides;
  const place = placeIn(ctx.local, from, id);
  body.textContent = '';
  if (!place) return;
  const { starts, skip } = choiceOf(place);
  const row = (key, label, isOn, change, words) =>
    body.append(
      menuRow(doc, {
        key: `slides-${key}`,
        label,
        checked: isOn,
        run: () => screen.run(() => saveChoice(ctx, [place], change, words)),
      }),
    );
  row(
    'start',
    'Start a new slide here',
    starts === 1,
    { starts: starts === 1 ? 0 : 1 },
    starts === 1 ? 'Slides fill by themselves here.' : 'A new slide starts here.',
  );
  row(
    'stay',
    'Keep with the item before',
    starts === -1,
    { starts: starts === -1 ? 0 : -1 },
    starts === -1 ? 'Slides fill by themselves here.' : 'It stays with the item before.',
  );
  row('skip', 'Skip when presenting', skip, { skip: !skip }, skip ? 'It shows on slides again.' : 'Slides skip it.');
}

/** The row in the menu of an item. */
export function slideRow(ctx, body, { node, from, button }) {
  const { doc, screen, local } = ctx;
  const place = placeIn(local, from, node.id);
  if (!place || !ctx.userApi()) return;
  const { starts, skip } = choiceOf(place);
  const hint = skip ? 'skipped' : { 1: 'starts one', [-1]: 'stays with the item before' }[starts];
  const run = () => {
    screen.fill.slides = () => fillItem(ctx, { from, id: node.id });
    screen.panels.open('slides', button());
  };
  body.append(menuRow(doc, { key: 'item-slides', label: 'On slides', hint: hint ?? 'automatic', run }));
}

/** The nearest slide before or after this one that is of other items in the same note. */
function besides(show, way) {
  const from = keptWith(show.slides[show.at])[0]?.place.parent_id;
  const own = new Set(keptWith(show.slides[show.at]).map((u) => u.id));
  for (let i = show.at + way; show.slides[i]; i += way) {
    const other = keptWith(show.slides[i]);
    if (other.length > 0 && other[0].place.parent_id === from && !own.has(other[0].id)) return other;
  }
  return null;
}

async function moveSlide(ctx, way) {
  const { show, ui, local } = ctx;
  const units = keptWith(show.slides[show.at]);
  const other = besides(show, way);
  const from = units[0].place.parent_id;
  // They stay two slides, also where only the room had made them two.
  const firsts = [units[0], other[0]].map((u) => u.place).filter((place) => choiceOf(place).starts !== 1);
  const kept = withChoice(firsts, { starts: 1 });
  const frame = [...ui.treeHost.querySelectorAll('[data-node-id]')].find((el) => el.dataset.nodeId === from);
  const nodes = units.map((u) => local.nodes.find((n) => n.id === u.id));
  const what = { from, nodes, places: units.map((u) => u.place), kept };
  // The order goes by all items, also those that the slide put out of the way.
  clearSlide(ctx);
  try {
    await putInOrder(ctx, what, frame, way < 0 ? { before: other[0].id } : { after: other.at(-1).id });
  } finally {
    await whenDrawn(ctx);
    show.again();
  }
}

/** What can be done with the slide on the screen, in the panel of the presentation. */
export function slideRows(ctx, body) {
  const { doc, screen, show } = ctx;
  const slide = show.slides[show.at];
  if (!ctx.userApi() || !slide) return;
  const units = keptWith(slide);
  const places = units.map((u) => u.place);
  const row = (key, label, run) =>
    body.append(menuRow(doc, { key: `present-${key}`, label, run: () => screen.run(run) }));
  body.append(menuHeading(doc, 'This slide'));
  const parts = slide.isWhole ? [] : slide.units.filter((u) => u.place);
  const half = parts[Math.ceil(slide.units.length / 2)] ?? parts.at(-1);
  if (parts.length > 1)
    row('split', 'Split in two', () => saveChoice(ctx, [half.place], { starts: 1 }, 'Split in two slides.'));
  const before = show.slides[show.at - 1];
  const canJoin = before && !before.isWhole && !slide.isWhole && before.around === slide.around && slide.page === 0;
  if (canJoin && places.length > 0 && before.units[0].id !== slide.units[0].id)
    row('join', 'Join with the slide before', () =>
      saveChoice(ctx, [places[0]], { starts: -1 }, 'Joined with the slide before.'),
    );
  // A column or a tab has its place in the note, which is not changed from here.
  const canMove = places.length > 0 && !slide.isWhole && units.every((u) => u.lane === undefined && !u.isTab);
  if (canMove) {
    if (besides(show, -1)) row('earlier', 'Move earlier', () => moveSlide(ctx, -1));
    if (besides(show, 1)) row('later', 'Move later', () => moveSlide(ctx, 1));
  }
  if (places.length > 0 && !slide.isWhole && show.slides.length > 1)
    row('skip', 'Skip this slide', () => saveChoice(ctx, places, { skip: true }, 'Slide skipped.'));
  const root = ctx.local.placements.filter((p) => !p.deleted_at && choiceOf(p).skip && show.holders().has(p.parent_id));
  if (root.length > 0) {
    const words = root.length === 1 ? 'Bring back 1 skipped item' : `Bring back ${root.length} skipped items`;
    row('unskip', words, () => saveChoice(ctx, root, { skip: false }, 'Skipped items are back.'));
  }
}
