// Setting up, opening, recovering and locking private notes. For the signed-in user in the browser only, never over MCP.
import { recoverPrivateNotes } from './private-recovery.mjs';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

/** A wrong passphrase or key has a code of its own. With 'auth', both apps would ask the user to sign in again. */
export async function askedForKey(run) {
  try {
    return await run();
  } catch (err) {
    throw err?.code === 'auth' ? new Refusal('wrong_key', err.message) : err;
  }
}

const ACTIONS = Object.freeze({
  init: async (store, { passphrase }) => ({
    ...(await store.keyRing.initAsync(passphrase)),
    status: store.keyRing.status(),
  }),
  unlock: async ({ keyRing }, { recoveryKey, passphrase }) => ({
    status: recoveryKey
      ? keyRing.unlockWithRecoveryKey(recoveryKey)
      : await keyRing.unlockWithPassphraseAsync(passphrase),
  }),
  recover: async (store, body) => ({ status: await recoverPrivateNotes(store, body) }),
  lock: (store) => ({ status: store.lockPrivate() }),
});

export async function handlePrivateVaultRoutes({ req, res, method, pathname, store }) {
  const [, action] = /^\/api\/host\/vault\/(init|unlock|recover|lock)$/.exec(pathname) ?? [];
  if (method !== 'POST' || !action) return false;
  // Locking waits for nothing, also not for the rest of the request.
  const body = action === 'lock' ? null : await readJsonBody(req);
  sendJson(res, 200, await askedForKey(() => ACTIONS[action](store, body)));
  return true;
}
