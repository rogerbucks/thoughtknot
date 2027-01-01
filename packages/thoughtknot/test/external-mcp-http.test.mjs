// proves: external_mcp_http
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { EXTERNAL_TOKENS_FILENAME, ExternalMcpTokenStore, hashExternalToken } from '../src/external-mcp-tokens.mjs';
import { parseBridgeCliArgs, validateBridgeUrl } from '../src/mcp-http-bridge.mjs';
import { resolveMcpScope } from '../src/mcp-scope.mjs';
import { createStudioServer } from '../src/server.mjs';
import { createScopedStoreView } from '../src/external-views.mjs';
import { EXTERNAL_MCP_MAX_BODY_BYTES } from '../src/server-external-mcp.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const execFileAsync = promisify(execFile);
const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const TOKEN_CLI = path.resolve(THIS_DIR, '../src/external-token-cli.mjs');
const BRIDGE_CLI = path.resolve(THIS_DIR, '../src/mcp-http-bridge.mjs');
const TEST_KEY = crypto.randomBytes(32).toString('hex');

function makeTempDirs(prefix) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const vaultRoot = path.join(base, 'vault');
  const configDir = path.join(base, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  return { base, vaultRoot, configDir, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

function dispatch(server, { method = 'GET', url = '/', headers = {}, body, remoteAddress = '127.0.0.1' } = {}) {
  return new Promise((resolve) => {
    const rawBody = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.socket = { remoteAddress, encrypted: false };
    req.headers = {
      host: '127.0.0.1:8787',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    const chunks = [];
    res.setHeader = (k, v) => {
      res.headers[k.toLowerCase()] = v;
    };
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) res.headers[k.toLowerCase()] = v;
      return res;
    };
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text || '{}') });
    };
    server.emit('request', req, res);
  });
}

async function loginHost(server, accessSecret) {
  const login = await dispatch(server, {
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'content-type': 'application/json' },
    body: { secret: accessSecret },
  });
  assert.equal(login.status, 200);
  const cookie = String(login.headers['set-cookie']).split(';')[0];
  const csrf = login.json().csrf;
  return { cookie, csrf, headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' } };
}

test('ExternalMcpTokenStore hashes tokens at 0600, omits hashes in list, enforces TTL and revocation', () => {
  const dirs = makeTempDirs('tk-ext-tok-');
  try {
    const store = new ExternalMcpTokenStore({ configDir: dirs.configDir });
    const baseNow = Date.parse('2026-06-01T00:00:00.000Z');
    const minted = store.mintToken({
      clientId: 'client-alpha',
      topics: ['topic-a', 'topic-b'],
      allowPropose: true,
      allowCreateTopics: true,
      topicPrefix: 'ext-',
      now: baseNow,
    });
    assert.match(minted.token, /^tk_ext_[0-9a-f]{48}$/);
    assert.equal(minted.record.tokenPrefix, minted.token.slice(0, 12));
    assert.equal(minted.record.tokenHash, undefined);
    assert.equal(minted.record.expiresAt, new Date(baseNow + 30 * 86400_000).toISOString());

    const rawFile = fs.readFileSync(path.join(dirs.configDir, EXTERNAL_TOKENS_FILENAME), 'utf8');
    assert.ok(!rawFile.includes(minted.token), 'plaintext token must never be written to disk');
    assert.ok(rawFile.includes(hashExternalToken(minted.token)), 'SHA-256 digest must be persisted');
    const mode = fs.statSync(path.join(dirs.configDir, EXTERNAL_TOKENS_FILENAME)).mode & 0o777;
    assert.equal(mode, 0o600);

    const listed = store.listTokens();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].tokenHash, undefined);
    assert.equal(listed[0].token, undefined);

    assert.throws(() => store.mintToken({ clientId: 'bad', topics: ['topic-a'], ttlDays: 0 }));
    assert.throws(() => store.mintToken({ clientId: 'bad', topics: ['topic-a'], ttlDays: 366 }));
    assert.throws(() => store.mintToken({ clientId: 'bad', topics: ['topic-a'], collections: ['goals'] }));
    assert.throws(() => store.mintToken({ clientId: 'bad', topics: ['topic-a'], collections: ['sources'] }));
    assert.throws(() => store.mintToken({ clientId: 'bad', topics: ['topic-a'], collections: ['recipes'] }));

    const noExpiry = store.mintToken({ clientId: 'client-long', topics: ['topic-a'], ttlDays: null, now: baseNow });
    assert.equal(noExpiry.record.expiresAt, null);

    // Valid before expiry, rejected after expiry.
    const ok = store.verifyToken(minted.token, { now: baseNow + 1000 });
    assert.ok(ok);
    assert.equal(ok.record.id, minted.record.id);
    assert.ok(ok.record.lastUsedAt);
    assert.equal(store.verifyToken(minted.token, { now: baseNow + 31 * 86400_000 }), null);
    assert.ok(store.verifyToken(noExpiry.token, { now: baseNow + 400 * 86400_000 }));

    // Revoke immediately invalidates token.
    const revoked = store.revokeToken(minted.record.id, { now: baseNow + 2000 });
    assert.ok(revoked.revokedAt);
    assert.equal(store.verifyToken(minted.token, { now: baseNow + 3000 }), null);
  } finally {
    dirs.cleanup();
  }
});

