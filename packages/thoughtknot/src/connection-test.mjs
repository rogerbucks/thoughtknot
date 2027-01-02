// Server-side connection testing for ThoughtKnot setup connectors (oMLX, Fastmail, SQLCipher).
// Supports configurable startup-delay retries on oMLX, cancel via AbortSignal, and strict secret redaction.
import {
  DEFAULT_OMLX_ATTEMPT_TIMEOUT_MS,
  DEFAULT_OMLX_STARTUP_WAIT_MS,
  DEFAULT_POLL_INTERVALS_MS,
  MAX_OMLX_STARTUP_WAIT_MS,
  clampStartupWaitMs,
  defaultAbortableSleep,
  describeSafeError,
  formatOmlxError,
  isTransientOmlxStartupError,
  redactSecret,
  resolveSecret,
  shouldUseSavedSecret,
  testSqlCipherConnection,
} from './connection-test-helpers.mjs';
import {
  DEFAULT_FASTMAIL_SESSION_URL,
  JMAP_USING,
  assertAllowedJmapUrl,
  findMethodResponse,
  jmapFetchJson,
} from './fastmail-jmap.mjs';
import { OmlxClient, assertEgressAllowed } from './omlx-client.mjs';
import { Refusal } from './schema.mjs';

export {
  DEFAULT_OMLX_ATTEMPT_TIMEOUT_MS,
  DEFAULT_OMLX_STARTUP_WAIT_MS,
  DEFAULT_POLL_INTERVALS_MS,
  MAX_OMLX_STARTUP_WAIT_MS,
  redactSecret,
  testSqlCipherConnection,
};

function omlxResult(
  ok,
  state,
  { latencyMs = 0, attempts = 1, waitedForStartup = false, startupWaitMs, details, message },
) {
  return {
    ok,
    connector: 'omlx',
    state,
    latencyMs,
    attempts,
    waitedForStartup,
    startupWaitMs,
    ...(details ? { details } : {}),
    message,
  };
}

function fastmailFail(state, message, { latencyMs = 0, attempts = 1, details } = {}) {
  return { ok: false, connector: 'fastmail', state, latencyMs, attempts, ...(details ? { details } : {}), message };
}

function formatFastmailProbeError(err, latencyMs, signal) {
  if (signal?.aborted) return fastmailFail('cancelled', 'Connection test cancelled.', { latencyMs });
  if (err instanceof Refusal && (err.status === 401 || err.status === 403)) {
    return fastmailFail(
      'failed',
      `Fastmail rejected the API token (HTTP ${err.status}). Check that your read-only token is valid.`,
      { latencyMs },
    );
  }
  if (err?.jmapMethod) {
    const why = err.jmapType ? `refused to list your mailboxes (${err.jmapType})` : 'did not return your mailboxes';
    return fastmailFail(
      'failed',
      `Fastmail accepted the token but ${why}. In Fastmail, check that the token type is JMAP and that Email is ticked.`,
      { latencyMs, details: { authOk: true, jmapError: err.jmapType || null } },
    );
  }
  return fastmailFail('failed', `Fastmail test failed: ${describeSafeError(err, 'Fastmail')}`, { latencyMs });
}

