// Keeps the version that the user stands behind when anyone else changes a note (#3457). Many routes write to a note, so
// this watches the tables themselves: a route can't forget it. The triggers belong to the open connection and are not
// stored, so an older app that opens the vault never meets them.
import crypto from 'node:crypto';
import { sameColumn } from './checked-records.mjs';
import { canonicalJson, nowUtcZ } from './core-repo-helpers.mjs';
import { forgetChallenges, guardChallenges, openMissing, settleChallenges } from './research-challenge-guard.mjs';
import { guardResearch } from './research-guard.mjs';
import { isPlainObject } from './schema.mjs';
import { FORMULAS } from '../web/field-cells.js';
import { whoWrites } from './who-writes.mjs';

/** The line in vault_meta with the workflow. */
export const WORKFLOW = 'workflow';

const NODE_COLS =
  'id role kind title topic default_layout default_chrome nesting_style representations content_json properties_json verified_at updated_at rev deleted_at';
const ITEM_COLS = 'id child_id x y w h col order_idx col_span row_span tab_order properties_json frozen_snapshot_id';
const STROKE_COLS = 'stroke_id seq coord_unit page ref_w ref_h min_x min_y max_x max_y path_json color width';
// Stored JSON goes in as the text it is, also when SQLite has just made it and still knows it as JSON.
const asText = (col) => (/_json$|^representations$/.test(col) ? "'' || " : '');
const object = (cols, from) =>
  `json_object(${cols
    .split(' ')
    .map((col) => `'${col}', ${asText(col)}${from}.${col}`)
    .join(', ')})`;
const listOf = (cols, table, parent, id, order) =>
  `(SELECT json_group_array(json(o)) FROM (SELECT ${object(cols, 't')} AS o FROM ${table} t
     WHERE t.${parent} = ${id} AND t.deleted_at IS NULL ORDER BY ${order}))`;
const itemsOf = (id) => listOf(ITEM_COLS, 'placements', 'parent_id', id, 't.order_idx, t.id');
const strokesOf = (id) => listOf(STROKE_COLS, 'ink_strokes', 'ink_node_id', id, 't.seq, t.stroke_id');

const parse = (raw) => JSON.parse(raw || '{}');
const text = (value) => canonicalJson(value ?? null);
function withoutAnswers(props) {
  if (!isPlainObject(props?.[FORMULAS])) return props;
  const formulas = Object.entries(props[FORMULAS]);
  // A value that was typed over a formula is nobody's answer.
  const answers = new Set(formulas.filter(([key, one]) => text(props[key]) === text(one?.answer)).map(([key]) => key));
  const rest = Object.fromEntries(Object.entries(props).filter(([key]) => !answers.has(key)));
  return { ...rest, [FORMULAS]: Object.fromEntries(formulas.map(([key, one]) => [key, one?.text ?? null])) };
}

/** The note without the answers of its formulas, which change by themselves when a note inside it does. */
function asWritten(node) {
  const content = parse(node.content_json) ?? {};
  const own = isPlainObject(content.properties)
    ? { ...content, properties: withoutAnswers(content.properties) }
    : content;
  const props = withoutAnswers(parse(node.properties_json));
  return { ...node, content_json: canonicalJson(own), properties_json: canonicalJson(props) };
}

/** What a note says, apart from who checked it, when, and which version it is. */
const COMPARED = NODE_COLS.split(' ').filter((col) => !['verified_at', 'updated_at', 'rev'].includes(col));
export function sameNote(a, b, withAnswers = false) {
  const [one, other] = withAnswers ? [a, b] : [asWritten(a), asWritten(b)];
  return COMPARED.every((col) => sameColumn(col, one[col] ?? null, other[col] ?? null));
}

/**
 * Whether this change is made by someone other than the user. `kind` is what the row says of its writer. When nothing is
 * known of who is writing, it counts as someone else, which at worst keeps a version that was not needed.
 */
function isByOthers(kind) {
  const { kind: who, isOwnLoad } = whoWrites();
  if (who === 'copy' || who === 'window') return 0;
  return who === 'owner' && kind !== 'ai' && (kind !== 'importer' || isOwnLoad) ? 0 : 1;
}

