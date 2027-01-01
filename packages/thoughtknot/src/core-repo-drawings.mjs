// Changing the lines of a drawing (#3382): moving, resizing, recolouring and rubbing out, all of it in one step.
//
// Whatever is done to a line, it keeps its id, its place in the order and the direction it was drawn in, so that a
// timeline can later draw it again line by line. When its middle is rubbed out, the first part stays the line. Each
// later part gets an id of its own, which is the id of the line, `~`, and a key that sorts where the part goes. So the
// parts follow each other in `seq, stroke_id` order, no other line gets a new number, and the id says where a part
// came from.
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { joinedTo } from './core-repo-groups.mjs';
import { softDeleteEdge, softDeleteInkStroke, updateInkStroke } from './core-repo-crud.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { endPlaces } from './core-repo-marks.mjs';
import { growParts } from './core-repo-ink-parts.mjs';
import { addMerged, readMerge } from './core-repo-ink-merge.mjs';
import { splitOff, takeIn } from './core-repo-drawing-parts.mjs';
import { frontsOf, keepFronts } from './core-repo-ink-fronts.mjs';
import { carryFrames } from './core-repo-ink-frames.mjs';
import { keepFirsts } from './core-repo-ink-first.mjs';
import { keepAnchors, keepPens, putOnWords, readKept } from './core-repo-multimedia-ink.mjs';
import { pointsOf } from '../web/ink-first.js';
import { penOf } from '../web/ink-pens.js';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MAX_LINES = 2000;
const MAX_PARTS = 200;
const MOST_WIDE = 1_000_000;
const COLOR = /^#[0-9a-f]{6}$/i;
const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz';

/** The line that a part came from, which is the line itself when it was never cut. */
export const lineOf = (id) => id.split('~')[0];
const keyOf = (id) => id.slice(lineOf(id).length + 1);

/** A key that sorts after `low` and before `high`, where an empty `high` is no limit. Never the same one twice. */
export function keyBetween(low, high) {
  let key = '';
  for (let i = 0; ; i += 1) {
    const from = LETTERS.indexOf(low[i] ?? '0');
    const to = high && high.startsWith(key) ? LETTERS.indexOf(high[i] ?? '0') : LETTERS.length;
    const mid = Math.floor((from + to) / 2);
    if (mid > from) return `${key}${LETTERS[mid]}${crypto.randomBytes(4).toString('hex')}`;
    key += LETTERS[from];
  }
}

/** The size of what a line is drawn on, when it is put on something else. */
function measureOf({ ref_w: width, ref_h: height }) {
  if (width === undefined && height === undefined) return {};
  if (![width, height].every((n) => Number.isFinite(n) && n > 0 && n <= MOST_WIDE)) {
    throw new Refusal('schema', 'ref_w and ref_h must be more than 0.');
  }
  return { coord_unit: 'norm', ref_w: width, ref_h: height };
}

const objectOf = (raw) => (typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw ?? {}));

/**
 * Puts a drawing on something else, or somewhere else on what it is on. `from` is what the screen shows it on now, and
 * only that link goes, so one that is on another note as well stays there. The words it was on let go of it.
 */
