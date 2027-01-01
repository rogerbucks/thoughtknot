// What a change of the log did to the words of a note, for the review and the history (#3457, #3509). Each part says
// what it was and what it became, short enough to read on a phone.
import { canonicalJson } from './core-repo-helpers.mjs';
import { asWords, leaves, parse, twoVersions } from './core-repo-change-values.mjs';
import { fieldParts, fieldRowParts } from './core-repo-change-fields.mjs';
import { fileOf } from './file-versions.mjs';
import { layoutPart, looksOfRows, withGoneFields } from './core-repo-change-looks.mjs';
import { readRow } from './core-repo-undo-rows.mjs';
import { isPlainObject } from './schema.mjs';
import { isSettings, settingParts } from './settings-log.mjs';

const MOST_PARTS = 12;
const MOST_LETTERS = 1200;
const LOOKS = /^(?:style|look|slide|theme|roles|size|chrome)$/;
/** What the app fills in on something new. It is not worth reading beside the words. */
const FILLED_IN = new Set(['Kind', 'Topic', 'Look', 'Layout', 'Details', 'status']);
const PLACES = new Set(['placements', 'view_overrides', 'timeline_tracks', 'timeline_cues']);
/** What the app keeps in an item about its file. */
const OF_FILE = new Set(['ending', 'mime', 'size', 'filename', 'mark']);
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
  quote: 'The exact words there',
  tag: 'How sure it is',
  affects: 'What else it affects',
  ruled_out: 'What was ruled out',
};

/** The parts of a step in research, by the names that they have on the screen. */
const STEP = {
  step: 'Step in research',
  refute: 'What would refute it',
  limits: 'Limitations',
  result: 'Result',
  likelihood: 'How likely it is',
};
const asStep = (value) => {
  const [one] = Array.isArray(value) ? value : [{ is: value }];
  const is = String(one?.is ?? '').replaceAll('_', ' ');
  return [is && is[0].toUpperCase() + is.slice(1), one?.why].filter(Boolean).join('. ');
};

const ofStatement = (value) => {
  const words = asStep(value);
  return value?.[0]?.statement ? `${words} (${value[0].statement})` : words;
};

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

/** The app's own mark of who checked a note. A task can have a status too, with words of its own. */
const CHECKED = /^(?:official|not checked|working|reference)?$/;
const isMark = ({ path, was, now }) =>
  path.at(-1) === 'status' && [was, now].every((one) => CHECKED.test(String(one ?? '')));

function partOf(column, { path, was, now }) {
  if (column === 'default_layout') return layoutPart(was ?? null, now ?? null, null);
  const [key] = path;
  if (column === 'content_json' && key === 'research' && STEP[path[1]]) {
    const words = ['refute', 'limits'].includes(path[1]) ? asWords : asStep;
    const name = STEP[path[1]];
    const sides = trimmed(words(was), words(now));
    // The same again, of a statement that changed since.
    if (!sides.was && !sides.now) Object.assign(sides, { was: ofStatement(was), now: ofStatement(now) });
    return { name, ...sides, isLook: false };
  }
  const isReason = column === 'content_json' && key === 'reasons';
  const isLook = !isReason && path.some((one) => LOOKS.test(one));
  const field = path.at(-1);
  const named = () => {
    if (isReason) return REASONS[field] ?? 'Reason';
    if (column === 'content_json' && NAMES[key]) return NAMES[key];
    return field;
  };
  // What the app keeps for a look has no words that a user would know.
  if (isLook) return { name: 'Look', was: '', now: '', isLook: true };
  const name = named();
  const words = trimmed(asWords(was), asWords(now));
  // The same words with something else in them, such as a tick or a size.
  if (words.was === words.now) return { name: 'Details', was: '', now: '', isLook: false };
  return {
    name: name ? String(name).replaceAll('_', ' ') : COLUMNS[column],
    ...words,
    isLook: false,
    // Which part of which reason, so a screen that shows the reason whole can leave it out here.
    ...(isReason && path.length > 1 ? { reason: { id: path[1], part: path[2] ?? null } } : {}),
  };
}

const areFields = (...versions) => versions.every((one) => one === undefined || isPlainObject(one));

/** Each part once. Some notes hold their title or their fields twice, but two fields can also change in the same way. */
function eachOnce(found) {
  const words = ({ was, now }, own) => canonicalJson([was, now, own ?? null]);
  const others = new Set(found.filter((one) => !one.key).map((one) => words(one, one.name)));
  const kept = new Map();
  for (const { key, isRule, ...part } of found) {
    if (key && !isRule && others.has(words(part, NAMES[key] ?? part.name))) continue;
    const look = part.isLook ? [part.name, part.look ?? null] : null;
    const own = key ? [key, isRule ?? false] : (part.file ?? part.reason ?? look);
    const id = words(part, own);
    if (!kept.has(id)) kept.set(id, part);
  }
  return [...kept.values()];
}

/** Which files a loaded folder came from, which only the app reads. */
const withoutOrigin = (props) => {
  if (!isPlainObject(props)) return props;
  const { loaded: _loaded, loads: _loads, ...rest } = props;
  return rest;
};

