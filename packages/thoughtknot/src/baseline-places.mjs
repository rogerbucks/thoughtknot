// What a place shows of a note (#3457). A place follows the newest baseline, or is frozen on a dated copy until the user
// asks for a newer one. Changes that wait for the user show in the note itself, and in no other place.
import { sameNote } from './baseline-guard.mjs';
import { dataNow, keepCopy, makeCopy, sameData } from './core-data-copies.mjs';
import { createSnapshotRecord } from './core-repo-entities.mjs';
import { listFields } from './core-repo-fields.mjs';
import { answersOn, withAnswers } from './core-repo-formulas.mjs';
import { canonicalJson, nowUtcZ, sha256Canonical } from './core-repo-helpers.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { endedKeys, hideInNote } from './field-privacy.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { answerFor } from '../web/field-answers.js';
import { FORMULAS } from '../web/field-cells.js';
import { Mistake, canHaveFields, formulaOf } from '../web/field-values.js';

const MOST_PLACES = 200;
const MOST_LOOSE = 2000;
const isGroup = (node) => node?.kind === 'section' && node.role === 'container';
const parse = (text) => JSON.parse(text || '{}');

const hasFormulas = (node) => String(node.properties_json).includes(FORMULAS);

/**
 * What is kept of this note for a place, when anything is. An item is held at what it said when the user ticked the note
 * that it is in here. One that changed before that tick was seen as it is now.
 */
function keptOf(db, id, root) {
  const base = db.prepare("SELECT * FROM baselines WHERE node_id = ? AND is_current = 1 AND kind = 'user'").get(id);
  if (base || !root?.isTicked) return base ?? null;
  const held = `SELECT * FROM baselines WHERE node_id = ? AND kind = 'hold' AND waiting_since IS NOT NULL
    AND as_at_rev_id >= ? ORDER BY as_at_rev_id, rowid LIMIT 1`;
  return db.prepare(held).get(id, root.tickedRev ?? 0) ?? null;
}
/** The note as it was kept, without the values of fields that the user deleted since. */
function noteIn(db, base) {
  const ended = endedKeys(db).filter((one) => one.until > base.as_at_rev_id);
  return parse(hideInNote(base.node_json, new Set(ended.map((one) => one.key))));
}
export const rowOf = (db, id) => db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) ?? null;
export const placesIn = (db, id) =>
  db.prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx, id').all(id);
const strokesOf = (db, id) =>
  db.prepare('SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq, stroke_id').all(id);

/**
 * Whether it was an assistant that deleted this, and the user has not agreed. What the user deletes, or lets go in the
 * review, is gone from every place that follows it.
 */
function isTakenByAssistant(db, id) {
  const last = db
    .prepare(
      `SELECT actor_kind, actor_id, (SELECT json_extract(d.diff_json, '$.kind') FROM revisions d WHERE
         d.table_name = 'reviews' AND d.record_id = r.tx_id ORDER BY d.rev_id DESC LIMIT 1) AS decision
       FROM revisions r WHERE table_name = 'nodes' AND record_id = ? AND op = 'delete'
       ORDER BY rev_id DESC LIMIT 1`,
    )
    .get(id);
  return last?.actor_kind === 'ai' && !isByAppWindow(last.actor_id) && last.decision !== 'keep';
}

export const isGone = (db, row) => !row || (row.deleted_at !== null && !isTakenByAssistant(db, row.id));

/** Whether an assistant made this note and the user has not looked yet, where the workflow asks for that. */
function isUnseen(db, id) {
  const base = keptOf(db, id);
  return Boolean(base?.waiting_since && parse(base.node_json).deleted_at) && !rowOf(db, id)?.deleted_at;
}

const ITEM = [
  ...['child_id', 'x', 'y', 'w', 'h', 'col', 'order_idx', 'col_span', 'row_span', 'tab_order'],
  ...['properties_json', 'frozen_snapshot_id'],
];
const sameItems = (a, b) =>
  a.length === b.length && a.every((one, i) => ITEM.every((key) => (one[key] ?? null) === (b[i][key] ?? null)));

/**
 * The version of one note that other places may show, or null when there is none. `root` is the note that this
 * is an item of. Inside one that the user stands behind, it is held at what it said there.
 */
function versionOf(db, id, root = null) {
  const live = rowOf(db, id);
  if (!live) return null;
  const base = keptOf(db, id, root);
  const kept = base?.waiting_since ? noteIn(db, base) : null;
  // One that was not there yet when it was kept is new, by an assistant.
  if (kept?.deleted_at || (kept ? isGone(db, live) : live.deleted_at)) return null;
  if (!kept) {
    return { node: live, places: placesIn(db, id), setAt: base?.set_at ?? null, ...tickOf(live, base) };
  }
  const strokes = base.strokes_json ? JSON.parse(base.strokes_json) : null;
  const places = JSON.parse(base.items_json).map((one) => ({ ...one, parent_id: id }));
  const asAt = base.as_at_rev_id;
  return { node: kept, places, strokes, setAt: base.set_at, isWaiting: true, asAt, ...tickOf(live, base) };
}

