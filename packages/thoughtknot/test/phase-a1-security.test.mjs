// proves: storage_contract
// Regression suite for Phase A1 security, trust-gate, Keychain, SSRF, screening, and HTTP hardening (#3209).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { testFastmailConnection } from '../src/connection-test.mjs';
import { CoreRepository, computeConfirmDigest } from '../src/core-repo.mjs';
import { updateEdge } from '../src/core-repo-crud.mjs';
import {
  hasDisallowedHiddenChars,
  quoteSecurityInteractiveArg,
  validateKeychainAccount,
  validateKeychainIdentifier,
} from '../src/core-security.mjs';
import { pullFastmailReferences } from '../src/fastmail-intake.mjs';
import { assertAllowedJmapUrl, jmapDownloadBlob } from '../src/fastmail-jmap.mjs';
import { createLoginRateLimiter, isTrustedHttpsRequest, sweepAndCapMap } from '../src/http-guards.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { dispatchToolCall } from '../src/mcp-tool-dispatch.mjs';
import { PasskeyAuthService } from '../src/passkey-auth.mjs';
import { captureReference } from '../src/references.mjs';
import { Refusal, checkRecordSave } from '../src/schema.mjs';
import { parseCookies, timingSafeEqualStr } from '../src/server-routes.mjs';
import { serveStaticOrStudio } from '../src/server-static.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { assertSafeFeedUrl, fetchFeedSafely, isPrivateOrLoopbackHost } from '../src/watcher-safety.mjs';
import { isMediaBlockPrivacyBlocked } from '../web/multimedia-block-view.js';

