// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import {
  AAGUID_LABELS,
  ZERO_AAGUID,
  isValidBase64Url,
  lookupProviderLabel,
  resolveWebAuthnContext,
} from '../src/passkey-auth.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const SRC_DIR = path.resolve(new URL('../src', import.meta.url).pathname);
const WEB_DIR = path.resolve(new URL('../web', import.meta.url).pathname);

function dispatchHttp(server, { method = 'GET', url = '/', headers = {}, body, encrypted = false } = {}) {
  return new Promise((resolve) => {
    const rawBody = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.socket = { encrypted };
    req.headers = {
      host: 'localhost:8787',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    res.setHeader = (k, v) => {
      res.headers[String(k).toLowerCase()] = v;
    };
    const chunks = [];
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) res.headers[String(k).toLowerCase()] = v;
      return res;
    };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
    };
    server.emit('request', req, res);
  });
}

// Minimal deterministic CBOR encoder for test authenticator attestation objects.
function cborHeader(major, length) {
  const m = major << 5;
  if (length < 24) return Buffer.from([m | length]);
  if (length < 0x100) return Buffer.from([m | 24, length]);
  if (length < 0x10000) return Buffer.from([m | 25, length >> 8, length & 0xff]);
  throw new Error('CBOR length too large for test helper');
}

function cborEncode(val) {
  if (typeof val === 'number') {
    return val >= 0 ? cborHeader(0, val) : cborHeader(1, -1 - val);
  }
  if (Buffer.isBuffer(val)) return Buffer.concat([cborHeader(2, val.length), val]);
  if (typeof val === 'string') {
    const b = Buffer.from(val, 'utf8');
    return Buffer.concat([cborHeader(3, b.length), b]);
  }
  if (val instanceof Map) {
    const parts = [cborHeader(5, val.size)];
    for (const [k, v] of val.entries()) parts.push(cborEncode(k), cborEncode(v));
    return Buffer.concat(parts);
  }
  if (val && typeof val === 'object') {
    const entries = Object.entries(val);
    const parts = [cborHeader(5, entries.length)];
    for (const [k, v] of entries) parts.push(cborEncode(k), cborEncode(v));
    return Buffer.concat(parts);
  }
  throw new Error(`Unsupported CBOR type: ${typeof val}`);
}

function uuidToBytes(uuid) {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex');
}

function createVirtualP256Authenticator({ aaguid = 'bada5566-a7aa-401f-bd96-45619a55120d' } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const credentialId = crypto.randomBytes(32);
  const coseKey = new Map([
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, Buffer.from(jwk.x, 'base64url')],
    [-3, Buffer.from(jwk.y, 'base64url')],
  ]);
  const coseBytes = cborEncode(coseKey);
  let counter = 0;

  return {
    credentialIdB64: credentialId.toString('base64url'),
    register({ challenge, origin, rpId }) {
      const rpIdHash = crypto.createHash('sha256').update(rpId).digest();
      const flags = Buffer.from([0x45]); // UP (0x01) + UV (0x04) + AT (0x40)
      const countBuf = Buffer.alloc(4);
      countBuf.writeUInt32BE(counter, 0);
      const lenBuf = Buffer.alloc(2);
      lenBuf.writeUInt16BE(credentialId.length, 0);
      const authData = Buffer.concat([rpIdHash, flags, countBuf, uuidToBytes(aaguid), lenBuf, credentialId, coseBytes]);
      const attestationObject = cborEncode({ fmt: 'none', attStmt: {}, authData });
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
      );
      return {
        id: credentialId.toString('base64url'),
        rawId: credentialId.toString('base64url'),
        type: 'public-key',
        response: {
          clientDataJSON: clientDataJSON.toString('base64url'),
          attestationObject: attestationObject.toString('base64url'),
          transports: ['internal', 'hybrid'],
        },
        clientExtensionResults: {},
      };
    },
    assert({ challenge, origin, rpId, incrementCounter = true }) {
      if (incrementCounter) counter += 1;
      const rpIdHash = crypto.createHash('sha256').update(rpId).digest();
      const flags = Buffer.from([0x05]); // UP (0x01) + UV (0x04)
      const countBuf = Buffer.alloc(4);
      countBuf.writeUInt32BE(counter, 0);
      const authData = Buffer.concat([rpIdHash, flags, countBuf]);
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
      );
      const clientDataHash = crypto.createHash('sha256').update(clientDataJSON).digest();
      const signature = crypto.sign('sha256', Buffer.concat([authData, clientDataHash]), privateKey);
      return {
        id: credentialId.toString('base64url'),
        rawId: credentialId.toString('base64url'),
        type: 'public-key',
        response: {
          clientDataJSON: clientDataJSON.toString('base64url'),
          authenticatorData: authData.toString('base64url'),
          signature: signature.toString('base64url'),
        },
        clientExtensionResults: {},
      };
    },
  };
}

