// A copy of everything in one vault as ordinary files (#3590): notes as Markdown in folders, with their files, and tables
// as CSV. It goes out as a ZIP while it is made, and nothing is put on the disk here. The Notes folder in it can be loaded
// again with Load a folder. See docs/design/export-everything.md.
import { ENDINGS, endingOf } from './media-files.mjs';
import { listFields } from './core-repo-fields.mjs';
import { bookOf } from './core-repo-formulas.mjs';
import { openBook } from '../web/field-answers.js';
import { collectionOf, placeNotes, readItems } from './export-tree.mjs';
import { createNames, joinPath, linkTo, safeName } from './export-names.mjs';
import { linkedIn, plain, pointAtFiles, topOf, wordsOf } from './export-words.mjs';
import { withoutAnswers } from './export-private.mjs';
import { boxes } from './export-boxes.mjs';
import * as lists from './export-lists.mjs';
import { timelines } from './export-timelines.mjs';
import { sha256Hex } from './intake-validate.mjs';
import { isPlainObject } from './schema.mjs';
import { isStoredFileRel, readStoredFile } from './stored-files.mjs';
import { createZip } from './zip-write.mjs';

/** A name can end in something else after a dot, such as "Plan v1.5". */
const KNOWN_ENDING = new RegExp(
  `(?:${Object.values(ENDINGS).join('|')}|.jpeg|.svg|.bmp|.tiff?|.aac|.flac)$`.replaceAll('.', '\\.'),
  'i',
);
const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const ofObject = (raw) => (isPlainObject(raw) ? raw : {});
const push = (map, key, one) => (map.has(key) ? map.get(key).push(one) : map.set(key, [one]));

/** The files that an item holds: the one that was added, and what the app read from it. */
function filesOf(node) {
  const all = { ...ofObject(node.content.representations), ...ofObject(JSON.parse(node.representations || '{}')) };
  // The text that was read from a text file can be that file itself.
  const isOwn = ([what, rel]) => what === 'original' || rel !== all.original;
  return Object.entries(all).filter((one) => typeof one[1] === 'string' && isStoredFileRel(one[1]) && isOwn(one));
}

const cameAs = ({ content, props }) =>
  endingOf(`x${content.ending ?? content.filename ?? props.intake?.original_filename ?? ''}`) ||
  (ENDINGS[content.mime] ?? '');

/** Gives every note, file and drawing its path. */
function namePaths(items, db) {
  const placements = db
    .prepare('SELECT parent_id, child_id FROM placements WHERE deleted_at IS NULL ORDER BY order_idx, rowid')
    .all();
  const { places, take } = placeNotes(items.notes, placements);
  const linked = new Set();
  const words = new Map();
  const pathOf = new Map();
  for (const node of items.notes) {
    const about = wordsOf(node);
    words.set(node.id, about);
    for (const id of linkedIn(about.parts)) linked.add(id);
  }
  const files = [];
  for (const node of items.notes) {
    const { dir, wanted } = places.get(node.id);
    for (const [what, rel] of filesOf(node)) {
      const isOwn = what === 'original';
      const ending = isOwn ? cameAs(node) : what === 'proposals' ? '.json' : '.txt';
      const bare = isOwn && wanted.toLowerCase().endsWith(ending.toLowerCase()) ? wanted.slice(0, wanted.length - ending.length) : wanted; // prettier-ignore
      const path = joinPath(dir, take(dir, isOwn ? bare || wanted : `${wanted} (${safeName(what)})`, ending));
      files.push({ node, path, rel });
      if (isOwn) pathOf.set(node.id, { path, isNote: false });
    }
  }
  return { placements, places, take, linked, words, pathOf, files };
}

const placesIn = (placements) => {
  const holders = new Map();
  for (const p of placements) push(holders, p.child_id, p.parent_id);
  return holders;
};

