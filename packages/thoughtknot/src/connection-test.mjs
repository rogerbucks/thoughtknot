// Server-side connection testing for ThoughtKnot setup connectors (oMLX, Fastmail, SQLCipher).
// Supports configurable startup-delay retries on oMLX, cancel via AbortSignal, and strict secret redaction.
import {
  DEFAULT_FASTMAIL_SESSION_URL,
  JMAP_USING,
  assertAllowedJmapUrl,
  findMethodResponse,
  jmapFetchJson,
} from './fastmail-jmap.mjs';
import { readKeychainSecret } from './mcp-html.mjs';
import { OmlxClient, assertEgressAllowed, isLocalOrTailscaleUrl } from './omlx-client.mjs';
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

function defaultAbortableSleep(ms, signal) {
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

function resolveSecret(appSettings, key, { draftToken = '', useSavedSecret = true, envFallback = '' } = {}) {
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

function isTransientOmlxStartupError(err, signal) {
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

function clampStartupWaitMs(raw, savedSec) {
  if (raw !== undefined && Number.isFinite(Number(raw))) {
    return Math.max(0, Math.min(MAX_OMLX_STARTUP_WAIT_MS, Math.round(Number(raw))));
  }
  const sec = Number.isFinite(Number(savedSec)) ? Number(savedSec) : DEFAULT_OMLX_STARTUP_WAIT_MS / 1000;
  return Math.max(0, Math.min(MAX_OMLX_STARTUP_WAIT_MS, Math.round(sec * 1000)));
}

const ERROR_CODE_LABELS = Object.freeze({
  ECONNREFUSED: 'Connection refused (ECONNREFUSED)',
  ECONNRESET: 'Connection reset (ECONNRESET)',
  ETIMEDOUT: 'Connection timed out (ETIMEDOUT)',
  EHOSTUNREACH: 'Host unreachable (EHOSTUNREACH)',
  UND_ERR_CONNECT_TIMEOUT: 'Connection timed out (UND_ERR_CONNECT_TIMEOUT)',
  ENOTFOUND: 'Host not found (ENOTFOUND)',
  EPIPE: 'Connection closed unexpectedly (EPIPE)',
});

function describeSafeError(err, label) {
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

function formatOmlxError(err) {
  if (err instanceof Refusal && err.status === 404) {
    return 'oMLX returned HTTP 404. Check that the oMLX URL ends with /v1.';
  }
  if (err instanceof Refusal && (err.status === 401 || err.status === 403)) {
    return `oMLX rejected the API key (HTTP ${err.status}). Check your local API key.`;
  }
  return describeSafeError(err, 'oMLX');
}

export async function testOmlxConnection({
  url,
  token,
  useSavedSecret = true,
  startupWaitMs: rawStartupWaitMs,
  attemptTimeoutMs = DEFAULT_OMLX_ATTEMPT_TIMEOUT_MS,
  appSettings = null,
  fetchImpl = globalThis.fetch,
  signal = null,
  allowOverrides = true,
  nowImpl = Date.now,
  sleepImpl = defaultAbortableSleep,
  env = process.env,
} = {}) {
  const saved = appSettings ? appSettings.getSettings() : {};
  const baseUrl = String(
    (allowOverrides && url) || saved.omlxUrl || env.OMLX_BASE_URL || 'http://127.0.0.1:8080/v1',
  ).replace(/\/+$/, '');
  const { value: apiKey } = resolveSecret(appSettings, 'omlxApiKey', {
    draftToken: allowOverrides ? token : '',
    useSavedSecret,
    envFallback: env.OMLX_API_KEY,
  });
  const startupWaitMs = clampStartupWaitMs(allowOverrides ? rawStartupWaitMs : undefined, saved.omlxStartupWaitSec);

  try {
    assertEgressAllowed(baseUrl, 'tier2_research');
  } catch {
    return {
      ok: false,
      connector: 'omlx',
      state: 'failed',
      latencyMs: 0,
      attempts: 1,
      waitedForStartup: false,
      startupWaitMs,
      message: 'Blocked: oMLX URL must be local (localhost/127.0.0.1) or Tailscale (*.ts.net / 100.64.0.0/10).',
    };
  }

  const client = new OmlxClient({ baseUrl, apiKey, fetchImpl, timeoutMs: attemptTimeoutMs });
  const startedAt = nowImpl();
  const deadline = startedAt + startupWaitMs;
  let attempts = 0;

  while (true) {
    attempts += 1;
    const remaining = Math.max(1000, deadline - nowImpl());
    const thisTimeout = Math.min(attemptTimeoutMs, startupWaitMs > 0 ? remaining : attemptTimeoutMs);
    try {
      const models = await client.listModels({ privacyTier: 'tier2_research', signal, timeoutMs: thisTimeout });
      const latencyMs = Math.max(0, nowImpl() - startedAt);
      const waitedForStartup = attempts > 1;
      const message = waitedForStartup
        ? `Connected to oMLX after ${(latencyMs / 1000).toFixed(1)}s startup wait (${attempts} attempts) · ${models.length} model(s) available.`
        : `Connected to oMLX · ${models.length} model(s) available (${latencyMs} ms).`;
      return {
        ok: true,
        connector: 'omlx',
        state: 'connected',
        latencyMs,
        attempts,
        waitedForStartup,
        startupWaitMs,
        details: { url: baseUrl, modelCount: models.length, models: models.slice(0, 5).map((m) => m.id) },
        message,
      };
    } catch (err) {
      const latencyMs = Math.max(0, nowImpl() - startedAt);
      if (signal?.aborted) {
        return {
          ok: false,
          connector: 'omlx',
          state: 'cancelled',
          latencyMs,
          attempts,
          waitedForStartup: attempts > 1,
          startupWaitMs,
          message: 'Connection test cancelled.',
        };
      }
      const transient = isTransientOmlxStartupError(err, signal);
      const now = nowImpl();
      if (transient && now < deadline) {
        const idx = Math.min(attempts - 1, DEFAULT_POLL_INTERVALS_MS.length - 1);
        const delay = Math.min(DEFAULT_POLL_INTERVALS_MS[idx], Math.max(0, deadline - now));
        if (delay > 0) {
          try {
            await sleepImpl(delay, signal);
          } catch {
            return {
              ok: false,
              connector: 'omlx',
              state: 'cancelled',
              latencyMs: Math.max(0, nowImpl() - startedAt),
              attempts,
              waitedForStartup: attempts > 1,
              startupWaitMs,
              message: 'Connection test cancelled.',
            };
          }
        }
        continue;
      }
      const reason = formatOmlxError(err);
      const exhaustedStartup = transient && startupWaitMs > 0;
      const message = exhaustedStartup
        ? `oMLX did not respond within ${Math.round(startupWaitMs / 1000)}s (${attempts} attempts): ${reason}. Check that oMLX is running.`
        : `oMLX test failed: ${reason}`;
      return {
        ok: false,
        connector: 'omlx',
        state: 'failed',
        latencyMs,
        attempts,
        waitedForStartup: attempts > 1,
        startupWaitMs,
        message,
      };
    }
  }
}

export async function testFastmailConnection({
  url,
  mailbox: rawMailbox,
  token,
  useSavedSecret = true,
  appSettings = null,
  fetchImpl = globalThis.fetch,
  signal = null,
  allowOverrides = true,
  nowImpl = Date.now,
} = {}) {
  const saved = appSettings ? appSettings.getSettings() : {};
  const sessionUrl = String((allowOverrides && url) || saved.fastmailSessionUrl || DEFAULT_FASTMAIL_SESSION_URL);
  const mailbox = String(
    allowOverrides && rawMailbox !== undefined ? rawMailbox : saved.fastmailMailbox || 'References',
  ).trim();
  const { value: apiToken, locked } = resolveSecret(appSettings, 'fastmailToken', {
    draftToken: allowOverrides ? token : '',
    useSavedSecret,
  });
  if (!apiToken) {
    return {
      ok: false,
      connector: 'fastmail',
      state: 'not_configured',
      latencyMs: 0,
      attempts: 0,
      message: locked
        ? 'Encrypted secrets are locked (Keychain unavailable). Unlock Keychain or paste a Fastmail token to test.'
        : 'Fastmail API token is not set. Paste a read-only API token to test.',
    };
  }
  const startedAt = nowImpl();
  try {
    assertAllowedJmapUrl(sessionUrl);
  } catch {
    return {
      ok: false,
      connector: 'fastmail',
      state: 'failed',
      latencyMs: 0,
      attempts: 1,
      message: 'Fastmail JMAP endpoint must use https:// (or loopback http:// for local tests).',
    };
  }
  try {
    const session = await jmapFetchJson(fetchImpl, sessionUrl, apiToken, null, { signal, timeoutMs: 10_000 });
    const accountId = session?.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (!accountId || !session.apiUrl) {
      return {
        ok: false,
        connector: 'fastmail',
        state: 'failed',
        latencyMs: Math.max(0, nowImpl() - startedAt),
        attempts: 1,
        message: 'Fastmail JMAP session is missing mail accountId or apiUrl.',
      };
    }
    if (mailbox) {
      const mbResp = await jmapFetchJson(
        fetchImpl,
        session.apiUrl,
        apiToken,
        { using: JMAP_USING, methodCalls: [['Mailbox/get', { accountId, properties: ['id', 'name', 'role'] }, 'mb0']] },
        { signal, timeoutMs: 10_000 },
      );
      const list = findMethodResponse(mbResp, 'Mailbox/get', 'mb0').list || [];
      const want = mailbox.toLowerCase();
      const found = list.find(
        (m) =>
          String(m.name || '')
            .trim()
            .toLowerCase() === want ||
          String(m.role || '')
            .trim()
            .toLowerCase() === want,
      );
      const latencyMs = Math.max(0, nowImpl() - startedAt);
      if (!found) {
        return {
          ok: false,
          connector: 'fastmail',
          state: 'failed',
          latencyMs,
          attempts: 1,
          details: { authOk: true, mailbox, mailboxFound: false },
          message: `Signed in to Fastmail, but mailbox "${mailbox}" was not found. Create it in Fastmail or update the mailbox name.`,
        };
      }
      return {
        ok: true,
        connector: 'fastmail',
        state: 'connected',
        latencyMs,
        attempts: 1,
        details: { authOk: true, mailbox, mailboxFound: true },
        message: `Connected to Fastmail · Mailbox "${mailbox}" found (${latencyMs} ms).`,
      };
    }
    const latencyMs = Math.max(0, nowImpl() - startedAt);
    return {
      ok: true,
      connector: 'fastmail',
      state: 'connected',
      latencyMs,
      attempts: 1,
      details: { authOk: true, mailbox: null, mailboxFound: false },
      message: `Connected to Fastmail (${latencyMs} ms).`,
    };
  } catch (err) {
    const latencyMs = Math.max(0, nowImpl() - startedAt);
    if (signal?.aborted) {
      return {
        ok: false,
        connector: 'fastmail',
        state: 'cancelled',
        latencyMs,
        attempts: 1,
        message: 'Connection test cancelled.',
      };
    }
    if (err instanceof Refusal && (err.status === 401 || err.status === 403)) {
      return {
        ok: false,
        connector: 'fastmail',
        state: 'failed',
        latencyMs,
        attempts: 1,
        message: `Fastmail rejected the API token (HTTP ${err.status}). Check that your read-only token is valid.`,
      };
    }
    return {
      ok: false,
      connector: 'fastmail',
      state: 'failed',
      latencyMs,
      attempts: 1,
      message: `Fastmail test failed: ${describeSafeError(err, 'Fastmail')}`,
    };
  }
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
  const scUrl = String(
    (allowOverrides && url) || env.THOUGHTKNOT_SQLCIPHER_URL || saved.sqlcipherUrl || 'http://127.0.0.1:8788',
  ).trim();
  if (!scUrl) {
    return {
      ok: false,
      connector: 'sqlcipher',
      state: 'not_configured',
      latencyMs: 0,
      attempts: 0,
      message: 'SQLCipher daemon URL is not configured.',
    };
  }
  let kcFallback = '';
  if (useSavedSecret !== false && saved.sqlcipherKeychainService && saved.sqlcipherKeychainAccount) {
    kcFallback = readKeychainSecret(saved.sqlcipherKeychainService, saved.sqlcipherKeychainAccount);
  }
  const { value: scToken, locked } = resolveSecret(appSettings, 'sqlcipherToken', {
    draftToken: allowOverrides ? token : '',
    useSavedSecret,
    envFallback: env.THOUGHTKNOT_SQLCIPHER_TOKEN || kcFallback,
  });
  if (!scToken) {
    return {
      ok: false,
      connector: 'sqlcipher',
      state: 'not_configured',
      latencyMs: 0,
      attempts: 0,
      message: locked
        ? 'Encrypted secrets are locked (Keychain unavailable). Unlock Keychain or paste a SQLCipher token to test.'
        : 'SQLCipher Bearer token is not set. Paste a token to test (or leave unconfigured to use the local encrypted SQLite vault).',
    };
  }
  if (!isLocalOrTailscaleUrl(scUrl)) {
    return {
      ok: false,
      connector: 'sqlcipher',
      state: 'failed',
      latencyMs: 0,
      attempts: 1,
      message: 'Refused non-local SQLCipher daemon URL. Only localhost/127.0.0.1 or Tailscale is allowed.',
    };
  }
  let adapter;
  try {
    adapter = new SqlCipherHttpAdapter({ baseUrl: scUrl, token: scToken, fetchImpl });
  } catch {
    return {
      ok: false,
      connector: 'sqlcipher',
      state: 'failed',
      latencyMs: 0,
      attempts: 1,
      message: 'Invalid SQLCipher daemon URL.',
    };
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
    const latencyMs = Math.max(0, nowImpl() - startedAt);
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
}

export async function testConnection(opts = {}) {
  const connector = String(opts.connector || '')
    .trim()
    .toLowerCase();
  if (connector === 'omlx') return testOmlxConnection(opts);
  if (connector === 'fastmail') return testFastmailConnection(opts);
  if (connector === 'sqlcipher') return testSqlCipherConnection(opts);
  throw new Refusal('schema', `Unknown connector "${connector}". Expected omlx, fastmail, or sqlcipher.`);
}

export async function handleConnectionTestTool(id, toolName, args, ctx) {
  if (toolName !== 'thoughtknot_test_connection') return null;
  const res = await testConnection({
    connector: String(args?.connector || ''),
    appSettings: ctx.appSettings,
    fetchImpl: ctx.fetchImpl,
    allowOverrides: false,
  });
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: res.message }], structuredContent: res },
  };
}
