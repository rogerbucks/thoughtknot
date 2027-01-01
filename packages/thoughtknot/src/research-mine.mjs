// Whether the user wrote a step of a note, or stands behind a link between two (#3573). An app from before the guard lets
// anyone write either, so the change log tells. What the log doesn't know of counts as not theirs.
import { isDeepStrictEqual } from 'node:util';
import { heldIn } from './research-guard.mjs';
import { isPlainObject } from './schema.mjs';
import { BY_ME } from './who-writes.mjs';

const contentSides = ({ diff_json: raw }) => {
  const diff = JSON.parse(raw || 'null');
  if (!Array.isArray(diff)) return diff?.content_json === undefined ? null : [null, diff.content_json];
  const one = diff.find(({ path }) => path === '/content_json');
  return one ? [one.before, one.after] : null;
};

/** Whether the user wrote what a note holds as its step. So it is for a note that holds none. */
export function isMyStep(db, node) {
  const now = heldIn(node.content_json);
  if (now === undefined) return true;
  const rows = db.prepare(
    `SELECT r.diff_json, ${BY_ME} AS isMe FROM revisions r WHERE r.table_name = 'nodes' AND r.record_id = ?
       AND r.diff_json LIKE '%research%' ORDER BY r.rev_id DESC`,
  );
  for (const row of rows.iterate(node.id)) {
    const sides = contentSides(row)?.map(heldIn);
    if (!sides || isDeepStrictEqual(...sides)) continue;
    return isDeepStrictEqual(sides[1], now) && row.isMe === 1;
  }
  return false;
}

/**
 * The results, likelihoods and "What would refute it" that the user gave before the ones of now, the newest first. They are
 * in the change log only.
 */
export function earlierOf(db, node, most = 20) {
  const rows = db.prepare(
    `SELECT r.diff_json FROM revisions r WHERE r.table_name = 'nodes' AND r.record_id = ? AND ${BY_ME}
       AND r.diff_json LIKE '%research%' ORDER BY r.rev_id DESC`,
  );
  const ones = (held) =>
    ['result', 'likelihood', 'refute'].flatMap((part) => (held?.[part] ?? []).map((one) => ({ part, ...one })));
  const keyOf = ({ part, at, is, text }) => `${part} ${at} ${is ?? text}`;
  // A likelihood of an earlier statement shows nowhere else any more.
  const isShown = ({ part, statement }) => part !== 'likelihood' || statement === node.title;
  const seen = new Set(ones(heldIn(node.content_json)).filter(isShown).map(keyOf));
  const found = [];
  for (const row of rows.iterate(node.id)) {
    for (const one of ones(heldIn(contentSides(row)?.[1]))) {
      if (seen.has(keyOf(one))) continue;
      seen.add(keyOf(one));
      found.push(one);
    }
    if (found.length >= most) break;
  }
  return found.sort((a, b) => b.at.localeCompare(a.at)).slice(0, most);
}

/** What a link says. The rest of it is where its line is drawn, and its check. */
const SAYS = ['from_id', 'to_id', 'kind', 'properties_json'].map((name) => `/${name}`);

/** Whether the user stands behind a link as it is now, so was the last to change what it says. */
export function isMyLink(db, edge) {
  if (heldIn(edge.properties_json) === undefined) return false;
  const rows = db.prepare(
    `SELECT r.diff_json, ${BY_ME} AS isMe FROM revisions r
     WHERE r.table_name = 'edges' AND r.record_id = ? ORDER BY r.rev_id DESC`,
  );
  for (const { diff_json: raw, isMe } of rows.iterate(edge.id)) {
    const diff = JSON.parse(raw || 'null');
    const isOfThis = Array.isArray(diff)
      ? diff.some(({ path, before, after }) => SAYS.includes(path) && before !== after)
      : isPlainObject(diff);
    if (isOfThis) return isMe === 1;
  }
  return false;
}

const without = (row, column) => {
  const { research: _research, ...rest } = JSON.parse(row[column]);
  return { ...row, [column]: JSON.stringify(rest) };
};

/** The rows of a copy without what the user did not write, as it would be theirs in the other workspace. */
export function withoutTheirs(db, rows) {
  const theirs = new Set(rows.nodes.filter((node) => !isMyStep(db, node)).map(({ id }) => id));
  const clean = (node) => (theirs.has(node.id) && heldIn(node.content_json) ? without(node, 'content_json') : node);
  const isNotMine = (edge) => heldIn(edge.properties_json) !== undefined && !isMyLink(db, edge);
  const inCopy = (copy) => {
    const payload = JSON.parse(copy.payload_json);
    if (theirs.size === 0 || !Array.isArray(payload.nodes)) return copy;
    return { ...copy, payload_json: JSON.stringify({ ...payload, nodes: payload.nodes.map(clean) }) };
  };
  return {
    ...rows,
    nodes: rows.nodes.map(clean),
    edges: rows.edges.map((edge) => (isNotMine(edge) ? without(edge, 'properties_json') : edge)),
    snapshots: rows.snapshots.map(inCopy),
  };
}