/** The notes as files. A file or a folder has one only when there is something to say about it. */
function noteFiles(items, named, { tags, fields }) {
  const { places, take, linked, words, pathOf } = named;
  const written = [];
  for (const node of items.notes) {
    const { dir, wanted, title, own } = places.get(node.id);
    const { parts } = words.get(node.id);
    const hasFields = fields.some((field) => lists.hasValue(node, field));
    const hasOwn = parts.length > 0 || hasFields || (tags.get(node.id)?.length ?? 0) > 0;
    const isFile = pathOf.has(node.id);
    // A folder can't keep a title that it can't be called.
    const isNeeded = isFile
      ? hasOwn
      : !own || hasOwn || linked.has(node.id) || title !== own.slice(own.lastIndexOf('/') + 1);
    if (!isNeeded) {
      pathOf.set(node.id, pathOf.get(node.id) ?? { path: own, isFolder: true });
      continue;
    }
    const name = take(dir, isFile ? `${wanted} (about)` : wanted, '.md');
    const path = joinPath(dir, name);
    if (!isFile) pathOf.set(node.id, { path, isNote: true });
    written.push({ node, dir, path, name: name.slice(0, -3), title: isFile ? '' : title, isAbout: isFile });
  }
  return written;
}

function drawingFiles(items, named, db) {
  const { places, take, pathOf } = named;
  const on = db.prepare(
    "SELECT to_id FROM edges WHERE from_id = ? AND kind = 'annotates' AND deleted_at IS NULL ORDER BY rowid LIMIT 1",
  );
  return items.ink.flatMap((ink) => {
    if (ink.isClosed) return [];
    const svg = lists.drawingOf(db, ink);
    if (!svg) return [];
    const at = places.get(on.get(ink.id)?.to_id);
    const dir = at?.dir ?? '';
    const path = joinPath(dir, take(dir, `${at?.wanted ?? 'A note'} (drawing)`, '.svg'));
    pathOf.set(ink.id, { path });
    return [{ path, date: ink.updated_at, buf: () => Buffer.from(svg) }];
  });
}

/** For a note without words whose items stand in other folders, such as a canvas: links to them, or its file is empty. */
function listElsewhere(node, path, { inside, places, pathOf }, byId) {
  if (node.isClosed || pathOf.get(node.id)?.path !== path) return '';
  const { own } = places.get(node.id);
  const isElsewhere = (id) => {
    const at = pathOf.get(id);
    return at && !at.isFolder && !byId.get(id)?.isClosed && !(own && at.path.startsWith(`${own}/`));
  };
  return [...new Set((inside.get(node.id) ?? []).map((one) => one.child_id))]
    .filter(isElsewhere)
    .map((id) => `- [${plain(byId.get(id)?.title || 'Untitled')}](${linkTo(path, pathOf.get(id).path)})`)
    .join('\n');
}

/** The tags of each note. Some are only with the note itself, and not in the table that search uses. */
function tagsOf(notes, db) {
  const open = notes.filter((one) => !one.isClosed);
  const tags = new Map(open.map(({ id, props }) => [id, new Set(Array.isArray(props.tags) ? props.tags : [])]));
  for (const { node_id: id, tag } of db.prepare('SELECT node_id, tag FROM node_tags').all()) tags.get(id)?.add(tag);
  return new Map([...tags].map(([id, set]) => [id, [...set].map(String).sort()]));
}

/** Formulas read the notes as they go out. A sum of a note that stays behind can't be worked out. */
function openBookOf(db, fields, byId) {
  const book = bookOf(db, fields);
  const insideOf = (node) => {
    const inside = book.insideOf(node)?.map((one) => byId.get(one.id) ?? one);
    return inside && !inside.some((one) => one.isClosed) ? inside : null;
  };
  return { ...book, insideOf };
}

