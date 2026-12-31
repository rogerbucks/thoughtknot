// Asks the signed-in user for their passkey again, before something that a stranger at an open window must not do (#3553):
// giving an assistant more, or showing the recovery key. An answer is good for one thing, in one sign-in, once.
import crypto from 'node:crypto';
import { Refusal, isPlainObject } from './schema.mjs';
import { timingSafeEqualStr } from './http-guards.mjs';

/** A sign-in is known by its token, which only its own pages have. */
const kindOf = ({ sess }, what) => `again:${crypto.createHash('sha256').update(`${sess.csrf} ${what}`).digest('hex')}`;

/** What the browser needs to ask for the passkey. `what` says what for. Null when there is none to ask for. */
export async function askAgain(ctx, what) {
  const { req, passkeyAuth } = ctx;
  const { supported, hasPasskeys } = passkeyAuth.getStatus(req);
  if (!supported || !hasPasskeys) return null;
  return passkeyAuth.createLoginOptions(req, kindOf(ctx, what));
}

/**
 * Refuses unless `proof` is the answer to that question: `{ challengeId, response }`, or `{ secret }` with the access code
 * where `canUseCode`. Wrong codes count as failed sign-ins. A passkey younger than `minAgeMs` is refused, because who knows
 * the code can add one, sign out and sign in with it. `younger` says what to do then.
 */
export async function requireAgain(ctx, what, proof, { canUseCode = true, minAgeMs = 0, younger = '' } = {}) {
  const { req, passkeyAuth, accessSecret, loginLimiter } = ctx;
  if (isPlainObject(proof) && proof.challengeId) {
    let found;
    try {
      found = await passkeyAuth.verifyLogin(proof, kindOf(ctx, what));
    } catch (err) {
      // They are still signed in, so this must not look like a sign-in that ended.
      if (err instanceof Refusal) throw new Refusal('ask_again', err.message);
      throw err;
    }
    // Whoever is at an open window could add one of their own first. One without a date counts as new.
    const madeAt = found.registeredAt > 0 ? found.registeredAt : Infinity;
    if (madeAt >= ctx.sess.startedAt) {
      throw new Refusal('ask_again', 'This passkey is new. Sign out, sign in again, and try once more.');
    }
    if (Date.now() - madeAt < minAgeMs) throw new Refusal('ask_again', younger);
    return;
  }
  if (!canUseCode) throw new Refusal('ask_again', 'This needs your passkey.');
  if (!isPlainObject(proof) || typeof proof.secret !== 'string') throw new Refusal('ask_again', 'Show that it is you.');
  loginLimiter?.check(req);
  if (!timingSafeEqualStr(proof.secret, accessSecret)) {
    loginLimiter?.recordFailure(req);
    throw new Refusal('ask_again', 'That is not the access code.');
  }
  loginLimiter?.recordSuccess(req);
}
