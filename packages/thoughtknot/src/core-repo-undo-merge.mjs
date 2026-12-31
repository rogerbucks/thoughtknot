// Working out what a record said before one change, while keeping what anyone else has changed since (#3359).
// Fields are compared one by one, and a field that holds JSON is compared key by key.
import { FORMULAS } from '../web/field-cells.js';
import { applyFieldDiffs, canonicalJson } from './core-repo-helpers.mjs';
import { isPlainObject } from './schema.mjs';

/** Version numbers, times and copies of the check in a record's own first level. They follow the row, so they agree. */
const FOLLOWS = new Set(['rev', 'trust_status', 'verifiedAt', 'verified_at', 'updatedAt', 'updated_at']);

const same = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

export const parse = (raw) => {
  try {
    const value = JSON.parse(raw);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
};

/** The properties without what is only the answer of a formula. It follows from other values, so nobody wrote it. */
function withoutAnswers(props) {
  if (!isPlainObject(props?.[FORMULAS])) return props;
  const next = { ...props, [FORMULAS]: { ...props[FORMULAS] } };
  for (const [key, one] of Object.entries(props[FORMULAS])) {
    // Something else was typed over the formula, and that is the user's own.
    if (!isPlainObject(one) || !Object.hasOwn(one, 'answer') || !same(props[key], one.answer)) continue;
    const { answer: _answer, ...formula } = one;
    next[FORMULAS][key] = formula;
    delete next[key];
  }
  return next;
}

/** The same for a whole field of a note, which holds the properties or a record with a copy of them. */
function bare(field, record) {
  if (field === 'properties_json') return withoutAnswers(record);
  if (field !== 'content_json' || !isPlainObject(record?.properties)) return record;
  return { ...record, properties: withoutAnswers(record.properties) };
}

/** `keep` returns the user's pick for a part that has changed since: true to use the earlier version. */
export function mergeObject(change, path, out) {
  const { before, after, now } = change;
  const next = { ...now };
  const isRecord = path.length === 1 || (path.length === 2 && path[1] === '_lens_meta');
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if ((isRecord && FOLLOWS.has(key)) || same(before[key], after[key])) continue;
    const value = mergeValue({ before: before[key], after: after[key], now: now[key] }, [...path, key], out);
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

function mergeValue({ before, after, now }, path, out) {
  if (same(now, after)) return before;
  if (same(now, before)) return now;
  if (isPlainObject(before) && isPlainObject(after) && isPlainObject(now)) {
    return mergeObject({ before, after, now }, path, out);
  }
  out.push({ path: path.join('.'), was: before ?? null, now: now ?? null });
  return before;
}

/**
 * What a highlight should say once a change to it is undone. Its place is taken whole from one version, because its
 * ends and its words only mean something together. If it was moved since, it stays there. Nothing is asked: where its
 * words are now is worked out when it is read.
 */
function mergeMark({ before, after, now }) {
  const [was, then, current] = [before, after, now].map(parse);
  if (!was?.mark || !then?.mark || !current?.mark) return same(then ?? after, current ?? now) ? before : now;
  const placeOf = ({ mark: { color: _color, ...mark }, ...lines }) => ({ ...lines, mark });
  const place = same(placeOf(current), placeOf(then)) ? was : current;
  const { color } = same(current.mark.color, then.mark.color) ? was.mark : current.mark;
  return canonicalJson({ ...place, mark: { ...place.mark, color } });
}

/** The parts of a field that differ between two times, by name, leaving out what only follows the row. */
export function changedParts(field, then, now) {
  if (!field.endsWith('_json')) return same(then, now) ? [] : [{ path: field, now }];
  const [a, b] = [then, now].map((raw) => bare(field, parse(raw) ?? {}));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => !FOLLOWS.has(key) && key !== '_lens_meta' && !same(a[key], b[key]))
    .map((key) => ({ path: `${field}.${key}`, now: b[key] ?? null }));
}

/** The copy of the check that `from` holds, laid over a record. */
export function withCheckFrom(record, from) {
  const { verifiedAt: _a, verified_at: _b, trust_status: _t, ...rest } = record;
  const kept = ['trust_status', 'verifiedAt', 'verified_at'].filter((k) => from[k] !== undefined);
  return { ...rest, ...Object.fromEntries(kept.map((k) => [k, from[k]])) };
}

/** A record inside a field has a version of its own, which only goes up, so that an older save is refused. */
const newer = (record, now) => (Number.isInteger(now?.rev) ? { ...record, rev: now.rev + 1 } : record);

/**
 * What a field should say once a change to it is undone. Parts that have changed since are added to `out`, and hold
 * the earlier version. With `check`, the copy of the check inside a record goes back as well.
 * The answers of formulas are left out, and `workedOut` puts them in again.
 */
export function mergeField(field, { before, after, now }, out, { check = false, table = null } = {}) {
  if (table === 'spans' && field === 'locator_json') return mergeMark({ before, after, now });
  if (!field.endsWith('_json')) return mergeValue({ before, after, now }, [field], out);
  const [was, then, current] = [before, after, now].map((raw) => bare(field, parse(raw)));
  if (!was || !then || !current) return mergeValue({ before, after, now }, [field], out);
  const from = check ? was : current;
  let next = newer(withCheckFrom(mergeObject({ before: was, after: then, now: current }, [field], out), from), current);
  if (isPlainObject(next._lens_meta)) {
    const list = withCheckFrom(next._lens_meta, from._lens_meta ?? {});
    next = { ...next, _lens_meta: newer(list, current._lens_meta) };
  }
  return canonicalJson(next);
}

/** What an entry changed, field by field, or null when it holds a whole record. */
export const diffOf = (revision) => {
  const diff = JSON.parse(revision.diff_json);
  return Array.isArray(diff) ? diff : null;
};

/** What a record said just after this entry, or null when a later way of saving kept only part of what was there. */
export function stateAfter(db, revision, row) {
  const later = db
    .prepare('SELECT * FROM revisions WHERE table_name = ? AND record_id = ? AND rev_id > ? ORDER BY rev_id DESC')
    .all(revision.table_name, revision.record_id, revision.rev_id);
  let then = row;
  for (const one of later) {
    const diff = diffOf(one);
    if (!diff) return null;
    then = applyFieldDiffs(then, diff, { reverse: true });
  }
  return then;
}

/** The tags of a note are also kept in a list of their own, for search. */
export function syncTags(db, ctx, row, patch) {
  if (patch.properties_json === undefined) return;
  const tags = (raw) => JSON.parse(raw || '{}').tags;
  const now = tags(patch.properties_json) ?? [];
  if (!Array.isArray(now) || canonicalJson(now) === canonicalJson(tags(row.properties_json) ?? [])) return;
  db.prepare('DELETE FROM node_tags WHERE node_id = ?').run(row.id);
  const add = db.prepare('INSERT OR IGNORE INTO node_tags (node_id, tag, created_at) VALUES (?, ?, ?)');
  for (const tag of now) add.run(row.id, String(tag), ctx.now);
}