/**
 * The workflow of this workspace (workflow.mjs): 'check' when nothing by others shows in another place before the user
 * looked. So it is too for an assistant with more than one workspace. It is asked in the step that saves a change, so what is on its way follows the setting of now.
 */
const NEEDS_CHECK = `(tk_checked() OR COALESCE((SELECT value FROM main.vault_meta WHERE key = '${WORKFLOW}'), '') = 'check')`;
const LAST_ENTRY = '(SELECT COALESCE(MAX(rev_id), 0) FROM revisions)';
const CURRENT = (id) => `b.node_id = ${id} AND b.is_current = 1`;
const isTicked = (id) =>
  `(EXISTS (SELECT 1 FROM baselines b WHERE ${CURRENT(id)} AND b.kind = 'user')
    OR EXISTS (SELECT 1 FROM nodes n WHERE n.id = ${id} AND n.trust_status = 'official' AND n.deleted_at IS NULL))`;
/** For a day after the tick was taken off, what is inside is still watched, because that can be undone. */
const isJustEnded = (id) =>
  `EXISTS (SELECT 1 FROM baselines b WHERE b.node_id = ${id} AND b.kind = 'user' AND b.ended_at > tk_yesterday())`;
/** The notes that an item is in, and those where it still shows because taking it out waits for the user. */
const notesWith = (
  id,
) => `(SELECT t.parent_id AS note FROM placements t WHERE t.child_id = ${id} AND t.deleted_at IS NULL
  UNION SELECT w.node_id FROM baselines w, json_each(w.items_json) j WHERE w.is_current = 1 AND w.waiting_since IS NOT NULL
    AND w.kind = 'user' AND instr(w.items_json, ${id}) > 0 AND json_extract(j.value, '$.child_id') = ${id})`;
/** An item without a tick of its own, inside a note that has one, is part of what the user stood behind there. */
const isInTicked = (id) =>
  `EXISTS (SELECT 1 FROM ${notesWith(id)} h WHERE ${isTicked('h.note')} OR ${isJustEnded('h.note')})`;
const LAST_TICK = (id) =>
  `(SELECT MAX(b.ticked_rev_id) FROM baselines b WHERE b.node_id = ${id} AND b.ended_at IS NULL)`;
const isWaiting = (id) => `EXISTS (SELECT 1 FROM baselines b WHERE ${CURRENT(id)} AND b.waiting_since IS NOT NULL)`;

/** One that others made, and that was not there yet when it was kept. */
const isUnseen = (id) => `EXISTS (SELECT 1 FROM baselines b WHERE ${CURRENT(id)} AND b.waiting_since IS NOT NULL
  AND json_extract(b.node_json, '$.deleted_at') IS NOT NULL)`;

/**
 * Whether what is kept is still what the user stood behind. An item is held for each note that it is in. Once the user has
 * ticked one of those again, they have seen the item as it is now, so its next change needs a version of its own.
 */
const isFresh = (id) => `(b.kind = 'user' OR b.as_at_rev_id >= COALESCE((SELECT MAX(u.ticked_rev_id)
  FROM ${notesWith(id)} h JOIN baselines u ON u.node_id = h.note AND u.kind = 'user'), 0))`;
const isHeld = (id, more = '') =>
  `EXISTS (SELECT 1 FROM baselines b WHERE ${CURRENT(id)} AND b.waiting_since IS NOT NULL AND ${isFresh(id)}${more})`;
const hasStrokes = (id) => isHeld(id, ' AND b.strokes_json IS NOT NULL');

