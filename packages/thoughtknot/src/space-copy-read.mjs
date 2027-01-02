// What goes along when notes are copied to another workspace (#3553, step 8), and what stays. This only reads.
import { sha256Canonical } from './core-repo-helpers.mjs';
import { withoutTheirs } from './research-mine.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { isStoredFileRel } from './stored-files.mjs';
import { NO_CHANGE_SQL, VIEW_OWNER } from './user-views.mjs';

const MOST_NOTES = 5000;
export const GENERAL = 'workspace-main';
/** The app's own notes about others, what waits for the user, and jobs with an address of their own. */
const STAYS = ['comments', 'journal', 'proposals', 'watchers'];
const KINDS_THAT_STAY = STAYS.map((kind) => `'${kind}'`).join(', ');

/** `ids` as one value, so that a selection can be as long as it likes. */
const LIST = 'IN (SELECT value FROM json_each(@ids))';
const all = (db, sql, ids, more = {}) => db.prepare(sql).all({ ids: JSON.stringify([...ids]), ...more });

export const legacyIdOf = (node) => String(JSON.parse(node.properties_json || '{}')._legacy_id ?? node.id);

/** The record of a topic. The first one, General, has none until it is changed. */
export const topicNode = (db, topic) =>
  db
    .prepare(
      `SELECT * FROM nodes WHERE kind = 'topics' AND deleted_at IS NULL
         AND (id = @topic OR json_extract(properties_json, '$._legacy_id') = @topic) LIMIT 1`,
    )
    .get({ topic }) ?? null;

export const topicsIn = (db) => {
  const rows = db.prepare("SELECT * FROM nodes WHERE kind = 'topics' AND deleted_at IS NULL ORDER BY title, id").all();
  const topics = rows.map((node) => ({ id: legacyIdOf(node), title: node.title || 'Untitled' }));
  return topics.some(({ id }) => id === GENERAL) ? topics : [{ id: GENERAL, title: 'General' }, ...topics];
};

/** What the user picked, as ids of notes. A topic is its record and every note in it. */
function startOf(db, { ids, topic }) {
  if (topic === undefined) {
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MOST_NOTES ||
      !ids.every((id) => typeof id === 'string')
    )
      throw new Refusal('schema', 'Pick the notes to copy.');
    const found = all(db, `SELECT id, kind FROM nodes WHERE id ${LIST} AND deleted_at IS NULL`, new Set(ids));
    if (found.length !== new Set(ids).size) throw new Refusal('not_found', 'One of these notes is no longer there.');
    if (found.some(({ kind }) => STAYS.includes(kind) || kind === 'topics'))
      throw new Refusal('schema', 'One of these is not a note. Pick a whole topic by itself.');
    return new Set(ids);
  }
  // General is there in every workspace, so only what is in it goes. The record of a topic is in that topic itself.
  const own = topic === GENERAL ? null : topicNode(db, String(topic));
  const inTopic = db
    .prepare(
      `SELECT id FROM nodes WHERE topic = ? AND deleted_at IS NULL AND kind NOT IN (${KINDS_THAT_STAY}, 'topics')`,
    )
    .pluck()
    .all(String(topic));
  if (!own && inTopic.length === 0) throw new Refusal('not_found', 'There is nothing in this topic.');
  return new Set([...(own ? [own.id] : []), ...inTopic]);
}

const tooMany = () =>
  new Refusal('too_big', `This is more than ${MOST_NOTES} notes and items. Copy it in parts, or a note at a time.`);

