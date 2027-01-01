// HTTP proxy trust, cookie/timing-safe helpers, bounded Map eviction, and login rate-limit/backoff guards.
import crypto from 'node:crypto';
import { Refusal } from './schema.mjs';
import { sendJson } from './server-static.mjs';

// Browsers share cookies between ports, so the test copy has its own. Signing in to it then leaves the real one alone.
export const SESSION_COOKIE = process.env.THOUGHTKNOT_TEST_COPY === '1' ? 'tk_sid_test' : 'tk_sid';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_SESSIONS = 256;
export const MAX_CHALLENGES = 256;
const MAX_RATE_BUCKETS = 1024;

/** Constant-time string equality by SHA-256 hashing both sides before timingSafeEqual. */
export function timingSafeEqualStr(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (!sa || !sb) return false;
  const ah = crypto.createHash('sha256').update(sa, 'utf8').digest();
  const bh = crypto.createHash('sha256').update(sb, 'utf8').digest();
  return crypto.timingSafeEqual(ah, bh);
}

/** Parses Cookie header into a null-prototype object to prevent prototype pollution. */
export function parseCookies(cookieHeader) {
  const out = Object.create(null);
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = '';
    }
  }
  return out;
}

/** Issues an HttpOnly SameSite=Strict session cookie while bounding the sessions Map. */
export function issueSessionCookie(req, res, sessions, extraPayload = {}) {
  const now = Date.now();
  sweepAndCapMap(sessions, MAX_SESSIONS, (entry) => !entry || entry.expiresAt <= now);
  const sid = crypto.randomBytes(24).toString('hex');
  const csrf = crypto.randomBytes(24).toString('hex');
  sessions.set(sid, { csrf, startedAt: now, expiresAt: now + SESSION_TTL_MS, live: new Set() });
  const isHttps = isTrustedHttpsRequest(req);
  const secureAttr = isHttps ? '; Secure' : '';
  sendJson(
    res,
    200,
    { authenticated: true, csrf, tlsEnabled: isHttps, ...extraPayload },
    { 'set-cookie': `${SESSION_COOKIE}=${sid}; HttpOnly; SameSite=Strict; Path=/${secureAttr}` },
  );
}

/** Trusts x-forwarded-proto only when THOUGHTKNOT_TRUST_PROXY === '1' is explicitly set. */
export function isTrustedHttpsRequest(req) {
  if (req?.socket?.encrypted) return true;
  return process.env.THOUGHTKNOT_TRUST_PROXY === '1' && req?.headers?.['x-forwarded-proto'] === 'https';
}

const THIS_COMPUTER = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * How long a browser must keep to https for this name. A browser remembers it for every port of the name, so on this
 * computer it would also shut out the test copy, which has no certificate. There it is taken back.
 */
export function strictTransportFor(host) {
  const name = String(host ?? '')
    .replace(/:\d+$/, '')
    .toLowerCase();
  return THIS_COMPUTER.has(name) ? 'max-age=0' : 'max-age=31536000; includeSubDomains';
}

/** Prunes expired entries and evicts oldest inserted keys when size reaches maxEntries. */
export function sweepAndCapMap(map, maxEntries, isExpired) {
  for (const [key, val] of map.entries()) {
    if (isExpired(val)) map.delete(key);
  }
  while (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/** Per-client sliding-window login limiter with exponential lockout backoff. */
export function createLoginRateLimiter({
  maxAttempts = 5,
  windowMs = 60_000,
  baseLockoutMs = 15_000,
  maxLockoutMs = 15 * 60_000,
} = {}) {
  const buckets = new Map();

  function clientKey(req) {
    // Behind a trusted proxy every request comes from the proxy, so count per forwarded client. The proxy adds the
    // last entry itself; earlier ones are whatever the client sent.
    const forwarded = String(req?.headers?.['x-forwarded-for'] || '');
    const viaProxy = process.env.THOUGHTKNOT_TRUST_PROXY === '1' && forwarded.split(',').pop().trim();
    return viaProxy || String(req?.socket?.remoteAddress || 'local');
  }

  function sweep(now) {
    for (const [k, b] of buckets.entries()) {
      if (b.lockedUntil <= now && now - b.windowStart > windowMs) buckets.delete(k);
    }
    while (buckets.size >= MAX_RATE_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  return {
    check(req, now = Date.now()) {
      sweep(now);
      const b = buckets.get(clientKey(req));
      if (b && b.lockedUntil > now) {
        const waitSec = Math.max(1, Math.ceil((b.lockedUntil - now) / 1000));
        throw new Refusal('rate_limited', `Too many sign-in attempts. Try again in ${waitSec}s.`);
      }
    },
    recordFailure(req, now = Date.now()) {
      sweep(now);
      const key = clientKey(req);
      let b = buckets.get(key);
      if (!b || (b.lockedUntil <= now && now - b.windowStart > windowMs)) {
        b = { count: 0, lockouts: 0, windowStart: now, lockedUntil: 0 };
      }
      b.count += 1;
      if (b.count >= maxAttempts) {
        const duration = Math.min(maxLockoutMs, baseLockoutMs * 2 ** b.lockouts);
        b.lockedUntil = now + duration;
        b.lockouts += 1;
        b.count = 0;
        b.windowStart = now;
      }
      buckets.set(key, b);
    },
    recordSuccess(req) {
      buckets.delete(clientKey(req));
    },
    reset() {
      buckets.clear();
    },
  };
}
