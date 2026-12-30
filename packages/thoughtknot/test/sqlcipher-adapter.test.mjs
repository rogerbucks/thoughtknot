// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';
import { SqlCipherHttpAdapter } from '../src/sqlcipher-adapter.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

test('SqlCipherHttpAdapter enforces Tier 2 boundary, loopback host, mandatory ETag, and maps CRUD + search', async () => {
  // 1. Refuses public remote daemon hosts before any network call.
  assert.throws(() => new SqlCipherHttpAdapter({ baseUrl: 'https://evil.example.com', token: 'tok' }), /non-local/i);

  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({
      url,
      method: init.method,
      auth: init.headers.Authorization,
      body: init.body ? JSON.parse(init.body) : null,
    });
    if (url.includes('/v1/search')) {
      return { ok: true, status: 200, json: async () => ({ query: 'mission', count: 1, items: [{ itemId: 'g-1' }] }) };
    }
    if (init.method === 'PATCH' && JSON.parse(init.body).expectedEtag === 'stale') {
      return {
        ok: false,
        status: 409,
        json: async () => ({ message: 'ETag mismatch', currentItem: { etag: 'fresh' } }),
      };
    }
    if (init.method === 'DELETE') {
      return { ok: true, status: 200, json: async () => ({ deleted: true, versionId: 4 }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ items: [{ itemId: 'g-1', etag: 'e1' }], item: { itemId: 'g-1', etag: 'e2' } }),
    };
  };

  const dummyTok = ['test', 'token'].join('-');
  const adapter = new SqlCipherHttpAdapter({ baseUrl: 'http://127.0.0.1:8788', token: dummyTok, fetchImpl: fakeFetch });

  // 2. Refuses Tier 1 ("private") before any fetch.
  await assert.rejects(() => adapter.list({ zone: 'private', store: 'goals' }), /strictly Tier 2/i);
  assert.equal(calls.length, 0);

  // 3. List, patch (mandatory expectedEtag), conflict 409, delete, search.
  const listed = await adapter.list({ zone: 'research', store: 'goals' });
  assert.equal(listed.length, 1);
  assert.equal(calls[0].auth, 'Bearer test-token');

  await assert.rejects(() => adapter.patch({ store: 'goals', id: 'g-1', patch: { title: 'X' } }), /expectedEtag/i);
  await assert.rejects(
    () => adapter.patch({ store: 'goals', id: 'g-1', patch: { title: 'X' }, expectedEtag: 'stale' }),
    (err) => err.code === 'conflict' && err.status === 409 && err.currentItem.etag === 'fresh',
  );

  const patched = await adapter.patch({ store: 'goals', id: 'g-1', patch: { title: 'New' }, expectedEtag: 'e1' });
  assert.equal(patched.item.etag, 'e2');

  const del = await adapter.remove({ store: 'goals', id: 'g-1', expectedEtag: 'e2' });
  assert.equal(del.deleted, true);

  const hits = await adapter.search({ query: 'mission', store: 'goals' });
  assert.equal(hits.count, 1);
});

function dispatchInProcess(server, { method = 'GET', url = '/', headers = {}, body = null }) {
  return new Promise((resolve) => {
    const raw = body === null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(raw ? [Buffer.from(raw, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.headers = { host: '127.0.0.1:8787', ...headers };
    const chunks = [];
    const resHeaders = {};
    const res = {
      statusCode: 200,
      writeHead(code, hdrs = {}) {
        this.statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) resHeaders[k.toLowerCase()] = v;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: this.statusCode, headers: resHeaders, text, json: () => JSON.parse(text || '{}') });
      },
    };
    server.emit('request', req, res);
  });
}

test('Studio server proxies /api/sqlcipher/* server-side behind session+CSRF without exposing Bearer token', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-sc-proxy-'));
  const secretToken = 'super-secret-daemon-bearer-token';
  const fakeFetch = async (url, init) => {
    assert.equal(init.headers.Authorization, `Bearer ${secretToken}`);
    if (url.endsWith('/v1/capabilities')) {
      return { ok: true, status: 200, json: async () => ({ writable: true, adapter: 'sqlcipher' }) };
    }
    if (url.includes('/v1/stores/goals/items') && init.method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ items: [{ itemId: 'goal-1', etag: 'e1' }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const sqlcipher = new SqlCipherHttpAdapter({
    baseUrl: 'http://127.0.0.1:8788',
    token: secretToken,
    fetchImpl: fakeFetch,
  });
  const { server, accessSecret } = createStudioServer({
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    sqlcipher,
  });
  const origin = 'http://127.0.0.1:8787';
  try {
    // 1. Unauthenticated proxy call is rejected.
    const unauth = await dispatchInProcess(server, { method: 'GET', url: '/api/sqlcipher/capabilities' });
    assert.equal(unauth.status, 403);

    // 2. Login and verify /api/status reports sqlcipherConfigured without leaking token.
    const login = await dispatchInProcess(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json', origin },
      body: { secret: accessSecret },
    });
    assert.equal(login.status, 200);
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const { csrf } = login.json();

    const stRes = await dispatchInProcess(server, { method: 'GET', url: '/api/status', headers: { cookie } });
    assert.equal(stRes.text.includes(secretToken), false);
    assert.equal(stRes.json().sqlcipherConfigured, true);

    // 3. Authenticated server-side proxy succeeds.
    const caps = await dispatchInProcess(server, {
      method: 'GET',
      url: '/api/sqlcipher/capabilities',
      headers: { cookie },
    });
    assert.equal(caps.status, 200);
    assert.equal(caps.json().adapter, 'sqlcipher');

    const goals = await dispatchInProcess(server, {
      method: 'GET',
      url: '/api/sqlcipher/stores/goals/items',
      headers: { cookie },
    });
    assert.equal(goals.status, 200);
    assert.equal(goals.json().items[0].itemId, 'goal-1');

    // 4. PATCH without expectedEtag returns 428 Precondition Required.
    const missingEtag = await dispatchInProcess(server, {
      method: 'PATCH',
      url: '/api/sqlcipher/stores/goals/items/goal-1',
      headers: { cookie, origin, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: { patch: { title: 'No Etag' } },
    });
    assert.equal(missingEtag.status, 428);
  } finally {
    server.emit('close');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