/** Everything that goes in, in order, as `{ path, date, buf }`, with the numbers that the user is shown. */
export function planExport(vault) {
  const { studioDb } = vault.repo;
  const { db } = studioDb;
  const items = readItems(studioDb);
  const fields = listFields(db);
  openBook(openBookOf(db, fields, items.byId));
  const tags = tagsOf(items.notes, db);
  const named = namePaths(items, db);
  const { placements, places, take, words, pathOf } = named;
  const inside = Map.groupBy(placements, (one) => one.parent_id);
  const left = { locked: items.locked, gone: 0 };
  const entries = [];
  const notes = noteFiles(items, named, { tags, fields });
  const drawings = drawingFiles(items, named, db);
  const inNotes = (path) => `Notes/${path}`;

  for (const { node, dir, path, name, title } of notes) {
    const about = words.get(node.id);
    const parts = about.parts.map((part) => {
      if (typeof part === 'string') return pointAtFiles(part, path, (id) => pathOf.get(id)?.isFolder ? null : (pathOf.get(id) ?? null), left); // prettier-ignore
      const picture = about.pictures[part.picture];
      const own = KNOWN_ENDING.exec(picture.name)?.[0] ?? '';
      const bare = safeName(picture.name.slice(0, picture.name.length - own.length), 'Picture');
      const file = take(dir, bare, own || (ENDINGS[picture.mime] ?? ''));
      entries.push({ path: inNotes(joinPath(dir, file)), date: node.updated_at, buf: () => picture.buf, isFile: true });
      return `![${file.replace(/\.[^.]+$/, '')}](${linkTo('', file)})`;
    });
    const body = parts.join('\n\n') || listElsewhere(node, path, { ...named, inside }, items.byId);
    const text = topOf({ node, title, name, tags: tags.get(node.id) ?? [], fields, body });
    entries.push({ path: inNotes(path), date: node.updated_at, buf: () => Buffer.from(text) });
  }
  const files = named.files.map(({ node, path, rel }) => ({
    path: inNotes(path),
    date: node.updated_at,
    buf: () => readStoredFile(vault.store, vault.zone, rel),
    isStored: true,
    isFile: true,
    size: Number(node.content.size) || 0,
  }));
  entries.push(...files, ...drawings.map((one) => ({ ...one, path: inNotes(one.path) })));

  const titles = new Map([...items.own, ...items.comments].map((one) => [one.id, one.title || one.kind]));
  const said = (id) => (pathOf.has(id) ? inNotes(pathOf.get(id).path) : (titles.get(id) ?? ''));
  const { tables, more } = listFiles({ vault, items, fields, tags, places, placements, words, said });
  entries.push(...tables, ...more);
  const counts = {
    notes: notes.filter((one) => !one.isAbout).length,
    folders: items.notes.filter((one) => pathOf.get(one.id)?.isFolder).length,
    files: entries.filter((one) => one.isFile).length,
    drawings: drawings.length,
    tables: tables.length,
    comments: items.comments.filter((one) => !one.isClosed).length,
    bytes: files.reduce((sum, one) => sum + one.size, 0),
    ...left,
  };
  return { entries, counts, total: items.total };
}

function listFiles({ vault, items, fields, tags, places, placements, words, said }) {
  const { studioDb } = vault.repo;
  const { db } = studioDb;
  const take = createNames();
  const text = (dir, name, make) => ({
    path: `${dir}/${take(dir, name, '.csv')}`,
    buf: () => {
      const csv = make();
      return csv === null ? null : Buffer.from(csv);
    },
  });
  const byId = new Map(items.notes.map((one) => [one.id, one]));
  const inside = new Map();
  for (const p of placements)
    if (byId.has(p.child_id) && byId.has(p.parent_id)) push(inside, p.parent_id, byId.get(p.child_id));
  const tables = [];
  for (const [id, nodes] of inside) {
    const csv = lists.tableOf([...new Set(nodes)], fields);
    if (csv) tables.push(text('Tables', places.get(id).wanted, () => csv));
  }
  for (const { title, make } of lists.dataTables(db, items.byId))
    tables.push(text('Tables', safeName(title, 'Table'), make));

  const holders = placesIn(placements);
  const rows = items.notes.map((node) => {
    const { dir, own, title } = places.get(node.id);
    const at = own ? own.slice(0, Math.max(0, own.lastIndexOf('/'))) : dir;
    const alsoIn = [...new Set(holders.get(node.id) ?? [])].filter((id) => byId.has(id) && places.get(id).own !== at);
    const { tags: _tags, ...props } = node.props;
    const details = node.isClosed ? {} : { ...withoutAnswers(words.get(node.id).kept), ...withoutAnswers(props) };
    if (!node.isClosed && node.kind !== collectionOf(node)) details.type = collectionOf(node);
    return { node, path: said(node.id), title, tags: tags.get(node.id) ?? [], alsoIn: alsoIn.map(said), details };
  });
  const comments = lists.comments(studioDb, said, items.byId);
  const own = [...items.own, ...items.comments.filter((one) => !comments.ids.has(one.id))];
  const more = [
    ['All notes', lists.allNotes(rows)],
    ['Links', lists.links(studioDb, said, items.byId)],
    ['Comments', comments.text],
    ['Highlights', lists.highlights(studioDb, said, items.byId)],
    ['Boxes', boxes(studioDb, said, { byId: items.byId, placements })],
    ['Timelines', timelines(studioDb, said, items.byId)],
    ['Fields', lists.fieldList(fields)],
    ['Other records', lists.otherRecords(own)],
  ];
  return { tables, more: more.filter(([, csv]) => csv).map(([name, csv]) => text('Lists', name, () => csv)) };
}

