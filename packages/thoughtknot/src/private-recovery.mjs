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
    // Any other fault, such as a file that is in use, isn't the fault of the key.
    if (err?.code === 'auth') return false;
    throw err;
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

/** A wrong passphrase or key has a code of its own. With 'auth', both apps would ask the user to sign in again. */
export async function askedForKey(run) {
  try {
    return await run();
  } catch (err) {
    throw err?.code === 'auth' ? new Refusal('wrong_key', err.message) : err;
  }
}

export function recoverPrivateNotes({ keyRing, vaultRoot, privateRoot }, { recoveryKey, newPassphrase }) {
  const dbPath = path.join(vaultRoot, 'private.sqlite');
  return keyRing.recoverAsync(recoveryKey, newPassphrase, (key) =>
    fs.existsSync(dbPath) ? opensDatabase(dbPath, key) : opensSealedFile(privateRoot, key),
  );
}
