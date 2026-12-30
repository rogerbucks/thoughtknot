// Shared error formatting, secret redaction, SQLCipher probe, and timing helpers for connector tests.
import { validateKeychainAccount, validateKeychainIdentifier } from './core-security.mjs';
import { readKeychainSecret } from './mcp-html.mjs';
import { isLocalOrTailscaleUrl } from './omlx-client.mjs';
import { Refusal } from './schema.mjs';
import { SqlCipherHttpAdapter } from './sqlcipher-adapter.mjs';

export const DEFAULT_OMLX_STARTUP_WAIT_MS = 30_000;
export const MAX_OMLX_STARTUP_WAIT_MS = 120_000;
export const DEFAULT_OMLX_ATTEMPT_TIMEOUT_MS = 5_000;
export const DEFAULT_POLL_INTERVALS_MS = Object.freeze([1000, 1500, 2000]);

const TRANSIENT_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'EPIPE',
]);

const ERROR_CODE_LABELS = Object.freeze({
  ECONNREFUSED: 'Connection refused (ECONNREFUSED)',
  ECONNRESET: 'Connection reset (ECONNRESET)',
  ETIMEDOUT: 'Connection timed out (ETIMEDOUT)',
  EHOSTUNREACH: 'Host unreachable (EHOSTUNREACH)',
  UND_ERR_CONNECT_TIMEOUT: 'Connection timed out (UND_ERR_CONNECT_TIMEOUT)',
  ENOTFOUND: 'Host not found (ENOTFOUND)',
  EPIPE: 'Connection closed unexpectedly (EPIPE)',
});

export function redactSecret(msg, secrets = []) {
  let out = String(msg || '');
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 4) out = out.split(s).join('[REDACTED]');
  }
  return out.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
}