test('/mcp/external enforces auth, Origin, methods, scoping, batch/body bounds, and Tier 1 isolation (SQLite)', async () => {
  const dirs = makeTempDirs('tk-ext-http-');
  const accessSecret = 'host-secret-value-12345';
  const srv = createStudioServer({
    spaces: null,
    vaultRoot: dirs.vaultRoot,
    configDir: dirs.configDir,
    accessSecret,
    researchKeyHex: TEST_KEY,
    dbPollMs: 60_000,
  });
  try {
    // Unlock Tier 1 private vault and seed a secret private record.
    await srv.store.keyRing.initAsync('test-passphrase-12345');
    srv.store.save({
      zone: 'private',
      collection: 'items',
      id: 'priv-secret-1',
      record: { id: 'priv-secret-1', name: 'Top Secret Private Note', note: 'Never leak this', topic: 'topic-a' },
      source: 'host',
    });
    // Seed Tier 2 research records across allowed and disallowed topics + hard-blocked collections.
    srv.store.save({
      zone: 'research',
      collection: 'topics',
      id: 'topic-a',
      record: { id: 'topic-a', name: 'Topic A', role: 'container', default_layout: 'spatial', rev: 1 },
      source: 'host',
    });
    srv.store.save({
      zone: 'research',
      collection: 'topics',
      id: 'topic-hidden',
      record: { id: 'topic-hidden', name: 'Hidden Topic', role: 'container', default_layout: 'spatial', rev: 1 },
      source: 'host',
    });
    srv.store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-a1',
      record: { id: 'item-a1', topic: 'topic-a', name: 'Allowed Note', note: 'Visible content', rev: 1 },
      source: 'host',
    });
    srv.store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-hidden',
      record: { id: 'item-hidden', topic: 'topic-hidden', name: 'Hidden Note', note: 'Must stay hidden', rev: 1 },
      source: 'host',
    });
    srv.store.save({
      zone: 'research',
      collection: 'goals',
      id: 'goal-1',
      record: { id: 'goal-1', topic: 'topic-a', title: 'Blocked Goal', rev: 1 },
      source: 'host',
    });

    const proposeTok = srv.externalTokens.mintToken({
      clientId: 'ext-writer',
      topics: ['topic-a'],
      allowPropose: true,
      allowCreateTopics: true,
      topicPrefix: 'ext-',
    });
    const roTok = srv.externalTokens.mintToken({
      clientId: 'ext-reader',
      topics: ['topic-a'],
      allowPropose: false,
    });
    const authHdr = { authorization: `Bearer ${proposeTok.token}`, 'content-type': 'application/json' };

    // Missing/invalid token -> 401 + WWW-Authenticate.
    const noAuth = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      body: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.headers['www-authenticate'], 'Bearer');
    assert.equal(noAuth.headers['set-cookie'], undefined);

    // Cross-origin Origin -> 403, zero CORS headers (POST and GET).
    for (const method of ['POST', 'GET']) {
      const xOrigin = await dispatch(srv.server, {
        method,
        url: '/mcp/external',
        headers: { ...authHdr, origin: 'https://evil.example' },
        body: method === 'POST' ? { jsonrpc: '2.0', id: 1, method: 'ping' } : undefined,
      });
      assert.equal(xOrigin.status, 403);
      assert.equal(xOrigin.headers['access-control-allow-origin'], undefined);
    }

    // GET -> 405, DELETE -> 204.
    const getRes = await dispatch(srv.server, { method: 'GET', url: '/mcp/external', headers: authHdr });
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.allow, 'POST, DELETE');
    const delRes = await dispatch(srv.server, { method: 'DELETE', url: '/mcp/external', headers: authHdr });
    assert.equal(delRes.status, 204);

    // Notification -> 202 empty.
    const notif = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    assert.equal(notif.status, 202);
    assert.equal(notif.text, '');

    // Initialize + tools/list -> 200, no-store, no cookies.
    const initRes = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    });
    assert.equal(initRes.status, 200);
    assert.equal(initRes.headers['cache-control'], 'no-store');
    assert.equal(initRes.headers['set-cookie'], undefined);
    assert.equal(initRes.json().result.capabilities.resources, undefined);

    const toolsRes = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    });
    const toolNames = toolsRes.json().result.tools.map((t) => t.name);
    assert.ok(toolNames.includes('thoughtknot_list'));
    assert.ok(toolNames.includes('thoughtknot_propose_record'));
    assert.ok(toolNames.includes('thoughtknot_propose_container'));
    assert.ok(!toolNames.includes('open_thoughtknot'));

    // Scoped list sees topic-a item only.
    const listRes = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'thoughtknot_list', arguments: { collection: 'items' } },
      },
    });
    const ids = listRes.json().result.structuredContent.records.map((r) => r.id);
    assert.deepEqual(ids, ['item-a1']);

    // Out-of-scope topic, hard-blocked collection, and private zone are refused.
    for (const args of [
      { collection: 'items', topic: 'topic-hidden' },
      { collection: 'goals' },
      { collection: 'sources' },
      { collection: 'recipes' },
      { collection: 'items', zone: 'private' },
    ]) {
      const r = await dispatch(srv.server, {
        method: 'POST',
        url: '/mcp/external',
        headers: authHdr,
        body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'thoughtknot_list', arguments: args } },
      });
      const body = r.json();
      assert.ok(body.error || body.result?.isError, `expected refusal for ${JSON.stringify(args)}`);
    }

    // Propose record & container work on SQLite-backed store with scoped provenance.
    const propRec = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_record',
          arguments: { collection: 'items', record: { id: 'ext-item-1', name: 'External Note', topic: 'topic-a' } },
        },
      },
    });
    assert.equal(propRec.status, 200);
    assert.equal(propRec.json().result.structuredContent.saved.trust_status, 'not checked');

    const propCtr = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_propose_container',
          arguments: {
            kind: 'container',
            title: 'External Group',
            topic: 'topic-a',
            children: [{ child_id: 'ext-item-1' }],
          },
        },
      },
    });
    assert.equal(propCtr.status, 200);
    assert.equal(propCtr.json().result.structuredContent.trust_status, 'not checked');

    // Direct createScopedStoreView checks: Tier 1 unreachable even while unlocked, readOnly blocks writes.
    const roScope = resolveMcpScope({ profile: 'external-research', topics: ['topic-a'], readOnly: true });
    const roView = createScopedStoreView(srv.store, roScope);
    assert.equal(roView.keyRing, null);
    assert.equal(roView.coordinator.privateDb, null);
    assert.equal(roView.coordinator.missionAdapter, null);
    assert.throws(() => roView.get('private', 'items', 'priv-secret-1'));
    assert.throws(() => roView.list('private', 'items'));
    assert.throws(() => roView.search('private', 'Secret'));
    assert.throws(() => roView.save({ zone: 'research', collection: 'items', id: 'x', record: {} }));
    assert.throws(() => roView.delete('research', 'items', 'item-a1'));
    assert.throws(() => roView.remove('research', 'items', 'item-a1'));
    assert.throws(() => roView.patch('research', 'items', 'item-a1', {}));
    roView.close();
    assert.equal(srv.store.get('private', 'items', 'priv-secret-1').name, 'Top Secret Private Note');

    // Read-only token rejects write tool.
    const roWrite = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: { authorization: `Bearer ${roTok.token}`, 'content-type': 'application/json' },
      body: {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'thoughtknot_propose_record', arguments: { collection: 'items', record: { name: 'Nope' } } },
      },
    });
    assert.ok(roWrite.json().error);

    // Oversized body (>512 KB) and oversized batch (>20) rejected.
    const bigBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 8,
      method: 'ping',
      pad: 'x'.repeat(EXTERNAL_MCP_MAX_BODY_BYTES),
    });
    const bigRes = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: bigBody,
    });
    assert.equal(bigRes.status, 413);

    const bigBatch = Array.from({ length: 21 }, (_, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'ping' }));
    const batchRes = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      headers: authHdr,
      body: bigBatch,
    });
    assert.equal(batchRes.status, 400);

    // Rate limiting: 120 req/min per token, 20 auth failures/min per IP.
    const ip = '198.51.100.7';
    for (let i = 0; i < 20; i += 1) {
      const fail = await dispatch(srv.server, {
        method: 'POST',
        url: '/mcp/external',
        remoteAddress: ip,
        headers: { authorization: `Bearer tk_ext_${'0'.repeat(48)}`, 'content-type': 'application/json' },
        body: { jsonrpc: '2.0', id: 1, method: 'ping' },
      });
      assert.equal(fail.status, 401);
    }
    const lockedOut = await dispatch(srv.server, {
      method: 'POST',
      url: '/mcp/external',
      remoteAddress: ip,
      headers: { authorization: `Bearer tk_ext_${'0'.repeat(48)}`, 'content-type': 'application/json' },
      body: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    assert.equal(lockedOut.status, 429);
  } finally {
    await new Promise((resolve) => srv.server.close(resolve));
    dirs.cleanup();
  }
});