/** Before the change: keeps the note as it is now, unless a version of it is waiting already. */
const keep = (id) => `
  UPDATE baselines SET waiting_since = tk_now() WHERE node_id = ${id} AND is_current = 1 AND waiting_since IS NULL
    AND json_extract(node_json, '$.rev') = (SELECT n.rev FROM nodes n WHERE n.id = ${id})
    AND items_json = ${itemsOf(id)};
  UPDATE baselines SET is_current = 0 WHERE node_id = ${id} AND is_current = 1 AND NOT ${isHeld(id)};
  INSERT INTO baselines (id, node_id, set_at, kind, as_at_rev_id, ticked_rev_id, node_json, items_json, waiting_since)
    SELECT 'base-' || tk_id(), n.id, MAX(COALESCE(n.updated_at, tk_now()), COALESCE(n.verified_at, '')),
      CASE WHEN n.trust_status = 'official' OR ${NEEDS_CHECK} OR EXISTS (SELECT 1 FROM baselines b WHERE b.node_id = n.id
        AND b.kind = 'user' AND b.ended_at IS NULL) THEN 'user' ELSE 'hold' END,
      ${LAST_ENTRY}, ${LAST_TICK(id)}, ${object(NODE_COLS, 'n')}, ${itemsOf(id)}, tk_now()
    FROM nodes n WHERE n.id = ${id} AND n.deleted_at IS NULL AND NOT ${isHeld(id)};`;

/** Nothing waits any more when the note says again what it said, as after an undo. */
const SETTLE = [
  // One that was new, and is gone again before the user looked.
  `DELETE FROM baselines WHERE node_id = @id AND is_current = 1 AND ${isUnseen('@id')}
     AND (SELECT deleted_at FROM nodes WHERE id = @id) IS NOT NULL`,
  `UPDATE baselines SET waiting_since = NULL, strokes_json = NULL
   WHERE node_id = @id AND is_current = 1 AND waiting_since IS NOT NULL
     AND items_json = ${itemsOf('@id')} AND (strokes_json IS NULL OR strokes_json = ${strokesOf('@id')})
     AND tk_same(node_json, (SELECT ${object(NODE_COLS, 'n')} FROM nodes n WHERE n.id = @id))`,
  `DELETE FROM baselines WHERE node_id = @id AND kind = 'hold' AND is_current = 1 AND waiting_since IS NULL`,
  // Kept only because of the workflow, so without a tick nobody stands behind it.
  `DELETE FROM baselines WHERE node_id = @id AND kind = 'user' AND is_current = 1 AND waiting_since IS NULL
     AND ticked_rev_id IS NULL AND (SELECT trust_status FROM nodes WHERE id = @id) IS NOT 'official'`,
  // An older one can still be what another note shows.
  `UPDATE baselines SET is_current = 1 WHERE rowid = (SELECT b.rowid FROM baselines b WHERE b.node_id = @id
       AND b.kind = 'hold' ORDER BY b.as_at_rev_id DESC, b.rowid DESC LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM baselines b WHERE ${CURRENT('@id')})`,
];
/** After a change to a note with something waiting. All rows of one change are looked at together, when it is saved. */
const touch = (id) => `SELECT tk_touch(${id});`;

const trigger = (name, on, when, body) => `CREATE TEMP TRIGGER tk_${name} ${on} WHEN ${when} BEGIN ${body} END;`;

/** Which tick a baseline is of. */
const tickOf = (row) => `json_extract(${row}.node_json, '$.verified_at')`;

