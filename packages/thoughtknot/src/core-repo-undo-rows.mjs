// Taking back the rows that one entry of the change log wrote (#3359). Nothing changed since is lost: a part that
// differs now is reported, and the caller decides which version stays.
import { agreeWithRowOnWrite, applyOfficialDemotion, sameColumn } from './checked-records.mjs';
import { detectPlacementCycle, validateNodeFields } from './core-constraints.mjs';
import { computeConfirmDigest, computeFieldDiffs } from './core-repo-helpers.mjs';
import { isGoing } from './core-data-empty.mjs';
import { askAboutTable } from './core-data-undo-asks.mjs';
import { leftGone, takeBackData } from './core-data-undo.mjs';
import { ROW_NOTE } from './core-data-store.mjs';
import { isDataEntry } from './core-data-work.mjs';
import { linkBack, linkNameTaken } from './core-data-note-links.mjs';
import { toldOf } from './letting-go.mjs';
import { LINK_FIELD } from '../web/row-links.js';
import { hideNode, lastRevision } from './core-repo-bin.mjs';
import { commentsOn } from './core-repo-bin-versions.mjs';
import { refreshAnswers, workedOut } from './core-repo-formulas.mjs';
import { comeBack, moveWithField, needFreeName, needUnused } from './core-repo-fields-kept.mjs';
import { CannotUndo, PATH, addedAs, givenTo, isSpot, linesFirst } from './core-repo-undo-ink.mjs';
import { needsNoLaterMove, needsOnePlace, refuseOthers, takeBackPath } from './core-repo-undo-ink.mjs';
import { askAboutTakenOut } from './core-repo-undo-taken.mjs';
import { changedParts, diffOf, mergeField, stateAfter, syncTags } from './core-repo-undo-merge.mjs';
import { hasFirst, hasSettings, pointerBack, withOther, withoutFirst } from './core-repo-undo-settings.mjs';
import { logRevision } from './core-revisions.mjs';
import { withoutEnded } from './field-privacy.mjs';
import { NODE_SUBSTANTIVE_FIELDS } from './core-security.mjs';

const EDGE_SUBSTANTIVE_FIELDS = new Set(['from_id', 'to_id', 'kind', 'anchor_space', 'anchor_json', 'properties_json']);

/** What Undo can take back. `ends` are the notes a row needs, and `node` is the one that names it on screen. */
export const TABLES = Object.freeze({
  nodes: { pk: 'id', ends: [], node: 'id', versioned: true, substantive: NODE_SUBSTANTIVE_FIELDS },
  edges: {
    pk: 'id',
    ends: ['from_id', 'to_id'],
    node: 'from_id',
    versioned: true,
    substantive: EDGE_SUBSTANTIVE_FIELDS,
  },
  placements: { pk: 'id', ends: ['parent_id', 'child_id'], node: 'child_id', versioned: true },
  spans: { pk: 'span_id', ends: ['node_id'], node: 'node_id' },
  ink_strokes: { pk: 'stroke_id', ends: ['ink_node_id'], node: 'ink_node_id', versioned: true },
  timeline_tracks: { pk: 'id', ends: ['container_id'], node: 'container_id', versioned: true },
  timeline_cues: { pk: 'id', ends: ['target_node_id'], node: 'target_node_id', versioned: true, noMark: true },
  view_overrides: {
    pk: 'id',
    ends: ['target_container_id'],
    node: 'target_container_id',
    versioned: true,
    stamped: true,
  },
  fields: { pk: 'id', ends: [], node: 'id', versioned: true, stamped: true },
});

/** Written by the app with every change, so they say nothing about what the user did. */
const BY_THE_APP = new Set(['rev', 'updated_at', 'updated_by_kind', 'verified_at', 'trust_status', 'created_at']);

export const readRow = (db, table, id) =>
  db.prepare(`SELECT * FROM ${table} WHERE ${TABLES[table].pk} = ?`).get(id) || null;
const nameOf = (db, id) => (readRow(db, 'nodes', id)?.title ?? readRow(db, 'fields', id)?.name) || 'Untitled';

export { diffOf };

function log(db, ctx, table, row, { op, diff, ...more }) {
  logRevision(db, {
    txId: ctx.entry,
    recordRev: row.rev ?? 1,
    tableName: table,
    recordId: row[TABLES[table].pk],
    op,
    diff,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
    ...more,
  });
}