test('a token that is taken back stops at once, and another program can not bring it back', async (t) => {
  const dirs = makeTempDirs('tk-ext-back-');
  const accessSecret = 'host-secret-value-12345';
  const options = { vaultRoot: dirs.vaultRoot, configDir: dirs.configDir, accessSecret, researchKeyHex: TEST_KEY };
  const srv = createStudioServer({ spaces: null, ...options, dbPollMs: 0 });
  t.after(async () => {
    await new Promise((done) => srv.server.close(done));
    dirs.cleanup();
  });
  await new Promise((done) => srv.server.listen(0, '127.0.0.1', done));
  const mine = new ExternalMcpTokenStore({ configDir: dirs.configDir });
  const send = (token, whenHalf, body = '[{"jsonrpc":"2.0","id":1,"method":"tools/list"}]') =>
    new Promise((resolve, reject) => {
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      const at = { host: '127.0.0.1', port: srv.server.address().port, path: '/mcp/external', method: 'POST', headers };
      const req = http.request(at, (res) => res.resume().on('end', () => resolve(res.statusCode)));
      req.on('error', reject);
      req.write(body.slice(0, 20));
      setTimeout(() => {
        whenHalf();
        req.end(body.slice(20));
      }, 150);
    });

  const one = mine.mintToken({ clientId: 'one', topics: ['topic-a'] });
  assert.equal(await send(one.token, () => {}), 200);
  assert.equal(await send(one.token, () => mine.revokeToken(one.record.id)), 401);

  // Between two calls of one batch.
  const three = mine.mintToken({ clientId: 'three', topics: ['topic-a'] });
  const { isGood } = srv.externalTokens;
  let asked = 0;
  srv.externalTokens.isGood = function (auth) {
    asked += 1;
    if (asked === 3) mine.revokeToken(three.record.id);
    return isGood.call(this, auth);
  };
  const pair = [1, 2].map((id) => ({ jsonrpc: '2.0', id, method: 'tools/list' }));
  assert.equal(await send(three.token, () => {}, JSON.stringify(pair)), 401);
  assert.equal(asked, 3);
  srv.externalTokens.isGood = isGood;

  // The server writes its own copy, from before, just after the token was taken back.
  const four = mine.mintToken({ clientId: 'four', topics: ['topic-a'] });
  const tokens = path.join(dirs.configDir, EXTERNAL_TOKENS_FILENAME);
  const copy = fs.readFileSync(tokens);
  const { wait } = Atomics;
  t.after(() => (Atomics.wait = wait));
  Atomics.wait = (...args) => {
    Atomics.wait = wait;
    fs.writeFileSync(tokens, copy);
    return wait(...args);
  };
  mine.revokeToken(four.record.id);
  assert.equal(new ExternalMcpTokenStore({ configDir: dirs.configDir }).verifyToken(four.token), null);

  // The last use is not written again within a minute, so a write by the server can't undo one by the command line.
  const two = mine.mintToken({ clientId: 'two', topics: ['topic-a'] });
  const file = path.join(dirs.configDir, EXTERNAL_TOKENS_FILENAME);
  assert.ok(mine.verifyToken(two.token));
  const before = fs.statSync(file).ino;
  assert.ok(mine.verifyToken(two.token));
  assert.equal(fs.statSync(file).ino, before);
});

