// Files that records point to (originals, extracted text, OCR proposals): sealed at rest in both zones.
// Private files use the unlocked vault key. Research files use the research.sqlite blob key, so the vault
// key that opens the database also opens them. A legacy JSON vault has no key and keeps plain files.
import fs from 'node:fs';
import path from 'node:path';
import { sealBuffer, unsealBuffer } from './crypto-vault.mjs';
import { atomicWriteBuffer, atomicWriteJson, ensureDir, sha256Hex, slugifyStem } from './intake-validate.mjs';
import { Refusal, isPlainObject, isSafeId, isSafeRelPath, tierForZone } from './schema.mjs';

export const STORED_FILE_DIRS = Object.freeze(['media', 'notes', 'extracted', 'proposals']);
export const SEALED_SUFFIX = '.sealed.json';
const RESEARCH_AAD = 'research_file';

/** Returns the research file key, or null when the store is a legacy JSON vault with no key. */
function researchFileKey(store) {
  return store.isSqliteBacked ? store.coordinator.openResearch().subkeys.blobKey : null;
}

export function sealResearchFile(plainBuf, key, sealedRel) {
  return sealBuffer(plainBuf, key, RESEARCH_AAD, sealedRel);
}

export function unsealResearchFile(filePath, key, sealedRel) {
  return unsealBuffer(JSON.parse(fs.readFileSync(filePath, 'utf8')), key, RESEARCH_AAD, sealedRel);
}

export function isStoredFileRel(rel) {
  return isSafeRelPath(rel) && rel.includes('/') && STORED_FILE_DIRS.includes(rel.split('/')[0]);
}

/** Lists stored files under one zone folder as sorted POSIX paths, skipping hidden and half-written files. */
export function listStoredFiles(zoneDir) {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(zoneDir, rel);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name.includes('.tmp-')) continue;
      const child = path.posix.join(rel, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) out.push(child);
    }
  };
  for (const dir of STORED_FILE_DIRS) walk(dir);
  return out.sort();
}

/** Lists every stored file that a live record in this database points to. */
export function queryStoredFileRefs(studioDb) {
  const refs = new Set();
  const rows = studioDb.db
    .prepare(
      `SELECT representations AS col, json_extract(content_json, '$.representations') AS body
       FROM nodes WHERE deleted_at IS NULL`,
    )
    .all();
  for (const text of rows.flatMap((r) => [r.col, r.body])) {
    if (typeof text !== 'string' || !text.startsWith('{')) continue;
    const reps = JSON.parse(text);
    for (const rel of isPlainObject(reps) ? Object.values(reps) : []) if (isStoredFileRel(rel)) refs.add(rel);
  }
  return [...refs].sort();
}

function writeResearchFile(store, { plainRel, sealedRel, buf }) {
  const key = researchFileKey(store);
  const rel = key ? sealedRel : plainRel;
  const dest = path.join(store.zoneDir('research'), rel);
  const existed = fs.existsSync(dest);
  return {
    rel,
    existed,
    write() {
      if (key) atomicWriteJson(dest, sealResearchFile(buf, key, rel), 0o600);
      else atomicWriteBuffer(dest, buf, 0o644);
    },
  };
}

/** Stores a file under its own SHA-256. `isAgain` writes it over a copy that is there and damaged, which stays if that fails. */
export function storeAssetFile(store, zone, { sha256, filename, ext, kind, buf }, { isAgain = false } = {}) {
  if (zone === 'private') {
    const key = store.keyRing.requireKey();
    const storedName = `${sha256}${SEALED_SUFFIX}`;
    const mediaDir = path.join(store.zoneDir('private'), 'media');
    ensureDir(mediaDir, 0o700);
    const destPath = path.join(mediaDir, storedName);
    const existed = fs.existsSync(destPath);
    if (!existed || isAgain) atomicWriteJson(destPath, sealBuffer(buf, key, '_media', sha256), 0o600);
    return { rel: path.posix.join('media', storedName), existed };
  }
  const subDir = kind === 'note' ? 'notes' : 'media';
  const file = writeResearchFile(store, {
    plainRel: `${subDir}/${sha256.slice(0, 12)}-${slugifyStem(filename)}${ext}`,
    sealedRel: `${subDir}/${sha256}${SEALED_SUFFIX}`,
    buf,
  });
  if (!file.existed || isAgain) file.write();
  return { rel: file.rel, existed: file.existed };
}

export function storeExtractedTextFile(store, zone, { sha256, id, text }) {
  const buf = Buffer.from(String(text || ''), 'utf8');
  const sealedRel = `extracted/${id}.extracted${SEALED_SUFFIX}`;
  if (zone === 'private') {
    const key = store.keyRing.requireKey();
    const dest = path.join(store.zoneDir(zone), sealedRel);
    if (!fs.existsSync(dest)) atomicWriteJson(dest, sealBuffer(buf, key, 'extracted', id), 0o600);
    return sealedRel;
  }
  const file = writeResearchFile(store, { plainRel: `extracted/${sha256.slice(0, 12)}-${id}.txt`, sealedRel, buf });
  if (!file.existed) file.write();
  return file.rel;
}