export function write(db, ctx, table, row, patch, { op = 'update', ...more } = {}) {
  const { pk, versioned, stamped } = TABLES[table];
  const stamp = {
    ...(stamped || table === 'nodes' ? { updated_at: ctx.now } : {}),
    ...(table === 'nodes' ? { updated_by_kind: ctx.actorKind } : {}),
  };
  const all = { ...patch, ...stamp };
  const next = { ...row, ...all, ...(versioned ? { rev: row.rev + 1 } : {}) };
  const cols = Object.keys(all);
  const set = [...cols.map((c) => `${c} = ?`), ...(versioned ? ['rev = rev + 1'] : [])].join(', ');
  db.prepare(`UPDATE ${table} SET ${set} WHERE ${pk} = ?`).run(...cols.map((c) => all[c]), row[pk]);
  moveWithField(db, table, row, patch);
  if (table === 'fields' && patch.deleted_at !== undefined) refreshAnswers(db, row.id);
  log(db, ctx, table, next, { op, diff: computeFieldDiffs(row, next, Object.keys(patch)), ...more });
}

function hide(db, ctx, table, row, diff = null) {
  if (TABLES[table].noMark) {
    db.prepare(`DELETE FROM ${table} WHERE ${TABLES[table].pk} = ?`).run(row[TABLES[table].pk]);
    const diff = [{ op: 'remove', path: '/', before: row, after: null }];
    return log(db, ctx, table, { ...row, rev: row.rev + 1 }, { op: 'delete', diff });
  }
  // Doing a merge again says once more what the field was merged into.
  const merged = table === 'fields' && diff?.find((d) => d.path === '/settings_json');
  const more = merged ? { settings_json: merged.before } : {};
  return write(db, ctx, table, row, { deleted_at: ctx.now, ...more }, { op: 'delete' });
}

function needEnds(db, table, row) {
  const gone = TABLES[table].ends.find((end) => readRow(db, 'nodes', row[end])?.deleted_at !== null);
  if (gone) throw new CannotUndo(`"${nameOf(db, row[gone])}" is no longer there.`);
}

/** Says that a row was hidden since. An item that was taken out of a note can still be somewhere else. */
function notThere(db, table, row) {
  const name = nameOf(db, row[TABLES[table].node]);
  const from = table === 'placements' ? `in "${nameOf(db, row.parent_id)}"` : 'there';
  return new CannotUndo(`"${name}" is no longer ${from}.`);
}

/** Brings back a row that the entry hid. */
function show(db, ctx, table, row, entry) {
  needEnds(db, table, row);
  if (table === 'nodes' && isGoing(db, row.id)) throw new CannotUndo('It was removed for good.');
  if (table === 'spans') needsOnePlace(db, row);
  const both = hasSettings(row) && withOther(db, row);
  if (both) {
    if (ctx.actorKind !== 'human') throw new CannotUndo('Someone else has changed it since.');
    return void (
      both.deltas_json !== both.other.deltas_json &&
      write(db, ctx, table, both.other, { deltas_json: both.deltas_json })
    );
  }
  if (table === 'edges' && row.kind === 'annotates') needsNoLaterMove(db, row, entry, ctx.entry);
  if (table === 'placements') {
    // An item that was in the note twice gets back both places. One that was put there since is enough by itself, but
    // not one that this same undo brought back.
    const since = db.prepare(`SELECT 1 FROM placements p WHERE parent_id = ? AND child_id = ? AND deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM revisions WHERE table_name = 'placements' AND record_id = p.id AND rev_id > ?
        AND tx_id NOT IN (?, ?) AND (op = 'insert' OR instr(diff_json, '"/deleted_at"') > 0))`);
    if (since.get(row.parent_id, row.child_id, entry.rev_id, entry.tx_id, ctx.entry)) return;
    if (detectPlacementCycle(db, row.parent_id, row.child_id)) {
      throw new CannotUndo(`"${nameOf(db, row.parent_id)}" is now inside "${nameOf(db, row.child_id)}".`);
    }
  }
  write(db, ctx, table, row, table === 'fields' ? comeBack(db, row) : { deleted_at: null });
}