async function verifyFastmailMailbox({
  fetchImpl,
  apiUrl,
  apiToken,
  accountId,
  mailbox,
  jmapOpts,
  startedAt,
  nowImpl,
  hidesWords,
}) {
  // The name of a mailbox can name a client, so another workspace is not told it.
  const named = hidesWords ? 'The mailbox of Settings' : `Mailbox "${mailbox}"`;
  const shown = hidesWords ? {} : { mailbox };
  const mbResp = await jmapFetchJson(
    fetchImpl,
    apiUrl,
    apiToken,
    { using: JMAP_USING, methodCalls: [['Mailbox/get', { accountId, properties: ['id', 'name', 'role'] }, 'mb0']] },
    jmapOpts,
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
    return fastmailFail(
      'failed',
      `Signed in to Fastmail. ${named} was not found. Create it in Fastmail or update the mailbox name.`,
      { latencyMs, details: { authOk: true, ...shown, mailboxFound: false } },
    );
  }
  return {
    ok: true,
    connector: 'fastmail',
    state: 'connected',
    latencyMs,
    attempts: 1,
    details: { authOk: true, ...shown, mailboxFound: true },
    message: `Connected to Fastmail · ${named} found (${latencyMs} ms).`,
  };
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
  const savedOmlxUrl = saved.omlxUrl || env.OMLX_BASE_URL || '';
  const baseUrl = String((allowOverrides && url) || savedOmlxUrl || 'http://127.0.0.1:8080/v1').replace(/\/+$/, '');
  const effectiveUseSaved = shouldUseSavedSecret(
    allowOverrides ? url : '',
    savedOmlxUrl,
    allowOverrides,
    useSavedSecret,
  );
  const { value: apiKey } = resolveSecret(appSettings, 'omlxApiKey', {
    draftToken: allowOverrides ? token : '',
    useSavedSecret: effectiveUseSaved,
    envFallback: effectiveUseSaved ? env.OMLX_API_KEY : '',
  });
  const startupWaitMs = clampStartupWaitMs(allowOverrides ? rawStartupWaitMs : undefined, saved.omlxStartupWaitSec);
  try {
    assertEgressAllowed(baseUrl, 'tier2_research');
  } catch {
    return omlxResult(false, 'failed', {
      startupWaitMs,
      message: 'Blocked: oMLX URL must be local (localhost/127.0.0.1) or Tailscale (*.ts.net / 100.64.0.0/10).',
    });
  }
  const client = new OmlxClient({ baseUrl, apiKey, fetchImpl, timeoutMs: attemptTimeoutMs });
  const startedAt = nowImpl();
  const deadline = startedAt + startupWaitMs;
  for (let attempts = 1; ; attempts += 1) {
    const remaining = Math.max(1000, deadline - nowImpl());
    const thisTimeout = Math.min(attemptTimeoutMs, startupWaitMs > 0 ? remaining : attemptTimeoutMs);
    try {
      const models = await client.listModels({ privacyTier: 'tier2_research', signal, timeoutMs: thisTimeout });
      const latencyMs = Math.max(0, nowImpl() - startedAt);
      const waited = attempts > 1;
      const message = waited
        ? `Connected to oMLX after ${(latencyMs / 1000).toFixed(1)}s startup wait (${attempts} attempts) · ${models.length} model(s) available.`
        : `Connected to oMLX · ${models.length} model(s) available (${latencyMs} ms).`;
      return omlxResult(true, 'connected', {
        latencyMs,
        attempts,
        waitedForStartup: waited,
        startupWaitMs,
        details: { url: baseUrl, modelCount: models.length, models: models.slice(0, 5).map((m) => m.id) },
        message,
      });
    } catch (err) {
      const latencyMs = Math.max(0, nowImpl() - startedAt);
      if (signal?.aborted)
        return omlxResult(false, 'cancelled', {
          latencyMs,
          attempts,
          waitedForStartup: attempts > 1,
          startupWaitMs,
          message: 'Connection test cancelled.',
        });
      const transient = isTransientOmlxStartupError(err, signal);
      const now = nowImpl();
      if (transient && now < deadline) {
        const delay = Math.min(
          DEFAULT_POLL_INTERVALS_MS[Math.min(attempts - 1, DEFAULT_POLL_INTERVALS_MS.length - 1)],
          Math.max(0, deadline - now),
        );
        if (delay > 0) {
          try {
            await sleepImpl(delay, signal);
          } catch {
            return omlxResult(false, 'cancelled', {
              latencyMs: Math.max(0, nowImpl() - startedAt),
              attempts,
              waitedForStartup: attempts > 1,
              startupWaitMs,
              message: 'Connection test cancelled.',
            });
          }
        }
        continue;
      }
      const reason = formatOmlxError(err);
      const message =
        transient && startupWaitMs > 0
          ? `oMLX did not respond within ${Math.round(startupWaitMs / 1000)}s (${attempts} attempts): ${reason}. Check that oMLX is running.`
          : `oMLX test failed: ${reason}`;
      return omlxResult(false, 'failed', {
        latencyMs,
        attempts,
        waitedForStartup: attempts > 1,
        startupWaitMs,
        message,
      });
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
  allowLoopbackForTest = false,
  nowImpl = Date.now,
} = {}) {
  const saved = appSettings ? appSettings.getSettings() : {};
  const sessionUrl = String((allowOverrides && url) || saved.fastmailSessionUrl || DEFAULT_FASTMAIL_SESSION_URL);
  const mailbox = String(
    allowOverrides && rawMailbox !== undefined ? rawMailbox : saved.fastmailMailbox || 'References',
  ).trim();
  // Validate the target URL BEFORE resolving or sending any saved token.
  try {
    assertAllowedJmapUrl(sessionUrl, { allowLoopbackForTest });
  } catch {
    return fastmailFail('failed', 'Fastmail JMAP endpoint must use https:// on fastmail.com.');
  }
  const { value: apiToken, locked } = resolveSecret(appSettings, 'fastmailToken', {
    draftToken: allowOverrides ? token : '',
    useSavedSecret,
  });
  if (!apiToken) {
    return fastmailFail(
      'not_configured',
      locked
        ? 'Encrypted secrets are locked (Keychain unavailable). Unlock Keychain or paste a Fastmail token to test.'
        : 'Fastmail API token is not set. Paste a read-only API token to test.',
      { attempts: 0 },
    );
  }
  const startedAt = nowImpl();
  try {
    const jmapOpts = { signal, timeoutMs: 10_000, allowLoopbackForTest };
    const session = await jmapFetchJson(fetchImpl, sessionUrl, apiToken, null, jmapOpts);
    const accountId = session?.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (!accountId || !session.apiUrl) {
      return fastmailFail('failed', 'Fastmail JMAP session is missing mail accountId or apiUrl.', {
        latencyMs: Math.max(0, nowImpl() - startedAt),
      });
    }
    try {
      assertAllowedJmapUrl(session.apiUrl, { allowLoopbackForTest });
    } catch {
      const host = URL.canParse(session.apiUrl) ? new URL(session.apiUrl).hostname.slice(0, 100) : 'an invalid address';
      return fastmailFail(
        'failed',
        `Fastmail accepted the token but pointed to a server ThoughtKnot does not allow: ${host}.`,
        { latencyMs: Math.max(0, nowImpl() - startedAt), details: { authOk: true } },
      );
    }
    if (mailbox) {
      return await verifyFastmailMailbox({
        fetchImpl,
        apiUrl: session.apiUrl,
        apiToken,
        accountId,
        mailbox,
        jmapOpts,
        startedAt,
        nowImpl,
        hidesWords: appSettings?.hidesWords === true,
      });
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
    return formatFastmailProbeError(err, Math.max(0, nowImpl() - startedAt), signal);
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