/**
 * The parts of two versions of a note that differ. A title is stored in several places, and is one part. `revId` is the
 * change that made the newer one, when that is not the note as it is now.
 */
export function partsBetween(db, was, now, revId = null) {
  const found = [];
  const files = [was, now].map(fileOf);
  const isFile = files[0]?.mark !== files[1]?.mark;
  if (isFile)
    found.push({
      name: 'File',
      was: '',
      now: '',
      isLook: false,
      file: { id: now?.id ?? was?.id ?? null, was: files[0], now: files[1] },
    });
  for (const column of Object.keys(COLUMNS)) {
    const read = (one) => (column.endsWith('_json') ? parse(one || '{}') : one);
    const own = (one) => (column === 'properties_json' ? withoutOrigin(read(one)) : read(one));
    const [a, b] = [was?.[column], now?.[column]].map(own);
    if (column === 'properties_json' && areFields(a ?? undefined, b ?? undefined)) {
      found.push(...fieldParts(db, a ?? undefined, b ?? undefined, revId));
      continue;
    }
    const out = [];
    leaves(a ?? undefined, b ?? undefined, [], out);
    const fields = [a, b].map((one) => one?.properties ?? undefined);
    // An import can store a list or a text there. That shows like any other words.
    const hasFields = column === 'content_json' && areFields(...fields);
    if (hasFields) found.push(...fieldParts(db, ...fields, revId));
    const isOfFile = ({ path }) => isFile && column === 'content_json' && OF_FILE.has(path[0]);
    const isOwn = (one) => !isOfFile(one) && !(hasFields && one.path[0] === 'properties') && !isMark(one);
    found.push(...out.filter(isOwn).map((one) => partOf(column, one)));
  }
  return eachOnce(found);
}

const titleOf = (db, id) => (id && readRow(db, 'nodes', id)?.title) || 'Untitled';

const plainLook = (title) => ({ name: 'Layout', was: '', now: '', isLook: true, title });

/** An item that came into a note or left it. */
function placeParts(db, row) {
  if (row.table_name !== 'placements' || !['insert', 'delete'].includes(row.op)) return [];
  const kept = readRow(db, 'placements', row.record_id) ?? twoVersions(row)?.find((one) => one.child_id);
  const item = titleOf(db, kept?.child_id);
  const [was, now] = row.op === 'insert' ? ['', item] : [item, ''];
  return [{ name: 'Items', was, now, isLook: false }];
}

function rowParts(db, row) {
  if (isSettings(row)) return settingParts(row);
  if (PLACES.has(row.table_name)) return placeParts(db, row);
  if (row.table_name === 'ink_strokes') return [{ name: 'Drawing', was: '', now: '', isLook: false }];
  if (row.table_name === 'fields') return fieldRowParts(db, row);
  if (row.table_name !== 'nodes') return [];
  const versions = twoVersions(row);
  if (row.op === 'delete' && !versions?.[0]?.title) {
    return [{ name: 'Whole note', was: titleOf(db, row.record_id), now: '', isLook: false }];
  }
  // A change names only what it changed, so the item comes from the row.
  const own = (part) => {
    if (part.look?.kind === 'layout' && row.op !== 'insert') return withGoneFields(db, part, row.record_id, row.rev_id);
    return part.file ? { ...part, file: { ...part.file, id: row.record_id } } : part;
  };
  const parts = versions ? partsBetween(db, ...versions, row.rev_id).map(own) : [];
  return row.op === 'insert' ? parts.filter((one) => !one.isLook && !FILLED_IN.has(one.name)) : parts;
}

/** In how many notes a note is shown. */
const usesOf = (db, id) =>
  db.prepare('SELECT COUNT(*) FROM placements WHERE child_id = ? AND deleted_at IS NULL').pluck().get(id);

/** What the rows of one change did, by note. The rest of a long one is only counted. */
export function partsOfRows(db, rows) {
  const parts = [];
  const looks = new Set();
  const add = (part) => {
    const key = JSON.stringify([part.name, part.title, part.was, part.now, part.look, part.file]);
    if (part.isLook && looks.has(key)) return;
    looks.add(key);
    parts.push(part);
  };
  const looked = new Set();
  for (const row of rows) {
    const title = row.table_name === 'nodes' ? titleOf(db, row.record_id) : null;
    for (const part of rowParts(db, row)) {
      if (title && part.isLook) looked.add(row.record_id);
      add({ ...part, title });
    }
  }
  looksOfRows(db, rows).forEach(add);
  // Something about the look that has no words of its own.
  if (parts.length === 0 && rows.some((row) => PLACES.has(row.table_name))) parts.push(plainLook(null));
  return {
    parts: parts.slice(0, MOST_PARTS),
    more: Math.max(0, parts.length - MOST_PARTS),
    // Of two notes, one number would be true of neither.
    ...(looked.size === 1 ? { uses: usesOf(db, [...looked][0]) } : {}),
  };
}
