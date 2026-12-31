// Making and changing the frames of a flip-book (#3402). Frame 1 is the lines of the drawing. What is asked for here is one
// step of Undo, and is saved as a whole or not at all. See web/ink-frames.js for how a frame is kept.
import { isDeepStrictEqual } from 'node:util';
import crypto from 'node:crypto';
import { MOST_FRAMES, MOST_FRAME_LINES, copyFrame, framesIn, isFrameLine } from '../web/ink-frames.js';
import { isJoints, readJoints } from '../web/ink-joints.js';
import { pointsOf } from '../web/ink-first.js';
import { partFor } from '../web/ink-parts.js';
import { penOf } from '../web/ink-pens.js';
import { createViewOverrideRecord } from './core-repo-entities.mjs';
import { softDeleteInkStroke, updateInkStroke, updateViewOverride } from './core-repo-crud.mjs';
import { boundsOf } from './core-repo-drawings.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { keepFirsts } from './core-repo-ink-first.mjs';
import { dropFrame, framesOn, saveFrame, writeFrame } from './core-repo-ink-frames.mjs';
import { keepPens } from './core-repo-multimedia-ink.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const LIVE = 'SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC';
const SET = `SELECT * FROM view_overrides
  WHERE target_container_id = ? AND owner_id = 'app:timeline' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1`;
const CHANGED = 'This drawing was changed since.';
const newId = (kind) => `${kind}-${crypto.randomUUID()}`;

/** What is kept with the timeline of a note, and `keep` to change its parts. A note without one gets it. */
function partsOf(db, joined, note, ctx) {
  const row = db.prepare(SET).get(note);
  const deltas = row ? JSON.parse(row.deltas_json || '{}') : { v: 1 };
  const all = Array.isArray(deltas.parts) ? deltas.parts : [];
  const keep = (parts) => {
    const deltas_json = JSON.stringify({ ...deltas, parts });
    if (row) return updateViewOverride(joined.studioDb, row.id, row.rev, { deltas_json }, ctx);
    const its = { target_container_id: note, owner_id: 'app:timeline', persistence: 'saved', deltas_json };
    return createViewOverrideRecord(joined.studioDb, its, joined._ctx(ctx));
  };
  return { all, keep };
}

/** The lines of the first frame as a later one would have them. */
const asFrame = (rows, properties) =>
  rows.map((line) => ({
    ...{ id: line.stroke_id, limb: line.stroke_id, points: pointsOf(line).map(([x, y]) => [x, y]) },
    ...{ width: line.width, color: line.color, pen: penOf(properties, line.stroke_id) },
  }));

/** The same joints after some limbs got another id. */
const renamed = ({ bends, pins }, names) => ({
  bends: Object.fromEntries(Object.entries(bends).map(([id, all]) => [names.get(id) ?? id, all])),
  pins: pins.map((pin) => ({ ...pin, of: names.get(pin.of) ?? pin.of, to: names.get(pin.to) ?? pin.to })),
});

