// The later frames of a part of a drawing (#3402), and how they go along when the drawing itself changes. Each frame has a
// row of its own beside the drawing, like the first versions of tidied lines. A part, which is with the timeline of the
// note, has their ids in order. The search never reads these rows, and an assistant can't change them. No database update.
import { FRAME, carrier, framesIn, readFrame, wentTogether } from '../web/ink-frames.js';
import { pointsOf } from '../web/ink-first.js';
import { penOf } from '../web/ink-pens.js';
import { DRAWING_OWNER } from './core-constraints.mjs';
import { createViewOverrideRecord } from './core-repo-entities.mjs';
import { softDeleteViewOverride, updateViewOverride } from './core-repo-crud.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { Refusal } from './schema.mjs';

const WITH_INK = { isWithInk: true };
const SETS = `SELECT * FROM view_overrides
  WHERE owner_id = 'app:timeline' AND deleted_at IS NULL AND instr(deltas_json, '"frames"') > 0`;
const LIVE = 'SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC';
/** A thousandth of a pixel is enough. */
const short = (points) => points.map((at) => at.map((n) => Math.round(n * 1000) / 1000));

/** The rows with the frames of a drawing. */
const rowsOf = (db, drawing) =>
  db
    .prepare(
      `SELECT * FROM view_overrides
        WHERE target_container_id = ? AND owner_id = ? AND deleted_at IS NULL AND substr(name, 1, ?) = ?`,
    )
    .all(drawing, DRAWING_OWNER, FRAME.length, FRAME);

/** The frames of a drawing that can be read, by their id. */
export const framesOn = (db, drawing) =>
  new Map(rowsOf(db, drawing).map(readFrame).filter(Boolean).map((one) => [one.id, one])); // prettier-ignore

/** The parts of these frames, of any note that has the drawing. */
const partsWith = (db, frames) =>
  db
    .prepare(SETS)
    .all()
    .flatMap((row) => {
      try {
        const { parts } = JSON.parse(row.deltas_json);
        return Array.isArray(parts) ? parts : [];
      } catch {
        return [];
      }
    })
    .filter((part) => Array.isArray(part?.lines) && framesIn(part).some((id) => frames.has(id)));

const deltasFor = (lines) => JSON.stringify({ v: 1, lines: lines.map((one) => ({ ...one, points: short(one.points) })) }); // prettier-ignore

export function writeFrame(joined, drawing, id, lines, ctx) {
  const row = { target_container_id: drawing, owner_id: DRAWING_OWNER, name: `${FRAME}${id}`, persistence: 'saved' };
  createViewOverrideRecord(joined.studioDb, { ...row, deltas_json: deltasFor(lines) }, joined._ctx(ctx), WITH_INK);
}

export const saveFrame = (joined, { row, rev }, lines, ctx) =>
  updateViewOverride(joined.studioDb, row, rev, { deltas_json: deltasFor(lines) }, ctx, WITH_INK);

export const dropFrame = (joined, { row }, ctx) => softDeleteViewOverride(joined.studioDb, row, ctx, WITH_INK);

const linesNow = (db, joined, drawing) => {
  const { properties_json: properties } = joined.getNode(drawing) ?? {};
  return new Map(
    db
      .prepare(LIVE)
      .all(drawing)
      .map((line) => [line.stroke_id, { ...line, points: pointsOf(line), pen: penOf(properties, line.stroke_id) }]),
  );
};

/** How a line of a later frame looks once the same limb in the first one looks different. What it has of its own stays. */
function dressed(line, was, now) {
  if (!was || !now) return line;
  const isSamePen = canonicalJson(line.pen ?? {}) === canonicalJson(was.pen);
  return {
    ...line,
    color: line.color === was.color ? now.color : line.color,
    width: was.width > 0 ? Math.min(200, (line.width * now.width) / was.width) : line.width,
    pen: isSamePen ? now.pen : line.pen,
  };
}

/**
 * Has to be asked before the lines of a drawing change. Gives what brings its later frames up to date after that: they go
 * along when the whole part, which is all in `changed`, was moved, turned, or made another size, and take over what its lines look like.
 * With `pose`, only the first frame changes. That has where its lines were, by id, in the measure they are stored in from
 * now on: what the drawing is on can have another size than before, and only that goes for the later frames too.
 */
export function carryFrames(db, joined, drawing, changed, pose = null) {
  const frames = framesOn(db, drawing);
  if (frames.size === 0) return () => {};
  const before = linesNow(db, joined, drawing);
  return (ctx) => {
    const after = linesNow(db, joined, drawing);
    for (const part of partsWith(db, frames)) {
      const ids = part.lines.filter((id) => before.has(id) && after.has(id));
      const [was, now] = [before, after].map((all) => new Map(ids.map((id) => [id, all.get(id).points])));
      const isMoved = ids.some((id) => canonicalJson(was.get(id)) !== canonicalJson(now.get(id)));
      // A line that stays where it is while others go is a pose, also when a stretch could have done the same.
      const isWhole = ids.every((id) => changed.has(id));
      const posed = new Map(ids.filter((id) => pose?.has(id)).map((id) => [id, pose.get(id)]));
      // A straight line that bends for the first time got points there. Its ends are where they were.
      const ends = (all) => new Map([...posed].map(([id, points]) => [id, points.length === was.get(id).length ? all.get(id) : [all.get(id)[0], all.get(id).at(-1)]])); // prettier-ignore
      const measured = pose && carrier(ends(was), ends(posed));
      const along = pose ? measured : isMoved && isWhole && wentTogether(was, now) && carrier(was, now);
      const to = along || ((at) => at);
      for (const id of framesIn(part)) {
        const frame = frames.get(id);
        if (!frame) continue;
        const lines = frame.lines.map((line) => ({
          ...(pose ? line : dressed(line, before.get(line.limb), after.get(line.limb))),
          points: short(line.points.map(to)),
        }));
        if (canonicalJson(lines) !== canonicalJson(frame.lines)) saveFrame(joined, frame, lines, ctx);
      }
    }
  };
}

/** The lines of a flip-book stay together. `ids` are those that go to another drawing. */
export function assertNotApart(db, drawing, ids) {
  const live = new Set(db.prepare(LIVE).all(drawing).map((line) => line.stroke_id)); // prettier-ignore
  for (const part of partsWith(db, framesOn(db, drawing))) {
    const its = part.lines.filter((id) => live.has(id));
    const going = its.filter((id) => ids.has(id)).length;
    if (going > 0 && going < its.length) {
      throw new Refusal('conflict', 'These lines are in a flip-book with others. Pick all of its lines, or none.');
    }
  }
}

/** Frames whose lines are in another drawing now go there too. */
export function moveFrames(db, joined, { from, to }, ctx) {
  const frames = framesOn(db, from);
  if (frames.size === 0) return;
  const there = new Set(db.prepare(LIVE).all(to).map((line) => line.stroke_id)); // prettier-ignore
  for (const part of partsWith(db, frames)) {
    if (!part.lines.some((id) => there.has(id))) continue;
    for (const id of framesIn(part)) {
      const frame = frames.get(id);
      if (!frame) continue;
      frames.delete(id);
      dropFrame(joined, frame, ctx);
      writeFrame(joined, to, id, frame.lines, ctx);
    }
  }
}