function returnEffect(db, ctx, row) {
  needEnds(db, 'timeline_cues', row);
  const track = readRow(db, 'timeline_tracks', row.track_id);
  if (track?.deleted_at !== null) throw new CannotUndo('Its timeline is no longer there.');
  const on = [
    ['ink_strokes', row.target_stroke_id],
    ['spans', row.target_span_id],
  ].find(([table, id]) => id && readRow(db, table, id)?.deleted_at !== null);
  if (on) throw new CannotUndo('What it was made for is no longer there.');
  const next = { ...row, rev: row.rev + 2 };
  const cols = Object.keys(next);
  db.prepare(`INSERT INTO timeline_cues (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(
    next,
  );
  log(db, ctx, 'timeline_cues', next, { op: 'insert', entryKind: 'snapshot', diff: next });
}

/** Whether a record says just what it said when this entry was made. Changes that were taken back do not count. */
function saysTheSame(db, revision, row) {
  const then = stateAfter(db, revision, row);
  if (!then) return false;
  const { substantive } = TABLES[revision.table_name];
  return [...substantive].every((name) => sameColumn(name, then[name] ?? null, row[name] ?? null));
}

/** The check goes back only when the record says what was checked, and only for the user. */
function checkBefore(db, ctx, revision, row, diff) {
  const trust = diff.find((d) => d.path === '/trust_status');
  if (!trust || row.trust_status !== trust.after) return {};
  if (trust.before !== 'official') return { trust_status: trust.before, verified_at: null };
  if (ctx.actorKind !== 'human' || !saysTheSame(db, revision, row)) return {};
  const when = diff.find((d) => d.path === '/verified_at')?.before;
  return { trust_status: 'official', verified_at: when || ctx.now };
}

const holdsItems = (db, id) =>
  db.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND deleted_at IS NULL').get(id);

/** Whether a change was made to a checked record and kept its check, as adding a tag does. Then so does undoing it. */
const leftCheckAlone = (db, revision, row, diff) =>
  row.trust_status === 'official' &&
  !diff.some((d) => d.path === '/trust_status') &&
  stateAfter(db, revision, row)?.trust_status === 'official';

function takeBackFields(db, ctx, revision, row, out) {
  const table = revision.table_name;
  const diff = withoutEnded(db, revision, diffOf(revision));
  const check = checkBefore(db, ctx, revision, row, diff);
  const clashes = [];
  const patch = takeBackPath(db, revision, row, diff, clashes);
  for (const d of diff) {
    const field = d.path.slice(1);
    if (PATH.includes(field) || BY_THE_APP.has(field) || !Object.hasOwn(row, field)) continue;
    const change = { before: d.before, after: d.after, now: row[field] };
    const merged = mergeField(field, change, clashes, { check: check.trust_status !== undefined, table });
    const value = table === 'nodes' ? workedOut(db, row, field, merged) : merged;
    if (value !== row[field]) patch[field] = value ?? null;
  }
  if (clashes.length > 0) refuseOthers(db, ctx, table, revision.record_id, revision.rev_id);
  const node = row[TABLES[table].node];
  const title = row.kind === LINK_FIELD ? JSON.parse(row.properties_json).name : nameOf(db, node);
  out.clashes.push(...clashes.map((c) => ({ ...c, table, id: revision.record_id, node, title })));
  const wasChecked = diff.find((d) => d.path === '/trust_status')?.before === 'official';
  if (wasChecked && check.trust_status === undefined && row.trust_status !== 'official') out.unchecked += 1;
  Object.assign(patch, check);
  if (table === 'nodes' && patch.role === 'element' && holdsItems(db, row.id)) {
    delete patch.role;
    delete patch.default_layout;
    out.why = `"${row.title || 'Untitled'}" holds items now.`;
  }
  if (Object.keys(patch).length === 0) return;
  needFreeName(db, table, row, patch);
  const isTaken = table === 'edges' && linkNameTaken(db, row, patch);
  if (isTaken) throw new CannotUndo(isTaken);
  if (TABLES[table].substantive) {
    if (check.trust_status === undefined && !leftCheckAlone(db, revision, row, diff)) {
      applyOfficialDemotion(row, patch, TABLES[table].substantive);
      if (row.trust_status === 'official' && patch.trust_status) {
        // Only the user checks a record, so an assistant would take back what the user did.
        if (ctx.actorKind !== 'human') throw new CannotUndo('It has been checked since.');
        out.unchecked += 1;
      }
    }
    if ((patch.trust_status ?? row.trust_status) !== 'official') agreeWithRowOnWrite(patch, { ...row, ...patch }, row);
  }
  if (table === 'nodes') {
    validateNodeFields({ ...row, ...patch }, { actorKind: ctx.actorKind, before: row });
    syncTags(db, ctx, row, patch);
  }
  const official = patch.trust_status === 'official';
  write(db, ctx, table, row, patch, {
    trustStatus: patch.trust_status ?? row.trust_status ?? null,
    ...(official
      ? { pinnedReason: 'official', confirmDigest: computeConfirmDigest(row), verifiedAt: patch.verified_at }
      : {}),
  });
}

/**
 * The first setting of a note makes the row that holds all its settings. Settings made since stay, so then only the
 * first ones go and the row is kept (#3464). Returns false when nothing else is in the row.
 */
function takeBackFirst(db, ctx, revision, row, out) {
  const id = revision.record_id;
  const clashes = [];
  const kept = withoutFirst(stateAfter(db, revision, row)?.deltas_json, row.deltas_json, clashes);
  if (kept === null) return false;
  refuseOthers(db, ctx, 'view_overrides', id, revision.rev_id);
  const node = row.target_container_id;
  out.clashes.push(...clashes.map((c) => ({ ...c, table: 'view_overrides', id, node, title: nameOf(db, node) })));
  if (kept !== row.deltas_json) write(db, ctx, 'view_overrides', row, { deltas_json: kept });
  return true;
}

function takeBackRow(db, ctx, revision, out) {
  const { table_name: table, record_id: id, op } = revision;
  if (isDataEntry(revision)) return takeBackData(db, ctx, revision, out);
  if (op === 'batch') {
    const { stroke_ids: made } = JSON.parse(revision.diff_json);
    for (const stroke of made) {
      const row = readRow(db, table, stroke);
      if (row?.deleted_at !== null) continue;
      refuseOthers(db, ctx, table, stroke, revision.rev_id);
      hide(db, ctx, table, row);
    }
    return;
  }
  const row = readRow(db, table, id);
  const diff = op === 'insert' ? null : diffOf(revision);
  if (table === 'timeline_cues' && op === 'delete') {
    if (!row) returnEffect(db, ctx, diff[0].before);
    return;
  }
  if (!row) throw new CannotUndo('It was removed for good.');
  // The field of such links may have been used since, and a name that no link has is not seen anywhere.
  if (row.kind === LINK_FIELD && op === 'insert') return;
  const mark = diff?.find((d) => d.path === '/deleted_at');
  if (op === 'insert' || mark?.after === null) {
    if (row.deleted_at) return;
    // Redo hides a row again that was deleted. Only Undo comes to one that a first setting made.
    if (ctx.kind === 'undo' && hasFirst(row) && takeBackFirst(db, ctx, revision, row, out)) return;
    if (op === 'insert' || ctx.actorKind !== 'human') needUnused(db, table, row, out.binned);
    refuseOthers(db, ctx, table, id, revision.rev_id);
    hide(db, ctx, table, row, diff);
  } else if (op === 'delete') {
    if (!row.deleted_at) return;
    if (lastRevision(db, table, id)?.rev_id !== revision.rev_id) {
      throw new CannotUndo(`"${nameOf(db, row[TABLES[table].node])}" was changed again since.`);
    }
    const isBack = table === 'edges' ? linkBack(db, row) : pointerBack(db, row, out.isAlone);
    if (isBack === 'gone') out.left = (out.left ?? 0) + 1;
    if (isBack === null) show(db, ctx, table, row, revision);
  } else {
    if (row.deleted_at) throw notThere(db, table, row);
    takeBackFields(db, ctx, revision, row, out);
  }
}

/** The live rows that hang on an item, such as its drawings, links, places and comments. */
export const rowsOn = (db, { id }) => [
  ...commentsOn(db, { id }).map((row) => ({ table: 'nodes', row, key: row.id })),
  ...Object.entries(TABLES).flatMap(([table, { ends, noMark }]) => {
    if (ends.length === 0) return [];
    const sql = `SELECT * FROM ${table} WHERE (${ends.map((end) => `${end} = ?`).join(' OR ')})${noMark ? '' : ' AND deleted_at IS NULL'}`;
    const rows = db.prepare(sql).all(...ends.map(() => id));
    return rows.flatMap((row) => (isSpot(row) ? [] : [{ table, row, key: row[TABLES[table].pk] }]));
  }),
];

/**
 * Undoing an item that was added, or put back, moves it to the bin. What was written in it or put on it since would go
 * too, so that is reported first. An assistant can't do it at all once someone else has changed the item.
 */
export function askBeforeHiding(db, ctx, revisions, node, out) {
  const last = revisions.findLast((r) => r.table_name === 'nodes' && r.record_id === node.id);
  if (!last) return;
  const until = revisions.at(-1).rev_id;
  // An assistant can't be told that something it doesn't know of is on it, also not by a refusal.
  const on = rowsOn(db, node).filter(({ table, row }) => toldOf(db, [row], TABLES[table].ends).length > 0);
  refuseOthers(db, ctx, 'nodes', node.id, last.rev_id);
  for (const { table, key } of on) refuseOthers(db, ctx, table, key, until);
  const ask = (part, was = 'Not there yet') =>
    out.clashes.push({ ...part, was, table: 'nodes', id: node.id, node: node.id, title: node.title });
  const then = stateAfter(db, last, node) ?? {};
  for (const field of ['title', 'content_json', 'properties_json']) {
    for (const part of changedParts(field, then[field], node[field])) ask(part);
  }
  // Lines are logged together under their drawing when they are drawn, and one by one after that.
  const first = db.prepare(`SELECT min(rev_id) AS at FROM revisions WHERE table_name = @table
    AND (record_id = @key OR (op = 'batch' AND record_id = @id AND instr(diff_json, @key) > 0))`);
  const added = on.filter(({ table, key }) => first.get({ table, key, id: node.id }).at > until);
  const words = [...new Set(added.map(({ table, row }) => addedAs(table, row, node.id)).filter(Boolean))].sort();
  if (words.length > 0) ask({ path: 'added_since', now: words.join(', ') });
  askAboutTable(db, ctx, node, revisions, out);
  if (node.kind === 'dataset') out.hidden?.push({ id: node.id, title: node.title, rows: null, revId: until });
}

/** Takes back every row of one entry. A note that it added goes to the bin with what is on it. Returns what it wrote. */
export function takeBackRows(db, ctx, revisions, out) {
  const entries = [];
  const binned = (out.binned = new Set());
  out.isAlone = revisions.length === 1;
  const newest = linesFirst(revisions);
  const withTable = revisions.some(isDataEntry);
  const made = new Set(newest.filter((r) => r.table_name === 'nodes' && r.op === 'insert').map((r) => r.record_id));
  // Items that were put in a new group go back to where they were before the group goes, or they would only move up.
  const isPlace = (r) => r.table_name === 'placements' && !made.has(readRow(db, 'placements', r.record_id)?.child_id);
  const moved = newest.some((r) => isPlace(r) && r.op === 'delete') ? newest.filter(isPlace) : [];
  askAboutTakenOut(db, moved, out);
  const moves = made.size > 0 ? [...moved, ...givenTo(db, made, newest)] : [];
  for (const revision of moves) takeBackRow(db, ctx, revision, out);
  if (moves.length > 0) entries.push(ctx.entry);
  for (const { record_id: id } of newest.filter((r) => r.table_name === 'nodes' && r.op === 'insert')) {
    const node = readRow(db, 'nodes', id);
    // The note of a row goes with what is taken back in the table.
    if (withTable && (!node || node.kind === ROW_NOTE)) {
      binned.add(id);
      continue;
    }
    if (!node) throw new CannotUndo('It was removed for good.');
    if (node.deleted_at === null) {
      askBeforeHiding(db, ctx, revisions, node, out);
      entries.push(hideNode(db, node, ctx).entry);
    }
    binned.add(id);
  }
  const goneWith = (r) => {
    if (r.table_name === 'nodes') return binned.has(r.record_id);
    if (r.op === 'batch') return binned.has(r.record_id);
    const row = readRow(db, r.table_name, r.record_id);
    return TABLES[r.table_name].ends.some((end) => binned.has(row?.[end]));
  };
  const rest = newest.filter((r) => !goneWith(r) && !moves.includes(r));
  for (const revision of rest) takeBackRow(db, ctx, revision, out);
  if (rest.length > 0 && moves.length === 0) entries.push(ctx.entry);
  leftGone(revisions, out);
  return entries;
}