test('resolveWebAuthnContext allows localhost and HTTPS *.ts.net and rejects raw IPs and HTTP *.ts.net', () => {
  const lhHttp = resolveWebAuthnContext({ headers: { host: 'localhost:8787' }, socket: { encrypted: false } });
  assert.equal(lhHttp.supported, true);
  assert.equal(lhHttp.rpId, 'localhost');
  assert.equal(lhHttp.origin, 'http://localhost:8787');

  const lhHttps = resolveWebAuthnContext({ headers: { host: 'localhost:8787' }, socket: { encrypted: true } });
  assert.equal(lhHttps.supported, true);
  assert.equal(lhHttps.origin, 'https://localhost:8787');

  const tsHttps = resolveWebAuthnContext({
    headers: { host: 'my-node.example.ts.net:8443' },
    socket: { encrypted: true },
  });
  assert.equal(tsHttps.supported, true);
  assert.equal(tsHttps.rpId, 'my-node.example.ts.net');
  assert.equal(tsHttps.origin, 'https://my-node.example.ts.net:8443');

  const tsHttp = resolveWebAuthnContext({ headers: { host: 'my-node.example.ts.net' }, socket: { encrypted: false } });
  assert.equal(tsHttp.supported, false);
  assert.match(tsHttp.reason, /HTTPS/i);

  for (const ipHost of ['127.0.0.1:8787', '[::1]:8787', '100.64.1.2:8787']) {
    const res = resolveWebAuthnContext({ headers: { host: ipHost }, socket: { encrypted: false } });
    assert.equal(res.supported, false, `${ipHost} must be rejected`);
    assert.match(res.reason, /http:\/\/localhost:8787/);
  }
});

test('AAGUID offline lookup covers major providers and skips zero AAGUID', () => {
  assert.equal(lookupProviderLabel('bada5566-a7aa-401f-bd96-45619a55120d'), '1Password');
  assert.equal(lookupProviderLabel('fbfc3007-154e-4ecc-8c0b-6e020557d7bd'), 'iCloud Keychain');
  assert.equal(lookupProviderLabel('dd4ec289-e01d-41c9-bb89-70fa845d4bf2'), 'Apple Passwords');
  assert.equal(lookupProviderLabel('ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4'), 'Google Password Manager');
  assert.equal(lookupProviderLabel('d548826e-79b4-db40-a3d8-11116f7e8349'), 'Bitwarden');
  assert.equal(Object.keys(AAGUID_LABELS).length, 5);
  assert.equal(lookupProviderLabel(ZERO_AAGUID), 'Unknown passkey provider');
  assert.equal(isValidBase64Url('AbCd_12-34'), true);
  assert.equal(isValidBase64Url('abc='), false);
  assert.equal(isValidBase64Url('a'), false);
});