const readMe = ({
  zone,
  day,
  counts,
  missing,
  lost,
}) => `This is a copy of everything in the ${zone === 'private' ? 'Private' : 'Research'} part of ThoughtKnot, made on ${day}.

IT IS NOT PROTECTED. Anyone who has these files can read them. Delete the copy when you no longer need it.${
  zone === 'private' ? ' Your Downloads folder may also be copied to the cloud, or to another backup.' : ''
}

Notes     Your notes as Markdown (.md), in folders, with their photos and files. Any text editor opens them.
Tables    Notes that have fields, and data tables, as CSV. Any spreadsheet opens them.
Lists     Links, comments, highlights, which box each item is in, and other details, as CSV. "All files" has the size and SHA-256 of each file.

To bring the notes into ThoughtKnot again, choose Load a folder and pick the Notes folder.

In this copy
  Notes: ${counts.notes}
  Notes that only hold others, as folders: ${counts.folders}
  Photos and files: ${counts.files - lost}
  Drawings: ${counts.drawings}
  Tables: ${counts.tables}
  Comments: ${counts.comments}

Not in this copy
  Older versions, the bin, frozen copies, and how things are laid out on the screen. Your backups have those.
  Words that you were still typing and that were not saved yet.
${counts.gone > 0 ? `  Notes that a link or a card points to, such as one in the bin: ${counts.gone}. Those links do not open.\n` : ''}${counts.locked > 0 ? `  Parts of research notes that are marked private: ${counts.locked}\n` : ''}${missing.length > 0 ? `  Files that could not be read:\n${missing.map((path) => `    ${path}`).join('\n')}\n` : ''}`;

export const exportName = (zone, now = new Date()) =>
  `ThoughtKnot ${zone === 'private' ? 'Private' : 'Research'} ${dayOf(now)}`;

/**
 * Sends the copy through `write`. `assertOpen` throws once it may not go on, such as when the vault is locked, and is
 * asked before each file. A file that can't be read is left out and named, and the rest goes on.
 */
export async function runExport(vault, { write, assertOpen, onProgress = () => {} }) {
  const now = new Date();
  const top = exportName(vault.zone, now);
  const { entries, counts } = planExport(vault);
  const zip = createZip(write);
  const [all, missing] = [[], []];
  let lost = 0;
  let at = 0;
  const add = async (path, buf, date, isPacked = false) => {
    assertOpen();
    await zip.add(`${top}/${path}`, buf, { date, isPacked });
    all.push([path, buf.length, sha256Hex(buf)]);
  };
  for (const { path, date, buf: make, isStored, isFile } of entries) {
    assertOpen();
    let buf = null;
    try {
      buf = make();
    } catch {
      // Said below, unless it is the lock that stops it.
      assertOpen();
    }
    if (buf) await add(path, buf, new Date(date ?? now), isStored);
    else {
      missing.push(path);
      if (isFile) lost += 1;
    }
    // The opened copy of a file is not left lying in memory.
    if (isStored) buf?.fill(0);
    at += 1;
    onProgress({ at, of: entries.length });
  }
  await add('Lists/All files.csv', Buffer.from(lists.allFiles(all) ?? ''), now);
  await add(
    'Read me first.txt',
    Buffer.from(readMe({ zone: vault.zone, day: dayOf(now), counts, missing, lost })),
    now,
  );
  assertOpen();
  await zip.end();
  return { counts, missing, sent: all.length };
}