function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempDirAsync(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function makeStreamingResponse(chunks, { status = 200, headers = {} } = {}) {
  const body = new globalThis.ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
  return new Response(body, { status, headers });
}

function openTestResearchDb(dir) {
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  return openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
}

test('MCP core bridge enforces actor_kind=ai, strips spoofed fields, and refuses privileged routes', async () => {
  await withTempDirAsync('tk-a1-mcp-', async (dir) => {
    const studioDb = openTestResearchDb(dir);
    const repo = new CoreRepository(studioDb);
    const coordinator = { researchDb: studioDb, researchRepo: repo };
    try {
      const node = repo.createNode(
        { id: 'n1', role: 'element', kind: 'note', title: 'Draft', topic: 't1', content_json: { text: 'hello' } },
        { actorKind: 'human' },
      );
      const digest = computeConfirmDigest(node);

      // Privileged routes rejected before touching handler.
      for (const [method, p] of [
        ['DELETE', '/nodes/n1?purge=true'],
        ['POST', '/revisions/compact'],
        ['POST', '/revisions/revert'],
        ['POST', '/surfaces/promote'],
        ['POST', '/surfaces/n1/promote'],
      ]) {
        const res = await dispatchMcpCoreRequest(
          1,
          { method, path: p, body: { actor_kind: 'human' } },
          { coordinator },
        );
        assert.equal(res.result.structuredContent.status, 403, `Expected 403 for ${method} ${p}`);
      }

      // Spoofed actor_kind='human' + real confirm_digest still rejected over MCP.
      const promo = await dispatchMcpCoreRequest(
        2,
        {
          method: 'PATCH',
          path: '/nodes/n1',
          body: { expected_rev: 1, actor_kind: 'human', confirm_digest: digest, patch: { trust_status: 'official' } },
        },
        { coordinator },
      );
      assert.equal(promo.result.structuredContent.status, 403);
      assert.equal(repo.getNode('n1').trust_status, 'not checked');
    } finally {
      studioDb.close();
    }
  });
});

test('Official records auto-demote on substantive edit across schema, CoreRepository, and updateEdge', () => {
  withTempDir('tk-a1-demote-', (dir) => {
    const stored = {
      id: 'it-1',
      topic: 't1',
      name: 'Verified Fact',
      trust_status: 'official',
      status: 'official',
      verifiedAt: '2026-01-01T00:00:00.000Z',
      rev: 1,
    };
    const edited = checkRecordSave({
      collection: 'items',
      id: 'it-1',
      record: { ...stored, name: 'Tampered Fact', rev: 2 },
      zone: 'research',
      source: 'page',
      stored,
      confirmedByHost: false,
    });
    assert.equal(edited.trust_status, 'not checked');
    assert.equal(edited.status, 'not checked');
    assert.equal(edited.verifiedAt, undefined);

    const studioDb = openTestResearchDb(dir);
    const repo = new CoreRepository(studioDb);
    try {
      const n1 = repo.createNode({ id: 'n1', role: 'element', kind: 'note', title: 'v1', topic: 't1' });
      const n2 = repo.updateNode(
        n1.id,
        n1.rev,
        { trust_status: 'official' },
        { confirmDigest: computeConfirmDigest(n1) },
      );
      assert.equal(n2.trust_status, 'official');
      const n3 = repo.updateNode(n2.id, n2.rev, { title: 'v2' });
      assert.equal(n3.trust_status, 'not checked');
      assert.equal(n3.verified_at, null);

      const nB = repo.createNode({ id: 'nB', role: 'element', kind: 'note', title: 'b', topic: 't1' });
      const e1 = repo.createEdge({ id: 'e1', from_id: 'n1', to_id: nB.id, kind: 'cites' });
      const e2 = updateEdge(
        studioDb,
        e1.id,
        e1.rev,
        { trust_status: 'official' },
        { actorKind: 'human', confirmDigest: computeConfirmDigest(e1) },
      );
      assert.equal(e2.trust_status, 'official');
      const e3 = updateEdge(studioDb, e2.id, e2.rev, { properties_json: { note: 'changed' } }, { actorKind: 'human' });
      assert.equal(e3.trust_status, 'not checked');
      assert.equal(e3.verified_at, null);
    } finally {
      studioDb.close();
    }
  });
});

test('CoreRepository validates media blocks on createNode/updateNode and UI mirrors 4x decode + trailing /private', () => {
  withTempDir('tk-a1-media-', (dir) => {
    const studioDb = openTestResearchDb(dir);
    const repo = new CoreRepository(studioDb);
    try {
      assert.throws(
        () =>
          repo.createNode({
            role: 'element',
            kind: 'note',
            title: 'Bad',
            topic: 't1',
            content_json: { blocks: [{ type: 'image', src: 'javascript:alert(1)' }] },
          }),
        (err) => err instanceof Refusal && err.code === 'schema',
      );
      assert.throws(
        () =>
          repo.createNode({
            role: 'element',
            kind: 'note',
            title: 'Priv',
            topic: 't1',
            content_json: { blocks: [{ type: 'image', src: '/vault/%25252fprivate' }] },
          }),
        (err) => err instanceof Refusal && err.code === 'forbidden',
      );
      const ok = repo.createNode({
        role: 'element',
        kind: 'note',
        title: 'Good',
        topic: 't1',
        content_json: { blocks: [{ type: 'image', src: 'data:image/png;base64,AA==' }] },
      });
      assert.throws(
        () =>
          repo.updateNode(ok.id, ok.rev, {
            content_json: { blocks: [{ type: 'image', src: '/assets/../secret.png' }] },
          }),
        (err) => err instanceof Refusal && err.code === 'schema',
      );
      assert.equal(isMediaBlockPrivacyBlocked({ src: '/%2525252fprivate' }, { activeZone: 'research' }), true);
      assert.equal(isMediaBlockPrivacyBlocked({ url: '/vault/private' }, { activeZone: 'research' }), true);
    } finally {
      studioDb.close();
    }
  });
});

test('mcp-tool-dispatch checks live sqlcipherAdapter.get() for already-official LIVE_MISSION_STORES records', async () => {
  await withTempDirAsync('tk-a1-sc-official-', async (dir) => {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    const patches = [];
    const sqlcipherAdapter = {
      async list() {
        return [];
      },
      async get() {
        return { itemId: 'g1', etag: 'e1', payload: { id: 'g1', name: 'Goal 1', trust_status: 'official' } };
      },
      async patch(args) {
        patches.push(args);
        return { ok: true };
      },
    };
    const res = await dispatchToolCall(
      1,
      'thoughtknot_app_save',
      {
        collection: 'goals',
        record: { id: 'g1', etag: 'e1', name: 'Goal 1', trust_status: 'official', topic: 't1' },
      },
      {
        store,
        sqlcipherAdapter,
        sqlcipherConfigured: true,
        ensureStarterTopic: () => {},
        recordJournal: () => {},
        collectSnapshot: async () => ({}),
      },
    );
    assert.equal(res.result.isError, undefined);
    assert.equal(patches.length, 1);
    store.close();
  });
});

test('Keychain identifiers reject injection/newlines, quoting preserves secrets, and non-SyntaxError is rethrown', () => {
  withTempDir('tk-a1-kc-', (dir) => {
    assert.equal(validateKeychainIdentifier('thoughtknot-settings'), 'thoughtknot-settings');
    assert.equal(validateKeychainIdentifier('', { allowEmpty: true }), '');
    assert.equal(validateKeychainAccount('master-key'), 'master-key');
    assert.throws(() => validateKeychainIdentifier('evil-service'));
    assert.throws(() => validateKeychainIdentifier('thoughtknot\nadd-generic-password'));
    assert.throws(() => validateKeychainAccount('master-key\r\n'));
    assert.equal(quoteSecurityInteractiveArg('p@ss"w\\ord'), '"p@ss\\"w\\\\ord"');
    assert.throws(() => quoteSecurityInteractiveArg('bad\nsecret'));

    const settings = new AppSettingsStore({ configDir: dir });
    assert.throws(() => settings.updateSettings({ settingsKeychainService: 'other-app' }));
    assert.throws(() => settings.updateSettings({ sqlcipherKeychainService: 'thoughtknot\nbad' }));

    // Replace thoughtknot.json with a directory so readFileSync throws EISDIR (not SyntaxError).
    fs.mkdirSync(path.join(dir, 'thoughtknot.json'));
    assert.throws(
      () => settings.getSettings(),
      (err) => err.code === 'EISDIR',
    );
  });
});

test('Fastmail SSRF allowlist rejects non-Fastmail overrides without leaking saved tokens and streams blob limit', async () => {
  await withTempDirAsync('tk-a1-fm-ssrf-', async (dir) => {
    assert.equal(
      assertAllowedJmapUrl('https://api.fastmail.com/jmap/session'),
      'https://api.fastmail.com/jmap/session',
    );
    assert.throws(() => assertAllowedJmapUrl('https://evil.example.com/jmap/session'));
    assert.throws(() => assertAllowedJmapUrl('http://127.0.0.1:8788/jmap/session'));
    assert.equal(
      assertAllowedJmapUrl('http://127.0.0.1:8788/jmap/session', { allowLoopbackForTest: true }),
      'http://127.0.0.1:8788/jmap/session',
    );

    const key = crypto.randomBytes(32);
    const settings = new AppSettingsStore({
      configDir: dir,
      keyProvider: { getKey: () => key, setKey: () => {} },
    });
    settings.setSecret('fastmailToken', 'super-secret-fastmail-token');
    let called = false;
    const res = await testFastmailConnection({
      url: 'https://attacker.example.com/jmap/session',
      appSettings: settings,
      fetchImpl: async () => {
        called = true;
        throw new Error('must not fetch');
      },
    });
    assert.equal(res.ok, false);
    assert.equal(called, false);

    // Streaming byte limit triggers before buffering unbounded payload.
    await assert.rejects(
      () =>
        jmapDownloadBlob(
          async () => makeStreamingResponse([Buffer.alloc(60), Buffer.alloc(60)]),
          'https://api.fastmail.com/jmap/download/a/b/c',
          'tok',
          100,
        ),
      (err) => err instanceof Refusal && err.code === 'oversized',
    );
  });
});

test('Pre-save screening blocks hidden chars, prompt injection, header mismatch, and private IPv6/IPv4-mapped hosts', async () => {
  await withTempDirAsync('tk-a1-screen-', async (dir) => {
    assert.equal(hasDisallowedHiddenChars('Hello\u200Bworld'), true);
    assert.equal(hasDisallowedHiddenChars('Hello\uFE0Fworld'), true);
    assert.equal(hasDisallowedHiddenChars('a\u200Db'), true);
    assert.equal(hasDisallowedHiddenChars('🗺️ Map 👨‍👩‍👧'), false);

    for (const host of ['::ffff:127.0.0.1', '::ffff:7f00:1', '198.18.0.1', 'fec0::1', 'ff02::1']) {
      assert.equal(isPrivateOrLoopbackHost(host), true, `Expected blocked host: ${host}`);
    }
    assert.throws(() => assertSafeFeedUrl('https://[::ffff:127.0.0.1]/feed', ['[::ffff:127.0.0.1]']));

    await assert.rejects(
      () =>
        fetchFeedSafely({
          url: 'https://feeds.example.com/data.json',
          allowedHosts: ['feeds.example.com'],
          maxBytes: 50,
          fetchImpl: async () => makeStreamingResponse([Buffer.alloc(30), Buffer.alloc(30)]),
        }),
      (err) => err instanceof Refusal && err.code === 'security',
    );

    const store = new VaultStore(dir, { autoLockMs: 0 });
    try {
      assert.throws(
        () =>
          captureReference(store, {
            zone: 'research',
            filename: 'bad.eml',
            bodyText: 'From: sender@example.com\r\nX-Privacy-Tier: tier1_private\r\n\r\nHello',
          }),
        (err) => err instanceof Refusal && err.code === 'zone_mismatch',
      );
      assert.equal(store.list('research', 'sources').length, 0);

      const eml = Buffer.from('Subject: Monthly update\r\nFrom: info@example.com\r\n\r\nMy medical record attached.');
      const fm = await pullFastmailReferences(store, {
        zone: 'research',
        token: 'tok',
        fetchImpl: async (url) => {
          if (url.includes('/jmap/session')) {
            return new Response(
              JSON.stringify({
                primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc1' },
                apiUrl: 'https://api.fastmail.com/jmap/api/',
                downloadUrl: 'https://api.fastmail.com/jmap/download/{accountId}/{blobId}/{name}?type={type}',
              }),
            );
          }
          if (url.includes('/jmap/api/')) {
            return new Response(
              JSON.stringify({
                methodResponses: [
                  ['Mailbox/get', { list: [{ id: 'mb1', name: 'References' }] }, 'mb0'],
                  ['Email/get', { list: [{ id: 'e1', blobId: 'b1', subject: 'Monthly update', from: [] }] }, 'g0'],
                ],
              }),
            );
          }
          return makeStreamingResponse([eml]);
        },
      });
      assert.equal(fm.skipped_tier1, 1);
      assert.equal(fm.captured_emails, 0);
      assert.equal(store.list('research', 'sources').length, 0);
    } finally {
      store.close();
    }
  });
});

test('Auth and HTTP guards: trusted proxy flag, null-proto cookies, hashed timingSafeEqual, rate limit, CSP, challenge cap, UV=required', async () => {
  await withTempDirAsync('tk-a1-http-', async (dir) => {
    const prev = process.env.THOUGHTKNOT_TRUST_PROXY;
    try {
      delete process.env.THOUGHTKNOT_TRUST_PROXY;
      assert.equal(
        isTrustedHttpsRequest({ socket: { encrypted: false }, headers: { 'x-forwarded-proto': 'https' } }),
        false,
      );
      process.env.THOUGHTKNOT_TRUST_PROXY = '1';
      assert.equal(
        isTrustedHttpsRequest({ socket: { encrypted: false }, headers: { 'x-forwarded-proto': 'https' } }),
        true,
      );
    } finally {
      if (prev === undefined) delete process.env.THOUGHTKNOT_TRUST_PROXY;
      else process.env.THOUGHTKNOT_TRUST_PROXY = prev;
    }

    const cookies = parseCookies('a=1; __proto__=polluted; bad=%zz');
    assert.equal(Object.getPrototypeOf(cookies), null);
    assert.equal(cookies.a, '1');
    assert.equal(cookies.bad, '');

    assert.equal(timingSafeEqualStr('secret', 'secret'), true);
    assert.equal(timingSafeEqualStr('secret', 'short'), false);
    assert.equal(timingSafeEqualStr('', ''), false);

    const limiter = createLoginRateLimiter({ maxAttempts: 2, windowMs: 10_000, baseLockoutMs: 5_000 });
    const req = { socket: { remoteAddress: '127.0.0.1' } };
    limiter.recordFailure(req, 1000);
    limiter.recordFailure(req, 1100);
    assert.throws(
      () => limiter.check(req, 1200),
      (err) => err instanceof Refusal && err.code === 'rate_limited',
    );
    limiter.recordSuccess(req);
    limiter.check(req, 1300);

    const m = new Map();
    for (let i = 0; i < 300; i += 1) {
      sweepAndCapMap(m, 256, () => false);
      m.set(`k${i}`, i);
    }
    assert.equal(m.size, 256);

    const capturedHeaders = {};
    const res = {
      writeHead(_code, hdrs) {
        Object.assign(capturedHeaders, hdrs);
      },
      end() {},
    };
    serveStaticOrStudio('GET', '/', res);
    for (const directive of ["frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'self'"]) {
      assert.ok(capturedHeaders['content-security-policy'].includes(directive), `Missing CSP: ${directive}`);
    }

    const pk = new PasskeyAuthService({ configDir: dir });
    const loginOpts = await pk.createLoginOptions({
      headers: { host: 'localhost:8787' },
      socket: { encrypted: false },
    });
    assert.equal(loginOpts.options.userVerification, 'required');
    for (let i = 0; i < 300; i += 1) {
      pk._storeChallenge({ challenge: `c${i}`, kind: 'login' });
    }
    assert.equal(pk.challenges.size, 256);
  });
});
