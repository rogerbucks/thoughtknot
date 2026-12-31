// Hashed, revocable, expiring Bearer token store for private /mcp/external HTTP access (#3289).
// Persists ONLY SHA-256 token digests in <configDir>/external-mcp-tokens.json (mode 0o600, atomic writes).
// Hot-reloads automatically when file inode/mtime/size changes so CLI mint/revoke applies live.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveConfigDir } from './mcp-html.mjs';
import { resolveMcpScope } from './mcp-scope.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

export const EXTERNAL_TOKENS_FILENAME = 'external-mcp-tokens.json';
export const TOKEN_PREFIX_LABEL = 'tk_ext_';
export const DEFAULT_TTL_DAYS = 30;
export const MIN_TTL_DAYS = 1;
export const MAX_TTL_DAYS = 365;
export const DEFAULT_REQUEST_LIMIT = 120;
export const DEFAULT_AUTH_FAILURE_LIMIT = 20;
export const DEFAULT_RATE_WINDOW_MS = 60_000;

const TOKEN_FORMAT_RE = /^tk_ext_[0-9a-f]{48}$/;
const TOKEN_ID_RE = /^tok-[0-9a-f]{8}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const MAX_RATE_BUCKETS = 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How often the time of last use is written. */
const LAST_USED_EVERY_MS = 60 * 1000;
const REVOKE_CHECK_MS = 50;

/** Computes the lowercase hex SHA-256 digest of a raw Bearer token. */
export function hashExternalToken(rawToken) {
  return crypto
    .createHash('sha256')
    .update(String(rawToken || ''), 'utf8')
    .digest('hex');
}

/** Validates and normalizes TTL days (default 30, integer 1..365, or explicit null). */
export function normalizeTtlDays(ttlDays) {
  if (ttlDays === undefined) return DEFAULT_TTL_DAYS;
  if (ttlDays === null) return null;
  const n = typeof ttlDays === 'number' ? ttlDays : Number(ttlDays);
  if (!Number.isInteger(n) || n < MIN_TTL_DAYS || n > MAX_TTL_DAYS) {
    throw new Refusal('schema', `ttlDays must be an integer between ${MIN_TTL_DAYS} and ${MAX_TTL_DAYS}, or null.`);
  }
  return n;
}

/** Returns public-safe metadata for a token record (never exposes tokenHash or plaintext). */
export function toPublicTokenRecord(rec) {
  return {
    id: rec.id,
    clientId: rec.clientId,
    tokenPrefix: rec.tokenPrefix,
    scopeConfig: {
      topics: [...rec.scopeConfig.topics],
      collections: [...rec.scopeConfig.collections],
      allowPropose: Boolean(rec.scopeConfig.allowPropose),
      allowCreateTopics: Boolean(rec.scopeConfig.allowCreateTopics),
      topicPrefix: rec.scopeConfig.topicPrefix ?? null,
      clientId: rec.scopeConfig.clientId,
    },
    createdAt: rec.createdAt,
    expiresAt: rec.expiresAt ?? null,
    revokedAt: rec.revokedAt ?? null,
    lastUsedAt: rec.lastUsedAt ?? null,
  };
}

function buildScopeFromConfig(scopeConfig) {
  if (!isPlainObject(scopeConfig)) throw new Refusal('schema', 'Token scopeConfig must be an object.');
  return resolveMcpScope({
    profile: 'external-research',
    topics: scopeConfig.topics,
    collections: scopeConfig.collections,
    allowPropose: Boolean(scopeConfig.allowPropose),
    allowCreateTopics: Boolean(scopeConfig.allowCreateTopics),
    topicPrefix: scopeConfig.topicPrefix ?? null,
    clientId: scopeConfig.clientId,
  });
}

function atomicWriteJson0600(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  const payload = JSON.stringify(data, null, 2) + '\n';
  try {
    fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      /* ignore cleanup failure */
    }
    throw err;
  }
}

