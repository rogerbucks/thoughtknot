// Opens feeds.sqlite, the linked file beside the vault that holds public lists such as CVEs (#3342).
// It is not part of the vault: backups leave it out, and a damaged file is thrown away and downloaded again.
// Nothing a person writes is kept here. What they save from a list becomes a record in the vault.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureFeedSchema } from './feed-store.mjs';
import { Refusal } from './schema.mjs';
import { openEncryptedSqlite } from './sqlite-engine.mjs';

export const FEED_FILE_NAME = 'feeds.sqlite';

function deriveFeedKeyHex(blobKey) {
  const key = crypto.hkdfSync('sha256', blobKey, Buffer.alloc(0), Buffer.from('thoughtknot:feeds:db_key:v1'), 32);
  return Buffer.from(key).toString('hex');
}

/** SQLite's words for a file that is damaged or was written with another key. A busy or full disk is neither. */
const isUnreadable = (err) => /not a database|malformed|file is encrypted/i.test(String(err?.message || ''));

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
  try {
    return openAndPrepare(file, keyHex, readonly);
  } catch (err) {
    if (readonly || !isUnreadable(err)) throw err;
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
    return create ? openAndPrepare(file, keyHex, readonly) : null;
  }
}

/** Whether this vault can have a linked file. A legacy JSON vault has no key to protect it with. */
export const canHaveFeedFile = (store) => Boolean(store?.isSqliteBacked && store.coordinator);

/** Runs `fn` with the vault's linked file, then closes it. `fn` gets null when there is no file. */
export function withFeedFile(store, fn, { create = false } = {}) {
  if (!canHaveFeedFile(store)) return fn(null);
  const { coordinator } = store;
  const db = openFeedFile({
    vaultRoot: coordinator.vaultRoot,
    blobKey: coordinator.openResearch().subkeys.blobKey,
    create: create && !coordinator.readOnly,
    readonly: coordinator.readOnly,
  });
  let result;
  try {
    result = fn(db);
  } catch (err) {
    db?.close();
    throw err;
  }
  if (typeof result?.then === 'function') return result.finally(() => db?.close());
  db?.close();
  return result;
}
