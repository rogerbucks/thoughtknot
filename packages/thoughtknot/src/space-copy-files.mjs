// The files of notes that are copied to another workspace (#3553, step 8). Each is opened in memory and sealed again with the
// key of the other one. It is never on the disk in plain form.
import path from 'node:path';
import { sha256Hex } from './intake-validate.mjs';
import { removeUnlessUsed } from './core-repo-bin-empty.mjs';
import { Refusal } from './schema.mjs';
import {
  SEALED_SUFFIX,
  readStoredFile,
  storeAssetFile,
  storeExtractedTextFile,
  writeProposalsFile,
} from './stored-files.mjs';

const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

function readOrNull(store, zone, rel) {
  try {
    return readStoredFile(store, zone, rel);
  } catch (err) {
    if (err instanceof Refusal && ['locked', 'auth'].includes(err.code)) throw err;
    // Damaged, so it can't be opened in the original either.
    return null;
  }
}

/** Where a file goes there, and what writes it. A text or a proposal is named after its note. */
function placeOf({ store, zone }, rel, buf, ids) {
  const sha256 = sha256Hex(buf);
  const [dir, name] = [path.posix.dirname(rel), path.posix.basename(rel)];
  if (dir === 'extracted' || dir === 'proposals') {
    const old = name.replace(SEALED_SUFFIX, '').replace(/\.(?:extracted|proposals\.json|proposals|txt)$/, '');
    const id = ids.get(old) ?? old;
    const nameWith = (one) => `${dir}/${one}.${dir}${SEALED_SUFFIX}`;
    const write = (one) =>
      dir === 'extracted'
        ? storeExtractedTextFile(store, zone, { sha256, id: one, text: buf.toString('utf8') })
        : writeProposalsFile(store, zone, one, JSON.parse(buf.toString('utf8'))).rel;
    const there = readOrNull(store, zone, nameWith(id));
    const isFree = !there || there.equals(buf);
    const chosen = isFree ? id : `${id}-${sha256.slice(0, 12)}`;
    return { rel: nameWith(chosen), write: () => write(chosen) };
  }
  const file = { sha256, filename: name, ext: '', kind: dir === 'notes' ? 'note' : 'media', buf };
  const known = `${zone === 'private' ? 'media' : dir}/${sha256}${SEALED_SUFFIX}`;
  return {
    rel: known,
    write() {
      const stored = storeAssetFile(store, zone, file);
      const isWhole = !stored.existed || readOrNull(store, zone, stored.rel)?.equals(buf);
      return isWhole ? stored.rel : storeAssetFile(store, zone, file, { isAgain: true }).rel;
    },
  };
}

/** Copies each file and reads it back. Returns the new name of each, and what to call once the notes that use them are there. */
export async function copyFiles(from, to, rels, ids) {
  const files = new Map();
  const kept = [];
  const missing = [];
  for (const rel of rels) {
    const buf = readOrNull(from.store, from.zone, rel);
    if (!buf) {
      missing.push(rel);
      continue;
    }
    const place = placeOf(to, rel, buf, ids);
    // First, so that a file whose notes never come is removed the next time that files are.
    kept.push(removeUnlessUsed(to.db, place.rel));
    const stored = place.write();
    const back = readOrNull(to.store, to.zone, stored);
    if (!isSameFile(rel, back, buf)) throw new Refusal('internal', 'A file could not be copied. Nothing was changed.');
    files.set(rel, stored);
    await breathe();
  }
  return { files, missing, keepAll: () => kept.forEach((keep) => keep()) };
}

/** A proposal is written by its values, so there its values are compared. */
function isSameFile(rel, back, buf) {
  if (!back) return false;
  if (!rel.startsWith('proposals/')) return back.equals(buf);
  return JSON.stringify(JSON.parse(back.toString('utf8'))) === JSON.stringify(JSON.parse(buf.toString('utf8')));
}
