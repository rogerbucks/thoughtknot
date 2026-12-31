// Photos, sounds, videos and other files that the user puts in a note (#3345). There is one way to keep a file: sealed,
// as in src/stored-files.mjs, with the item that holds it naming it in `representations.original`. So backups, emptying
// the bin and going back to an older version treat it as they treat a file from the inbox.
import path from 'node:path';
import { Refusal, isPlainObject } from './schema.mjs';
import { sha256Hex } from './intake-validate.mjs';
import { removeUnlessUsed, removeWaitingFiles } from './core-repo-bin-empty.mjs';
import { SEALED_SUFFIX, isStoredFileRel, readStoredFile, storeAssetFile } from './stored-files.mjs';

const MB = 1024 * 1024;
/** The most a file can be, by what it is. The whole file is sealed and opened in memory, so this is also for speed. */
export const FILE_LIMITS = Object.freeze({ image: 25 * MB, audio: 50 * MB, video: 100 * MB, file: 25 * MB });
export const LARGEST_FILE = Math.max(...Object.values(FILE_LIMITS));
const NAMES = Object.freeze({ image: 'A photo', audio: 'A sound', video: 'A video', file: 'A file' });
/** How long an opened file stays in memory. A player asks for a sound or a video in many small parts. */
const OPEN_MS = 30_000;
/** How much of them stays there in all. */
const MOST_HELD = 200 * MB;

/** The ending for a kind of file whose own name is not known. */
export const ENDINGS = Object.freeze({
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
});

const ascii = (buf, from, to) => buf.toString('latin1', from, to);
/** An MP4 and its relatives name what they are at the start. */
const FTYP = Object.freeze({
  'M4A ': ['audio', 'audio/mp4', '.m4a'],
  'M4B ': ['audio', 'audio/mp4', '.m4a'],
  avif: ['image', 'image/avif', '.avif'],
  heic: ['image', 'image/heic', '.heic'],
  heix: ['image', 'image/heic', '.heic'],
  mif1: ['image', 'image/heic', '.heic'],
  'qt  ': ['video', 'video/quicktime', '.mov'],
});

/**
 * What a file is, from its own first bytes. The name and what the browser says are not trusted, because a page with a
 * script in it can be called a photo. Anything that isn't known is only ever offered to save.
 */
export function kindOfFile(buf, said = '') {
  const is = (kind, mime, ext) => ({ kind, mime, ext });
  const at = (text, from = 0) => ascii(buf, from, from + text.length) === text;
  if (at('\x89PNG\r\n\x1a\n')) return is('image', 'image/png', '.png');
  if (at('\xff\xd8\xff')) return is('image', 'image/jpeg', '.jpg');
  if (at('GIF87a') || at('GIF89a')) return is('image', 'image/gif', '.gif');
  if (at('RIFF') && at('WEBP', 8)) return is('image', 'image/webp', '.webp');
  if (at('RIFF') && at('WAVE', 8)) return is('audio', 'audio/wav', '.wav');
  // The same box can hold a sound or a video, and then only the browser that made it says which.
  const isSound = said.startsWith('audio/');
  if (at('ftyp', 4)) {
    const own = FTYP[ascii(buf, 8, 12)];
    if (own) return is(...own);
    return isSound ? is('audio', 'audio/mp4', '.m4a') : is('video', 'video/mp4', '.mp4');
  }
  if (at('\x1a\x45\xdf\xa3')) {
    return isSound ? is('audio', 'audio/webm', '.webm') : is('video', 'video/webm', '.webm');
  }
  if (at('OggS'))
    return said.startsWith('video/') ? is('video', 'video/ogg', '.ogv') : is('audio', 'audio/ogg', '.ogg');
  if (at('fLaC')) return is('audio', 'audio/flac', '.flac');
  if (at('ID3')) return is('audio', 'audio/mpeg', '.mp3');
  if (buf[0] === 0xff && [0xf1, 0xf9].includes(buf[1])) return is('audio', 'audio/aac', '.aac');
  if (buf[0] === 0xff && (buf[1] & 0xe6) === 0xe2) return is('audio', 'audio/mpeg', '.mp3');
  if (at('%PDF-')) return is('file', 'application/pdf', '.pdf');
  return is('file', 'application/octet-stream', '');
}

/** The name without folders and without characters that a header or a page could read as something else. */
export function cleanName(raw) {
  const name = path.posix.basename(String(raw || '').replaceAll('\\', '/'));
  // By whole characters. Half of one can't be put in a header.
  const clean = [...name].filter((c) => !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(c)).slice(0, 200);
  return clean.join('').trim() || 'file';
}

/** The ending of a name, such as ".docx", or nothing where what follows the dot is more of the name. */
export const endingOf = (name) => /[^.](\.[a-z0-9]{1,8})$/i.exec(String(name ?? ''))?.[1] ?? '';

/** What a file is called when it is saved: the title that its item has now, with the ending that the file came with. */
function nameToSave(node, ending) {
  const title = cleanName(String(node.title ?? '').replace(/[\\/]/g, '-'));
  return title.toLowerCase().endsWith(ending.toLowerCase()) ? title : `${title}${ending}`;
}

