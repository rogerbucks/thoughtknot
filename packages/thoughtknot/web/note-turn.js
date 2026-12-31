// Turning and flipping drawings on the note screen (#3455): the handle under the box, the keys, and the choices in the
// panel that also lines things up. In the full view it can be some lines of a drawing, and those have no angle.

import { boxOf, middleOf } from './drawn-lines.js';
import { STEP, flipLines, tidyAngle, turnBy, turnLines, turnOf } from './ink-turn.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { pickedLines, saveLines, whenSaved } from './note-screen-ink-pick.js';
import { wordsFor } from './words.js';

const say = wordsFor('turn', {
  turn: 'Turn',
  'by-15': '15° left',
  by15: '15° right',
  'by-90': '90° left',
  by90: '90° right',
  angle: 'Angle in degrees',
  by: 'Turn by, in degrees',
  upright: 'Upright',
  flip: 'Flip',
  across: 'Left to right',
  down: 'Top to bottom',
  turned: 'Turned.',
  flipped: 'Flipped.',
  drag: 'Drag to turn it. Shift goes in steps of 15°',
});
export const turnWords = say;

/** The angle that the drawing of a line has now. In the full view only for a whole drawing. */
const angleIn =
  (ctx, isWhole = true) =>
  ({ drawing }) =>
    isWhole ? turnOf(ctx.local.nodes.find((node) => node.id === drawing)) : undefined;
const isWhole = (f) => !f.loop && (f.picks.length === 0 || f.picks.length === f.lines.length);

/** Turns lines as one. `f` is the full view, when they are in it. */
export const turnNow = (ctx, lines, by, f = null) => turnLines(lines, by, angleIn(ctx, !f || isWhole(f)));
export const angleOf = (f, lines) => lines[0]?.turn ?? angleIn(f.ctx, isWhole(f))(lines[0]) ?? 0;

const KEYS = Object.freeze({ ',': -STEP, '.': STEP, '<': -1, '>': 1 });
/** How far a key turns, or nothing. */
export const turnKey = (key) => (Object.hasOwn(KEYS, key) ? KEYS[key] : undefined);

/** The handle, for the box round what is picked. */
export function turnHandle(doc) {
  const el = mk(doc, 'span', 'tk-ink-turn');
  el.title = say('drag');
  return el;
}

/**
 * One drag of the handle. `move` gives the lines as they are then, and what turns the box along. `zoom` is how much
 * larger things show than the lines have it, and `from` is where the lines start on the screen.
 */
export function turnDrag(ctx, handle, lines, start, { f = null, toLines }) {
  const [was, middle, at] = [angleIn(ctx, !f || isWhole(f)), middleOf(lines), boxOf(lines)];
  const angles = new Set(lines.map(was));
  const first = angles.size === 1 ? (was(lines[0]) ?? 0) : 0;
  const from = toLines(start);
  return {
    move(ev) {
      const by = turnBy(first, middle, from, toLines(ev), ev);
      // The number in it stays upright.
      handle.style.setProperty?.('--tk-turned', `${-by}deg`);
      handle.dataset.now = `${Math.round(tidyAngle(first + by))}°`;
      return { lines: turnLines(lines, by, was, middle), turning: { at, by, middle } };
    },
    stop() {
      handle.style.removeProperty?.('--tk-turned');
      delete handle.dataset.now;
    },
  };
}

/** What the choices are about: the lines, their angle when they have one, and how to save them. */
function targetOf(ctx) {
  const f = ctx.local.ink.full;
  const lines = f ? f.picked() : pickedLines(ctx);
  const was = angleIn(ctx, !f || isWhole(f));
  const angles = new Set(lines.map(was));
  const angle = angles.size === 1 ? was(lines[0]) : undefined;
  // Some lines of a drawing have no angle of their own.
  return { lines, was, angle, isTurned: lines.some(was), isLoose: lines.length > 0 && was(lines[0]) === undefined };
}

/** Does something with the lines as they are once the last change is saved. */
async function change(ctx, message, how) {
  const { full } = ctx.local.ink;
  if (full) {
    await full.flush();
    if (ctx.local.ink.isSaving) return;
    full.put(how(targetOf(ctx)), message);
    return;
  }
  await whenSaved(ctx, () => saveLines(ctx, how(targetOf(ctx)), message));
}

const turn = (ctx, by) => change(ctx, say('turned'), ({ lines, was }) => turnLines(lines, by, was));
/** Gives each drawing this angle. Each goes round its own middle, because each has its own angle. */
const turnTo = (ctx, to) =>
  change(ctx, say('turned'), ({ lines, was }) =>
    [...Map.groupBy(lines, (line) => line.drawing).values()].flatMap((its) =>
      turnLines(its, tidyAngle(to - was(its[0])), was),
    ),
  );

/** The choices, under those that line things up. */
export function turnRows(ctx, body) {
  const { doc } = ctx;
  const { angle, isTurned, isLoose } = targetOf(ctx);
  const group = (label, all, runOf) => {
    const seg = mk(doc, 'div', 'tk-nm-seg is-widths is-two');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);
    for (const [key, one] of all) seg.append(menuRow(doc, { key: `turn-${key}`, label: say(key), run: runOf(one) }));
    return seg;
  };
  const turns = [-STEP, STEP, -90, 90].map((by) => [`by${by}`, by]);
  body.append(
    menuHeading(doc, say('turn')),
    group(say('turn'), turns, (by) => () => void turn(ctx, by)),
  );
  const row = mk(doc, 'div', 'tk-turn-row');
  const field = mk(doc, 'label', '', say(isLoose ? 'by' : 'angle'));
  const input = mk(doc, 'input', '');
  Object.assign(input, { type: 'number', step: 'any', value: angle === undefined ? '' : String(angle) });
  input.dataset.k = 'turn-angle';
  input.onchange = () => {
    const to = Number(input.value);
    if (input.value === '' || !Number.isFinite(to)) return;
    void (isLoose ? turn(ctx, tidyAngle(to)) : turnTo(ctx, to));
  };
  field.append(input);
  const back = barButton(doc, {
    ...{ key: 'turn-upright', label: say('upright'), text: say('upright') },
    run: () => void turnTo(ctx, 0),
  });
  back.disabled = !isTurned;
  row.append(field, back);
  const ways = ['across', 'down'].map((way) => [way, way]);
  const flip = (way) => () => void change(ctx, say('flipped'), ({ lines, was }) => flipLines(lines, way, was));
  body.append(row, menuHeading(doc, say('flip')), group(say('flip'), ways, flip));
}
