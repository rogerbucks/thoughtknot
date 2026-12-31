// WebAuthn Passkeys authentication, registration, and HTTP route handlers.
// Single-use in-memory challenge store (5-min TTL) + @simplewebauthn/server verification.
import crypto from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  getDefaultSupportedAlgorithmIDs,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { askAgain, requireAgain } from './ask-again.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { MAX_CHALLENGES, createLoginRateLimiter, sweepAndCapMap } from './http-guards.mjs';
import {
  AAGUID_LABELS,
  CHALLENGE_TTL_MS,
  PASSKEYS_FILENAME,
  PasskeyStore,
  RP_NAME,
  ZERO_AAGUID,
  defaultPasskeyName,
  isValidBase64Url,
  lookupProviderLabel,
  resolveWebAuthnContext,
} from './passkey-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export {
  AAGUID_LABELS,
  PASSKEYS_FILENAME,
  PasskeyStore,
  RP_NAME,
  ZERO_AAGUID,
  isValidBase64Url,
  lookupProviderLabel,
  resolveWebAuthnContext,
};

export class PasskeyAuthService {
  constructor({ configDir, ttlMs = CHALLENGE_TTL_MS, optionsRateMax = 20 } = {}) {
    this.store = new PasskeyStore(configDir);
    this.ttlMs = ttlMs;
    this.challenges = new Map();
    this._optionsLimiter = createLoginRateLimiter({
      maxAttempts: optionsRateMax,
      windowMs: 60_000,
      baseLockoutMs: 15_000,
    });
  }

  _pruneExpired(now = Date.now()) {
    for (const [id, entry] of this.challenges.entries()) {
      if (entry.expiresAt <= now) this.challenges.delete(id);
    }
  }

  _storeChallenge(payload) {
    const now = Date.now();
    sweepAndCapMap(this.challenges, MAX_CHALLENGES, (entry) => !entry || entry.expiresAt <= now);
    const challengeId = crypto.randomBytes(24).toString('base64url');
    this.challenges.set(challengeId, { ...payload, expiresAt: now + this.ttlMs });
    return challengeId;
  }

  _consumeChallenge(challengeId, expectedKind) {
    if (typeof challengeId !== 'string' || !challengeId) {
      throw new Refusal('auth', 'Missing passkey challenge ID.');
    }
    const entry = this.challenges.get(challengeId);
    this.challenges.delete(challengeId);
    if (!entry || entry.expiresAt <= Date.now() || entry.kind !== expectedKind) {
      throw new Refusal('auth', 'Passkey challenge expired or already used.');
    }
    return entry;
  }

  getStatus(req) {
    const ctx = resolveWebAuthnContext(req);
    const count = this.store.count();
    return {
      supported: ctx.supported,
      ...(ctx.reason ? { reason: ctx.reason } : {}),
      ...(ctx.rpId ? { rpId: ctx.rpId } : {}),
      hasPasskeys: count > 0,
      count,
    };
  }

  /** `kind` keeps an answer to one question from being used for another. */
  async createLoginOptions(req, kind = 'login') {
    const ctx = resolveWebAuthnContext(req);
    if (!ctx.supported) throw new Refusal('schema', ctx.reason);
    const options = await generateAuthenticationOptions({
      rpID: ctx.rpId,
      allowCredentials: [],
      userVerification: 'required',
    });
    const challengeId = this._storeChallenge({
      challenge: options.challenge,
      expectedOrigin: ctx.origin,
      expectedRpId: ctx.rpId,
      expectedUserVerification: 'required',
      kind,
    });
    return { challengeId, options };
  }

