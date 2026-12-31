// What a change of the log did to the words of a note, for the review and the history (#3457, #3509). Each part says
// what it was and what it became, short enough to read on a phone.
import { canonicalJson } from './core-repo-helpers.mjs';
import { readRow } from './core-repo-undo-rows.mjs';
import { isPlainObject } from './schema.mjs';
import { FORMULAS } from '../web/field-cells.js';

const MOST_PARTS = 12;
const MOST_LETTERS = 1200;
/** What the app keeps for itself. Nobody reads it, so it is no part of a review. */
const APPS_OWN =
  /^(?:rev|id|role|topic|topics|kind|collection|source|control|trust_status|status_at|verifiedAt|verified_at|updated_at|updatedAt|created_at|createdAt|created_by_kind|scope_profile|external_client_id|_.*)$/;
const LOOKS = /^(?:style|look|slide|theme|roles|size|chrome)$/;
/** What the app fills in on something new. It is not worth reading beside the words. */
const FILLED_IN = new Set(['Kind', 'Topic', 'Look', 'Layout', 'Details', 'status']);
const PLACES = new Set(['placements', 'view_overrides', 'timeline_tracks', 'timeline_cues']);
const COLUMNS = {
  title: 'Title',
  content_json: 'Words',
  properties_json: 'Fields',
  default_layout: 'Layout',
  kind: 'Kind',
  topic: 'Topic',
};
const NAMES = { note: 'Words', text: 'Words', body: 'Words', title: 'Title', name: 'Title', blocks: 'Words' };

/** The parts of a reason, by the names that they have beside the note. */
const REASONS = {
  words: 'Reason for',
  why: 'Why it says this',
  matters: 'Does it matter',
  from: 'Where it came from',
  affects: 'What else it affects',
  ruled_out: 'What was ruled out',
};

const parse = (raw) => {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return raw;
  }
};
const same = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** A value as someone would read it. */
export function asWords(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(asWords).filter(Boolean).join('\n');
  if (!isPlainObject(value)) return String(value);
  const words = value.text ?? value.caption ?? value.title ?? value.name;
  if (typeof words === 'string' && words) return words;
  const shown = Object.entries(value).filter(([key]) => !APPS_OWN.test(key));
  return shown.map(([key, one]) => `${key.replaceAll('_', ' ')}: ${asWords(one)}`).join(', ');
}