function put(db, joined, ctx, drawing, place) {
  const { from, target_id: to, anchor_space: space, on, kept, turn } = place;
  if (turn !== undefined && !(Number.isFinite(turn) && Math.abs(turn) <= 180)) {
    throw new Refusal('schema', 'turn must be from -180 to 180.');
  }
  const target = typeof to === 'string' && to !== drawing ? joined.getNode(to) : null;
  if (!target) throw new Refusal('not_found', 'What the drawing goes on is not there any more.');
  if (!['element', 'container'].includes(space))
    throw new Refusal('schema', 'anchor_space must be element or container.');
  const live = db
    .prepare("SELECT * FROM edges WHERE from_id = ? AND kind = 'annotates' AND deleted_at IS NULL")
    .all(drawing);
  if (!live.some((edge) => edge.to_id === from)) throw new Refusal('conflict', 'This drawing was moved since.');
  const isThere = (edge) => edge.to_id === to && edge.anchor_space === space;
  for (const edge of live.filter((one) => one.to_id === from && !isThere(one))) {
    softDeleteEdge(joined.studioDb, edge.id, ctx);
  }
  if (!live.some(isThere)) {
    joined.createEdge({ from_id: drawing, to_id: to, kind: 'annotates', anchor_space: space, anchor_json: null }, ctx);
  }
  const node = joined.getNode(drawing);
  const { kept: _was, turn: turnedBy, ...others } = objectOf(node.properties_json);
  // How far the lines are turned. One that is upright has nothing.
  const angle = turn ?? turnedBy;
  const shape = readKept(kept);
  const free = isPlainObject(kept) && kept.free === true;
  const now = {
    properties_json: {
      ...others,
      ...(angle ? { turn: angle } : {}),
      ...(shape ? { kept: { ...shape, ...(free ? { free } : {}) } } : {}),
    },
    content_json: { ...objectOf(node.content_json), target_id: to, anchor_space: space },
  };
  const isSame = Object.entries(now).every(([key, value]) => isDeepStrictEqual(objectOf(node[key]), value));
  if (!isSame) joined.updateNode(drawing, node.rev, now, ctx);
  // One that is on another note as well stays on its words there, unless it gets new ones here.
  endPlaces(db, ctx, drawing, on ? null : from);
  if (on) putOnWords(joined, target, drawing, on, ctx);
}

export function boundsOf(path) {
  const isPath = Array.isArray(path) && path.length >= 2;
  if (!isPath || !path.every((at) => Array.isArray(at) && at.length >= 2 && at.every(Number.isFinite))) {
    throw new Refusal('schema', 'A line must be a list of two points or more.');
  }
  const [xs, ys] = [0, 1].map((n) => path.map((at) => at[n]));
  const [least, most] = [Math.min, Math.max].map((fn) => (list) => list.reduce((a, b) => fn(a, b)));
  return { path_json: path, min_x: least(xs), min_y: least(ys), max_x: most(xs), max_y: most(ys) };
}

/** What a request may change of the way a line looks. */
function looksOf({ color, width }) {
  if (color !== undefined && !COLOR.test(color)) throw new Refusal('schema', 'color must be like #1a2b3c.');
  if (width !== undefined && !(Number.isFinite(width) && width > 0 && width <= 200)) {
    throw new Refusal('schema', 'width must be more than 0, and 200 at most.');
  }
  return { ...(color === undefined ? {} : { color }), ...(width === undefined ? {} : { width }) };
}

/**
 * A line as it was before it was tidied, in the measure that it has from now on. The note can have another size than when
 * the line was stored, and that is no part of the tidying.
 */
function beforeOf(line, { path, was, thick = line.width, looks }) {
  if (!Array.isArray(path) || was?.length !== path.length || !(Number.isFinite(thick) && thick > 0)) {
    throw new Refusal('schema', 'first_path must have as many points as path, with a first_width of more than 0.');
  }
  return { ...line, path_json: boundsOf(was).path_json, width: thick, ...measureOf(looks) };
}

/** Where the lines were before a change that is for the first frame of a flip-book only, or null for any other change. */
function poseOf({ pose, lines }) {
  if (pose !== true) return null;
  const its = lines.filter(({ path, pose_path: was }) => was !== undefined && path !== undefined);
  return new Map(
    its.map(({ id, path, pose_path: was, ref_w: width, ref_h: height }) => {
      if (!Array.isArray(path) || was?.length !== path.length || !(width > 0 && height > 0)) {
        throw new Refusal('schema', 'pose_path must have as many points as path, with a ref_w and ref_h.');
      }
      return [id, pointsOf({ ...boundsOf(was), ref_w: width, ref_h: height })];
    }),
  );
}

