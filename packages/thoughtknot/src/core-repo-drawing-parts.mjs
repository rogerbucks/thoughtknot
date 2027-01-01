// Splitting a drawing and joining several (#3337, section 7). A line goes from one drawing to another as it is: it keeps
// its id, its points, its direction, its pen, its first version and its effects. No line is ever merged with another.
import crypto from 'node:crypto';
import { logChange } from './core-repo-crud.mjs';
import { frontsOf, keepFronts, keepStack, placeNow, stackOf } from './core-repo-ink-fronts.mjs';
import { assertNotApart, moveFrames } from './core-repo-ink-frames.mjs';
import { mergedIn } from './core-repo-ink-merge.mjs';
import { moveFirsts } from './core-repo-ink-first.mjs';
import { endPlaces } from './core-repo-marks.mjs';
import { moveInGroups, partOfCue, sortEffects } from './core-repo-ink-parts.mjs';
import { keepPens } from './core-repo-multimedia-ink.mjs';
import { createTimelineCue, deleteTimelineCue, updateTimelineCue } from './core-repo-timeline-cues.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { diffOf } from './core-repo-undo-rows.mjs';
import { penOf } from '../web/ink-pens.js';
import { Refusal } from './schema.mjs';

/** How many drawings can be joined at once. */
const MOST = 200;

const LIVE = 'SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC';
const LINKS = "SELECT * FROM edges WHERE from_id = ? AND kind = 'annotates' AND deleted_at IS NULL";

/** Gives lines of one drawing to another. `seqOf` says where each one comes in the order there. */
function give(db, joined, ctx, { from, to, lines, seqOf = (line) => line.seq }) {
  const write = db.prepare('UPDATE ink_strokes SET ink_node_id = ?, seq = ?, rev = rev + 1 WHERE stroke_id = ?');
  const effects = db.prepare('SELECT * FROM timeline_cues WHERE target_stroke_id = ?');
  const node = joined.getNode(from);
  const { properties_json: was } = node;
  for (const line of lines) {
    const next = { ...line, ink_node_id: to, seq: seqOf(line), rev: line.rev + 1 };
    write.run(next.ink_node_id, next.seq, line.stroke_id);
    const more = { op: 'update', before: line, after: next, fields: ['ink_node_id', 'seq'] };
    logChange(db, ctx, 'ink_strokes', line.stroke_id, more);
    for (const { id, rev } of effects.all(line.stroke_id)) {
      updateTimelineCue(joined.studioDb, id, rev, { target_node_id: to }, ctx);
    }
  }
  const ids = lines.map((line) => line.stroke_id);
  keepPens(joined, db, to, Object.fromEntries(ids.map((id) => [id, penOf(was, id)])), ctx);
  keepFronts(joined, db, to, { fronts: frontsOf(node, ids) }, ctx);
  moveFirsts(joined, db, { from, to, ids }, ctx);
}

/** The effects on a drawing that are not on one of its lines: those on `whole`, and those on `parts` of it. */
function effectsOf(db, drawing) {
  const all = db.prepare('SELECT * FROM timeline_cues WHERE target_node_id = ? AND target_stroke_id IS NULL');
  const { parts = [], whole = [] } = Object.groupBy(all.all(drawing), (cue) => (partOfCue(cue) ? 'parts' : 'whole'));
  return { parts, whole };
}

/** What an effect does and when. The name of it is not in here, because a copy has another one. */
function sayingOf({ id: _id, rev: _rev, target_node_id: _target, props_json: raw, ...cue }) {
  const { fx, ...props } = JSON.parse(raw || '{}');
  return canonicalJson({ ...cue, props, fx: fx ? { ...fx, id: null } : null });
}

/** A part that was split and is whole again has each of its effects twice. One of them stays. */
function endDoubles(db, joined, ctx, drawing) {
  const seen = new Set();
  for (const cue of effectsOf(db, drawing).parts) {
    const saying = sayingOf(cue);
    if (seen.has(saying)) deleteTimelineCue(joined.studioDb, cue.id, ctx);
    seen.add(saying);
  }
}

/** The effects on a part go where its lines went. Gives those that are about lines in both drawings now. */
function moveEffects(db, joined, ctx, { from, to }) {
  const { go, both } = sortEffects(db, effectsOf(db, from).parts, { from, to });
  for (const { id, rev } of go) updateTimelineCue(joined.studioDb, id, rev, { target_node_id: to }, ctx);
  return both;
}

/** These effects go on in the part that is split off, as effects of their own. */
function copyEffects(joined, ctx, all, to) {
  const names = new Map();
  for (const { id: _id, rev: _rev, target_span_id: span, ...cue } of all) {
    if (span) continue;
    const props = JSON.parse(cue.props_json || '{}');
    if (props.fx) {
      if (!names.has(props.fx.id)) names.set(props.fx.id, `fx-${crypto.randomUUID()}`);
      props.fx = { ...props.fx, id: names.get(props.fx.id) };
    }
    // Its time stays, but a copy follows nothing.
    if (props.ink) delete props.ink.follows;
    createTimelineCue(joined.studioDb, { ...cue, target_node_id: to, props_json: props }, ctx);
  }
}