/** Stores the bytes. A copy that is there already is read back, because it can be damaged. */
function storeBytes(vault, file) {
  const { rel, existed } = storeAssetFile(vault.store, vault.zone, file);
  if (!existed) return rel;
  try {
    if (sha256Hex(readStoredFile(vault.store, vault.zone, rel)) === file.sha256) return rel;
  } catch {
    // It can't be opened, so it is written again too.
  }
  return storeAssetFile(vault.store, vault.zone, file, { isAgain: true }).rel;
}

export function assertFits(kind, size) {
  if (size <= FILE_LIMITS[kind]) return;
  const most = FILE_LIMITS[kind] / MB;
  throw new Refusal('too_big', `${NAMES[kind]} can be up to ${most} MB. This one is ${Math.ceil(size / MB)} MB.`);
}

/** The item that this same file made before, when the page sends it again because the answer got lost, or null. */
export function keptBefore({ store, zone, repo }, id, buf) {
  const node = id ? repo.getNode(id, { includeDeleted: true }) : null;
  if (!node) return null;
  const { original } = JSON.parse(node.representations || '{}');
  const was = isStoredFileRel(original) ? readStoredFile(store, zone, original) : null;
  if (!was?.equals(buf)) {
    throw new Refusal('conflict', 'Another item has the id that was sent with this file.');
  }
  if (node.deleted_at) throw new Refusal('conflict', 'This file was stored before, and is in the Bin now.');
  return node;
}

/** Stores a file for the item that `give` names it in. Without the item nothing would say that the file is used. */
export function holdFile(vault, { buf, filename, ext, kind }, give) {
  const sha256 = sha256Hex(buf);
  const file = { sha256, filename, ext, kind, buf };
  const { studioDb } = vault.repo;
  // First, so that this fails before anything is stored if the vault was locked while the file was sent.
  const isKept = removeUnlessUsed(studioDb, `media/${sha256}${SEALED_SUFFIX}`);
  let node;
  try {
    node = give(storeBytes(vault, file));
  } catch (err) {
    try {
      const { store, zone } = vault;
      const blobsDir = path.join(store.vaultRoot, 'blobs', zone);
      removeWaitingFiles(studioDb, { zoneDir: store.zoneDir(zone), blobsDir });
    } catch {
      // It is on the list, so it goes the next time.
    }
    throw err;
  }
  // Emptying the bin from another window can have removed the file just before its item was there.
  storeBytes(vault, file);
  try {
    isKept();
  } catch {
    // It stays on the list, and is not removed while an item uses it.
  }
  return node;
}

/** Keeps a file and makes the item that holds it. */
export function keepFile(vault, { buf, name, said, topic, context = null, id, properties }, ctx) {
  if (buf.length === 0) throw new Refusal('schema', 'The file is empty.');
  const filename = cleanName(name);
  const { kind, mime, ext } = kindOfFile(buf, said);
  assertFits(kind, buf.length);
  const ending = endingOf(filename);
  return holdFile(vault, { buf, filename, ext, kind }, (original) =>
    vault.repo.createNode(
      {
        id,
        properties_json: properties,
        role: 'element',
        kind: 'media',
        title: filename.slice(0, filename.length - ending.length) || filename,
        topic,
        context_id: context,
        representations: { original },
        // Not the name, which would stay here when the user gives the item another one.
        content_json: { ending: ending || ext, mime, size: buf.length },
      },
      ctx,
    ),
  );
}

const opened = new Map();

function forget(key) {
  const one = opened.get(key);
  if (!one) return;
  clearTimeout(one.timer);
  opened.delete(key);
  // What was private is not left lying in memory.
  one.buf.fill(0);
}

/** Forgets every opened file, or those of one vault. */
export function forgetFiles(store, zone = null) {
  for (const [key, one] of opened) if (one.store === store && (!zone || one.zone === zone)) forget(key);
}

/** The bytes of the file that an item holds, with what it is. */
export const openFile = (vault, id) => readFileOf(vault, vault.repo.getNode(id));

/** The same for one version of an item. */
export function readFileOf({ store, zone }, node) {
  const parse = (text) => (typeof text === 'string' ? JSON.parse(text || '{}') : (text ?? {}));
  const rel = node && parse(node.representations).original;
  if (typeof rel !== 'string' || !isStoredFileRel(rel)) throw new Refusal('not_found', 'This item has no file.');
  const key = `${store.vaultRoot}|${zone}|${rel}`;
  let one = opened.get(key);
  if (!one) {
    const buf = readStoredFile(store, zone, rel);
    if (!buf) throw new Refusal('not_found', "The file of this item can't be found.");
    one = { store, zone, buf };
    // The oldest are let go of first, because videos are large.
    let held = buf.length + [...opened.values()].reduce((sum, other) => sum + other.buf.length, 0);
    for (const [other, { buf: old }] of [...opened]) {
      if (held <= MOST_HELD) break;
      held -= old.length;
      forget(other);
    }
    opened.set(key, one);
  }
  clearTimeout(one.timer);
  one.timer = setTimeout(() => forget(key), OPEN_MS);
  one.timer.unref?.();
  const content = parse(node.content_json);
  const intake = parse(node.properties_json)?.intake;
  const what = kindOfFile(one.buf, String(content.mime ?? ''));
  const came = content.ending ?? content.filename ?? (isPlainObject(intake) ? intake.original_filename : null);
  const ending = endingOf(`x${came ?? ''}`) || what.ext;
  return { buf: one.buf, filename: nameToSave(node, ending), ...what };
}