/** Bounded sliding-window rate limiter keyed by token id or remote IP. */
export function createSlidingWindowLimiter({
  maxRequests = DEFAULT_REQUEST_LIMIT,
  windowMs = DEFAULT_RATE_WINDOW_MS,
  maxBuckets = MAX_RATE_BUCKETS,
} = {}) {
  const buckets = new Map();

  function pruneKey(key, now) {
    const arr = buckets.get(key);
    if (!arr) return [];
    const cutoff = now - windowMs;
    let firstValid = 0;
    while (firstValid < arr.length && arr[firstValid] <= cutoff) firstValid += 1;
    const kept = firstValid > 0 ? arr.slice(firstValid) : arr;
    if (kept.length === 0) buckets.delete(key);
    else if (kept !== arr) buckets.set(key, kept);
    return kept;
  }

  function sweep(now) {
    for (const key of buckets.keys()) pruneKey(key, now);
    while (buckets.size >= maxBuckets) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  function retryAfter(arr, now) {
    if (!arr || arr.length === 0) return 1;
    return Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000));
  }

  return {
    check(key, now = Date.now()) {
      const k = String(key || 'unknown');
      const arr = pruneKey(k, now);
      if (arr.length >= maxRequests) return { allowed: false, retryAfterSec: retryAfter(arr, now) };
      return { allowed: true, retryAfterSec: 0 };
    },
    hit(key, now = Date.now()) {
      const k = String(key || 'unknown');
      if (!buckets.has(k)) sweep(now);
      const arr = pruneKey(k, now);
      if (arr.length >= maxRequests) return { allowed: false, retryAfterSec: retryAfter(arr, now) };
      arr.push(now);
      buckets.set(k, arr);
      return { allowed: true, retryAfterSec: 0 };
    },
    record(key, now = Date.now()) {
      const k = String(key || 'unknown');
      if (!buckets.has(k)) sweep(now);
      const arr = pruneKey(k, now);
      arr.push(now);
      buckets.set(k, arr);
    },
    reset() {
      buckets.clear();
    },
  };
}

function statSignature(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `${st.ino}:${st.size}:${st.mtimeMs}`;
  } catch (err) {
    if (err && err.code === 'ENOENT') return 'missing';
    throw err;
  }
}

function isValidStoredRecord(rec) {
  return (
    isPlainObject(rec) &&
    typeof rec.id === 'string' &&
    TOKEN_ID_RE.test(rec.id) &&
    typeof rec.clientId === 'string' &&
    Boolean(rec.clientId) &&
    typeof rec.tokenPrefix === 'string' &&
    typeof rec.tokenHash === 'string' &&
    SHA256_HEX_RE.test(rec.tokenHash) &&
    isPlainObject(rec.scopeConfig) &&
    typeof rec.createdAt === 'string'
  );
}

export class ExternalMcpTokenStore {
  constructor({
    configDir = resolveConfigDir(),
    requestLimit = DEFAULT_REQUEST_LIMIT,
    authFailureLimit = DEFAULT_AUTH_FAILURE_LIMIT,
    rateWindowMs = DEFAULT_RATE_WINDOW_MS,
  } = {}) {
    this.configDir = path.resolve(configDir);
    this.filePath = path.join(this.configDir, EXTERNAL_TOKENS_FILENAME);
    this._sig = null;
    this._records = [];
    this._requestLimiter = createSlidingWindowLimiter({ maxRequests: requestLimit, windowMs: rateWindowMs });
    this._authFailureLimiter = createSlidingWindowLimiter({ maxRequests: authFailureLimit, windowMs: rateWindowMs });
  }

  _loadIfChanged() {
    const sig = statSignature(this.filePath);
    if (sig === this._sig) return;
    if (sig === 'missing') {
      this._records = [];
      this._sig = sig;
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      throw new Refusal('unavailable', 'External MCP token store file is unreadable or corrupt.');
    }
    if (!isPlainObject(parsed) || !Array.isArray(parsed.tokens)) {
      throw new Refusal('unavailable', 'External MCP token store has an invalid structure.');
    }
    const valid = [];
    for (const rec of parsed.tokens) {
      if (!isValidStoredRecord(rec)) {
        throw new Refusal('unavailable', 'External MCP token store contains an invalid token record.');
      }
      valid.push({ ...rec });
    }
    this._records = valid;
    this._sig = sig;
  }

  _persist() {
    atomicWriteJson0600(this.filePath, { version: 1, tokens: this._records });
    this._sig = statSignature(this.filePath);
  }

  _allocateId() {
    const used = new Set(this._records.map((r) => r.id));
    for (let i = 0; i < 16; i += 1) {
      const id = `tok-${crypto.randomBytes(4).toString('hex')}`;
      if (!used.has(id)) return id;
    }
    throw new Refusal('internal', 'Failed to allocate a unique token id.');
  }

