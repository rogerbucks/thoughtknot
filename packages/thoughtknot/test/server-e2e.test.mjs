// proves: storage_contract
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function dispatch(server, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const rawBody = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'localhost:8787',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };

    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    const chunks = [];
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      res.headers = { ...res.headers, ...hdrs };
      return res;
    };
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({
        status: res.statusCode,
        headers: res.headers,
        text,
        json() {
          return JSON.parse(text);
        },
      });
    };

    server.emit('request', req, res);
  });
}

test('hardened HTTP bridge injects no secret in HTML, gates all APIs behind HttpOnly cookie + CSRF + Origin, and enforces Confirm digest', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-srv-'));
  const { server, accessSecret } = createStudioServer({
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    autoLockMs: 0,
  });

  try {
    // 1. HTML contains ZERO secret tokens and strict CSP without unsafe-inline scripts.
    const htmlRes = await dispatch(server, { url: '/' });
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.text.includes(accessSecret), false);
    assert.equal(htmlRes.headers['content-security-policy'].includes("script-src 'self'"), true);
    assert.equal(htmlRes.headers['content-security-policy'].includes("script-src 'self' 'unsafe-inline'"), false);

    // 2. Minimal /api/health leaks no internal URLs or vault metadata.
    const healthRes = await dispatch(server, { url: '/api/health' });
    assert.deepEqual(healthRes.json(), { ok: true });

    // 3. Unauthenticated callers are rejected on ALL zone and host routes.
    assert.equal((await dispatch(server, { url: '/api/zones/research/collections/topics' })).status, 403);
    assert.equal((await dispatch(server, { url: '/api/zones/private/collections/topics' })).status, 403);
    assert.equal((await dispatch(server, { url: '/api/host/confirms' })).status, 403);

    // 4. Sign in -> receive HttpOnly SameSite=Strict cookie + CSRF token.
    const loginRes = await dispatch(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers['set-cookie'];
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Strict'));
    const cookie = setCookie.split(';')[0];
    const { csrf } = loginRes.json();

    // 5. Mutating call without CSRF or with cross-origin header is refused.
    const noCsrf = await dispatch(server, {
      method: 'POST',
      url: '/api/host/vault/init',
      headers: { cookie, 'content-type': 'application/json' },
      body: { passphrase: 'long-secret-passphrase-14' },
    });
    assert.equal(noCsrf.status, 403);

    const crossOrigin = await dispatch(server, {
      method: 'POST',
      url: '/api/host/vault/init',
      headers: {
        cookie,
        'x-thoughtknot-csrf': csrf,
        origin: 'https://evil.example.com',
        'content-type': 'application/json',
      },
      body: { passphrase: 'long-secret-passphrase-14' },
    });
    assert.equal(crossOrigin.status, 403);

    const authed = { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' };

    // 6. Init private vault (async scrypt) -> write encrypted -> search in RAM -> lock -> 403.
    const initRes = await dispatch(server, {
      method: 'POST',
      url: '/api/host/vault/init',
      headers: authed,
      body: { passphrase: 'long-secret-passphrase-14' },
    });
    assert.equal(initRes.status, 200);
    assert.ok(initRes.json().recoveryKey);

    assert.equal(
      (
        await dispatch(server, {
          method: 'PUT',
          url: '/api/zones/private/collections/topics/p1',
          headers: authed,
          body: { name: 'Private Finance', rev: 1 },
        })
      ).status,
      200,
    );

    const privSearch = await dispatch(server, { url: '/api/zones/private/search?q=Finance', headers: { cookie } });
    assert.equal(privSearch.status, 200);
    assert.equal(privSearch.json().results.length, 1);
    assert.equal(fs.existsSync(path.join(dir, 'private', '.cache')), false);

    await dispatch(server, { method: 'POST', url: '/api/host/vault/lock', headers: authed });
    assert.equal(
      (await dispatch(server, { url: '/api/zones/private/collections/topics/p1', headers: { cookie } })).status,
      403,
    );

    // 7. Research CRUD + Confirm 202 hold + digest-verified Confirm + live search.
    await dispatch(server, {
      method: 'PUT',
      url: '/api/zones/research/collections/topics/r1',
      headers: authed,
      body: { name: 'Open Research', rev: 1 },
    });
    const holdRes = await dispatch(server, {
      method: 'PUT',
      url: '/api/zones/research/collections/items/it1',
      headers: authed,
      body: { topic: 'r1', name: 'Tailscale Bridge', status: 'official', rev: 1 },
    });
    assert.equal(holdRes.status, 202);
    const { confirmId, proposedDigest } = holdRes.json();

    // Missing digest fails.
    const missingDigest = await dispatch(server, {
      method: 'POST',
      url: `/api/host/confirms/${confirmId}`,
      headers: authed,
      body: { action: 'confirm' },
    });
    assert.equal(missingDigest.status, 400);

    // Correct digest confirms official.
    const confirmRes = await dispatch(server, {
      method: 'POST',
      url: `/api/host/confirms/${confirmId}`,
      headers: authed,
      body: { action: 'confirm', digest: proposedDigest },
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.json().record.trust_status, 'official');

    const searchRes = await dispatch(server, { url: '/api/zones/research/search?q=Tailscale', headers: { cookie } });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json().results.length, 1);

    // 8. Malformed Host header returns 403 cleanly instead of throwing inside createServer.
    const badHost = await dispatch(server, { url: '/api/health', headers: { host: 'localhost:badport/evil' } });
    assert.equal(badHost.status, 403);
    const evilHost = await dispatch(server, { url: '/api/health', headers: { host: 'evil.example.com:80' } });
    assert.equal(evilHost.status, 403);

    // 9. /api/thoughtknot/rpc shares the server VaultStore so FTS search sees RPC saves immediately,
    // and already-official records can be updated without hitting the unconfirmed-promotion refusal.
    const rpcSave = await dispatch(server, {
      method: 'POST',
      url: '/api/thoughtknot/rpc',
      headers: authed,
      body: {
        name: 'thoughtknot_app_save',
        arguments: {
          collection: 'items',
          record: { id: 'it-rpc-1', topic: 'r1', name: 'SharedStoreMarker', rev: 1 },
        },
      },
    });
    assert.equal(rpcSave.status, 200);
    const rpcSearch = await dispatch(server, {
      url: '/api/zones/research/search?q=SharedStoreMarker',
      headers: { cookie },
    });
    assert.equal(rpcSearch.status, 200);
    assert.equal(rpcSearch.json().results.length, 1);

    const officialEdit = await dispatch(server, {
      method: 'POST',
      url: '/api/thoughtknot/rpc',
      headers: authed,
      body: {
        name: 'thoughtknot_app_save',
        arguments: {
          collection: 'items',
          record: {
            id: 'it1',
            topic: 'r1',
            name: 'Tailscale Bridge v2',
            status: 'official',
            trust_status: 'official',
            rev: 2,
          },
        },
      },
    });
    assert.equal(officialEdit.status, 200);
    assert.equal(officialEdit.json().isError, undefined);

    // 10. /studio HTTP bridge only retries 403 on auth code with bounded retry depth.
    const studioHtml = await dispatch(server, { url: '/app' });
    assert.equal(studioHtml.status, 200);
    assert.match(studioHtml.text, /r\.status === 403 && data\.code === 'auth' && _retryDepth < 1/);

    // 11. The browser runs only the scripts that /app is built from. Each one is named by its hash (#3606).
    const [scripts] = /script-src [^;]+/.exec(studioHtml.headers['content-security-policy']);
    assert.doesNotMatch(scripts, /unsafe/);
    const tags = studioHtml.text.match(/<script\b/gi).length;
    assert.ok(tags > 10);
    assert.equal(scripts.match(/'sha256-/g).length, tags, 'a <script> with attributes has no hash');
    // As a browser finds them: from an opening tag to the first closing one, whatever is written in between.
    let count = 0;
    for (let at = 0; (at = studioHtml.text.indexOf('<script>', at)) > -1; count += 1) {
      const end = studioHtml.text.indexOf('</script>', at);
      const script = studioHtml.text.slice(at + '<script>'.length, end);
      assert.ok(scripts.includes(crypto.createHash('sha256').update(script).digest('base64')), script.slice(0, 80));
      at = end;
    }
    assert.equal(count, tags, 'a script that has "<script>" in it gets no hash of its own');
    const [head, ...parts] = studioHtml.text.split('<script>');
    const page = [head, ...parts.map((part) => part.slice(part.indexOf('</script>')))].join('');
    assert.doesNotMatch(page, /<[^>]+\son[a-z]+\s*=/i);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('studio_app_delete refuses missing expectedEtag on live SQLCipher Mission stores', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-sc-del-'));
  const fakeSqlCipher = {
    async list() {
      return { items: [] };
    },
    async remove() {
      throw new Error('should not be called without expectedEtag');
    },
  };
  const { server, accessSecret } = createStudioServer({
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    sqlcipher: fakeSqlCipher,
  });
  try {
    const loginRes = await dispatch(server, { method: 'POST', url: '/api/auth/login', body: { secret: accessSecret } });
    const cookie = String(loginRes.headers['set-cookie']).split(';')[0];
    const authed = { cookie, 'x-thoughtknot-csrf': loginRes.json().csrf };

    const delRes = await dispatch(server, {
      method: 'POST',
      url: '/api/thoughtknot/rpc',
      headers: authed,
      body: { name: 'thoughtknot_app_delete', arguments: { collection: 'goals', id: 'g1' } },
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json().isError, true);
    assert.match(delRes.json().content[0].text, /expectedEtag is required/);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
