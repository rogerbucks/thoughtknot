// Merge shapes on the note screen (#3495): one shape from the closed lines of the picked drawings, what they share, or the
// pieces that they cut each other into. Lines that are open stay as they are. It is only ever done by a press here.

import { mergeShapes, MERGES, penFor } from './ink-merge.js';
import { penOn } from './ink-line.js';
import { canFill } from './ink-style.js';
import { inDrawnOrder } from './note-ink-join.js';
import { bodyFor, linesOn, pickedDrawings, pickedLines, save, whenSaved } from './note-screen-ink-pick.js';
import { menuRow, mk, panelButton } from './note-screen-menus.js';
import { refill } from './note-pens.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-merge', {
  button: 'Merge shapes',
  short: 'Merge',
  union: 'Union',
  'about-union': 'One shape from all of them',
  fragment: 'Fragment',
  'about-fragment': 'Cut into pieces wherever they cross',
  overlap: 'Overlap only',
  'about-overlap': 'Keep only where they all overlap',
  cut: 'Cut out',
  'about-cut': 'The front ones cut into the back one',
  exclude: 'Leave out overlap',
  'about-exclude': 'Keep all but the overlap',
  used: 'The timeline uses these drawings. Its effects stay on what is made.',
  done: 'Shapes merged.',
  pieces: { one: 'It is {count} piece now.', other: 'They are {count} pieces now. Each can be moved by itself.' },
  nothing: 'Nothing would be left of these shapes with that.',
  failed: 'These shapes could not be merged. Move one of them a little and try again.',
  tooMany: 'That would make too many pieces.',
});
const PANEL = 'merge';
/** The server takes no more. */
const MOST = 200;
const NEW = 'new/';

/** The closed lines of what is picked, from the back to the front. */
function shapesIn(ctx, lines = pickedLines(ctx)) {
  const order = new Map(linesOn(ctx).map(({ el }, i) => [el, i]));
  return lines.filter(({ points }) => canFill(points)).sort((a, b) => order.get(a.el) - order.get(b.el));
}

/** Says in the panel why nothing was done, because that can be over the place where the note says things. */
const tell = (ctx, key) => fill(ctx, say(key));

const mergePicked = (ctx, how) =>
  whenSaved(ctx, () => {
    const lines = pickedLines(ctx);
    const shapes = shapesIn(ctx, lines).map((line) => ({ ...line, pen: penOn(line.el) }));
    if (shapes.length < 2) return null;
    // Worked out at its own size, whatever the zoom is.
    const [{ scale }] = shapes;
    const by = (points, n) => points.map(([x, y]) => [x * n, y * n]);
    const made = mergeShapes(
      how,
      shapes.map(({ points, pen }) => ({ points: by(points, 1 / scale), pen })),
    );
    if (!made) return tell(ctx, 'failed');
    if (made.length === 0) return tell(ctx, 'nothing');
    if (made.length > MOST) return tell(ctx, 'tooMany');
    const { into, take, angle } = inDrawnOrder(ctx);
    const all = made.map((one, i) => {
      const { first: _first, was: _was, ...like } = shapes[one.like];
      return { ...like, ...angle, drawing: into, id: `${NEW}${i}`, points: by(one.points, scale) };
    });
    const isApart = how === 'fragment';
    const open = lines.filter((line) => !shapes.some(({ id }) => id === line.id));
    const stays = [...open.map((line) => ({ ...line, ...angle, drawing: into })), ...(isApart ? all.slice(0, 1) : all)];
    const bodies = [stays, ...(isApart ? all.slice(1).map((one) => [one]) : [])].map((its) => bodyFor(ctx, its));
    if (bodies.includes(null)) return null;
    const merge = bodies.flatMap(({ lines: its, place }, nth) =>
      its
        .filter(({ id }) => id.startsWith(NEW))
        .map(({ id, path, ref_w, ref_h }) => {
          const one = made[Number(id.slice(NEW.length))];
          const like = shapes[one.like];
          return { like: like.id, path, ref_w, ref_h, pen: penFor(one, like.pen), ...(nth > 0 ? { place } : {}) };
        }),
    );
    const [{ lines: kept, ...body }] = bodies;
    const gone = shapes.map(({ id, rev }) => ({ id, rev, parts: [] }));
    const lasts = [...kept.filter(({ id }) => !id.startsWith(NEW)), ...gone];
    const message = isApart ? say('pieces', { count: made.length }) : say('done');
    return save(ctx, { ...body, lines: lasts, merge, ...(take.length > 0 ? { take } : {}) }, message);
  });

/** Whether an effect on the timeline is about one of the picked drawings. */
function isUsed({ local }) {
  const its = pickedDrawings(local.ink);
  return (local.timelineCues ?? []).some((cue) => its.includes(cue.target_node_id) && !cue.deleted_at);
}

function fill(ctx, said = null) {
  const { doc, screen } = ctx;
  if (!ctx.local.ink.picked || shapesIn(ctx).length < 2) return screen.panels.close({ refocus: false });
  refill(ctx, PANEL, (body) => {
    if (isUsed(ctx)) body.append(mk(doc, 'p', 'tk-nm-note', say('used')));
    const line = mk(doc, 'p', 'tk-nm-note', said ?? '');
    line.setAttribute('role', 'status');
    line.hidden = !said;
    body.append(line);
    for (const how of MERGES) {
      const run = () => void mergePicked(ctx, how);
      body.append(menuRow(doc, { key: `merge-${how}`, label: say(how), hint: say(`about-${how}`), run }));
    }
  });
}

/** The button for the bar, when there are shapes to merge. */
export const mergeButtons = (ctx) =>
  shapesIn(ctx).length > 1
    ? [
        panelButton(ctx.screen, ctx.doc, 'ink-merge', PANEL, {
          ...{ label: say('button'), text: say('short'), iconName: 'merge' },
        }),
      ]
    : [];

export function bindMerge(ctx, screen) {
  screen.fill[PANEL] = () => fill(ctx);
  const { inkStyleAgain } = ctx;
  ctx.inkStyleAgain = () => {
    inkStyleAgain();
    if (screen.panels.current() === PANEL && !ctx.local.ink.isSaving) fill(ctx);
  };
}