function nodeTriggers() {
  const changed = COMPARED.map((col) => `NEW.${col} IS NOT OLD.${col}`).join(' OR ');
  const says = `tk_same(${object(NODE_COLS, 'OLD')}, ${object(NODE_COLS, 'NEW')})`;
  const isNewTick = `NEW.trust_status = 'official' AND OLD.trust_status IS NOT 'official'
    AND NOT tk_others(NEW.updated_by_kind) AND NEW.deleted_at IS NULL`;
  const ofThisTick = `b.node_id = NEW.id AND b.kind = 'user' AND ${tickOf('b')} = NEW.verified_at`;
  const comesBack = `tk_undoes() <> '' AND EXISTS (SELECT 1 FROM baselines b WHERE ${ofThisTick})`;
  const isEndedTick = `OLD.trust_status = 'official' AND NEW.trust_status IS NOT 'official' AND ${says}`;
  const isNewByOthers = `${NEEDS_CHECK} AND tk_others(NEW.updated_by_kind) AND NEW.deleted_at IS NULL`;
  const keepNothing = `UPDATE baselines SET is_current = 0 WHERE node_id = NEW.id AND is_current = 1;
    INSERT INTO baselines (id, node_id, set_at, kind, as_at_rev_id, ticked_rev_id, node_json, items_json, waiting_since)
      VALUES ('base-' || tk_id(), NEW.id, tk_now(), 'user', ${LAST_ENTRY}, NULL,
        json_set(${object(NODE_COLS, 'NEW')}, '$.deleted_at', tk_now()), '[]', tk_now());`;
  return [
    trigger(
      'node_keep',
      `BEFORE UPDATE ON main.nodes`,
      `(${changed}) AND tk_others(NEW.updated_by_kind) AND OLD.deleted_at IS NULL
         AND (OLD.trust_status = 'official' OR ${NEEDS_CHECK} OR ${isTicked('OLD.id')} OR ${isInTicked('OLD.id')}) AND NOT ${says}`,
      keep('OLD.id'),
    ),
    // A new note by others was not there before, and that is what is kept of it. So with one that they bring back.
    trigger('node_new', `AFTER INSERT ON main.nodes`, isNewByOthers, keepNothing),
    trigger(
      'node_again',
      `AFTER UPDATE OF deleted_at ON main.nodes`,
      `${isNewByOthers} AND OLD.deleted_at IS NOT NULL AND NOT ${isWaiting('NEW.id')}`,
      keepNothing,
    ),
    trigger('node_settle', `AFTER UPDATE ON main.nodes`, `(${changed}) AND ${isWaiting('NEW.id')}`, touch('NEW.id')),
    // The user's tick. Undoing a change brings back the tick from before it, and accepts nothing else that waits.
    trigger(
      'node_set',
      `AFTER UPDATE OF trust_status ON main.nodes`,
      `${isNewTick} AND NOT (${comesBack})`,
      `DELETE FROM baselines WHERE node_id = NEW.id AND kind = 'hold';
       UPDATE baselines SET is_current = 0 WHERE node_id = NEW.id AND is_current = 1;
       INSERT INTO baselines (id, node_id, set_at, kind, as_at_rev_id, ticked_rev_id, node_json, items_json)
         VALUES ('base-' || tk_id(), NEW.id, COALESCE(NEW.verified_at, tk_now()), 'user', ${LAST_ENTRY}, ${LAST_ENTRY},
           ${object(NODE_COLS, 'NEW')}, ${itemsOf('NEW.id')});`,
    ),
    // The tick was off for a while. What the user stood behind is what it was, and anything newer waits.
    trigger(
      'node_back',
      `AFTER UPDATE OF trust_status ON main.nodes`,
      `${isNewTick} AND ${comesBack} AND NOT EXISTS (SELECT 1 FROM baselines b WHERE b.is_current = 1 AND ${ofThisTick})`,
      `UPDATE baselines SET is_current = 0 WHERE node_id = NEW.id AND is_current = 1;
       UPDATE baselines SET is_current = 1, waiting_since = COALESCE(waiting_since, tk_now())
         WHERE rowid = (SELECT MAX(b.rowid) FROM baselines b WHERE ${ofThisTick});
       UPDATE baselines SET ended_at = NULL WHERE node_id = NEW.id
         AND ended_at = (SELECT b.ended_at FROM baselines b WHERE ${CURRENT('NEW.id')});
       ${touch('NEW.id')}`,
    ),
    // Taking the tick off is something else than typing, which changes the words as well.
    trigger(
      'node_end',
      `AFTER UPDATE OF trust_status ON main.nodes`,
      `${isEndedTick} AND NOT tk_others(NEW.updated_by_kind) AND tk_undoes() <> 'undo'`,
      // What is kept of the items stays, for when this is undone. It counts for nothing without the tick.
      `UPDATE baselines SET strokes_json = COALESCE(strokes_json, ${strokesOf('NEW.id')})
         WHERE node_id = NEW.id AND is_current = 1 AND NEW.kind IN ('ink', 'drawing');
       UPDATE baselines SET is_current = 0, ended_at = tk_now() WHERE node_id = NEW.id AND ended_at IS NULL;`,
    ),
    // Undoing a tick is not taking it off: what the user stood behind before it is what they stand behind again. While
    // something waits, that is the note as it was at this tick, because what they typed since the one before counts.
    trigger(
      'node_undo',
      `AFTER UPDATE OF trust_status ON main.nodes`,
      `${isEndedTick} AND tk_undoes() = 'undo' AND NOT (${isWaiting('NEW.id')} AND EXISTS (SELECT 1 FROM baselines b
         WHERE b.node_id = NEW.id AND b.kind = 'user' AND b.ended_at IS NULL AND b.is_current = 0
           AND ${tickOf('b')} IS NOT OLD.verified_at))`,
      `UPDATE baselines SET is_current = 0, ended_at = tk_now()
         WHERE node_id = NEW.id AND ended_at IS NULL AND ${tickOf('baselines')} IS OLD.verified_at;
       UPDATE baselines SET is_current = 0 WHERE node_id = NEW.id AND is_current = 1;
       UPDATE baselines SET is_current = 1 WHERE rowid = (SELECT MAX(b.rowid) FROM baselines b
         WHERE b.node_id = NEW.id AND b.kind = 'user' AND b.ended_at IS NULL);`,
    ),
  ];
}

