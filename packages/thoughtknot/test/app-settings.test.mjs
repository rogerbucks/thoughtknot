// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { pullFastmailReferences } from '../src/fastmail-intake.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { createStudioServer } from '../src/server.mjs';
import { extractEmailEml } from '../src/statement-extract.mjs';
import { VaultStore } from '../src/vault-store.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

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

test('AppSettingsStore seals secrets with AES-256-GCM, hides raw values in snapshots, and rejects wrong key', () => {
  const cfgDir = makeTempDir('tk-app-settings-');
  try {
    const provider = makeMemoryKeyProvider();
    const store = new AppSettingsStore({ configDir: cfgDir, keyProvider: provider });
    assert.equal(store.getSettings().sqlcipherUrl, '');
    const fmVal = ['fm', 'readonly', 'value', '987'].join('-');
    const customVal = ['custom', 'connector', 'val', '456'].join('-');

    const snap = store.applyUpdate({
      settings: { fastmailMailbox: 'Statements', tier1Markers: ['family trust'] },
      secrets: { fastmailToken: fmVal, bankFeedKey: customVal },
    });

    assert.equal(snap.settings.fastmailMailbox, 'Statements');
    assert.deepEqual(snap.settings.tier1Markers, ['family trust']);
    assert.equal(snap.secrets.fastmailToken.configured, true);
    assert.equal(snap.secrets.bankFeedKey.configured, true);
    assert.equal(snap.secrets.sqlcipherToken.configured, false);
    assert.equal(JSON.stringify(snap).includes(fmVal), false);
    assert.equal(JSON.stringify(snap).includes(customVal), false);

    // Neither file on disk contains plaintext secret values.
    const plainJson = fs.readFileSync(path.join(cfgDir, 'thoughtknot.json'), 'utf8');
    const sealedJson = fs.readFileSync(path.join(cfgDir, 'secrets.sealed.json'), 'utf8');
    assert.equal(plainJson.includes(fmVal), false);
    assert.equal(sealedJson.includes(fmVal), false);
    assert.equal(sealedJson.includes(customVal), false);

    // Server-side getSecret unseals cleanly.
    assert.equal(store.getSecret('fastmailToken'), fmVal);
    assert.equal(store.getSecret('bankFeedKey'), customVal);

    // Clearing a secret removes it cleanly.
    const afterClear = store.applyUpdate({ clearSecrets: ['bankFeedKey'] });
    assert.equal(afterClear.secrets.bankFeedKey, undefined);
    assert.equal(store.getSecret('bankFeedKey'), '');

    // Wrong master key fails AES-256-GCM authentication.
    const wrongStore = new AppSettingsStore({
      configDir: cfgDir,
      keyProvider: makeMemoryKeyProvider(crypto.randomBytes(32)),
    });
    assert.throws(() => wrongStore.getSecret('fastmailToken'));

    // Missing master key reports locked status without throwing in public snapshot.
    provider.clear();
    const lockedSnap = store.getPublicSnapshot();
    assert.equal(lockedSnap.locked, true);
    assert.equal(lockedSnap.hasSealedFile, true);
  } finally {
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('Fastmail pull reads sealed AppSettingsStore token, mailbox, and custom Tier 1 markers without env vars', async () => {
  const vaultDir = makeTempDir('tk-fm-vault-');
  const cfgDir = makeTempDir('tk-fm-cfg-');
  try {
    const provider = makeMemoryKeyProvider();
    const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: provider });
    const sealedVal = ['jmap', 'sealed', 'auth', '2026'].join('-');
    settingsStore.applyUpdate({
      settings: { fastmailMailbox: 'Bills', tier1Markers: ['family trust'] },
      secrets: { fastmailToken: sealedVal },
    });

    const vault = new VaultStore(vaultDir);
    let sawAuthHeader = '';
    const mockFetch = async (url, init) => {
      sawAuthHeader = init?.headers?.Authorization || sawAuthHeader;
      if (url === 'https://api.fastmail.com/jmap/session') {
        return new Response(
          JSON.stringify({
            apiUrl: 'https://api.fastmail.com/jmap/api/',
            downloadUrl: 'https://api.fastmail.com/jmap/download/{accountId}/{blobId}/{name}?type={type}',
            primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc-1' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      const body = JSON.parse(init.body);
      if (body.methodCalls[0][0] === 'Mailbox/get') {
        return new Response(
          JSON.stringify({ methodResponses: [['Mailbox/get', { list: [{ id: 'mb-bills', name: 'Bills' }] }, 'mb0']] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          methodResponses: [
            ['Email/query', { ids: ['em-trust'] }, 'q0'],
            [
              'Email/get',
              {
                list: [
                  {
                    id: 'em-trust',
                    blobId: 'blob-1',
                    messageId: ['<trust-1@example.com>'],
                    subject: 'Family Trust Annual Deed',
                    from: [{ email: 'advisor@example.com' }],
                    to: [{ email: 'reader@example.com' }],
                    receivedAt: '2026-10-22T08:00:00Z',
                    attachments: [],
                  },
                ],
              },
              'g0',
            ],
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const res = await pullFastmailReferences(vault, { zone: 'research', settingsStore, fetchImpl: mockFetch });
    assert.equal(sawAuthHeader, `Bearer ${sealedVal}`);
    assert.equal(res.mailbox, 'Bills');
    assert.equal(res.skipped_tier1, 1);
    assert.equal(res.captured_emails, 0);
  } finally {
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('Studio HTTP host gates /api/host/settings behind session+CSRF, serves Settings UI, and masks MCP status', async () => {
  const vaultDir = makeTempDir('tk-srv-vault-');
  const cfgDir = makeTempDir('tk-srv-cfg-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const { server, accessSecret } = createStudioServer({ vaultRoot: vaultDir, settingsStore });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    // Unauthenticated GET /api/host/settings is refused.
    const unauth = await fetch(`${base}/api/host/settings`);
    assert.equal(unauth.status, 403);

    // PWA HTML and settings-view.js expose the App Settings screen.
    const indexHtml = await (await fetch(`${base}/`)).text();
    assert.ok(indexHtml.includes('id="btn-settings"'));
    assert.ok(indexHtml.includes('id="settings-dialog"'));
    const settingsJs = await (await fetch(`${base}/settings-view.js`)).text();
    assert.ok(settingsJs.includes('/api/host/settings'));

    // Sign in to obtain session cookie + CSRF token.
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: accessSecret }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];
    const { csrf } = await loginRes.json();

    // PUT without CSRF is rejected.
    const noCsrf = await fetch(`${base}/api/host/settings`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ settings: { fastmailMailbox: 'Invoices' } }),
    });
    assert.equal(noCsrf.status, 403);

    // Authenticated PUT seals secret and returns only masked status.
    const secretVal = ['sealed', 'http', 'secret', '777'].join('-');
    const putRes = await fetch(`${base}/api/host/settings`, {
      method: 'PUT',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({
        settings: { fastmailMailbox: 'Invoices' },
        secrets: { fastmailToken: secretVal },
      }),
    });
    assert.equal(putRes.status, 200);
    const putText = await putRes.text();
    assert.equal(putText.includes(secretVal), false);
    const putBody = JSON.parse(putText);
    assert.equal(putBody.settings.fastmailMailbox, 'Invoices');
    assert.equal(putBody.secrets.fastmailToken.configured, true);

    // The language settings need the same sign-in and token.
    const language = (headers) =>
      fetch(`${base}/api/host/language`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ region: { clock: '24' } }),
      });
    assert.equal((await language({})).status, 403);
    assert.equal((await language({ cookie })).status, 403);
    const set = await language({ cookie, 'x-thoughtknot-csrf': csrf });
    assert.deepEqual((await set.json()).region, { clock: '24' });

    // MCP snapshot exposes only masked status, never raw secret values.
    const { handleRequest } = createStudioMcpHandler({ vaultRoot: vaultDir, settingsStore, mcpBridgeJsPath: '' });
    const snapRes = await handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'thoughtknot_app_snapshot', arguments: {} },
    });
    assert.equal(JSON.stringify(snapRes).includes(secretVal), false);
    assert.equal(snapRes.result.structuredContent.appSettingsStatus.fastmailConfigured, true);
    assert.equal(snapRes.result.structuredContent.appSettingsStatus.fastmailMailbox, 'Invoices');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('HTML email body parser strips script/style blocks with whitespace closing tags safely', () => {
  const htmlEml = [
    'From: Alerts <alerts@example.com>',
    'Subject: HTML Statement Notice',
    'Date: Wed, 21 Oct 2026 10:00:00 +1000',
    'Content-Type: text/html; charset="utf-8"',
    '',
    '<html><head><style>.a{color:red}</style ></head><body><script>evil()</script ><p>Total due AUD 99.00</p></body></html>',
  ].join('\r\n');
  const out = extractEmailEml(htmlEml, { filename: 'notice.eml' });
  assert.equal(out.bodyText.includes('evil'), false);
  assert.equal(out.bodyText.includes('color:red'), false);
  assert.ok(out.bodyText.includes('Total due AUD 99.00'));
});