const tickOf = (live, base) => ({
  isTicked: live.trust_status === 'official' || base?.kind === 'user',
  tickedRev: base?.ticked_rev_id ?? 0,
});

/** The note as it is open in front of the user, also with changes that wait for them. */
function openNow(db, id) {
  const node = rowOf(db, id);
  return node && !node.deleted_at ? { node, places: placesIn(db, id) } : null;
}

/**
 * The places in an open note: its own, those of notes that a topic lists without one (`loose`), and those in its groups,
 * however deep. What is in a group is a part of the note that it is in.
 */
function placesOpen(db, root, loose) {
  const places = [...root.places];
  const has = new Set(places.map((place) => place.child_id));
  const last = Math.max(-1, ...places.map((place) => place.order_idx ?? 0));
  const row = { parent_id: root.node.id, col_span: 1, row_span: 1, rev: 0 };
  for (const [i, id] of [...new Set(loose)].filter((one) => !has.has(one)).entries()) {
    places.push({ ...row, id: `loose-${id}`, child_id: id, order_idx: last + 1 + i });
  }
  const seen = new Set([root.node.id]);
  for (const { child_id: id } of places) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (isGroup(rowOf(db, id))) places.push(...placesIn(db, id));
  }
  return places;
}

const itemsOf = (db, root, read = versionOf) =>
  root.places.flatMap((place) => {
    const item = read(db, place.child_id, root);
    const { node, strokes = null, isWaiting = false, asAt = null } = item ?? {};
    return item ? [{ place, node, strokes, isWaiting, asAt }] : [];
  });

/**
 * Works out the formulas from what places may show, so a sum never holds a change that waits for the user. `answers` has
 * those of the fields that are worked out on every note, which no note holds, by the id of the note and of the field.
 */
function withFreshAnswers(db, shown, read) {
  const fields = listFields(db);
  const everywhere = fields.filter(formulaOf);
  const all = [shown, ...shown.items].map((one) => one.node).filter(canHaveFields);
  const nodes = everywhere.length > 0 ? all : all.filter(hasFormulas);
  if (nodes.length === 0) return { ...shown, answers: {} };
  const insideOf = (node) => {
    const root = read(db, node.id);
    return root ? itemsOf(db, root, read).flatMap((one) => (canHaveFields(one.node) ? [one.node] : [])) : null;
  };
  const book = { fields, readProps: (node) => parse(node.properties_json), insideOf };
  const notes = new Map(nodes.map((node) => [node.id, { node, props: book.readProps(node) }]));
  const answers = answersOn(db, fields, notes, () => false, book);
  const fresh = (one) => {
    if (!answers.has(one.node.id)) return one;
    const change = (props) => withAnswers(props, answers.get(one.node.id));
    const content = parse(one.node.content_json);
    // Some notes hold their fields twice.
    const copy = isPlainObject(content.properties) ? { ...content, properties: change(content.properties) } : content;
    const texts = {
      content_json: canonicalJson(copy),
      properties_json: canonicalJson(change(parse(one.node.properties_json))),
    };
    return { ...one, node: { ...one.node, ...texts } };
  };
  const say = (node, field) => {
    const answer = answerFor(node, field, notes.get(node.id).props);
    return answer instanceof Mistake ? null : answer;
  };
  const own = (node) => Object.fromEntries(everywhere.map((field) => [field.id, say(node, field)]));
  const list = everywhere.length > 0 ? nodes.map((node) => [node.id, own(node)]) : [];
  return { ...fresh(shown), items: shown.items.map(fresh), answers: Object.fromEntries(list) };
}

/** A note as a place draws it: its words and fields, and what is inside it, in order. `loose` is for one as it is open. */
export function drawn(db, id, loose = null) {
  const read = loose ? openNow : versionOf;
  const root = read(db, id);
  if (!root) return null;
  const items = itemsOf(db, loose ? { ...root, places: placesOpen(db, root, loose) } : root, read);
  const isRootWaiting = Boolean(root.isWaiting);
  const isWaiting = isRootWaiting || items.some((one) => one.isWaiting);
  const data = root.node.kind === 'dataset' ? { data: dataNow(db, id) } : {};
  return withFreshAnswers(db, { ...root, ...data, items, isWaiting, isRootWaiting }, read);
}