function placeTriggers() {
  const out = [];
  for (const [name, event, row, more] of [
    ['insert', 'INSERT', 'NEW', ''],
    ['update', 'UPDATE', 'OLD', ''],
    ['delete', 'DELETE', 'OLD', ''],
    // What moves in from another note changes the one that it comes in as well.
    ['move', 'UPDATE', 'NEW', 'NEW.@ IS NOT OLD.@ AND '],
  ]) {
    const moves = (col) => more.replaceAll('@', col);
    const id = `${row}.parent_id`;
    // A new note that waits by itself shows nowhere, so putting it somewhere is not one more thing to check.
    const isSeen = name === 'insert' ? ` AND NOT ${isUnseen('NEW.child_id')}` : '';
    out.push(
      trigger(
        `place_keep_${name}`,
        `BEFORE ${event} ON main.placements`,
        `${moves('parent_id')}tk_others('') AND (${NEEDS_CHECK} OR ${isTicked(id)}) AND NOT ${isWaiting(id)}${isSeen}`,
        keep(id),
      ),
      trigger(`place_settle_${name}`, `AFTER ${event} ON main.placements`, isWaiting(id), touch(id)),
    );
    const drawing = `${row}.ink_node_id`;
    out.push(
      trigger(
        `ink_keep_${name}`,
        `BEFORE ${event} ON main.ink_strokes`,
        `${moves('ink_node_id')}tk_others('') AND (${NEEDS_CHECK} OR ${isTicked(drawing)} OR ${isInTicked(drawing)}) AND NOT ${hasStrokes(drawing)}`,
        `${keep(drawing)}
         UPDATE baselines SET strokes_json = ${strokesOf(drawing)}
           WHERE node_id = ${drawing} AND is_current = 1 AND strokes_json IS NULL;`,
      ),
      trigger(`ink_settle_${name}`, `AFTER ${event} ON main.ink_strokes`, isWaiting(drawing), touch(drawing)),
    );
  }
  return out;
}

const REV = 'baselines_rev';
const BY_OTHERS = "r.actor_kind = 'ai' AND r.actor_id <> 'app-window' AND r.actor_id NOT LIKE 'app-window/%'";
const NODES_CHANGED = `SELECT record_id FROM revisions r WHERE r.rev_id > @rev AND r.table_name = 'nodes' AND ${BY_OTHERS}
  UNION SELECT p.parent_id FROM revisions r JOIN placements p ON p.id = r.record_id
    WHERE r.rev_id > @rev AND r.table_name = 'placements' AND ${BY_OTHERS}
  UNION SELECT s.ink_node_id FROM revisions r JOIN ink_strokes s ON s.stroke_id = r.record_id
    WHERE r.rev_id > @rev AND r.table_name = 'ink_strokes' AND ${BY_OTHERS}`;