/** Makes a later frame the first one: the lines of the drawing go where that has them. */
function putFirst(db, joined, ctx, { drawing, rows, lines }) {
  const [{ ref_w: width, ref_h: height, page }] = rows;
  const pens = {};
  const pathOf = ({ points }, w, h) => boundsOf(points.map(([x, y]) => [x / (w || 1), y / (h || 1)]));
  const gone = [];
  for (const row of rows) {
    const line = lines.find((one) => one.limb === row.stroke_id);
    gone.push(row.stroke_id);
    if (!line) {
      softDeleteInkStroke(joined.studioDb, row.stroke_id, ctx);
      continue;
    }
    const looks = { color: line.color, width: line.width };
    updateInkStroke(joined.studioDb, row.stroke_id, row.rev, { ...pathOf(line, row.ref_w, row.ref_h), ...looks }, ctx);
    pens[row.stroke_id] = line.pen;
  }
  // One that was drawn in a later frame has the id of its limb from now on, so the other frames still know it.
  const { last } = db.prepare('SELECT MAX(seq) AS last FROM ink_strokes WHERE ink_node_id = ?').get(drawing);
  const made = lines
    .filter((one) => !rows.some((row) => row.stroke_id === one.limb))
    .map((line, i) => ({
      ...{ stroke_id: line.limb, ink_node_id: drawing, seq: (last ?? 0) + i + 1, coord_unit: 'norm', page },
      ...{ ref_w: width, ref_h: height, color: line.color, width: line.width, ...pathOf(line, width, height) },
    }));
  // A line that was rubbed out keeps its id, so one that comes back in its place gets another.
  const isTaken = db.prepare('SELECT 1 FROM ink_strokes WHERE stroke_id = ?');
  const fresh = made.filter((one) => !isTaken.get(one.stroke_id));
  const renamed = made.filter((one) => isTaken.get(one.stroke_id)).map((one) => ({ ...one, was: one.stroke_id, stroke_id: newId('line') })); // prettier-ignore
  const all = [...fresh, ...renamed.map(({ was: _was, ...one }) => one)];
  if (all.length > 0) joined.createInkStrokes(all, ctx);
  const names = new Map(renamed.map((one) => [one.was, one.stroke_id]));
  for (const line of lines) {
    const id = names.get(line.limb) ?? line.limb;
    if (all.some((one) => one.stroke_id === id)) pens[id] = line.pen;
  }
  keepPens(joined, db, drawing, pens, ctx);
  // What was tidied was the pose that is gone.
  keepFirsts(joined, db, drawing, { was: new Map(), tidied: [], gone }, ctx);
  return { ids: lines.map((one) => names.get(one.limb) ?? one.limb), names };
}

/**
 * Changes the frames of a part of a drawing. `note` is the note whose timeline has the part. `do` is what:
 *
 * - `start`: these `lines` of the drawing are frame 1, and frame 2 is a copy of them.
 * - `add`: a copy of the frame `at`, right after it.
 * - `save`: the frame with the id `frame` and the version `rev` has these `lines` now.
 * - `delete`: the frame `at` goes, but never the last one.
 * - `joints`: the lines of the part have these `joints`, in every frame. `was` has the ones that the screen shows.
 * - `grow`: these `lines` of the drawing are in frame 1 too.
 *
 * Frames are counted from 0, which is frame 1. `add` and `delete` name the later frame `at` with its id in `frame` too. Gives the `part`, and `at` which frame the user is now.
 */