/** Adds what is inside the picked notes, all the way down, and the drawings that are on nothing else. */
function withInside(db, start) {
  const ids = new Set(start);
  let next = [...ids];
  while (next.length > 0) {
    if (ids.size > MOST_NOTES) throw tooMany();
    const inside = all(
      db,
      `SELECT DISTINCT p.child_id AS id FROM placements p JOIN nodes n ON n.id = p.child_id
       WHERE p.parent_id ${LIST} AND p.deleted_at IS NULL AND n.deleted_at IS NULL
         AND n.kind NOT IN (${KINDS_THAT_STAY}, 'topics')`,
      next,
    );
    next = inside.map(({ id }) => id).filter((id) => !ids.has(id));
    for (const id of next) ids.add(id);
  }
  const drawings = all(
    db,
    `SELECT DISTINCT n.id FROM edges e JOIN nodes n ON n.id = e.from_id
     WHERE e.to_id ${LIST} AND e.kind = 'annotates' AND e.deleted_at IS NULL AND n.kind = 'ink' AND n.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM edges o WHERE o.from_id = n.id AND o.kind = 'annotates' AND o.deleted_at IS NULL
                       AND o.to_id NOT ${LIST})`,
    ids,
  );
  for (const { id } of drawings) ids.add(id);
  if (ids.size > MOST_NOTES) throw tooMany();
  return ids;
}

/** The rows that belong to these notes, by table. A row between two notes goes only when both do. */
const ROWS = Object.freeze({
  nodes: `SELECT * FROM nodes WHERE id ${LIST} AND deleted_at IS NULL ORDER BY id`,
  placements: `SELECT * FROM placements WHERE parent_id ${LIST} AND child_id ${LIST} AND deleted_at IS NULL ORDER BY id`,
  edges: `SELECT * FROM edges WHERE from_id ${LIST} AND to_id ${LIST} AND deleted_at IS NULL ORDER BY id`,
  node_tags: `SELECT * FROM node_tags WHERE node_id ${LIST} ORDER BY node_id, tag`,
  node_goals: `SELECT * FROM node_goals WHERE node_id ${LIST} ORDER BY node_id, goal_id`,
  spans: `SELECT * FROM spans WHERE node_id ${LIST} AND deleted_at IS NULL ORDER BY span_id`,
  ink_strokes: `SELECT * FROM ink_strokes WHERE ink_node_id ${LIST} AND deleted_at IS NULL ORDER BY stroke_id`,
  timeline_tracks: `SELECT * FROM timeline_tracks WHERE container_id ${LIST} AND deleted_at IS NULL ORDER BY id`,
  timeline_cues: `SELECT c.* FROM timeline_cues c JOIN timeline_tracks t ON t.id = c.track_id
    WHERE t.container_id ${LIST} AND t.deleted_at IS NULL AND c.target_node_id ${LIST} ORDER BY c.id`,
  view_overrides: `SELECT * FROM view_overrides WHERE target_container_id ${LIST} AND deleted_at IS NULL
    AND persistence = 'saved' AND owner_id NOT IN (${NO_CHANGE_SQL})
    AND (owner_id <> '${VIEW_OWNER}' OR json_extract(deltas_json, '$.from') IS NULL OR json_extract(deltas_json, '$.from') ${LIST}
      OR json_extract(deltas_json, '$.from') GLOB '[*]live:*' AND instr(json_extract(deltas_json, '$.from'), '@') = 0)
    ORDER BY id`,
});

/**
 * What these notes say, as one number. It is another one after any change to them, also a new comment or a link. How far the
 * user zoomed, and how often a row was saved, are no change.
 */
export function printOf(db, ids) {
  const said = Object.entries(ROWS)
    .filter(([table]) => table !== 'view_overrides')
    .map(([table, sql]) => [table, all(db, sql, ids).map(({ rev: _rev, updated_by_kind: _by, ...row }) => row)]);
  const beside = all(
    db,
    `SELECT id, content_json FROM nodes WHERE kind = 'comments' AND deleted_at IS NULL
       AND json_extract(content_json, '$.itemId') ${LIST} ORDER BY id`,
    ids,
  );
  // One more item inside, or a link to a note that is not one of these.
  const others = all(
    db,
    `SELECT id FROM placements WHERE parent_id ${LIST} AND child_id NOT ${LIST} AND deleted_at IS NULL
     UNION SELECT id FROM edges WHERE deleted_at IS NULL AND (from_id ${LIST}) <> (to_id ${LIST}) ORDER BY id`,
    ids,
  );
  return sha256Canonical([said, beside, others]);
}

