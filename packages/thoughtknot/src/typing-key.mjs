// The key for what the user typed and is not saved yet, which the browser keeps locked until it is (#3497). The key is
// in the encrypted vault, so nobody can read that typing without the vault, and private typing not while it is locked.
import crypto from 'node:crypto';

/** It belongs to this copy of the vault, so an export leaves it out (src/exit-hatch.mjs). */
export const TYPING_KEY = 'typing_key';

export function readTypingKey(db) {
  const read = () => db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(TYPING_KEY)?.value;
  const kept = read();
  if (kept) return kept;
  // Two windows can ask at once, and both have to get the same one.
  db.prepare('INSERT OR IGNORE INTO vault_meta (key, value) VALUES (?, ?)').run(
    TYPING_KEY,
    crypto.randomBytes(32).toString('base64'),
  );
  return read();
}