test('Full WebAuthn Passkeys lifecycle: auth guard, register, 0600 file, rename, P-256 login, replay reject, delete, 404 unknown', async () => {
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-pk-vault-'));
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-pk-cfg-'));
  const { server, accessSecret } = createStudioServer({ vaultRoot: vaultDir, configDir: cfgDir, autoLockMs: 0 });
  const auth = createVirtualP256Authenticator();

  try {
    // 1. Unauthenticated host passkey calls must be rejected (403).
    const unauthList = await dispatchHttp(server, { url: '/api/host/passkeys' });
    assert.equal(unauthList.status, 403);
    const unauthReg = await dispatchHttp(server, { method: 'POST', url: '/api/host/passkeys/register/options' });
    assert.equal(unauthReg.status, 403);

    // 2. Public status reflects localhost support and zero passkeys initially.
    const status0 = await dispatchHttp(server, { url: '/api/auth/passkeys/status' });
    assert.equal(status0.status, 200);
    assert.deepEqual(status0.json(), { supported: true, rpId: 'localhost', hasPasskeys: false, count: 0 });

    // 3. Initial enrollment sign-in via access code fallback.
    const pwLogin = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    assert.equal(pwLogin.status, 200);
    const cookie = String(pwLogin.headers['set-cookie']).split(';')[0];
    const { csrf } = pwLogin.json();

    // 4. Register options: residentKey required, no authenticatorAttachment.
    const regOptsRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/host/passkeys/register/options',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: {},
    });
    assert.equal(regOptsRes.status, 200);
    const regOpts = regOptsRes.json();
    assert.equal(regOpts.options.rp.id, 'localhost');
    assert.equal(regOpts.options.authenticatorSelection.residentKey, 'required');
    assert.equal(regOpts.options.authenticatorSelection.requireResidentKey, true);
    assert.equal(regOpts.options.authenticatorSelection.userVerification, 'required');
    assert.equal(regOpts.options.authenticatorSelection.authenticatorAttachment, undefined);
    assert.equal(isValidBase64Url(regOpts.options.user.id), true);

    // 5. Verify registration with real P-256 attestation object.
    const regAttestation = auth.register({
      challenge: regOpts.options.challenge,
      origin: 'http://localhost:8787',
      rpId: 'localhost',
    });
    const regVerifyRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/host/passkeys/register/verify',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: { challengeId: regOpts.challengeId, response: regAttestation },
    });
    assert.equal(regVerifyRes.status, 200, regVerifyRes.text);
    const regCred = regVerifyRes.json().credential;
    assert.equal(regCred.id, auth.credentialIdB64);
    assert.equal(regCred.name, '1Password');
    assert.equal(regCred.credentialPublicKey, undefined);

    // 6. Verify passkeys.json mode is 0600 and stores public key unbounded.
    const pkPath = path.join(cfgDir, 'passkeys.json');
    assert.equal(fs.statSync(pkPath).mode & 0o777, 0o600);
    const rawDisk = JSON.parse(fs.readFileSync(pkPath, 'utf8'));
    assert.equal(rawDisk.credentials.length, 1);
    assert.ok(rawDisk.credentials[0].credentialPublicKey.length > 20);

    // 7. List omits credentialPublicKey.
    const listRes = await dispatchHttp(server, { url: '/api/host/passkeys', headers: { cookie } });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json().credentials[0].credentialPublicKey, undefined);
    assert.equal(listRes.json().userId, regOpts.options.user.id);

    // 8. Rename passkey nickname.
    const renRes = await dispatchHttp(server, {
      method: 'PUT',
      url: `/api/host/passkeys/${encodeURIComponent(auth.credentialIdB64)}`,
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: { name: 'Laptop 1Password' },
    });
    assert.equal(renRes.status, 200);
    assert.equal(renRes.json().name, 'Laptop 1Password');

    // 9. Authenticate with real P-256 assertion -> issues tk_sid cookie, updates counter & lastUsedAt.
    const loginOptsRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/passkeys/login/options',
      headers: { 'content-type': 'application/json' },
      body: {},
    });
    assert.equal(loginOptsRes.status, 200);
    const loginOpts = loginOptsRes.json();
    assert.equal(loginOpts.options.rpId, 'localhost');
    assert.deepEqual(loginOpts.options.allowCredentials, []);
    assert.equal(loginOpts.options.userVerification, 'required');

    const assertion = auth.assert({
      challenge: loginOpts.options.challenge,
      origin: 'http://localhost:8787',
      rpId: 'localhost',
    });
    const loginVerifyRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/passkeys/login/verify',
      headers: { 'content-type': 'application/json' },
      body: { challengeId: loginOpts.challengeId, response: assertion },
    });
    assert.equal(loginVerifyRes.status, 200, loginVerifyRes.text);
    const loginJson = loginVerifyRes.json();
    assert.equal(loginJson.authenticated, true);
    assert.equal(loginJson.via, 'passkey');
    assert.ok(loginJson.csrf);
    const setCookie = String(loginVerifyRes.headers['set-cookie']);
    assert.ok(setCookie.includes('tk_sid=') && setCookie.includes('HttpOnly') && setCookie.includes('SameSite=Strict'));

    // 10. Counter and lastUsedAt updated.
    const afterLoginList = await dispatchHttp(server, { url: '/api/host/passkeys', headers: { cookie } });
    assert.equal(afterLoginList.json().credentials[0].counter, 1);
    assert.ok(afterLoginList.json().credentials[0].lastUsedAt > 0);

    // 11. Replaying the same challengeId fails (single-use).
    const replayRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/passkeys/login/verify',
      headers: { 'content-type': 'application/json' },
      body: { challengeId: loginOpts.challengeId, response: assertion },
    });
    assert.equal(replayRes.status, 403);

    // 12. Delete credential returns remainingIds: [] and server rpId/userId.
    const delRes = await dispatchHttp(server, {
      method: 'DELETE',
      url: `/api/host/passkeys/${encodeURIComponent(auth.credentialIdB64)}`,
      headers: { cookie, 'x-thoughtknot-csrf': csrf },
    });
    assert.equal(delRes.status, 200);
    assert.deepEqual(delRes.json(), {
      ok: true,
      rpId: 'localhost',
      userId: regOpts.options.user.id,
      remainingIds: [],
    });

    // 13. Unknown credential ID returns HTTP 404 (code: 'not_found').
    const unknownOptsRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/passkeys/login/options',
      headers: { 'content-type': 'application/json' },
      body: {},
    });
    const unknownOpts = unknownOptsRes.json();
    const unknownAssertion = auth.assert({
      challenge: unknownOpts.options.challenge,
      origin: 'http://localhost:8787',
      rpId: 'localhost',
    });
    const unknownVerifyRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/passkeys/login/verify',
      headers: { 'content-type': 'application/json' },
      body: { challengeId: unknownOpts.challengeId, response: unknownAssertion },
    });
    assert.equal(unknownVerifyRes.status, 404);
    assert.equal(unknownVerifyRes.json().code, 'not_found');
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('UI parity and guards: / and /app ship native <dialog> passkey flows, zero window.prompt, <= 390 lines, zero unsafe HTML sinks', async () => {
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-pk-ui-'));
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-pk-ui-cfg-'));
  const { server } = createStudioServer({ vaultRoot: vaultDir, configDir: cfgDir, autoLockMs: 0 });
  try {
    const rootHtml = (await dispatchHttp(server, { url: '/' })).text;
    assert.ok(rootHtml.includes('id="auth-dialog"'));
    assert.ok(rootHtml.includes('aria-labelledby="auth-dialog-title"'));
    assert.ok(!rootHtml.includes('role="dialog"'));
    assert.ok(!rootHtml.includes('aria-modal'));
    assert.ok(rootHtml.includes('autocomplete="username webauthn"'));
    assert.ok(rootHtml.includes('autocomplete="current-password"'));
    assert.ok(rootHtml.includes('id="auth-passkey-btn"'));
    assert.ok(rootHtml.includes('src="/passkey-client.js"'));

    const serverStaticText = fs.readFileSync(path.join(SRC_DIR, 'server-static.mjs'), 'utf8');
    assert.equal(serverStaticText.includes('window.prompt('), false, 'server-static.mjs must not use window.prompt');
    const appHtml = (await dispatchHttp(server, { url: '/app' })).text;
    assert.equal(
      appHtml.includes('Enter ThoughtKnot access code'),
      false,
      '/app must not ship prompt() access-code login',
    );
    assert.ok(appHtml.includes('openNativeAuthDialog'));
    assert.ok(appHtml.includes('id="btnPasskeys"'));
    assert.ok(appHtml.includes('id="passkeysDialog"'));
    assert.ok(appHtml.includes('aria-labelledby="passkeysDialogTitle"'));
    assert.ok(appHtml.includes('dialog:modal'));
    assert.ok(appHtml.includes('overscroll-behavior: contain'));

    const clientJsRes = await dispatchHttp(server, { url: '/passkey-client.js' });
    assert.equal(clientJsRes.status, 200);
    assert.ok(clientJsRes.text.includes('__TK_PASSKEYS__'));
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }

  for (const name of [
    'passkey-store.mjs',
    'passkey-auth.mjs',
    'server.mjs',
    'server-routes.mjs',
    'server-static.mjs',
    'mcp-html.mjs',
  ]) {
    const fp = path.join(SRC_DIR, name);
    const text = fs.readFileSync(fp, 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${name} has ${lines} lines (> 390)`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text), false, `${name} unsafe sink`);
  }
  const clientText = fs.readFileSync(path.join(WEB_DIR, 'passkey-client.js'), 'utf8');
  assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(clientText), false);
});