/** Cuts a line, and gives the ids of its new parts. The ids of the lines around it say where the parts can go. */
function cut(joined, ctx, line, parts, looks) {
  const [first, ...rest] = parts.map(boundsOf);
  updateInkStroke(joined.studioDb, line.stroke_id, line.rev, { ...first, ...looks }, ctx);
  const { db } = joined.studioDb;
  // Also after the parts that are gone, because Undo can bring those back, and those that are in another drawing now.
  const after = db
    .prepare('SELECT stroke_id AS id FROM ink_strokes WHERE stroke_id > ? AND stroke_id > ? AND stroke_id < ?')
    .all(line.stroke_id, `${lineOf(line.stroke_id)}~`, `${lineOf(line.stroke_id)}~~`)
    .map(({ id }) => keyOf(id))
    .sort();
  let low = keyOf(line.stroke_id);
  const { rev: _rev, created_at: _at, deleted_at: _gone, ...same } = line;
  const made = rest.map((part) => {
    low = keyBetween(low, after[0] ?? '');
    return { ...same, ...looks, ...part, stroke_id: `${lineOf(line.stroke_id)}~${low}` };
  });
  if (made.length > 0) joined.createInkStrokes(made, ctx);
  return made.map((one) => one.stroke_id);
}

/** Splits these lines off, or takes the lines of other drawings in, before they are changed. */
function regroup(db, joined, ctx, { from, lines, split, take }) {
  if (!split && take === undefined) return { drawing: from, isMoved: () => false };
  const read = db.prepare('SELECT ink_node_id, rev FROM ink_strokes WHERE stroke_id = ? AND deleted_at IS NULL');
  const was = new Map(lines.map(({ id }) => [id, read.get(id)]));
  // The versions are looked at first, because a line gets a new one when it goes to another drawing.
  if (!lines.every(({ id, rev }) => was.get(id)?.rev === rev)) {
    throw new Refusal('conflict', 'This drawing was changed since.');
  }
  if (split) return { drawing: splitOff(db, joined, ctx, from, new Set(was.keys())), isMoved: () => true };
  takeIn(db, joined, ctx, from, take);
  return { drawing: from, isMoved: (id) => was.get(id).ink_node_id !== from };
}

/**
 * Changes lines of one drawing. Each of `lines` has an `id` and the `rev` that the screen has of it, and then: `path`,
 * its points in the order they were drawn, with `ref_w` and `ref_h` when they are in another measure; `color`, `width` and `pen`; or `parts`, what is left of it after rubbing out, none
 * for all of it. `front` is its place from the back to the front, and beside `lines` that of the drawing. `first` says that a `path` is a tidied one, so that the line keeps its first version, or that it is back at
 * that. `first_path` and `first_width` are the line from before that, in the same measure. `place` says what the drawing is on from now on. That, and what is done to the `whole` drawing, needs all
 * of its lines. Without it, `anchors` says which items of the note it is on. Everything is saved, or nothing.
 *
 * `split` makes these lines a drawing of their own first, and `rest` has the anchors of what stays. `take` has the other
 * drawings whose lines come into this one first, and then `lines` has those too. `pose` says that this is for the first
 * frame of a flip-book only. `merge` has the shapes that come in place of lines that go. `made` has the new parts of each line.
 */