  mintToken({
    clientId,
    topics,
    collections = undefined,
    allowPropose = false,
    allowCreateTopics = false,
    topicPrefix = null,
    ttlDays = DEFAULT_TTL_DAYS,
    now = Date.now(),
  } = {}) {
    if (typeof clientId !== 'string' || !clientId.trim()) {
      throw new Refusal('schema', 'clientId is required to mint an external MCP token.');
    }
    const cleanTtlDays = normalizeTtlDays(ttlDays);
    const scope = resolveMcpScope({
      profile: 'external-research',
      topics,
      collections,
      allowPropose: Boolean(allowPropose),
      allowCreateTopics: Boolean(allowCreateTopics),
      topicPrefix: topicPrefix ?? null,
      clientId: clientId.trim(),
    });
    this._loadIfChanged();
    const rawToken = `${TOKEN_PREFIX_LABEL}${crypto.randomBytes(24).toString('hex')}`;
    const createdAt = new Date(now).toISOString();
    const expiresAt = cleanTtlDays === null ? null : new Date(now + cleanTtlDays * DAY_MS).toISOString();
    const record = {
      id: this._allocateId(),
      clientId: scope.clientId,
      tokenPrefix: rawToken.slice(0, 12),
      tokenHash: hashExternalToken(rawToken),
      scopeConfig: {
        topics: [...scope.topicList],
        collections: [...scope.collectionList],
        allowPropose: scope.allowPropose,
        allowCreateTopics: scope.allowCreateTopics,
        topicPrefix: scope.topicPrefix,
        clientId: scope.clientId,
      },
      createdAt,
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
    };
    this._records.push(record);
    this._persist();
    return { token: rawToken, record: toPublicTokenRecord(record) };
  }

  verifyToken(rawToken, { now = Date.now(), updateLastUsed = true } = {}) {
    if (typeof rawToken !== 'string' || !TOKEN_FORMAT_RE.test(rawToken)) return null;
    this._loadIfChanged();
    const presentedDigest = Buffer.from(hashExternalToken(rawToken), 'hex');
    let matched = null;
    for (const rec of this._records) {
      if (rec.revokedAt) continue;
      if (rec.expiresAt && Date.parse(rec.expiresAt) <= now) continue;
      const expectedDigest = Buffer.from(rec.tokenHash, 'hex');
      if (expectedDigest.length === presentedDigest.length && crypto.timingSafeEqual(expectedDigest, presentedDigest)) {
        matched = rec;
      }
    }
    if (!matched) return null;
    const scopeConfig = JSON.stringify(matched.scopeConfig);
    let scope;
    try {
      scope = buildScopeFromConfig(matched.scopeConfig);
    } catch {
      return null;
    }
    // Not on every call: each write replaces the whole file, and could undo one that another program makes just then.
    if (updateLastUsed && now - Date.parse(matched.lastUsedAt ?? 0) > LAST_USED_EVERY_MS) {
      matched.lastUsedAt = new Date(now).toISOString();
      try {
        this._persist();
      } catch {
        /* Best-effort lastUsedAt persistence. */
      }
    }
    return { record: toPublicTokenRecord(matched), scope, tokenHash: matched.tokenHash, scopeConfig };
  }

  /** Whether a token that was let in is still good, with the same limits. */
  isGood({ record, tokenHash, scopeConfig }, now = Date.now()) {
    this._loadIfChanged();
    const rec = this._records.find((r) => r.id === record.id && r.tokenHash === tokenHash);
    if (!rec || rec.revokedAt || (rec.expiresAt && Date.parse(rec.expiresAt) <= now)) return false;
    return JSON.stringify(rec.scopeConfig) === scopeConfig;
  }

  /** The tokens that work now, in the form that `verifyToken` gives. */
  allGood(now = Date.now()) {
    this._loadIfChanged();
    const all = this._records.filter((rec) => !rec.revokedAt && !(rec.expiresAt && Date.parse(rec.expiresAt) <= now));
    return all.map((rec) => ({ record: rec, tokenHash: rec.tokenHash, scopeConfig: JSON.stringify(rec.scopeConfig) }));
  }

  listTokens() {
    this._loadIfChanged();
    return this._records.map(toPublicTokenRecord);
  }

  revokeToken(id, { now = Date.now() } = {}) {
    if (typeof id !== 'string' || !id.trim()) throw new Refusal('schema', 'Token id is required.');
    this._loadIfChanged();
    const rec = this._records.find((r) => r.id === id.trim());
    if (!rec) throw new Refusal('not_found', `External MCP token not found: ${id}`);
    if (!rec.revokedAt) {
      rec.revokedAt = new Date(now).toISOString();
      this._persist();
      // The server can have written its own copy at that moment, so look again and repeat it if it was lost.
      for (let tries = 0; tries < 3; tries += 1) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, REVOKE_CHECK_MS);
        this._loadIfChanged();
        const still = this._records.find((r) => r.id === rec.id);
        if (!still || still.revokedAt) break;
        still.revokedAt = rec.revokedAt;
        this._persist();
      }
    }
    return toPublicTokenRecord(rec);
  }

  checkAuthFailureRate(remoteIp, now = Date.now()) {
    return this._authFailureLimiter.check(remoteIp, now);
  }

  recordAuthFailure(remoteIp, now = Date.now()) {
    this._authFailureLimiter.record(remoteIp, now);
  }

  consumeRequestRate(tokenId, now = Date.now()) {
    return this._requestLimiter.hit(tokenId, now);
  }
}