const KEPT = /\(tk:note\/([A-Za-z0-9_.:-]+)\?[^)\s]*?kept=([A-Za-z0-9_.:-]+)\)/g;

/** An old copy can have what was in the note then and was taken out since, such as an item of another client. */
function onlyOurs(text, ids) {
  const was = JSON.parse(text);
  if (!Array.isArray(was?.nodes)) return text;
  const isOurs = (...some) => some.every((id) => ids.has(id));
  return JSON.stringify({
    ...was,
    nodes: was.nodes.filter(({ id }) => isOurs(id)),
    placements: (was.placements ?? []).filter((place) => isOurs(place.parent_id, place.child_id)),
    edges: (was.edges ?? []).filter((edge) => isOurs(edge.from_id, edge.to_id)),
  });
}

/** With the notes that something in there waits in, all the way up: a tick is also of what is inside. */
function withNotesAround(waiting, placements) {
  const found = new Set(waiting);
  for (const id of found) for (const place of placements) if (place.child_id === id) found.add(place.parent_id);
  return found;
}

/** The dated copies that these notes show, by a place that is frozen or by a line in their words. */
function copiesShown(db, ids, { nodes, placements }) {
  const wanted = new Set(placements.map((place) => place.frozen_snapshot_id).filter(Boolean));
  const placed = new Set(wanted);
  for (const node of nodes) {
    for (const [, id, kept] of node.content_json.matchAll(KEPT)) if (ids.has(id)) wanted.add(kept);
  }
  // A line can name a copy of a note that stays. That one has files and words that nobody picked.
  return all(db, `SELECT * FROM snapshots WHERE id ${LIST} ORDER BY id`, wanted)
    .filter((copy) => placed.has(copy.id) || ids.has(copy.root_node_id))
    .map((copy) => ({ ...copy, payload_json: onlyOurs(copy.payload_json, ids) }));
}

/** Calls `see` with each text in a value, also inside JSON that is kept as text. */
export function eachText(value, see) {
  if (typeof value === 'string') {
    const inner = readInner(value);
    if (inner === undefined) see(value);
    else eachText(inner, see);
  } else if (Array.isArray(value)) for (const one of value) eachText(one, see);
  else if (isPlainObject(value)) for (const one of Object.values(value)) eachText(one, see);
}

