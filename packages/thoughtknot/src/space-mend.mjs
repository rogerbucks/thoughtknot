// What the screens ask when the workspaces need the user (#3553): to show the recovery key once and see that it was saved,
// to take it back, and to make a damaged list again. Only for the signed-in user of the browser.
import crypto from 'node:crypto';
import { askAgain, requireAgain } from './ask-again.mjs';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { appKeyId } from './space-keys.mjs';
import { rebuildSpaceList } from './space-rebuild.mjs';
import { KEY_PARTS, isPartOf, noteKeySaved, sayAppKey, useRecoveryKey, withAppKey } from './space-recovery.mjs';

const ROUTE = '/api/host/spaces';
const SHOW = 'show the recovery key of the workspaces';
/** For who has no passkey. */
const COMMAND = 'npm run recovery-key -- show --workspaces';
/** A passkey has to be a day old, or the access code would be enough after all: with it anyone can add one. */
const MIN_AGE_MS = 24 * 60 * 60 * 1000;
const YOUNGER = `This passkey is less than a day old, so it can't show this key yet. Try tomorrow, or use the terminal: ${COMMAND}`;
const TRIES = 5;
/** What each sign-in was asked for to show that the key is saved. */
const asked = new WeakMap();

/** Only a passkey opens it: the access code is often kept in the browser, and this key opens every workspace. */
async function showKey(ctx) {
  const { req, res, sess, spaces } = ctx;
  const { proof = null, isQuestion = false } = await readJsonBody(req);
  if (isQuestion) return sendJson(res, 200, { again: await askAgain(ctx, SHOW), command: COMMAND });
  await requireAgain(ctx, SHOW, proof, { canUseCode: false, minAgeMs: MIN_AGE_MS, younger: YOUNGER });
  const part = crypto.randomInt(1, KEY_PARTS + 1);
  const key = withAppKey(spaces.app, sayAppKey);
  asked.set(sess, { part, left: TRIES });
  return sendJson(res, 200, { key, part });
}

async function checkSaved({ req, sess, spaces }) {
  const { text } = await readJsonBody(req);
  const ask = asked.get(sess);
  if (!ask || ask.left <= 0) throw new Refusal('precondition', 'Show the key again first.');
  ask.left -= 1;
  withAppKey(spaces.app, (appKey) => {
    if (!isPartOf(appKey, ask.part, text)) throw new Refusal('schema', 'That is not the same. Look at what you saved.');
    noteKeySaved(spaces.app, appKeyId(appKey));
  });
  asked.delete(sess);
}

/** What is wrong with the list or the app key now, also when it went wrong after the start. Null when nothing is. */
export function faultOf(spaces) {
  if (spaces.fault) return spaces.fault;
  try {
    spaces.list();
    return null;
  } catch (err) {
    if (err instanceof Refusal) return err;
    throw err;
  }
}

/** `{ key }` for a recovery key, `{ isNewKey }` for who has none, or nothing to make a damaged list again. */
async function mend({ req, spaces }) {
  const { key = null, isNewKey = false } = await readJsonBody(req);
  const { app, first } = spaces;
  if (!first) throw spaces.fault;
  const about = { vaultRoot: first.vaultRoot, db: first.coordinator.researchDb };
  if (key !== null) await useRecoveryKey(app, key, about);
  else if (faultOf(spaces)?.code === 'needs_repair') {
    rebuildSpaceList({ ...app, ...about, newAppKey: isNewKey === true });
  } else throw new Refusal('precondition', 'Nothing needs repair.');
  spaces.startAgain();
}

/** Returns whether it was for here. `answer` sends the list as it is now. */
export async function handleMend(ctx, answer) {
  const { method, pathname } = ctx;
  if (method !== 'POST') return false;
  if (pathname === `${ROUTE}/key`) await showKey(ctx);
  else if (pathname === `${ROUTE}/key/saved`) {
    await checkSaved(ctx);
    answer();
  } else if (pathname === `${ROUTE}/mend`) {
    await mend(ctx);
    answer();
  } else return false;
  return true;
}