/**
 * Catches up with ticks and changes that were made without this watch: by an older app, or in a copy that one made. A
 * tick there gives the note a baseline, and a change by someone else waits. The strokes of before are no longer known.
 */
function catchUp(db, touched) {
  openMissing(db);
  const rev = Number(db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(REV) ?? 0);
  const waiting = db.prepare(
    `UPDATE baselines SET waiting_since = tk_now() WHERE is_current = 1 AND kind = 'user' AND waiting_since IS NULL
       AND node_id IN (${NODES_CHANGED}) RETURNING node_id`,
  );
  for (const { node_id: id } of waiting.all({ rev })) touched.add(id);
  // A tick is newer than the baseline only when it was made without this watch.
  const missed = `n.trust_status = 'official' AND n.deleted_at IS NULL AND NOT EXISTS
    (SELECT 1 FROM baselines b WHERE ${CURRENT('n.id')} AND b.kind = 'user' AND b.set_at >= COALESCE(n.verified_at, ''))`;
  const ids = db.prepare(`SELECT n.id FROM nodes n WHERE ${missed}`).pluck().all();
  const drop = db.prepare('UPDATE baselines SET is_current = 0 WHERE node_id = ? AND is_current = 1');
  const add = db.prepare(
    `INSERT INTO baselines (id, node_id, set_at, kind, as_at_rev_id, ticked_rev_id, node_json, items_json)
     SELECT 'base-' || tk_id(), n.id, COALESCE(n.verified_at, tk_now()), 'user', ${LAST_ENTRY}, ${LAST_ENTRY},
       ${object(NODE_COLS, 'n')}, ${itemsOf('n.id')} FROM nodes n WHERE n.id = ?`,
  );
  for (const id of ids) {
    drop.run(id);
    add.run(id);
  }
}

const watched = new WeakMap();

/** The last thing before a change is saved. */
export function settleBaselines(db) {
  const touched = watched.get(db);
  if (!touched) return;
  settleChallenges(db);
  if (whoWrites().kind === 'copy') catchUp(db, touched);
  for (const id of touched) for (const sql of SETTLE) db.prepare(sql).run({ id });
  touched.clear();
  db.prepare(
    `INSERT INTO vault_meta (key, value) VALUES ('${REV}', CAST(${LAST_ENTRY} AS TEXT))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run();
}

/** The change was not saved after all. */
export function forgetUnsaved(db) {
  watched.get(db)?.clear();
  forgetChallenges(db);
}

/** Puts the watch on an open vault. Every connection that can write needs its own. */
export function guardBaselines(db) {
  guardResearch(db);
  guardChallenges(db);
  const touched = new Set();
  watched.set(db, touched);
  // While a copy is loaded, a note is half there, and says nothing yet.
  db.function('tk_touch', (id) => (whoWrites().kind === 'copy' ? 0 : touched.add(id).size));
  db.function('tk_undoes', () => whoWrites().undoes ?? '');
  db.function('tk_yesterday', () => new Date(Date.now() - 86_400_000).toISOString());
  db.function('tk_others', isByOthers);
  db.function('tk_checked', () => (whoWrites().isChecked ? 1 : 0));
  db.function('tk_now', () => nowUtcZ());
  db.function('tk_id', () => crypto.randomUUID());
  db.function('tk_same', (a, b) => (b !== null && sameNote(JSON.parse(a), JSON.parse(b)) ? 1 : 0));
  db.exec([...nodeTriggers(), ...placeTriggers()].join('\n'));
  const isBehind = db.prepare(
    `SELECT ${LAST_ENTRY} > (SELECT CAST(value AS INTEGER) FROM vault_meta WHERE key = '${REV}')`,
  );
  if (isBehind.pluck().get() === 0) return;
  db.transaction(() => {
    catchUp(db, touched);
    settleBaselines(db);
  }).immediate();
}