test('host-only /api/host/external-tokens routes require session + CSRF and manage lifecycle', async () => {
  const dirs = makeTempDirs('tk-ext-host-');
  const accessSecret = 'host-session-secret-xyz';
  const srv = createStudioServer({
    spaces: null,
    vaultRoot: dirs.vaultRoot,
    configDir: dirs.configDir,
    accessSecret,
    dbPollMs: 60_000,
  });
  try {
    // Unauthenticated rejected by requireSession (403 across all /api/host/* routes).
    const unauth = await dispatch(srv.server, { url: '/api/host/external-tokens' });
    assert.equal(unauth.status, 403);

    const host = await loginHost(srv.server, accessSecret);
    const noCsrf = await dispatch(srv.server, {
      method: 'POST',
      url: '/api/host/external-tokens',
      headers: { cookie: host.cookie, 'content-type': 'application/json' },
      body: { clientId: 'host-test', topics: ['topic-a'] },
    });
    assert.equal(noCsrf.status, 403);

    const created = await dispatch(srv.server, {
      method: 'POST',
      url: '/api/host/external-tokens',
      headers: host.headers,
      body: { clientId: 'host-test', topics: ['topic-a'] },
    });
    assert.equal(created.status, 201);
    const { token, record } = created.json();
    assert.match(token, /^tk_ext_[0-9a-f]{48}$/);

    const listRes = await dispatch(srv.server, { url: '/api/host/external-tokens', headers: { cookie: host.cookie } });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json().tokens.length, 1);
    assert.equal(listRes.json().tokens[0].tokenHash, undefined);

    const revRes = await dispatch(srv.server, {
      method: 'POST',
      url: `/api/host/external-tokens/${record.id}/revoke`,
      headers: host.headers,
    });
    assert.equal(revRes.status, 200);
    assert.ok(revRes.json().record.revokedAt);

    const delRes = await dispatch(srv.server, {
      method: 'DELETE',
      url: `/api/host/external-tokens/${record.id}`,
      headers: host.headers,
    });
    assert.equal(delRes.status, 200);
  } finally {
    await new Promise((resolve) => srv.server.close(resolve));
    dirs.cleanup();
  }
});