export function changeDrawing(repo, body, rawCtx) {
  const { drawing: from, lines, place, anchors, split, take, rest } = body;
  if (typeof from !== 'string' || !Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) {
    throw new Refusal('schema', `drawing and 1 to ${MAX_LINES} lines are required.`);
  }
  if (!lines.every((one) => isPlainObject(one) && typeof one.id === 'string' && Number.isInteger(one.rev))) {
    throw new Refusal('schema', 'Each line must have an id and a rev.');
  }
  if (place !== undefined && !isPlainObject(place)) throw new Refusal('schema', 'place must be an object.');
  if (split !== undefined && (split !== true || take || !place)) {
    throw new Refusal('schema', 'split must be true, with a place and without take.');
  }
  if (new Set(lines.map(({ id }) => id)).size !== lines.length) {
    throw new Refusal('schema', 'Each line can be changed once.');
  }
  // What the user has drawn is for the user to change.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ(), txId: rawCtx.txId || crypto.randomUUID() };
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const read = db.prepare('SELECT * FROM ink_strokes WHERE stroke_id = ? AND ink_node_id = ? AND deleted_at IS NULL');
    const all = db.prepare('SELECT count(*) AS n FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL');
    const { drawing, isMoved } = regroup(db, joined, ctx, { from, lines, split, take });
    if (split && rest !== undefined) keepAnchors(joined, from, rest, ctx);
    // Unless this is a pose of its own, the later frames go along.
    const carry = carryFrames(db, joined, drawing, new Set(lines.map(({ id }) => id)), poseOf(body));
    // A line that the screen does not know of would stay behind.
    if ((place || body.whole === true) && all.get(drawing).n !== lines.length) {
      throw new Refusal('conflict', 'This drawing was changed since.');
    }
    const merge = readMerge(db, joined, drawing, body, { boundsOf, measureOf });
    const pens = {};
    const fronts = {};
    const firsts = { was: new Map(), tidied: [], gone: [] };
    const made = {};
    for (const {
      id,
      rev: seen,
      path,
      parts,
      pen,
      front,
      first,
      first_path: was,
      first_width: thick,
      pose_path: _pose,
      ...looks
    } of lines) {
      const rev = isMoved(id) ? seen + 1 : seen;
      // Only what changes is sent, so that what was changed on another device meanwhile stays.
      if (isPlainObject(pen)) pens[id] = { ...penOf(joined.getNode(drawing).properties_json, id), ...pen };
      else if (pen !== undefined) pens[id] = pen;
      if (front !== undefined) fronts[id] = front;
      const line = read.get(id, drawing);
      if (!line || line.rev !== rev) throw new Refusal('conflict', 'This drawing was changed since.');
      if (first !== undefined && !(['keep', 'back'].includes(first) && path !== undefined)) {
        throw new Refusal('schema', 'first must be keep or back, with a path.');
      }
      firsts.was.set(id, was === undefined ? line : beforeOf(line, { path, was, thick, looks }));
      if (first === 'keep') firsts.tidied.push(id);
      // What is left of a line that was cut does not fit its first version any more.
      if (first === 'back' || parts) firsts.gone.push(id);
      const patch = looksOf(looks);
      if (parts !== undefined && (path !== undefined || !Array.isArray(parts) || parts.length > MAX_PARTS)) {
        throw new Refusal('schema', `parts must be a list of ${MAX_PARTS} at most, without a path.`);
      }
      if (parts?.length === 0) softDeleteInkStroke(joined.studioDb, id, ctx);
      else if (parts) {
        // Null is the plain pen, and says something too.
        const its = Object.hasOwn(pens, id) ? pens[id] : penOf(joined.getNode(drawing).properties_json, id);
        made[id] = cut(joined, ctx, line, parts, patch);
        for (const part of made[id]) pens[part] = its;
        for (const at of Object.values(frontsOf(joined.getNode(drawing), [id])))
          for (const part of made[id]) fronts[part] = at;
      } else
        updateInkStroke(
          joined.studioDb,
          id,
          rev,
          { ...patch, ...(path ? { ...boundsOf(path), ...measureOf(looks) } : {}) },
          ctx,
        );
    }
    if (merge) addMerged(joined, ctx, merge, { made, pens, fronts });
    keepPens(joined, db, drawing, pens, ctx);
    keepFronts(joined, db, drawing, { front: body.front, fronts }, ctx);
    growParts(joined, db, made, ctx);
    keepFirsts(joined, db, drawing, firsts, ctx);
    carry?.(ctx);
    if (place) put(db, joined, ctx, drawing, place);
    // An older app moves the lines and does not know that they go along with the items, so then they no longer do.
    else if (anchors !== undefined || lines.some(({ path }) => path)) keepAnchors(joined, drawing, anchors ?? [], ctx);
    for (const { row, place: its } of merge?.filter((one) => one.place) ?? []) {
      const piece = splitOff(db, joined, ctx, drawing, new Set([row.stroke_id]));
      // It is on what the first one is on by now.
      put(db, joined, ctx, piece, { ...its, from: place?.target_id ?? its.from });
    }
    const left = db.prepare(
      'SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC',
    );
    const now = left.all(drawing);
    // Nothing is left of it, so it is on no words either.
    if (now.length === 0) endPlaces(db, ctx, drawing);
    return { drawing, lines: now, made };
  }).result;
}
