// To the front, to the back, forward and backward for drawings on the note screen, and for single lines in the full view
// of one (#3401). Forward and Backward go past the next thing that is overlapped, so every press can be seen.

import { penOn } from './ink-line.js';
import { isOver, placeOfDrawing, restack } from './ink-order.js';
import { nameOf, readParts } from './ink-parts.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { linesOn, pickedDrawings, rowOf, save, whenSaved } from './note-screen-ink-pick.js';
import { parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-order', {
  title: 'In front or behind',
  front: 'To the front',
  forward: 'Forward',
  backward: 'Backward',
  back: 'To the back',
  withKey: '{name} ({key})',
  'done-front': 'It is in front now.',
  'done-forward': 'Moved forward.',
  'done-backward': 'Moved backward.',
  'done-back': 'It is at the back now.',
  'none-front': 'It is in front already.',
  'none-forward': 'Nothing in front of it overlaps it.',
  'none-backward': 'Nothing behind it overlaps it.',
  'none-back': 'It is at the back already.',
});
const KEYS = Object.freeze({ ']': 'forward', '[': 'backward', '}': 'front', '{': 'back' });
const WAYS = Object.freeze(['front', 'forward', 'backward', 'back']);
const WHERE = Object.freeze({ front: 'Shift+]', forward: ']', backward: '[', back: 'Shift+[' });

/** What a key does with the order, or nothing. */
export const orderKey = (key) => (Object.hasOwn(KEYS, key) ? KEYS[key] : undefined);

const withPen = (line) => ({ ...line, pen: line.pen ?? penOn(line.el) });

/** The drawings that are picked are only in front of, or behind, the others on the same item or on the same words. */
function restackDrawings(ctx, way) {
  const { local } = ctx;
  const its = pickedDrawings(local.ink);
  const pictures = Map.groupBy(linesOn(ctx), ({ el }) => el.parentNode);
  const done = new Set();
  const bodies = [...pictures].flatMap(([svg, lines]) => {
    const drawings = Map.groupBy(lines.map(withPen), ({ drawing }) => drawing);
    const own = its.filter((id) => drawings.has(id) && !done.has(id));
    if (own.length === 0) return [];
    for (const id of own) done.add(id);
    const on = svg.closest?.('[data-node-id]')?.dataset.nodeId;
    const placeOf = (id) => {
      const links = local.edges.filter((e) => e.from_id === id && e.kind === 'annotates' && !e.deleted_at);
      const link = links.find((e) => e.to_id === on) ?? links[0];
      return placeOfDrawing(local.nodes.find((node) => node.id === id)?.properties_json, link?.created_at);
    };
    const all = [...drawings.keys()].map((id) => ({ id, place: placeOf(id) }));
    const meets = (a, b) => isOver(drawings.get(a), drawings.get(b));
    const newest = (last) => Math.max(Date.now(), last + 1);
    const linesIn = (id) => local.inkStrokes.filter((one) => one.ink_node_id === id && !one.deleted_at);
    return [...(restack(all, own, way, { meets, newest }) ?? [])].map(([drawing, front]) => ({
      ...{ drawing, front },
      lines: linesIn(drawing).map(({ stroke_id: id, rev }) => ({ id, rev })),
    }));
  });
  return bodies;
}

/** The lines that are picked in the full view, among the other lines of that drawing. */
function restackLines({ local }, f, way) {
  const lines = new Map(f.lines.map((line) => [line.id, withPen(line)]));
  const used = new Set(local.timelineCues.map((cue) => parseCueProps(cue.props_json).ink?.part));
  const parts = local.timelineSets.flatMap((row) => {
    try {
      const { parts: all } = typeof row.deltas_json === 'string' ? JSON.parse(row.deltas_json) : row.deltas_json;
      return [...readParts(all).values()].filter((part) => used.has(part.id) || nameOf(part));
    } catch {
      return [];
    }
  });
  /** What an effect takes as one is passed as one. */
  const together = (id) =>
    parts.find((part) => part.lines.includes(id) && !part.lines.some((one) => f.picks.includes(one)))?.lines ?? [id];
  const placeOf = ({ front, seq }) => front ?? seq;
  const all = [...lines.keys()].map((id) => ({ id, place: placeOf(rowOf(local, id)) }));
  const meets = (a, b) => isOver([lines.get(a)], [lines.get(b)]);
  const made = restack(all, f.picks, way, { meets, together, newest: (last) => Math.floor(last) + 1 });
  if (!made) return [];
  const own = [...made].map(([id, front]) => ({ id, rev: rowOf(local, id).rev, front }));
  return [{ drawing: local.ink.picked, lines: own }];
}

/** Puts what is picked somewhere else between the back and the front, or says that there is nothing to pass. */
export async function reorder(ctx, way) {
  const { full } = ctx.local.ink;
  // What is in front is of the drawing, and not of one pose of it.
  if (full?.book) return;
  // A part with a loop round it becomes a drawing of its own first.
  if (full) await full.ready();
  await whenSaved(ctx, () => {
    const isPart = full && full.picks.length > 0 && full.picks.length < full.lines.length;
    const bodies = isPart ? restackLines(ctx, full, way) : restackDrawings(ctx, way);
    return bodies.length > 0 ? save(ctx, bodies, say(`done-${way}`)) : ctx.setStatus(say(`none-${way}`));
  });
}

/** The choices, in the panel that also lines things up. */
export function orderRows(ctx, body) {
  if (ctx.local.ink.full?.book) return;
  const { doc } = ctx;
  const seg = mk(doc, 'div', 'tk-nm-seg is-widths is-two');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('title'));
  for (const way of WAYS) {
    const row = menuRow(doc, { key: `order-${way}`, label: say(way), run: () => void reorder(ctx, way) });
    row.title = say('withKey', { name: say(way), key: WHERE[way] });
    seg.append(row);
  }
  body.append(menuHeading(doc, say('title')), seg);
}