  async verifyLogin({ challengeId, response }, kind = 'login') {
    const stored = this._consumeChallenge(challengeId, kind);
    if (!isPlainObject(response) || typeof response.id !== 'string' || !response.id) {
      throw new Refusal('schema', 'Invalid passkey authentication response.');
    }
    const cred = this.store.findById(response.id);
    if (!cred) throw new Refusal('not_found', 'Passkey not found.');
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: stored.challenge,
        expectedOrigin: stored.expectedOrigin,
        expectedRPID: stored.expectedRpId,
        credential: {
          id: cred.id,
          publicKey: Buffer.from(cred.credentialPublicKey, 'base64url'),
          counter: Number(cred.counter || 0),
          transports: Array.isArray(cred.transports) ? cred.transports : undefined,
        },
        requireUserVerification: true,
      });
    } catch {
      throw new Refusal('auth', 'Passkey verification failed.');
    }
    if (!verification.verified) throw new Refusal('auth', 'Passkey verification failed.');
    this.store.recordUse(cred.id, verification.authenticationInfo.newCounter);
    this._optionsLimiter.reset();
    return { verified: true, credentialId: cred.id, registeredAt: cred.registeredAt };
  }

  async createRegistrationOptions(req) {
    const ctx = resolveWebAuthnContext(req);
    if (!ctx.supported) throw new Refusal('schema', ctx.reason);
    const state = this.store.getState();
    const supportedAlgorithmIDs = getDefaultSupportedAlgorithmIDs();
    const excludeCredentials = state.credentials.map((c) => ({
      id: c.id,
      ...(Array.isArray(c.transports) && c.transports.length ? { transports: c.transports } : {}),
    }));
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: ctx.rpId,
      userName: state.userName,
      userDisplayName: state.userDisplayName,
      userID: new Uint8Array(Buffer.from(state.userId, 'base64url')),
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required',
      },
      supportedAlgorithmIDs,
    });
    const challengeId = this._storeChallenge({
      challenge: options.challenge,
      expectedOrigin: ctx.origin,
      expectedRpId: ctx.rpId,
      expectedUserVerification: 'required',
      supportedAlgorithmIDs,
      kind: 'register',
    });
    return { challengeId, options };
  }

  async verifyRegistration({ challengeId, response, name }) {
    const stored = this._consumeChallenge(challengeId, 'register');
    if (!isPlainObject(response) || typeof response.id !== 'string' || !response.id) {
      throw new Refusal('schema', 'Invalid passkey registration response.');
    }
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: stored.challenge,
        expectedOrigin: stored.expectedOrigin,
        expectedRPID: stored.expectedRpId,
        requireUserPresence: true,
        requireUserVerification: true,
        supportedAlgorithmIDs: stored.supportedAlgorithmIDs,
      });
    } catch {
      throw new Refusal('auth', 'Passkey registration verification failed.');
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new Refusal('auth', 'Passkey registration verification failed.');
    }
    const info = verification.registrationInfo;
    const aaguid = info.aaguid || ZERO_AAGUID;
    const customName = typeof name === 'string' ? name.trim().slice(0, 80) : '';
    const transports = Array.isArray(response.response?.transports)
      ? response.response.transports.filter((t) => typeof t === 'string')
      : [];
    const saved = this.store.add({
      id: info.credential.id,
      passkeyUserId: this.store.getState().userId,
      credentialPublicKey: Buffer.from(info.credential.publicKey).toString('base64url'),
      credentialType: info.credentialType || 'public-key',
      credentialDeviceType: info.credentialDeviceType || 'singleDevice',
      credentialBackedUp: Boolean(info.credentialBackedUp),
      aaguid,
      name: customName || defaultPasskeyName(aaguid),
      transports,
      registeredAt: Date.now(),
      lastUsedAt: null,
      counter: Number(info.credential.counter || 0),
    });
    return { ok: true, credential: saved };
  }

  listCredentials(req) {
    const ctx = resolveWebAuthnContext(req);
    const state = this.store.getState();
    return {
      rpId: ctx.rpId || null,
      userId: state.userId,
      supported: ctx.supported,
      ...(ctx.reason ? { reason: ctx.reason } : {}),
      credentials: this.store.listPublic(),
    };
  }

  renameCredential(id, name) {
    return this.store.rename(id, name);
  }

  deleteCredential(req, id) {
    const ctx = resolveWebAuthnContext(req);
    const remainingIds = this.store.remove(id);
    return { ok: true, rpId: ctx.rpId || null, userId: this.store.getState().userId, remainingIds };
  }
}

export async function handlePublicPasskeyRoutes({ req, res, method, pathname, passkeyAuth, sessions, issueSession }) {
  if (!passkeyAuth || !pathname.startsWith('/api/auth/passkeys/')) return false;
  if (method === 'GET' && pathname === '/api/auth/passkeys/status') {
    sendJson(res, 200, passkeyAuth.getStatus(req));
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/passkeys/login/options') {
    passkeyAuth._optionsLimiter.check(req);
    passkeyAuth._optionsLimiter.recordFailure(req);
    sendJson(res, 200, await passkeyAuth.createLoginOptions(req));
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/passkeys/login/verify') {
    const body = await readJsonBody(req);
    await passkeyAuth.verifyLogin({ challengeId: body.challengeId, response: body.response });
    issueSession(req, res, sessions, { via: 'passkey' });
    return true;
  }
  return false;
}

/** What the user is asked for when they change their passkeys. An answer is good for this change alone. */
const changeOf = (action, id = null, name = null) => JSON.stringify(['passkeys', action, id, name]);

/**
 * A passkey stays when the sign-in ends, so whoever finds an open window must not add, name or remove one. Each change
 * asks for a passkey that was there before, or for the access code, and the first one for the code.
 */
export async function handleHostPasskeyRoutes(ctx) {
  const { req, res, method, pathname, passkeyAuth, sessions } = ctx;
  if (!passkeyAuth || !pathname.startsWith('/api/host/passkeys')) return false;
  if (method === 'GET' && pathname === '/api/host/passkeys') {
    sendJson(res, 200, passkeyAuth.listCredentials(req));
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/passkeys/again') {
    const { action, id, name } = await readJsonBody(req);
    sendJson(res, 200, { again: await askAgain(ctx, changeOf(action, id, name)) });
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/passkeys/register/options') {
    const { proof } = await readJsonBody(req);
    await requireAgain(ctx, changeOf('add'), proof);
    sendJson(res, 200, await passkeyAuth.createRegistrationOptions(req));
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/passkeys/register/verify') {
    const body = await readJsonBody(req);
    sendJson(
      res,
      200,
      await passkeyAuth.verifyRegistration({ challengeId: body.challengeId, response: body.response, name: body.name }),
    );
    return true;
  }
  const idMatch = /^\/api\/host\/passkeys\/([^/]+)$/.exec(pathname);
  if (idMatch) {
    const id = decodeRouteParam(idMatch[1]);
    if (method === 'PUT') {
      const { name, proof } = await readJsonBody(req);
      await requireAgain(ctx, changeOf('rename', id, name), proof);
      sendJson(res, 200, passkeyAuth.renameCredential(id, name));
      return true;
    }
    if (method === 'DELETE') {
      const { proof } = await readJsonBody(req);
      await requireAgain(ctx, changeOf('remove', id), proof);
      const result = passkeyAuth.deleteCredential(req, id);
      sessions?.clear();
      sendJson(res, 200, result);
      return true;
    }
  }
  return false;
}