/** Leaves out the paragraphs before and after that both have, so a long note shows only where it changed. */
function trimmed(was, now) {
  const [a, b] = [was, now].map((text) => text.split(/(?<=\n)/));
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from += 1;
  let [endA, endB] = [a.length, b.length];
  while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) [endA, endB] = [endA - 1, endB - 1];
  const cut = (list, end) => {
    const text = list.slice(from, end).join('').trim();
    return text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}…` : text;
  };
  return { was: cut(a, endA), now: cut(b, endB) };
}

/** Each value that differs between two versions of a field, by its name. */
function leaves(was, now, path, out) {
  if (same(was, now)) return;
  if ([was, now].some(isPlainObject) && [was, now].every((one) => one === undefined || isPlainObject(one))) {
    for (const key of new Set([...Object.keys(was ?? {}), ...Object.keys(now ?? {})])) {
      if (key === FORMULAS) leaves(was?.[key], now?.[key], [...path, 'formula'], out);
      // The record of a note names itself, which its title says already.
      else if (!APPS_OWN.test(key)) leaves(was?.[key], now?.[key], [...path, key], out);
    }
    return;
  }
  out.push({ path, was, now });
}

function partOf(column, { path, was, now }) {
  const [key] = path;
  const isLook = path.some((one) => LOOKS.test(one)) || column === 'default_layout';
  const field = path.at(-1);
  const named = () => {
    if (column === 'content_json' && key === 'reasons') return REASONS[field] ?? 'Reason';
    if (isLook) return 'Look';
    if (column === 'content_json' && NAMES[key]) return NAMES[key];
    return path.includes('formula') ? 'Formula' : field;
  };
  const name = named();
  const words = trimmed(asWords(was), asWords(now));
  // The same words with something else in them, such as a tick or a size.
  if (words.was === words.now && !isLook) return { name: 'Details', was: '', now: '', isLook: false };
  return { name: name ? String(name).replaceAll('_', ' ') : COLUMNS[column], ...words, isLook };
}

/** Which files a loaded folder came from, which only the app reads. */
const withoutOrigin = (props) => {
  if (!isPlainObject(props)) return props;
  const { loaded: _loaded, loads: _loads, ...rest } = props;
  return rest;
};

/** The parts of two versions of a note that differ. A title is stored in several places, and is one part. */
export function partsBetween(was, now) {
  const found = [];
  for (const column of Object.keys(COLUMNS)) {
    const read = (one) => (column.endsWith('_json') ? parse(one || '{}') : one);
    const own = (one) => (column === 'properties_json' ? withoutOrigin(read(one)) : read(one));
    const [a, b] = [was?.[column], now?.[column]].map(own);
    const out = [];
    leaves(a ?? undefined, b ?? undefined, [], out);
    found.push(...out.map((one) => partOf(column, one)));
  }
  const byWords = new Map();
  for (const part of found) {
    const key = canonicalJson([part.was, part.now, part.isLook]);
    if (!byWords.has(key)) byWords.set(key, part);
  }
  return [...byWords.values()];
}

/** The two versions that one row of the log has of the fields it changed. */
function twoVersions(row) {
  const diff = JSON.parse(row.diff_json);
  if (!Array.isArray(diff)) return row.op === 'insert' ? [{}, diff] : null;
  if (!diff[0]?.path) return [diff[0]?.before ?? {}, diff[0]?.after ?? {}];
  const of = (which) => Object.fromEntries(diff.map((one) => [one.path.slice(1), one[which]]));
  return [of('before'), of('after')];
}

const titleOf = (db, id) => (id && readRow(db, 'nodes', id)?.title) || 'Untitled';

function placeParts(db, row) {
  if (row.table_name !== 'placements') return [{ name: 'Layout', was: '', now: '', isLook: true }];
  const kept = readRow(db, 'placements', row.record_id) ?? twoVersions(row)?.find((one) => one.child_id);
  const item = titleOf(db, kept?.child_id);
  if (row.op === 'insert') return [{ name: 'Items', was: '', now: item, isLook: false }];
  if (row.op === 'delete') return [{ name: 'Items', was: item, now: '', isLook: false }];
  return [{ name: 'Layout', was: '', now: '', isLook: true }];
}

function rowParts(db, row) {
  if (PLACES.has(row.table_name)) return placeParts(db, row);
  if (row.table_name === 'ink_strokes') return [{ name: 'Drawing', was: '', now: '', isLook: false }];
  if (row.table_name === 'fields') {
    const [was, now] = twoVersions(row) ?? [];
    return [{ name: 'Field', was: asWords(was?.name), now: asWords(now?.name), isLook: false }];
  }
  if (row.table_name !== 'nodes') return [];
  const versions = twoVersions(row);
  if (row.op === 'delete' && !versions?.[0]?.title) {
    return [{ name: 'Whole note', was: titleOf(db, row.record_id), now: '', isLook: false }];
  }
  const parts = versions ? partsBetween(...versions) : [];
  return row.op === 'insert' ? parts.filter((one) => !FILLED_IN.has(one.name)) : parts;
}

/** What the rows of one change did, by note. The rest of a long one is only counted. */
export function partsOfRows(db, rows) {
  const parts = [];
  for (const row of rows) {
    const title = row.table_name === 'nodes' ? titleOf(db, row.record_id) : null;
    for (const part of rowParts(db, row)) {
      const isDouble = parts.some((one) => one.isLook && part.isLook && one.name === part.name && one.title === title);
      if (!isDouble) parts.push({ ...part, title });
    }
  }
  return { parts: parts.slice(0, MOST_PARTS), more: Math.max(0, parts.length - MOST_PARTS) };
}
