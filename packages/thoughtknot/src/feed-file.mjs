// Opens feeds.sqlite, the linked file beside the vault that holds public lists such as CVEs (#3342).
// It is not part of the vault: backups leave it out, and a damaged file is thrown away and downloaded again.
// Nothing a person writes is kept here. What they save from a list becomes a record in the vault.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureFeedSchema, listEnabledSources, setFeedState } from './feed-store.mjs';
import { Refusal } from './schema.mjs';
import { openEncryptedSqlite } from './sqlite-engine.mjs';

export const FEED_FILE_NAME = 'feeds.sqlite';

function deriveFeedKeyHex(blobKey) {
  const key = crypto.hkdfSync('sha256', blobKey, Buffer.alloc(0), Buffer.from('thoughtknot:feeds:db_key:v1'), 32);
  return Buffer.from(key).toString('hex');
}

/** SQLite's words for a file that is damaged or was written with another key. A busy or full disk is neither. */
export const isFeedFileDamaged = (err) =>
  /^SQLITE_(CORRUPT|NOTADB)/.test(String(err?.code || '')) ||
  /not a database|disk image is malformed|file is encrypted/i.test(String(err?.message || ''));

const inodeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.ino;

/** Removes a damaged file, unless another program has already put a new one in its place. */
function removeDamagedFile(file, inode) {
  if (inodeOf(file) !== inode) return;
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
}

function openAndPrepare(file, keyHex, readonly) {
  const db = openEncryptedSqlite(file, keyHex, { readonly });
  try {
    if (!readonly) ensureFeedSchema(db);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

/** Opens the linked file. Returns null when there is none yet and `create` is false. The caller closes it. */
export function openFeedFile({ vaultRoot, blobKey, create = false, readonly = false }) {
  if (!Buffer.isBuffer(blobKey)) throw new Refusal('precondition', 'Lists need an encrypted research vault.');
  const file = path.join(path.resolve(vaultRoot), FEED_FILE_NAME);
  if (!fs.existsSync(file) && (!create || readonly)) return null;
  const keyHex = deriveFeedKeyHex(blobKey);
  const inode = inodeOf(file);
  try {
    return openAndPrepare(file, keyHex, readonly);
  } catch (err) {
    if (readonly || !isFeedFileDamaged(err)) throw err;
    removeDamagedFile(file, inode);
    return create ? openAndPrepare(file, keyHex, readonly) : null;
  }
}

/** Whether this vault can have a linked file. A legacy JSON vault has no key to protect it with. */
export const canHaveFeedFile = (store) => Boolean(store?.isSqliteBacked && store.coordinator);

/** Damage can sit deep in the file and only show later. Starts a new file and queues the same lists again. */
function replaceDamagedFile(db, opts, inode) {
  let sources = [];
  try {
    sources = listEnabledSources(db);
  } catch {
    // That part is damaged too, so a person has to start the download again.
  }
  db.close();
  removeDamagedFile(path.join(path.resolve(opts.vaultRoot), FEED_FILE_NAME), inode);
  if (sources.length === 0) return;
  const fresh = openFeedFile({ ...opts, create: true });
  try {
    const last_try_at = new Date().toISOString();
    for (const source of sources) setFeedState(fresh, source, { enabled: true, status: 'queued', last_try_at });
  } finally {
    fresh.close();
  }
}

/**
 * Runs `fn` with the vault's linked file, then closes it. `fn` gets null when there is no file. When the file turns
 * out to be damaged, it is replaced and `fn` runs once more, so `fn` must be safe to run twice.
 */
export function withFeedFile(store, fn, { create = false } = {}) {
  if (!canHaveFeedFile(store)) return fn(null);
  const { coordinator } = store;
  const opts = {
    vaultRoot: coordinator.vaultRoot,
    blobKey: coordinator.openResearch().subkeys.blobKey,
    create: create && !coordinator.readOnly,
    readonly: coordinator.readOnly,
  };
  const attempt = (retry) => {
    const db = openFeedFile(opts);
    const inode = db ? inodeOf(path.join(path.resolve(opts.vaultRoot), FEED_FILE_NAME)) : undefined;
    const fail = (err) => {
      if (db && retry && !opts.readonly && isFeedFileDamaged(err)) {
        replaceDamagedFile(db, opts, inode);
        return attempt(false);
      }
      db?.close();
      throw err;
    };
    let result;
    try {
      result = fn(db);
    } catch (err) {
      return fail(err);
    }
    if (typeof result?.then !== 'function') {
      db?.close();
      return result;
    }
    return result.then((value) => {
      db?.close();
      return value;
    }, fail);
  };
  return attempt(true);
}
