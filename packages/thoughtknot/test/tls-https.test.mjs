// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { createStudioServer } from '../src/server.mjs';
import { generateLocalTlsCert, loadTlsOptions } from '../src/tls-setup.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function httpsJson({ port, method = 'GET', reqPath, ca, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body === null ? null : JSON.stringify(body);
    const req = https.request(
      {
        hostname: '127.0.0.1',
        servername: 'localhost',
        port,
        path: reqPath,
        method,
        ca,
        headers: {
          ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // Non-JSON body
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('generateLocalTlsCert creates 0600 key, saves paths to AppSettingsStore, and boots native HTTPS with Secure cookies and HSTS', async () => {
  const vaultDir = makeTempDir('tk-tls-vault-');
  const cfgDir = makeTempDir('tk-tls-cfg-');
  const tlsDir = path.join(cfgDir, 'tls');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir });

  const gen = generateLocalTlsCert({ tlsDir, mode: 'openssl', settingsStore });
  assert.equal(gen.mode, 'openssl');
  assert.equal(gen.savedToSettings, true);
  assert.equal(fs.existsSync(gen.certPath), true);
  assert.equal(fs.existsSync(gen.keyPath), true);
  assert.equal(fs.statSync(gen.keyPath).mode & 0o777, 0o600);

  const ca = fs.readFileSync(gen.certPath);
  const { server, accessSecret, protocol, tlsEnabled } = createStudioServer({ vaultRoot: vaultDir, settingsStore });
  assert.equal(protocol, 'https');
  assert.equal(tlsEnabled, true);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const health = await httpsJson({ port, reqPath: '/api/health', ca });
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    // The test copy has no certificate and can have the same name, so the browser must not remember this one.
    assert.equal(health.headers['strict-transport-security'], 'max-age=0');
    const away = await httpsJson({ port, reqPath: '/api/health', ca, headers: { host: 'mac.example.ts.net' } });
    assert.equal(away.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');

    const login = await httpsJson({
      port,
      method: 'POST',
      reqPath: '/api/auth/login',
      ca,
      body: { secret: accessSecret },
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.tlsEnabled, true);
    const setCookie = String((login.headers['set-cookie'] || [])[0] || '');
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Strict'));
    assert.ok(setCookie.includes('Secure'));

    const cookie = setCookie.split(';')[0];
    const settingsRes = await httpsJson({ port, reqPath: '/api/host/settings', ca, headers: { cookie } });
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.json.tlsEnabled, true);
    assert.equal(settingsRes.json.settings.tlsCertPath, gen.certPath);
    assert.equal(settingsRes.json.settings.tlsKeyPath, gen.keyPath);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('loadTlsOptions returns null when unconfigured and refuses incomplete or missing cert/key paths', () => {
  assert.equal(loadTlsOptions({}), null);
  assert.throws(() => loadTlsOptions({ tlsCertPath: '/tmp/only-cert.pem' }), /both a certificate file/i);
  assert.throws(
    () => loadTlsOptions({ tlsCertPath: '/tmp/nonexistent-tk-cert.pem', tlsKeyPath: '/tmp/nonexistent-tk-key.pem' }),
    /not found/i,
  );
});
