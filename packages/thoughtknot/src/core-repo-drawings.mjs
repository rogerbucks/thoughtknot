// Changing the lines of a drawing (#3382): moving, resizing, recolouring and rubbing out, all of it in one step.
//
// Whatever is done to a line, it keeps its id, its place in the order and the direction it was drawn in, so that a
// timeline can later draw it again line by line. When its middle is rubbed out, the first part stays the line. Each
// later part gets an id of its own, which is the id of the line, `~`, and a key that sorts where the part goes. So the
// parts follow each other in `seq, stroke_id` order, no other line gets a new number, and the id says where a part
// came from.
import crypto from 'node:crypto';
import { joinedTo } from './core-repo-groups.mjs';
import { softDeleteInkStroke, updateInkStroke } from './core-repo-crud.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { endPlaces } from './core-repo-marks.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MAX_LINES = 2000;
const MAX_PARTS = 200;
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

function boundsOf(path) {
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

/** Cuts a line. The ids of the lines around it say where the parts can go. */
function cut(joined, ctx, line, parts, looks) {
  const [first, ...rest] = parts.map(boundsOf);
  updateInkStroke(joined.studioDb, line.stroke_id, line.rev, { ...first, ...looks }, ctx);
  const { db } = joined.studioDb;
  // Also after the parts that are gone, because Undo can bring those back.
  const after = db
    .prepare('SELECT stroke_id AS id FROM ink_strokes WHERE ink_node_id = ? AND seq = ? AND stroke_id > ?')
    .all(line.ink_node_id, line.seq, line.stroke_id)
    .filter(({ id }) => id.startsWith(`${lineOf(line.stroke_id)}~`))
    .map(({ id }) => keyOf(id))
    .sort();
  let low = keyOf(line.stroke_id);
  const { rev: _rev, created_at: _at, deleted_at: _gone, ...same } = line;
  const made = rest.map((part) => {
    low = keyBetween(low, after[0] ?? '');
    return { ...same, ...looks, ...part, stroke_id: `${lineOf(line.stroke_id)}~${low}` };
  });
  if (made.length > 0) joined.createInkStrokes(made, ctx);
}

/**
 * Changes lines of one drawing. Each of `lines` has an `id` and the `rev` that the screen has of it, and then: `path`,
 * its points in the order they were drawn; `color` and `width`; or `parts`, what is left of it after rubbing out, none
 * for all of it. Everything is saved, or nothing.
 */
export function changeDrawing(repo, body, rawCtx) {
  const { drawing, lines } = body;
  if (typeof drawing !== 'string' || !Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) {
    throw new Refusal('schema', `drawing and 1 to ${MAX_LINES} lines are required.`);
  }
  if (!lines.every((one) => isPlainObject(one) && typeof one.id === 'string' && Number.isInteger(one.rev))) {
    throw new Refusal('schema', 'Each line must have an id and a rev.');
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
    for (const { id, rev, path, parts, ...looks } of lines) {
      const line = read.get(id, drawing);
      if (!line || line.rev !== rev) throw new Refusal('conflict', 'This drawing was changed since.');
      const patch = looksOf(looks);
      if (parts !== undefined && (path !== undefined || !Array.isArray(parts) || parts.length > MAX_PARTS)) {
        throw new Refusal('schema', `parts must be a list of ${MAX_PARTS} at most, without a path.`);
      }
      if (parts?.length === 0) softDeleteInkStroke(joined.studioDb, id, ctx);
      else if (parts) cut(joined, ctx, line, parts, patch);
      else updateInkStroke(joined.studioDb, id, rev, { ...patch, ...(path ? boundsOf(path) : {}) }, ctx);
    }
    const left = db.prepare(
      'SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC',
    );
    const now = left.all(drawing);
    // Nothing is left of it, so it is on no words either.
    if (now.length === 0) endPlaces(db, ctx, drawing);
    return { drawing, lines: now };
  }).result;
}