export function changeFrames(repo, body, rawCtx) {
  const { note, drawing, part: partId, do: what, at = 0, lines = [] } = body;
  if (![note, drawing].every((id) => typeof id === 'string') || !Array.isArray(lines)) {
    throw new Refusal('schema', 'note and drawing are required, and lines must be a list.');
  }
  // What the user has drawn is for the user to change.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ(), txId: rawCtx.txId || crypto.randomUUID() };
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const node = joined.getNode(drawing);
    if (!joined.getNode(note) || node?.kind !== 'ink' || node.deleted_at) {
      throw new Refusal('not_found', 'This drawing is not there any more.');
    }
    const live = db.prepare(LIVE).all(drawing);
    const sets = partsOf(db, joined, note, ctx);
    const frames = framesOn(db, drawing);
    const pickOf = (ids) => {
      const its = live.filter((line) => ids.includes(line.stroke_id));
      if (its.length === 0 || its.length !== new Set(ids).size) throw new Refusal('conflict', CHANGED);
      return its;
    };

    if (what === 'start') {
      if (lines.length > MOST_FRAME_LINES) {
        throw new Refusal('schema', `A flip-book can have ${MOST_FRAME_LINES} lines at most.`);
      }
      const rows = pickOf(lines);
      const taken = sets.all.some((one) => framesIn(one).length > 0 && one.lines?.some((id) => lines.includes(id)));
      if (taken) throw new Refusal('conflict', 'One of these lines is in a flip-book already.');
      const { id, parts } = partFor(sets.all, rows.map((line) => line.stroke_id), newId); // prettier-ignore
      const frame = newId('f');
      writeFrame(
        joined,
        drawing,
        frame,
        copyFrame(asFrame(rows, node.properties_json), () => newId('line')),
        ctx,
      );
      sets.keep((parts ?? sets.all).map((one) => (one.id === id ? { ...one, frames: [frame] } : one)));
      return { part: id, at: 1 };
    }

    const part = sets.all.find((one) => one?.id === partId);
    const its = framesIn(part).filter((id) => frames.has(id));
    if (!part || its.length === 0) throw new Refusal('not_found', 'These frames are not there any more.');
    const keep = (more) => sets.keep(sets.all.map((one) => (one.id === part.id ? { ...one, ...more } : one)));
    const own = live.filter((line) => part.lines.includes(line.stroke_id));

    if (what === 'grow') {
      const more = pickOf(lines).map((line) => line.stroke_id).filter((id) => !part.lines.includes(id)); // prettier-ignore
      if (part.lines.length + more.length > MOST_FRAME_LINES) {
        throw new Refusal('schema', `A flip-book can have ${MOST_FRAME_LINES} lines at most.`);
      }
      if (more.length > 0) keep({ lines: [...part.lines, ...more] });
      return { part: part.id, at: 0 };
    }
    if (what === 'joints') {
      if (!isJoints(body.joints)) throw new Refusal('schema', 'These joints can’t be read.');
      // All of them are sent, so a screen that is behind would take off what was added somewhere else.
      if (!isDeepStrictEqual(body.was, readJoints(part.joints))) throw new Refusal('conflict', CHANGED);
      keep({ joints: body.joints });
      return { part: part.id, at };
    }
    if (what === 'save') {
      const frame = frames.get(body.frame);
      if (!frame || frame.rev !== body.rev || !its.includes(body.frame)) throw new Refusal('conflict', CHANGED);
      const isFine = lines.length <= MOST_FRAME_LINES && lines.every((one) => isPlainObject(one) && isFrameLine(one));
      if (!isFine || new Set(lines.map(({ id }) => id)).size !== lines.length) {
        throw new Refusal('schema', `Each line of a frame needs its place and its look, and it has ${MOST_FRAME_LINES} lines at most.`); // prettier-ignore
      }
      const only = lines.map(({ id, limb, points, width, color, pen }) => ({ id, limb, points, width, color, pen }));
      saveFrame(joined, frame, only, ctx);
      return { part: part.id, at: its.indexOf(body.frame) + 1 };
    }
    if (!Number.isInteger(at) || at < 0 || at > its.length)
      throw new Refusal('schema', 'at must be one of its frames.');
    // The screen can be behind, and then this would be about another pose than the one that the user sees.
    if (at > 0 && body.frame !== its[at - 1]) throw new Refusal('conflict', CHANGED);
    if (what === 'add') {
      if (its.length + 1 >= MOST_FRAMES) throw new Refusal('schema', `It can have ${MOST_FRAMES} frames at most.`);
      const from = at === 0 ? asFrame(own, node.properties_json) : frames.get(its[at - 1]).lines;
      const frame = newId('f');
      writeFrame(
        joined,
        drawing,
        frame,
        copyFrame(from, () => newId('line')),
        ctx,
      );
      keep({ frames: its.toSpliced(at, 0, frame) });
      return { part: part.id, at: at + 1 };
    }
    if (what === 'delete') {
      const gone = frames.get(its[Math.max(0, at - 1)]);
      if (at > 0 && gone.rev !== body.rev) throw new Refusal('conflict', CHANGED);
      if (at === 0) {
        if (gone.lines.length === 0 || own.length === 0) throw new Refusal('schema', 'Frame 2 is empty, so it can’t be the first one.'); // prettier-ignore
        const { ids, names } = putFirst(db, joined, ctx, { drawing, rows: own, lines: gone.lines });
        for (const id of names.size > 0 ? its.slice(1) : []) {
          const now = frames.get(id).lines.map((line) => ({ ...line, limb: names.get(line.limb) ?? line.limb }));
          saveFrame(joined, frames.get(id), now, ctx);
        }
        const joints = names.size > 0 && part.joints ? { joints: renamed(readJoints(part.joints), names) } : {};
        keep({ frames: its.slice(1), lines: ids, ...joints });
      } else keep({ frames: its.toSpliced(at - 1, 1) });
      dropFrame(joined, gone, ctx);
      return { part: part.id, at: Math.min(at, its.length - 1) };
    }
    throw new Refusal('schema', 'do must be start, add, save, delete, joints or grow.');
  }).result;
}