/** Makes these lines a drawing of their own, on what the first one is on. Gives its id. */
export function splitOff(db, joined, ctx, drawing, ids) {
  const node = joined.getNode(drawing);
  const all = db.prepare(LIVE).all(drawing);
  const lines = all.filter((line) => ids.has(line.stroke_id));
  if (!node || lines.length !== ids.size) throw new Refusal('conflict', 'This drawing was changed since.');
  assertNotApart(db, drawing, ids);
  if (lines.length === all.length) throw new Refusal('schema', 'Some of the drawing has to stay.');
  const { pen: _pen, pens: _pens, fronts: _fronts, ...properties } = JSON.parse(node.properties_json || '{}');
  const { role, kind, title, topic, context_id, content_json } = node;
  const part = joined.createNode(
    {
      role,
      kind,
      title,
      topic,
      context_id,
      content_json: JSON.parse(content_json || '{}'),
      // It stays where it was between the other drawings, right on top of the rest.
      properties_json: { ...properties, front: placeNow(db, node) },
    },
    ctx,
  );
  for (const { to_id, kind: link, anchor_space, anchor_json } of db.prepare(LINKS).all(drawing)) {
    joined.createEdge({ from_id: part.id, to_id, kind: link, anchor_space, anchor_json }, ctx);
  }
  give(db, joined, ctx, { from: drawing, to: part.id, lines });
  const both = moveEffects(db, joined, ctx, { from: drawing, to: part.id });
  copyEffects(joined, ctx, [...effectsOf(db, drawing).whole, ...both], part.id);
  moveFrames(db, joined, { from: drawing, to: part.id }, ctx);
  moveInGroups(joined, db, { from: drawing, to: part.id }, ctx);
  return part.id;
}

/** Puts the lines of other drawings in this one, after its own. Those drawings are empty then, as after rubbing out. */
export function takeIn(db, joined, ctx, drawing, others) {
  const isList = Array.isArray(others) && others.length > 0 && others.length <= MOST;
  if (!isList || new Set([drawing, ...others]).size !== others.length + 1) {
    throw new Refusal('schema', `take must be a list of 1 to ${MOST} other drawings.`);
  }
  const last = db.prepare('SELECT MAX(seq) AS last FROM ink_strokes WHERE ink_node_id = ?');
  // What the one that takes them in is on, or does as a whole, would go for their lines too.
  for (const one of [drawing, ...others]) {
    if (db.prepare(LINKS).all(one).length > 1) {
      throw new Refusal('conflict', 'One of these drawings is on another note too, so it can’t be joined.');
    }
    if (effectsOf(db, one).whole.length > 0) {
      throw new Refusal('conflict', 'One of these drawings has effects on the timeline. Take those off first.');
    }
  }
  const stack = stackOf(db, joined, [drawing, ...others]);
  for (const other of others) {
    const lines = db.prepare(LIVE).all(other);
    if (lines.length === 0) throw new Refusal('conflict', 'One of these drawings is not there any more.');
    // The parts of a line that was cut have one number together.
    const order = [...new Set(lines.map((line) => line.seq))];
    const from = (last.get(drawing).last ?? 0) + 1;
    give(db, joined, ctx, { from: other, to: drawing, lines, seqOf: (line) => from + order.indexOf(line.seq) });
    moveEffects(db, joined, ctx, { from: other, to: drawing });
    moveFrames(db, joined, { from: other, to: drawing }, ctx);
    moveInGroups(joined, db, { from: other, to: drawing, isGone: true }, ctx);
    endPlaces(db, ctx, other);
  }
  endDoubles(db, joined, ctx, drawing);
  keepStack(joined, db, drawing, stack, ctx);
}

/** What Undo calls it when lines went to another drawing, or became another shape, with the row that says it. */
export function regrouped(rows) {
  const merged = mergedIn(rows);
  if (merged) return [merged, 'Merged shapes on'];
  const line = rows.find(
    (row) => row.table_name === 'ink_strokes' && row.op === 'update' && row.diff_json.includes('"/ink_node_id"'),
  );
  const isNew = rows.some((row) => row.table_name === 'nodes' && row.op === 'insert');
  return [line, isNew ? 'Split a drawing on' : 'Joined drawings on'];
}

/** Whether a drawing got another pen, and nothing about where it is changed. */
export const isPenChange = (rows) =>
  rows.some(
    (r) =>
      r.table_name === 'nodes' &&
      r.op === 'update' &&
      diffOf(r).some((d) => d.path === '/properties_json' && penIn(d.before) !== penIn(d.after)),
  ) && !rows.some((r) => r.table_name === 'ink_strokes' && diffOf(r)?.some((d) => d.path === '/path_json'));
const penIn = (raw) => {
  const { pen, pens } = JSON.parse(raw || '{}');
  return JSON.stringify([pen, pens]);
};