/** What a text holds when it is JSON itself, or undefined. */
export function readInner(text) {
  if (!/^\s*[[{]/.test(text)) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function filesNamed({ nodes, spans, snapshots }) {
  const names = new Set(spans.map((span) => span.source_file).filter((name) => name && isStoredFileRel(name)));
  const see = (text) => void (text.length < 400 && isStoredFileRel(text) && names.add(text));
  for (const node of nodes) eachText([node.representations, node.content_json, node.properties_json], see);
  for (const { payload_json: text } of snapshots) eachText(text, see);
  return [...names].sort();
}

const count = (db, sql, ids) => all(db, sql, ids)[0].n;

/** What stays behind, in numbers for the screen. */
function whatStays(db, ids) {
  return {
    // What the user judged in research starts again in the copy, so its result, likelihood and reasons stay.
    judged: count(
      db,
      `SELECT COUNT(*) AS n FROM nodes WHERE id ${LIST} AND json_valid(content_json)
         AND (json_extract(content_json, '$.research.result') IS NOT NULL
              OR json_extract(content_json, '$.research.likelihood') IS NOT NULL)`,
      ids,
    ),
    links: count(
      db,
      `SELECT COUNT(*) AS n FROM edges WHERE deleted_at IS NULL AND (from_id ${LIST}) <> (to_id ${LIST})`,
      ids,
    ),
    comments: count(
      db,
      `SELECT COUNT(*) AS n FROM nodes WHERE kind = 'comments' AND deleted_at IS NULL
         AND json_extract(content_json, '$.itemId') ${LIST}`,
      ids,
    ),
    /** Evidence against what goes, in notes that stay. */
    against: count(
      db,
      `SELECT COUNT(DISTINCT e.from_id) AS n FROM edges e JOIN nodes t ON t.id = e.to_id WHERE e.deleted_at IS NULL
         AND (e.kind = 'contradicts' OR (e.kind = 'supports'
           AND json_extract(t.content_json, '$.research.result[0].is') = 'refuted'))
         AND e.to_id ${LIST} AND NOT (e.from_id ${LIST})`,
      ids,
    ),
  };
}

/** Everything that goes. Refuses what can't be copied yet, before anything is written. */
export function collect(db, what) {
  const start = startOf(db, what);
  const ids = withInside(db, start);
  const [table] = all(
    db,
    `SELECT n.title FROM datasets d JOIN nodes n ON n.id = d.dataset_id WHERE d.dataset_id ${LIST}`,
    ids,
  );
  if (table) {
    const name = table.title || 'Untitled';
    throw new Refusal('unavailable', `"${name}" is a data table, and those can't go to another workspace yet.`);
  }
  const rows = Object.fromEntries(Object.entries(ROWS).map(([name, sql]) => [name, all(db, sql, ids)]));
  const names = new Set(rows.nodes.flatMap((node) => [node.id, legacyIdOf(node)]));
  rows.node_goals = rows.node_goals.filter(({ goal_id: goal }) => names.has(goal));
  rows.snapshots = copiesShown(db, ids, rows);
  // A change by an assistant that the user has not looked at yet. The tick is of the words before it.
  const waiting = all(
    db,
    `SELECT node_id FROM baselines WHERE node_id ${LIST} AND is_current = 1 AND waiting_since IS NOT NULL`,
    ids,
  );
  return {
    ids: [...ids],
    start: [...start],
    topic: what.topic ?? null,
    rows: withoutTheirs(db, rows),
    files: filesNamed(rows),
    /** How many have such a change themselves. */
    unchecked: waiting.length,
    waiting: withNotesAround(
      waiting.map(({ node_id: id }) => id),
      rows.placements,
    ),
    stays: whatStays(db, ids),
  };
}

/**
 * Those of the copied notes that can go in the Bin, with what is inside a note before the note. One that is also used in a
 * note that stays is needed there, and so is what is inside it.
 */
export function whatCanGo(db, { ids, start, topic }) {
  const mine = new Set(ids);
  // A note that was picked by itself goes, also when another one shows it. In a whole topic nobody picked that one.
  const picked = new Set(topic === null ? start : []);
  const places = all(
    db,
    `SELECT parent_id, child_id FROM placements WHERE child_id ${LIST} AND deleted_at IS NULL`,
    ids,
  );
  const stay = new Set();
  const keep = (id) => {
    if (stay.has(id)) return;
    stay.add(id);
    for (const place of places) if (place.parent_id === id) keep(place.child_id);
  };
  for (const { parent_id: parent, child_id: child } of places) if (!mine.has(parent) && !picked.has(child)) keep(child);
  // A drawing is on its note, not in it.
  const drawn = all(
    db,
    `SELECT from_id, to_id FROM edges WHERE from_id ${LIST} AND kind = 'annotates' AND deleted_at IS NULL`,
    ids,
  );
  for (const { from_id: drawing, to_id: on } of drawn) if (stay.has(on)) stay.add(drawing);
  if (topic !== null) {
    // Without its record, what is left in a topic would be in none.
    const own = topicNode(db, topic);
    // Comments and old versions belong to their note, and show with it. They need no topic of their own.
    const left = db
      .prepare("SELECT id FROM nodes WHERE topic = ? AND deleted_at IS NULL AND kind NOT IN ('comments', 'journal')")
      .pluck()
      .all(topic);
    if (own && mine.has(own.id) && left.some((id) => id !== own.id && (!mine.has(id) || stay.has(id))))
      stay.add(own.id);
  }
  const inside = new Map();
  for (const { parent_id: parent, child_id: child } of places)
    inside.set(parent, [...(inside.get(parent) ?? []), child]);
  const order = [];
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || !mine.has(id)) return;
    seen.add(id);
    for (const child of inside.get(id) ?? []) visit(child);
    if (!stay.has(id)) order.push(id);
  };
  for (const id of ids) visit(id);
  return { order, stay: [...stay] };
}