/**
 * Keeps the bytes of a record's files while it is saved. The function it returns writes back any that went missing. The
 * user may empty the bin from another window at that moment, and an item removed there can have had the same file.
 */
export function holdStoredFiles(store, zone, rels) {
  const held = rels
    .filter((rel) => typeof rel === 'string' && isStoredFileRel(rel))
    .map((rel) => path.join(store.zoneDir(zone), rel))
    .filter((file) => fs.existsSync(file))
    .map((file) => ({ file, buf: fs.readFileSync(file) }));
  return () => {
    for (const { file, buf } of held) if (!fs.existsSync(file)) atomicWriteBuffer(file, buf, 0o600);
  };
}

/** Writes the OCR proposals of one record. `existed` says whether an earlier attempt had already written them. */
export function writeProposalsFile(store, zone, id, proposalPayload) {
  const buf = Buffer.from(JSON.stringify(proposalPayload, null, 2) + '\n', 'utf8');
  const sealedRel = `proposals/${id}.proposals${SEALED_SUFFIX}`;
  if (zone === 'private') {
    const dest = path.join(store.zoneDir(zone), sealedRel);
    const existed = fs.existsSync(dest);
    atomicWriteJson(dest, sealBuffer(buf, store.keyRing.requireKey(), 'proposals', id), 0o600);
    return { rel: sealedRel, existed };
  }
  const file = writeResearchFile(store, { plainRel: `proposals/${id}.proposals.json`, sealedRel, buf });
  file.write();
  return { rel: file.rel, existed: file.existed };
}

export function readProposals(store, zone, id) {
  tierForZone(zone);
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid proposal id: ${String(id)}`);
  if (zone === 'private') store.keyRing.requireKey();
  for (const rel of [`proposals/${id}.proposals${SEALED_SUFFIX}`, `proposals/${id}.proposals.json`]) {
    const buf = readStoredFile(store, zone, rel);
    if (buf) return JSON.parse(buf.toString('utf8'));
  }
  return null;
}

function unsealPrivateFile(store, rel) {
  const [dir] = rel.split('/');
  const collection = dir === 'media' || dir === 'notes' ? '_media' : dir;
  const id = path.posix.basename(rel, SEALED_SUFFIX).replace(/\.(extracted|proposals)$/, '');
  const env = JSON.parse(fs.readFileSync(path.join(store.zoneDir('private'), rel), 'utf8'));
  return unsealBuffer(env, store.keyRing.requireKey(), collection, id);
}

/**
 * Opens one stored file by the path its record holds and returns the original bytes, or null when it is missing.
 * A plain file sealed after capture keeps its recorded path and gains the sealed suffix on disk.
 */
export function readStoredFile(store, zone, rel) {
  tierForZone(zone);
  if (!isStoredFileRel(rel)) throw new Refusal('schema', `Not a stored file path: ${String(rel)}`);
  const zoneDir = store.zoneDir(zone);
  const sealedRel = rel.endsWith(SEALED_SUFFIX) ? rel : `${rel}${SEALED_SUFFIX}`;
  if (fs.existsSync(path.join(zoneDir, sealedRel))) {
    if (zone === 'private') return unsealPrivateFile(store, sealedRel);
    const key = researchFileKey(store);
    if (!key) throw new Refusal('auth', 'This file is sealed and the vault has no research key.');
    return unsealResearchFile(path.join(zoneDir, sealedRel), key, sealedRel);
  }
  if (sealedRel === rel || zone === 'private' || !fs.existsSync(path.join(zoneDir, rel))) return null;
  return fs.readFileSync(path.join(zoneDir, rel));
}

/**
 * Seals plain research files left by earlier versions. Each sealed copy is read back and compared before the
 * plain file is removed. Records keep their paths. `apply: false` only reports what would change.
 */
export function sealPlainResearchFiles(store, { apply = false } = {}) {
  const key = researchFileKey(store);
  if (!key) throw new Refusal('precondition', 'Sealing needs an encrypted research.sqlite vault.');
  const zoneDir = store.zoneDir('research');
  const plain = listStoredFiles(zoneDir).filter((rel) => !rel.endsWith(SEALED_SUFFIX));
  for (const rel of apply ? plain : []) {
    const src = path.join(zoneDir, rel);
    const sealedRel = `${rel}${SEALED_SUFFIX}`;
    const dest = path.join(zoneDir, sealedRel);
    const buf = fs.readFileSync(src);
    atomicWriteJson(dest, sealResearchFile(buf, key, sealedRel), 0o600);
    if (sha256Hex(unsealResearchFile(dest, key, sealedRel)) !== sha256Hex(buf)) {
      throw new Refusal('corrupt', `Sealed copy does not match the original, which was kept: ${rel}`);
    }
    fs.unlinkSync(src);
  }
  return { applied: apply, count: plain.length, files: plain };
}

/** Where the files of a vault are. */
export function foldersOf(studioDb) {
  const vaultRoot = path.dirname(path.resolve(studioDb.db.name));
  const zone = studioDb.privacyTier === 'tier1_private' ? 'private' : 'research';
  return { zoneDir: path.join(vaultRoot, zone), blobsDir: path.join(vaultRoot, 'blobs', zone) };
}