function makeAbortError() {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

export function defaultAbortableSleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || makeAbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason || makeAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function shouldUseSavedSecret(draftUrl, savedUrl, allowOverrides = true, useSavedSecret = true) {
  if (useSavedSecret === false) return false;
  if (!allowOverrides || !draftUrl) return true;
  if (!savedUrl) return false;
  try {
    return new URL(draftUrl).origin === new URL(savedUrl).origin;
  } catch {
    return false;
  }
}

export function resolveSecret(appSettings, key, { draftToken = '', useSavedSecret = true, envFallback = '' } = {}) {
  const draft = String(draftToken || '').trim();
  if (draft) return { value: draft, locked: false };
  if (useSavedSecret === false) return { value: '', locked: false };
  let locked = false;
  if (appSettings) {
    try {
      const saved = appSettings.getSecret(key);
      if (saved) return { value: saved, locked: false };
    } catch (err) {
      if (err instanceof Refusal && err.code === 'locked') locked = true;
    }
  }
  return { value: String(envFallback || '').trim(), locked };
}

export function isTransientOmlxStartupError(err, signal) {
  if (signal?.aborted) return false;
  if (err instanceof Refusal) {
    if (err.code === 'egress_blocked' || err.code === 'ai_auth') return false;
    if (err.status >= 400 && err.status < 500) return false;
    return err.status === 502 || err.status === 503 || err.status === 504;
  }
  if (err?.name === 'TypeError' || err?.name === 'TimeoutError' || err?.name === 'AbortError') return true;
  const code = err?.cause?.code || err?.code || '';
  return TRANSIENT_CODES.has(String(code));
}

export function clampStartupWaitMs(raw, savedSec) {
  if (raw !== undefined && Number.isFinite(Number(raw))) {
    return Math.max(0, Math.min(MAX_OMLX_STARTUP_WAIT_MS, Math.round(Number(raw))));
  }
  const sec = Number.isFinite(Number(savedSec)) ? Number(savedSec) : DEFAULT_OMLX_STARTUP_WAIT_MS / 1000;
  return Math.max(0, Math.min(MAX_OMLX_STARTUP_WAIT_MS, Math.round(sec * 1000)));
}

export function describeSafeError(err, label) {
  if (err instanceof Refusal) {
    if (err.status) return `${label} returned HTTP ${err.status}.`;
    if (err.code === 'egress_blocked') return `Blocked: ${label} URL must be local or Tailscale.`;
    if (err.code === 'ai_auth' || err.code === 'auth' || err.code === 'forbidden') {
      return `${label} authentication failed.`;
    }
    if (err.code === 'network') return `${label} network request failed.`;
    return `${label} request failed.`;
  }
  const code = String(err?.cause?.code || err?.code || '');
  if (Object.prototype.hasOwnProperty.call(ERROR_CODE_LABELS, code)) return ERROR_CODE_LABELS[code];
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'Connection timed out';
  if (err?.name === 'SyntaxError') return `${label} returned invalid JSON.`;
  return `${label} connection failed.`;
}

export function formatOmlxError(err) {
  if (err instanceof Refusal && err.status === 404) {
    return 'oMLX returned HTTP 404. Check that the oMLX URL ends with /v1.';
  }
  if (err instanceof Refusal && (err.status === 401 || err.status === 403)) {
    return `oMLX rejected the API key (HTTP ${err.status}). Check your local API key.`;
  }
  return describeSafeError(err, 'oMLX');
}

function formatSqlCipherProbeError(err, latencyMs, signal) {
  if (signal?.aborted) {
    return {
      ok: false,
      connector: 'sqlcipher',
      state: 'cancelled',
      latencyMs,
      attempts: 1,
      message: 'Connection test cancelled.',
    };
  }
  if (err instanceof Refusal && (err.status === 401 || err.status === 403)) {
    return {
      ok: false,
      connector: 'sqlcipher',
      state: 'failed',
      latencyMs,
      attempts: 1,
      message: `SQLCipher daemon rejected the Bearer token (HTTP ${err.status}).`,
    };
  }
  return {
    ok: false,
    connector: 'sqlcipher',
    state: 'failed',
    latencyMs,
    attempts: 1,
    message: `SQLCipher test failed: ${describeSafeError(err, 'SQLCipher daemon')}`,
  };
}

function sqlCipherFail(state, message, attempts = 0) {
  return { ok: false, connector: 'sqlcipher', state, latencyMs: 0, attempts, message };
}

export async function testSqlCipherConnection({
  url,
  token,
  useSavedSecret = true,
  appSettings = null,
  fetchImpl = globalThis.fetch,
  signal = null,
  allowOverrides = true,
  nowImpl = Date.now,
  env = process.env,
} = {}) {
  const saved = appSettings ? appSettings.getSettings() : {};
  const savedScUrl = env.THOUGHTKNOT_SQLCIPHER_URL || saved.sqlcipherUrl || '';
  const scUrl = String((allowOverrides && url) || savedScUrl || 'http://127.0.0.1:8788').trim();
  if (!scUrl) return sqlCipherFail('not_configured', 'SQLCipher daemon URL is not configured.');
  const effectiveUseSaved = shouldUseSavedSecret(allowOverrides ? url : '', savedScUrl, allowOverrides, useSavedSecret);
  let kcFallback = '';
  if (effectiveUseSaved && saved.sqlcipherKeychainService && saved.sqlcipherKeychainAccount) {
    const svc = validateKeychainIdentifier(saved.sqlcipherKeychainService, { label: 'sqlcipherKeychainService' });
    const acct = validateKeychainAccount(saved.sqlcipherKeychainAccount, { label: 'sqlcipherKeychainAccount' });
    kcFallback = readKeychainSecret(svc, acct);
  }
  const { value: scToken, locked } = resolveSecret(appSettings, 'sqlcipherToken', {
    draftToken: allowOverrides ? token : '',
    useSavedSecret: effectiveUseSaved,
    envFallback: effectiveUseSaved ? env.THOUGHTKNOT_SQLCIPHER_TOKEN || kcFallback : '',
  });
  if (!scToken) {
    return sqlCipherFail(
      'not_configured',
      locked
        ? 'Encrypted secrets are locked (Keychain unavailable). Unlock Keychain or paste a SQLCipher token to test.'
        : 'SQLCipher Bearer token is not set. Paste a token to test (or leave unconfigured to use the local encrypted SQLite vault).',
    );
  }
  if (!isLocalOrTailscaleUrl(scUrl)) {
    return sqlCipherFail(
      'failed',
      'Refused non-local SQLCipher daemon URL. Only localhost/127.0.0.1 or Tailscale is allowed.',
      1,
    );
  }
  let adapter;
  try {
    adapter = new SqlCipherHttpAdapter({ baseUrl: scUrl, token: scToken, fetchImpl });
  } catch {
    return sqlCipherFail('failed', 'Invalid SQLCipher daemon URL.', 1);
  }
  const startedAt = nowImpl();
  try {
    const caps = await adapter.capabilities({ signal, timeoutMs: 10_000 });
    const latencyMs = Math.max(0, nowImpl() - startedAt);
    const mode = caps?.writable ? 'writable' : 'read-only';
    return {
      ok: true,
      connector: 'sqlcipher',
      state: 'connected',
      latencyMs,
      attempts: 1,
      details: { adapter: caps?.adapter || 'sqlcipher', writable: Boolean(caps?.writable) },
      message: `Connected to SQLCipher daemon (${mode}, ${latencyMs} ms).`,
    };
  } catch (err) {
    return formatSqlCipherProbeError(err, Math.max(0, nowImpl() - startedAt), signal);
  }
}
