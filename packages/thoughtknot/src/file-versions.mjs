// The files that an item had before (#3509). Putting another file in the place of one leaves the earlier one where it is:
// the change log names it, so it is in the backups, emptying the bin leaves it, and Undo brings it back. Here one is
// replaced, and an earlier one is found again.
import path from 'node:path';
import { parse, twoVersions } from './core-repo-change-values.mjs';
import { assertFits, cleanName, endingOf, holdFile, kindOfFile, readFileOf } from './media-files.mjs';
import { Refusal } from './schema.mjs';
import { SEALED_SUFFIX, isStoredFileRel } from './stored-files.mjs';

/** How much of its name says which file is meant. The name is made from what is in the file. */
const MARK_LETTERS = 16;
const KIND_WORDS = { image: 'a photo', audio: 'a sound', video: 'a video', file: 'a file' };

const originalOf = (row) => {
  const { original } = parse(row?.representations || '{}') ?? {};
  return typeof original === 'string' && isStoredFileRel(original) ? original : null;
};

/** What stands for one file in an address. The same rule is in web/file-versions.js. */
const markOf = (rel) => path.posix.basename(rel).replace(SEALED_SUFFIX, '').slice(0, MARK_LETTERS);

/** The file of one version of an item, for the history: which one it is, what kind and how large. */
export function fileOf(row) {
  const rel = originalOf(row);
  if (!rel) return null;
  const { ending = '', size = 0 } = parse(row.content_json || '{}') ?? {};
  const text = typeof ending === 'string' ? endingOf(`x${ending}`).slice(1) : '';
  return { mark: markOf(rel), ending: text.toUpperCase(), size: Number(size) || 0 };
}

/** Every version of an item that names a file: as it is now, before each change, and in the copies that were kept. */
function* versionsOf(db, id) {
  yield db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
  const log = db.prepare(
    `SELECT op, diff_json FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND op <> 'purge'
       AND instr(diff_json, 'representations') ORDER BY rev_id DESC`,
  );
  for (const row of log.iterate(id)) yield* twoVersions(row) ?? [];
  for (const { node_json: kept } of db.prepare('SELECT node_json FROM baselines WHERE node_id = ?').iterate(id)) {
    yield parse(kept);
  }
  // A dated copy of a note holds the items that were in it.
  const copies = db.prepare('SELECT payload_json FROM snapshots WHERE instr(payload_json, ?)');
  for (const { payload_json: kept } of copies.iterate(JSON.stringify(id))) {
    const { nodes } = parse(kept) ?? {};
    if (Array.isArray(nodes)) yield* nodes.filter((one) => one?.id === id);
  }
}

/** The file with this mark, which has to be one that this item has or had. */
export function openVersion(vault, id, mark) {
  // Also of an item in the bin, because the history shows it.
  const node = vault.repo.studioDb.db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
  if (node) {
    for (const row of versionsOf(vault.repo.studioDb.db, id)) {
      const rel = originalOf(row);
      if (!rel || markOf(rel) !== mark) continue;
      return readFileOf(vault, {
        ...node,
        representations: row.representations,
        content_json: row.content_json ?? '{}',
      });
    }
  }
  throw new Refusal('not_found', 'This item has no such file.');
}

/** Puts another file in the place of the one that an item has. Everything else of the item stays as it is. */
export function replaceFile(vault, { id, rev, buf, name, said }, ctx) {
  const node = vault.repo.getNode(id);
  const was = node?.kind === 'media' ? originalOf(node) : null;
  if (!was) throw new Refusal('not_found', 'This item has no file.');
  if (buf.length === 0) throw new Refusal('schema', 'The file is empty.');
  const filename = cleanName(name);
  const { kind, mime, ext } = kindOfFile(buf, said);
  const content = parse(node.content_json || '{}') ?? {};
  const had = /^(image|audio|video)\//.exec(String(content.mime ?? ''))?.[1] ?? 'file';
  if (kind !== had) {
    throw new Refusal('schema', `This item is ${KIND_WORDS[had]}, and "${filename}" is not. Add it as a new item.`);
  }
  // How long it is, and what happens at which moment of it, are kept with the timeline.
  const { db } = vault.repo.studioDb;
  if (db.prepare('SELECT 1 FROM timeline_tracks WHERE audio_node_id = ? AND deleted_at IS NULL').get(id)) {
    throw new Refusal('conflict', 'This sound is on a timeline. Take it off the timeline first.');
  }
  assertFits(kind, buf.length);
  return holdFile(vault, { buf, filename, ext, kind }, (original) => {
    if (original === was) throw new Refusal('conflict', 'That is the file that is here already.');
    const { filename: _name, ...rest } = content;
    // Text that was read from the earlier file is not in this one.
    const patch = {
      representations: { original },
      // The log keeps only what differs. With the mark that is always the content as well, so the history knows what
      // kind of file each one is, also when both are the same size.
      content_json: { ...rest, ending: endingOf(filename) || ext, mime, size: buf.length, mark: markOf(original) },
    };
    return vault.repo.updateNode(id, rev, patch, ctx);
  });
}