test('CLI mint/revoke hot-reloads live server and mcp-http-bridge enforces URL/token guards + round-trip', async () => {
  const dirs = makeTempDirs('tk-ext-e2e-');
  const srv = createStudioServer({
    spaces: null,
    vaultRoot: dirs.vaultRoot,
    configDir: dirs.configDir,
    dbPollMs: 60_000,
  });
  srv.store.save({
    zone: 'research',
    collection: 'items',
    id: 'bridge-note',
    record: { id: 'bridge-note', topic: 'topic-a', name: 'Bridge Visible', rev: 1 },
    source: 'host',
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const addr = srv.server.address();
  const endpoint = `http://127.0.0.1:${addr.port}/mcp/external`;
  try {
    // Bridge URL and --token guards.
    assert.throws(() => validateBridgeUrl('http://example.com/mcp/external'));
    assert.throws(() => validateBridgeUrl('http://100.64.0.1:8787/mcp/external'));
    assert.ok(validateBridgeUrl('https://example.ts.net/mcp/external'));
    assert.ok(validateBridgeUrl('http://127.0.0.1:8787/mcp/external'));
    assert.throws(() => parseBridgeCliArgs(['--url', endpoint, '--token', 'tk_ext_secret']));

    // CLI mint (with SCRIPT REPORT check on plain output).
    const plainList = execFileSync(process.execPath, [TOKEN_CLI, 'list', '--config-dir', dirs.configDir], {
      encoding: 'utf8',
    });
    assert.ok(plainList.includes('=== SCRIPT REPORT ==='));

    const mintedOut = execFileSync(
      process.execPath,
      [TOKEN_CLI, 'mint', '--client-id', 'bridge-cli', '--topics', 'topic-a', '--config-dir', dirs.configDir, '--json'],
      { encoding: 'utf8' },
    );
    assert.ok(!mintedOut.includes('=== SCRIPT REPORT ==='));
    const minted = JSON.parse(mintedOut);

    // Live server immediately accepts CLI-minted token without restart.
    const checkLive = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${minted.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    assert.equal(checkLive.status, 200);

    // Stdio -> HTTP round-trip via mcp-http-bridge.mjs.
    const lines = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'thoughtknot_list', arguments: { collection: 'items' } },
      }),
    ];
    const bridgeOut = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [BRIDGE_CLI, '--url', endpoint], {
        env: { ...process.env, THOUGHTKNOT_EXTERNAL_TOKEN: minted.token },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
      child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code !== 0) reject(new Error(`Bridge exited ${code}: ${stderr}`));
        else resolve(stdout);
      });
      child.stdin.end(`${lines.join('\n')}\n`);
    });
    const responses = bridgeOut
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(responses.length, 2, '202 notification must emit no stdout line');
    assert.equal(responses[0].id, 1);
    assert.equal(responses[1].result.structuredContent.records[0].id, 'bridge-note');

    // CLI revoke immediately invalidates the token on the live server.
    await execFileAsync(process.execPath, [
      TOKEN_CLI,
      'revoke',
      minted.record.id,
      '--config-dir',
      dirs.configDir,
      '--quiet',
    ]);
    const afterRevoke = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${minted.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' }),
    });
    assert.equal(afterRevoke.status, 401);
  } finally {
    await new Promise((resolve) => srv.server.close(resolve));
    dirs.cleanup();
  }
});
