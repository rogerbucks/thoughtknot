// A workspace with only private notes (#3553, step 7). Its name is private too, so it is in the private database and nowhere
// else: while the notes are locked, nothing on the disk or on the screen says what they are about. It has a research database as
// well, with no notes in it, for what the app itself has to remember.
import { askedForKey } from './server-private-routes.mjs';
import { assertPassphrase } from './crypto-vault.mjs';
import { Refusal } from './schema.mjs';
import { PRIVATE_NAME_KEY } from './space-files.mjs';
import { cleanName, createSpace } from './spaces.mjs';

export const isPrivateOnly = (entry) => !entry.holds.includes('research');

function setPrivateName({ db }, name) {
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(PRIVATE_NAME_KEY, name);
}

/** The names that can be read now, by code: of those whose private notes are open. */
export function readPrivateNames(spaces, list) {
  const names = new Map();
  for (const code of spaces.openPrivateCodes()) {
    const entry = list.spaces.find((one) => one.code === code);
    const db = entry && isPrivateOnly(entry) ? spaces.open.get(code)?.parts.coordinator.privateDb : null;
    if (db) names.set(code, db.meta()[PRIVATE_NAME_KEY] ?? null);
  }
  return names;
}

export async function renamePrivate(spaces, code, rawName) {
  const name = cleanName(rawName);
  await spaces.run(code, ({ coordinator }) => {
    if (!coordinator.privateDb)
      throw new Refusal('precondition', 'Unlock its private notes first, then change the name.');
    setPrivateName(coordinator.privateDb, name);
  });
}

/** Makes one and opens its notes, because only then there is a place for the name. Returns the key to show once. */
export async function createPrivateOnly(spaces, { name: rawName, passphrase, sess }) {
  const name = cleanName(rawName);
  await askedForKey(async () => assertPassphrase(passphrase));
  await spaces.saveFirst.beforeOpening(sess, null);
  const { code } = createSpace({ ...spaces.app, name, kind: 'private' });
  try {
    const recoveryKey = await spaces.run(code, async ({ store, coordinator }) => {
      const made = await store.keyRing.initAsync(passphrase);
      setPrivateName(coordinator.privateDb, name);
      return made.recoveryKey;
    });
    return { code, recoveryKey };
  } catch (err) {
    spaces.removeUnfinished(code);
    throw err;
  }
}

/** The page asks for research notes in many places, and hears that there are none. Nothing is ever saved there. */
export function assertNoResearch(entry, { method, pathname }) {
  if (!isPrivateOnly(entry) || method === 'GET') return;
  if (/^\/api\/(?:core|zones)\/research\/|^\/api\/thoughtknot\//.test(pathname))
    throw new Refusal('precondition', 'This workspace has only private notes.');
}