export function frozen(db, noteId, copyId) {
  const copy = db.prepare('SELECT * FROM snapshots WHERE id = ? AND root_node_id = ?').get(copyId, noteId);
  if (!copy) return null;
  const { nodes = [], placements = [], strokes = {}, answers = {}, data = null } = JSON.parse(copy.payload_json);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const node = byId.get(noteId);
  if (!node || (node.kind === 'dataset' && !data)) return null;
  const itemsIn = (id) =>
    placements
      .filter((place) => place.parent_id === id && byId.has(place.child_id))
      .map((place) => ({ place, node: byId.get(place.child_id), strokes: strokes[place.child_id] ?? null }));
  const items = itemsIn(noteId);
  return {
    node,
    items,
    inside: inGroups(items, itemsIn),
    strokes: strokes[noteId] ?? null,
    answers,
    data,
    frozenAt: copy.recorded_at,
  };
}

/** The items with those of each group after it, as one list, or null where no group holds any. */
function inGroups(items, itemsIn) {
  const all = [];
  const seen = new Set();
  const add = (one) => {
    all.push(one);
    if (!isGroup(one.node) || seen.has(one.node.id)) return;
    seen.add(one.node.id);
    itemsIn(one.node.id).forEach(add);
  };
  items.forEach(add);
  if (all.length === items.length) return null;
  return all.map((one, i) => ({ ...one, place: { ...one.place, order_idx: i } }));
}

const look = ({ stroke_id: id, path_json: path, color, width }) => [id, path, color ?? null, width ?? null];
const linesOf = (one) => canonicalJson((one.strokes ?? []).map(look));
/** Whether two versions of an item stand in the same place, with the same drawing on them. */
export const looksTheSame = (a, b) =>
  linesOf(a) === linesOf(b) && (!a.place || !b.place || sameItems([a.place], [b.place]));

export function saysTheSame(a, b) {
  const placesOf = (one) => one.items.map((item) => item.place);
  if (!sameData(a.data, b.data) || !sameNote(a.node, b.node, true) || !sameItems(placesOf(a), placesOf(b)))
    return false;
  if (!a.items.every((one, i) => sameNote(one.node, b.items[i].node, true))) return false;
  if (canonicalJson(a.answers) !== canonicalJson(b.answers)) return false;
  return linesOf(a) === linesOf(b) && a.items.every((one, i) => linesOf(one) === linesOf(b.items[i]));
}

/** The strokes of a drawing are read apart from it, so they are only here when they differ from the ones that are. */
export const withStrokes = (db, shown) => ({
  ...shown,
  strokes: shown.strokes ?? strokesOf(db, shown.node.id),
  items: shown.items.map((one) => ({ ...one, strokes: one.strokes ?? strokesOf(db, one.node.id) })),
});

const markOf = (data) => ({ as_at: data.as_at, hash: data.isLong ? null : data.hash });

/** Changes with anything that a place could show, so that a choice covers only what was on the screen. */
export function seenOf(db, shown) {
  const all = withStrokes(db, shown);
  const one = (it) => [it.node.id, it.node.rev, it.node.properties_json, it.place?.rev ?? null, linesOf(it)];
  return sha256Canonical([[all, ...all.items].map(one), all.answers, all.data ? markOf(all.data) : null]);
}

/** Whether the user chose to stay on this copy, and nothing in the note changed since then. */
function isStaying(db, { note, kept, newest }) {
  const last = db.prepare(
    `SELECT json_extract(diff_json, '$.seen_copy') FROM revisions WHERE table_name = 'reviews' AND record_id = ?
     ORDER BY rev_id DESC LIMIT 1`,
  );
  const id = last.pluck().get(`${STAY}${kept}`);
  const seen = id ? frozen(db, note, id) : null;
  return Boolean(seen) && saysTheSame(seen, newest);
}
export const STAY = 'stay/';

const itemsOut = (items) => items.map(({ place, node, strokes }) => ({ place, node, strokes: strokes ?? null }));

function show(db, { note, kept = null }) {
  if (!isSafeId(note) || (kept !== null && !isSafeId(kept))) throw new Refusal('schema', 'Each place needs a note.');
  const newest = drawn(db, note);
  if (kept) {
    const copy = frozen(db, note, kept);
    // A note that the user deleted takes its frozen copies with it, for as long as it is in the bin.
    if (!copy || isGone(db, rowOf(db, note))) return { note, kept, state: 'gone' };
    const now = newest && withStrokes(db, newest);
    const isNewer = Boolean(now) && !saysTheSame(copy, now);
    return {
      note,
      kept,
      state: 'frozen',
      frozen_at: copy.frozenAt,
      is_newer: isNewer,
      stays: isNewer && isStaying(db, { note, kept, newest: now }),
      node: copy.node,
      strokes: copy.strokes,
      items: itemsOut(copy.inside ?? copy.items),
      answers: copy.answers,
    };
  }
  if (!newest) return { note, kept, state: isUnseen(db, note) ? 'new' : 'gone' };
  return {
    note,
    kept,
    state: 'follows',
    baseline_at: newest.setAt,
    is_waiting: newest.isWaiting,
    node: newest.node,
    strokes: newest.strokes ?? null,
    items: itemsOut(newest.items),
    answers: newest.answers,
  };
}

