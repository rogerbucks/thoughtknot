// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { testConnection } from '../src/connection-test.mjs';
import { buildMcpAppHtml, createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { Refusal } from '../src/schema.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMemoryKeyProvider(initial = null) {
  let key = initial;
  return {
    getKey: () => key,
    setKey: (buf) => {
      key = Buffer.from(buf);
    },
    clear: () => {
      key = null;
    },
  };
}

function makeFakeClock() {
  let now = 1000;
  const sleeps = [];
  return {
    nowImpl: () => now,
    sleepImpl: async (ms, signal) => {
      if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      sleeps.push(ms);
      now += ms;
    },
    sleeps,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('AppSettingsStore validates omlxStartupWaitSec default, valid range, and rejects bad values', () => {
  const cfgDir = makeTempDir('tk-omlx-wait-');
  try {
    const store = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
    assert.equal(store.getSettings().omlxStartupWaitSec, 30);

    const updated = store.updateSettings({ omlxStartupWaitSec: '45' });
    assert.equal(updated.omlxStartupWaitSec, 45);
    assert.equal(store.updateSettings({ omlxStartupWaitSec: 0 }).omlxStartupWaitSec, 0);
    assert.equal(store.updateSettings({ omlxStartupWaitSec: 120 }).omlxStartupWaitSec, 120);

    for (const bad of [-1, 121, 12.5, 'abc', '']) {
      assert.throws(
        () => store.updateSettings({ omlxStartupWaitSec: bad }),
        (err) => err instanceof Refusal,
      );
    }
  } finally {
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('oMLX connection test succeeds immediately and retries transient startup failures before succeeding', async () => {
  // Instant success (1 attempt).
  const okNow = await testConnection({
    connector: 'omlx',
    url: 'http://127.0.0.1:8080/v1',
    fetchImpl: async () =>
      new Response(JSON.stringify({ data: [{ id: 'qwen-local' }, { id: 'llama-local' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(okNow.ok, true);
  assert.equal(okNow.state, 'connected');
  assert.equal(okNow.attempts, 1);
  assert.equal(okNow.waitedForStartup, false);
  assert.equal(okNow.details.modelCount, 2);

  // Startup delay: ECONNREFUSED -> ECONNREFUSED -> HTTP 503 -> 200 OK.
  const clock = makeFakeClock();
  let calls = 0;
  const retryRes = await testConnection({
    connector: 'omlx',
    url: 'http://127.0.0.1:8080/v1',
    startupWaitMs: 10_000,
    nowImpl: clock.nowImpl,
    sleepImpl: clock.sleepImpl,
    fetchImpl: async () => {
      calls += 1;
      if (calls <= 2) {
        const err = new TypeError('fetch failed');
        err.cause = { code: 'ECONNREFUSED' };
        throw err;
      }
      if (calls === 3) {
        return new Response(JSON.stringify({ error: 'loading' }), { status: 503 });
      }
      return new Response(JSON.stringify({ data: [{ id: 'qwen-vl' }] }), { status: 200 });
    },
  });
  assert.equal(retryRes.ok, true);
  assert.equal(retryRes.state, 'connected');
  assert.equal(retryRes.attempts, 4);
  assert.equal(retryRes.waitedForStartup, true);
  assert.deepEqual(clock.sleeps, [1000, 1500, 2000]);
  assert.match(retryRes.message, /startup wait/i);
  assert.match(retryRes.message, /1 model\(s\)/i);
});

test('oMLX connection test reports startup exhaustion, fails fast on auth/404/egress, and supports cancel', async () => {
  // Startup exhaustion.
  const clock = makeFakeClock();
  const exhausted = await testConnection({
    connector: 'omlx',
    url: 'http://127.0.0.1:8080/v1',
    startupWaitMs: 3000,
    nowImpl: clock.nowImpl,
    sleepImpl: clock.sleepImpl,
    fetchImpl: async () => {
      const err = new TypeError('fetch failed');
      err.cause = { code: 'ECONNREFUSED' };
      throw err;
    },
  });
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.state, 'failed');
  assert.ok(exhausted.attempts >= 2);
  assert.match(exhausted.message, /did not respond within 3s/i);

  // Fail fast on HTTP 401 (1 attempt, secret redacted).
  let authCalls = 0;
  const dummyKey = ['omlx', 'secret', 'key', '999'].join('-');
  const authRes = await testConnection({
    connector: 'omlx',
    url: 'http://127.0.0.1:8080/v1',
    token: dummyKey,
    startupWaitMs: 30_000,
    fetchImpl: async () => {
      authCalls += 1;
      return new Response('{}', { status: 401 });
    },
  });
  assert.equal(authRes.ok, false);
  assert.equal(authCalls, 1);
  assert.equal(authRes.message.includes(dummyKey), false);

  // Fail fast on HTTP 404 with /v1 hint.
  let notFoundCalls = 0;
  const nfRes = await testConnection({
    connector: 'omlx',
    url: 'http://127.0.0.1:8080/bad',
    startupWaitMs: 30_000,
    fetchImpl: async () => {
      notFoundCalls += 1;
      return new Response('{}', { status: 404 });
    },
  });
  assert.equal(nfRes.ok, false);
  assert.equal(notFoundCalls, 1);
  assert.match(nfRes.message, /\/v1/);

  // Fail fast on non-local host (egress_blocked).
  let egressCalls = 0;
  const egressRes = await testConnection({
    connector: 'omlx',
    url: 'https://api.example.com/v1',
    startupWaitMs: 30_000,
    fetchImpl: async () => {
      egressCalls += 1;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(egressRes.ok, false);
  assert.equal(egressCalls, 0);
  assert.match(egressRes.message, /Blocked:/i);

  // Cancel mid-startup-wait via AbortController.
  const ctrl = new AbortController();
  const cancelRes = await testConnection({
    connector: 'omlx',
    url: 'http://127.0.0.1:8080/v1',
    startupWaitMs: 30_000,
    signal: ctrl.signal,
    sleepImpl: async (_ms, sig) => {
      ctrl.abort();
      if (sig?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    },
    fetchImpl: async () => {
      const err = new TypeError('fetch failed');
      err.cause = { code: 'ECONNREFUSED' };
      throw err;
    },
  });
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.state, 'cancelled');
});

test('Fastmail connection test checks missing token, mailbox match/miss, 401 redaction, and HTTPS guard', async () => {
  const missing = await testConnection({ connector: 'fastmail', useSavedSecret: false });
  assert.equal(missing.ok, false);
  assert.equal(missing.state, 'not_configured');

  const fmToken = ['fm', 'test', 'tok', '12345'].join('-');
  const mockSession = (mailboxes) => async (url) => {
    if (url.endsWith('/jmap/session')) {
      return new Response(
        JSON.stringify({
          apiUrl: 'https://api.fastmail.com/jmap/api/',
          primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc-1' },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ methodResponses: [['Mailbox/get', { list: mailboxes }, 'mb0']] }), {
      status: 200,
    });
  };

  const found = await testConnection({
    connector: 'fastmail',
    token: fmToken,
    mailbox: 'References',
    fetchImpl: mockSession([{ id: 'mb-1', name: 'References', role: null }]),
  });
  assert.equal(found.ok, true);
  assert.equal(found.state, 'connected');
  assert.equal(found.details.mailboxFound, true);
  assert.equal(JSON.stringify(found).includes(fmToken), false);

  const missed = await testConnection({
    connector: 'fastmail',
    token: fmToken,
    mailbox: 'MissingLabel',
    fetchImpl: mockSession([{ id: 'mb-1', name: 'Inbox', role: 'inbox' }]),
  });
  assert.equal(missed.ok, false);
  assert.equal(missed.details.authOk, true);
  assert.equal(missed.details.mailboxFound, false);
  assert.match(missed.message, /MissingLabel/);

  const unauth = await testConnection({
    connector: 'fastmail',
    token: fmToken,
    fetchImpl: async () => new Response(JSON.stringify({ detail: `bad ${fmToken}` }), { status: 401 }),
  });
  assert.equal(unauth.ok, false);
  assert.match(unauth.message, /401/);
  assert.equal(unauth.message.includes(fmToken), false);

  const insecure = await testConnection({
    connector: 'fastmail',
    url: 'http://example.com/jmap/session',
    token: fmToken,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(insecure.ok, false);
  assert.match(insecure.message, /https:\/\//i);
});

test('Fastmail connection test names the real cause when the token is accepted but the mailbox check fails (#3304)', async () => {
  const token = ['fm', 'test', 'tok', '67890'].join('-');
  const run = (apiUrl, methodResponses) =>
    testConnection({
      connector: 'fastmail',
      token,
      mailbox: 'References',
      fetchImpl: async (url) =>
        new Response(
          JSON.stringify(
            url.endsWith('/jmap/session')
              ? { apiUrl, primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc-1' } }
              : { methodResponses },
          ),
          { status: 200 },
        ),
    });
  const api = 'https://api.fastmail.com/jmap/api/';

  const refused = await run(api, [['error', { type: 'forbidden', description: token }, 'mb0']]);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /refused to list your mailboxes \(forbidden\).*JMAP/);
  assert.equal(JSON.stringify(refused).includes(token), false);

  const oddType = await run(api, [['error', { type: `x ${token}` }, 'mb0']]);
  assert.match(oddType.message, /did not return your mailboxes/);
  assert.equal(JSON.stringify(oddType).includes(token), false);

  const regional = await run('https://phl.api.fastmail.com/jmap/api/', [
    ['Mailbox/get', { list: [{ id: 'mb-1', name: 'References' }] }, 'mb0'],
  ]);
  assert.equal(regional.ok, true);

  const otherHost = await run('https://other.example.com/jmap/api/', []);
  assert.match(otherHost.message, /does not allow: other\.example\.com/);
});

test('SQLCipher connection test checks missing token, capabilities, 403 redaction, and local host guard', async () => {
  const missing = await testConnection({ connector: 'sqlcipher', useSavedSecret: false });
  assert.equal(missing.ok, false);
  assert.equal(missing.state, 'not_configured');

  const scToken = ['sc', 'bearer', 'tok', '7890'].join('-');
  const ok = await testConnection({
    connector: 'sqlcipher',
    url: 'http://127.0.0.1:8788',
    token: scToken,
    fetchImpl: async () => new Response(JSON.stringify({ adapter: 'sqlcipher', writable: true }), { status: 200 }),
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.state, 'connected');
  assert.equal(ok.details.writable, true);
  assert.equal(JSON.stringify(ok).includes(scToken), false);

  const denied = await testConnection({
    connector: 'sqlcipher',
    url: 'http://127.0.0.1:8788',
    token: scToken,
    fetchImpl: async () => new Response(JSON.stringify({ message: `denied Bearer ${scToken}` }), { status: 403 }),
  });
  assert.equal(denied.ok, false);
  assert.match(denied.message, /403/);
  assert.equal(denied.message.includes(scToken), false);

  const remote = await testConnection({
    connector: 'sqlcipher',
    url: 'https://remote.example.com:8788',
    token: scToken,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(remote.ok, false);
  assert.match(remote.message, /non-local/i);
});

test('POST /api/host/settings/test-connection enforces auth+CSRF, honors draft secrets without saving, and respects useSavedSecret=false', async () => {
  const vaultDir = makeTempDir('tk-test-conn-vault-');
  const cfgDir = makeTempDir('tk-test-conn-cfg-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const savedTok = ['saved', 'sc', 'tok', '111'].join('-');
  const draftTok = ['draft', 'sc', 'tok', '222'].join('-');
  settingsStore.applyUpdate({ secrets: { sqlcipherToken: savedTok } });

  const seenAuth = [];
  const fetchImpl = async (_url, init) => {
    seenAuth.push(init?.headers?.Authorization || init?.headers?.authorization || '');
    return new Response(JSON.stringify({ adapter: 'sqlcipher', writable: true }), { status: 200 });
  };
  const { server, accessSecret } = createStudioServer({ vaultRoot: vaultDir, settingsStore, fetchImpl });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const unauth = await fetch(`${base}/api/host/settings/test-connection`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ connector: 'sqlcipher' }),
    });
    assert.equal(unauth.status, 403);

    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: accessSecret }),
    });
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];
    const { csrf } = await loginRes.json();

    const noCsrf = await fetch(`${base}/api/host/settings/test-connection`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ connector: 'sqlcipher' }),
    });
    assert.equal(noCsrf.status, 403);

    // Draft token tested without persisting to disk or echoing.
    const draftRes = await fetch(`${base}/api/host/settings/test-connection`, {
      method: 'POST',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ connector: 'sqlcipher', token: draftTok }),
    });
    assert.equal(draftRes.status, 200);
    const draftText = await draftRes.text();
    assert.equal(draftText.includes(draftTok), false);
    assert.equal(JSON.parse(draftText).ok, true);
    assert.equal(seenAuth.at(-1), `Bearer ${draftTok}`);
    assert.equal(settingsStore.getSecret('sqlcipherToken'), savedTok);

    // useSavedSecret: false must not reuse saved token.
    const clearedRes = await fetch(`${base}/api/host/settings/test-connection`, {
      method: 'POST',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ connector: 'sqlcipher', useSavedSecret: false }),
    });
    assert.equal(clearedRes.status, 200);
    assert.equal((await clearedRes.json()).state, 'not_configured');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('MCP thoughtknot_test_connection uses saved settings only and ignores override arguments', async () => {
  const vaultDir = makeTempDir('tk-mcp-conn-vault-');
  const cfgDir = makeTempDir('tk-mcp-conn-cfg-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const savedKey = ['omlx', 'sealed', 'tok', '333'].join('-');
  const spoofKey = ['spoof', 'key', '444'].join('-');
  settingsStore.applyUpdate({
    settings: { omlxUrl: 'http://127.0.0.1:8080/v1', omlxStartupWaitSec: 15 },
    secrets: { omlxApiKey: savedKey },
  });

  let seenUrl = '';
  let seenAuth = '';
  const { handleRequest, close } = createStudioMcpHandler({
    vaultRoot: vaultDir,
    settingsStore,
    mcpBridgeJsPath: '',
    fetchImpl: async (url, init) => {
      seenUrl = url;
      seenAuth = init?.headers?.authorization || '';
      return new Response(JSON.stringify({ data: [{ id: 'local-model' }] }), { status: 200 });
    },
  });
  try {
    const res = await handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_test_connection',
        arguments: { connector: 'omlx', url: 'https://evil.example.com/v1', token: spoofKey },
      },
    });
    assert.equal(res.result.structuredContent.ok, true);
    assert.equal(seenUrl, 'http://127.0.0.1:8080/v1/models');
    assert.equal(seenAuth, `Bearer ${savedKey}`);
    assert.equal(JSON.stringify(res).includes(savedKey), false);
    assert.equal(JSON.stringify(res).includes(spoofKey), false);

    const snap = await handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_app_snapshot', arguments: {} },
    });
    assert.equal(snap.result.structuredContent.appSettingsStatus.omlxStartupWaitSec, 15);
    assert.equal(snap.result.structuredContent.appSettingsStatus.omlxConfigured, true);
    assert.equal(JSON.stringify(snap).includes(savedKey), false);
  } finally {
    close();
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('UI parity and safety guards for connection testing across host and MCP App', () => {
  const html = buildMcpAppHtml();
  assert.ok(html.includes('id="settingsConnList"'));
  assert.ok(html.includes('thoughtknot_test_connection'));
  assert.ok(html.includes('/api/host/settings/test-connection'));

  const settingsJs = fs.readFileSync(path.join(PKG_DIR, 'web', 'settings-dialog.js'), 'utf8');
  assert.ok(settingsJs.includes('/api/host/settings/test-connection'));
  assert.ok(settingsJs.includes('omlxStartupWaitSec'));
  assert.ok(settingsJs.includes('Test SQLCipher Connection'));
  assert.ok(settingsJs.includes('Test oMLX Connection'));
  assert.ok(settingsJs.includes('Test Fastmail Connection'));

  const connSrc = fs.readFileSync(path.join(PKG_DIR, 'src', 'connection-test.mjs'), 'utf8');
  assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(connSrc), false);
  assert.equal(/Studio/i.test(connSrc), false);
  // Guard against leaking raw caught exception text or stack traces over HTTP responses.
  assert.equal(/\berr\.message\b|\berr\.stack\b|\bString\(err\)/.test(connSrc), false);
});

test('connection tests never expose raw exception messages or stack traces', async () => {
  const secretTrace = 'INTERNAL_STACK_MARKER_9876';
  const fmPlaceholder = ['fm', 'tok', 'test'].join('-');
  const scPlaceholder = ['sc', 'tok', 'test'].join('-');
  const explodingFetch = async () => {
    const err = new Error(`boom ${secretTrace}`);
    err.stack = `Error: ${secretTrace}\n    at secretFile.mjs:42:7`;
    throw err;
  };
  for (const opts of [
    { connector: 'omlx', url: 'http://127.0.0.1:8080/v1', startupWaitMs: 0 },
    { connector: 'fastmail', url: 'https://api.fastmail.com/jmap/session', token: fmPlaceholder },
    { connector: 'sqlcipher', url: 'http://127.0.0.1:8788', token: scPlaceholder },
  ]) {
    const res = await testConnection({ ...opts, fetchImpl: explodingFetch });
    assert.equal(res.ok, false);
    assert.equal(JSON.stringify(res).includes(secretTrace), false);
    assert.equal(JSON.stringify(res).includes('secretFile.mjs'), false);
  }
});
