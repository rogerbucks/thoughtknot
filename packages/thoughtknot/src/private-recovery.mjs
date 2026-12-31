// Opens private notes with the recovery key and a new passphrase (#3568): when the passphrase is forgotten, and also when
// the key file itself is lost. A key that doesn't open the notes changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { unsealBuffer } from './crypto-vault.mjs';
import { deriveSubkeys } from './key-ring.mjs';
import { Refusal } from './schema.mjs';
import { openEncryptedSqlite } from './sqlite-engine.mjs';

function opensDatabase(dbPath, masterKey) {
  const subkeys = deriveSubkeys(masterKey, 'tier1_private');
  try {
    openEncryptedSqlite(dbPath, subkeys.dbKeyHex, { isPrivate: true, readonly: true }).close();
    return true;
  } catch (err) {
    if (err?.isWrongKey) return false;
    // Any other fault, such as a file that is in use, isn't the fault of the key.
    if (err instanceof Refusal && err.code !== 'auth') throw err;
    throw new Refusal('unavailable', "Your private notes can't be read now. Nothing was changed. Try again.");
  } finally {
    subkeys.zeroize();
  }
}

/** Older vaults have a sealed file for each note. Null when there is none. */
function opensSealedFile(privateRoot, masterKey) {
  const files = fs.existsSync(privateRoot) ? fs.readdirSync(privateRoot, { recursive: true }) : [];
  const names = files.filter((file) => file.endsWith('.sealed.json'));
  if (names.length === 0) return null;
  // One damaged file says nothing about the key.
  return names.some((name) => {
    try {
      const sealed = JSON.parse(fs.readFileSync(path.join(privateRoot, name), 'utf8'));
      unsealBuffer(sealed, masterKey, sealed.collection, sealed.id).fill(0);
      return true;
    } catch {
      return false;
    }
  });
}

export function recoverPrivateNotes({ keyRing, vaultRoot, privateRoot }, { recoveryKey, newPassphrase }) {
  const dbPath = path.join(vaultRoot, 'private.sqlite');
  return keyRing.recoverAsync(recoveryKey, newPassphrase, (key) =>
    // Every key opens an empty file, so that says nothing about this one.
    fs.statSync(dbPath, { throwIfNoEntry: false })?.size > 0
      ? opensDatabase(dbPath, key)
      : opensSealedFile(privateRoot, key),
  );
}