const DECISION = new Set(['decision', 'decisions']);
/** How a new place starts. What a decision rests on stays as it was when it was decided. Anything else follows. */
export function startsAs(node) {
  const { _legacy_collection: collection } = parse(node?.properties_json);
  return DECISION.has(collection) || DECISION.has(node?.kind) ? 'frozen' : 'follows';
}

/** What each of these places shows. One request covers a whole screen. `inside` is the note that the places are in. */
export function showPlaces(studioDb, { places, inside = null }) {
  if (!Array.isArray(places) || !places.every(isPlainObject)) throw new Refusal('schema', 'places must be a list.');
  if (places.length > MOST_PLACES) throw new Refusal('oversized', `At most ${MOST_PLACES} places at once.`);
  const { db } = studioDb;
  // Read together, so a change in between can't mix two versions.
  const read = db.transaction(() => ({
    starts: startsAs(inside ? rowOf(db, String(inside)) : null),
    places: places.map((one) => show(db, one)),
  }));
  return read.deferred();
}

/**
 * Makes a dated copy of what a place would show now. It is what a frozen place names, also after an update. With `open` it is
 * of the note as the user has it open, with the notes in `open` that a topic lists without a place.
 */
export function freezePlace(studioDb, { note, seen = null, open = null }, ctx) {
  if (open !== null && !(Array.isArray(open) && open.length <= MOST_LOOSE && open.every(isSafeId))) {
    throw new Refusal('schema', `open must be a list of at most ${MOST_LOOSE} notes.`);
  }
  // The rows of a long table are read and packed before, so that nothing waits for it to be saved.
  const ready = isSafeId(note) ? makeCopy(studioDb.db, note) : null;
  return studioDb.writeImmediate((db) => copyOf(db, { note, seen, open }, ctx, { ready })).result;
}

/** How the user had a table sorted, filtered, grouped and added up, and as a board or a chart, which a frozen place keeps too. */
function optionsOf(db, id) {
  const row = db
    .prepare(
      `SELECT deltas_json FROM view_overrides
       WHERE target_container_id = ? AND owner_id = 'app:options' AND deleted_at IS NULL LIMIT 1`,
    )
    .pluck()
    .get(id);
  const { sort, filter, group, totals, widths, lanes, dates, pivot, measures } = parse(row);
  return { sort, filter, group, totals, widths, lanes, dates, pivot, measures };
}

/** `isMark` is for remembering what the user saw, which needs no rows of a data table. */
export function copyOf(db, { note: noteId, seen, open = null }, ctx, { ready = null, isMark = false } = {}) {
  if (!isSafeId(noteId)) throw new Refusal('schema', 'A note is required.');
  const newest = drawn(db, noteId, open);
  if (!newest) throw new Refusal('not_found', `Note not found: ${noteId}`);
  if (seen && seen !== seenOf(db, newest)) throw new Refusal('precondition', 'It changed again. Look at it once more.');
  const all = withStrokes(db, newest);
  const lines = [all, ...all.items].filter((one) => one.strokes.length > 0);
  const payload = {
    root_node_id: noteId,
    // Whether and when the user checked something is not for the assistants, which can read a copy.
    nodes: [...new Map([all, ...all.items].map(({ node }) => [node.id, { ...node, verified_at: null }])).values()],
    placements: all.items.map(({ place }) => place),
    edges: [],
    ...(newest.data
      ? { data: isMark ? markOf(newest.data) : { ...keepCopy(db, noteId, ready), options: optionsOf(db, noteId) } }
      : {}),
    ...(Object.keys(all.answers).length > 0 ? { answers: all.answers } : {}),
    ...(lines.length > 0 ? { strokes: Object.fromEntries(lines.map((one) => [one.node.id, one.strokes])) } : {}),
  };
  const media = db.prepare('SELECT DISTINCT blob_id FROM node_blobs WHERE node_id = ?').pluck();
  const blobIds = payload.nodes.flatMap((node) => media.all(node.id));
  const who = { ...ctx, actorKind: 'human', now: ctx.now ?? nowUtcZ() };
  const copy = createSnapshotRecord(
    { writeImmediate: (fn) => ({ result: fn(db) }) },
    { rootNodeId: noteId, payload, blobIds },
    who,
  );
  return { kept: copy.id, frozen_at: copy.recorded_at };
}
