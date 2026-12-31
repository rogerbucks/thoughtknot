// proves: security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { testOmlxConnection, testSqlCipherConnection } from '../src/connection-test.mjs';
import { canonicalJson, sha256Canonical } from '../src/core-repo-helpers.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { isSafeMediaUrl, screenRawEmailBuffer } from '../src/core-security.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { pullFastmailReferences } from '../src/fastmail-intake.mjs';
import { DEFAULT_TIER1_MARKERS, assertAllowedJmapUrl, detectTier1Marker } from '../src/fastmail-jmap.mjs';
import { validateInboxFile } from '../src/intake-validate.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { handleAppWriteTools } from '../src/mcp-app-write-dispatch.mjs';
import { PasskeyAuthService, handlePublicPasskeyRoutes } from '../src/passkey-auth.mjs';
import { captureReference } from '../src/references.mjs';
import { checkRecordSave } from '../src/schema.mjs';
import { handleCoreSearchAndGroupingRoutes } from '../src/server-core-search-routes.mjs';
import { handleCoreStage4Routes } from '../src/server-core-stage4-routes.mjs';
import { handleCoreTagsAndFocusRoutes } from '../src/server-core-tags-routes.mjs';
import { serveStaticOrStudio } from '../src/server-static.mjs';
import { SqlCipherHttpAdapter } from '../src/sqlcipher-adapter.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { SqliteMissionAdapter } from '../src/sqlite-mission-adapter.mjs';
import { extractEmailEml } from '../src/statement-extract.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { normaliseWatcherRecord } from '../src/watcher-config.mjs';
import { handleWatcherToolCall } from '../src/watcher-mcp.mjs';
import { assertSafeResolvedHost, fetchFeedSafely, isPrivateOrLoopbackHost } from '../src/watcher-safety.mjs';
import { handleWorkbackToolCall } from '../src/workback-mcp.mjs';

function makeTempDir(prefix = 'tk-r2-sec-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeRes() {
  const state = { status: 0, headers: {}, body: '' };
  return {
    state,
    writableEnded: false,
    writeHead(status, headers = {}) {
      state.status = status;
      state.headers = headers;
    },
    end(chunk = '') {
      state.body = String(chunk);
      this.writableEnded = true;
    },
  };
}

function makeMemoryKeyProvider() {
  let key = null;
  return {
    getKey: () => key,
    setKey: (buf) => {
      key = Buffer.from(buf);
    },
  };
}

function makeResearchDb(dir) {
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  return openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
}

test('normaliseWatcherRecord fails closed without explicit allowed_hosts and MCP enforces email allowlist', async () => {
  assert.throws(
    () =>
      normaliseWatcherRecord({
        id: 'w-no-hosts',
        source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: [] },
      }),
    /at least one allowed_hosts/,
  );

  const dir = makeTempDir();
  try {
    const store = new VaultStore(dir);
    store.save({
      zone: 'research',
      collection: 'recipes',
      id: 'w-mail',
      record: {
        id: 'w-mail',
        topic: 'workspace-main',
        kind: 'watcher',
        enabled: false,
        source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
        notifications: { min_priority: 'high', macos_notify: false, email_to: 'outside@example.com' },
      },
    });
    await assert.rejects(
      () =>
        handleWatcherToolCall(
          1,
          'thoughtknot_save_watcher',
          {
            watcher: {
              id: 'w-mail',
              enabled: false,
              source: { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] },
              notifications: { email_to: 'outside@example.com' },
            },
          },
          { store, watcherEmailAllowlist: ['self@example.com'] },
        ),
      /allowlist/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a file with a column name that is not one of ours is refused, and the vault stays as it was', () => {
  const dirA = makeTempDir('tk-r2-csv-a-');
  const dirB = makeTempDir('tk-r2-csv-b-');
  const bundleDir = makeTempDir('tk-r2-bundle-');
  const dbA = makeResearchDb(dirA);
  const dbB = makeResearchDb(dirB);
  try {
    makeTable(new CoreRepository(dbA), ['Item']);
    exportCanonicalBundle(dbA, bundleDir);
    const [name] = fs.readdirSync(path.join(bundleDir, 'datasets'));
    const file = path.join(bundleDir, 'datasets', name);
    const own = '"row_id","rev","hidden_by","note_id"';
    const wrong = [
      `[${own},"c_1) VALUES (1,1,1,1,1); DROP TABLE nodes; --"]\n[1,1,null,null,"alpha"]\n`,
      `[${own},"c_1"]\n[1,1,null,null,12]\n`,
      `[${own},"c_1"]\n[1,1,null,null]\n`,
      `[${own},"c_1"]\n["1; --",1,null,null,"alpha"]\n`,
      '',
    ];
    for (const text of wrong) {
      fs.writeFileSync(file, text);
      const manifestPath = path.join(bundleDir, 'manifest.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      delete manifest.bundle_sha256;
      manifest.dataset_hashes[name.replace('.jsonl', '')] = crypto.createHash('sha256').update(text).digest('hex');
      manifest.bundle_sha256 = sha256Canonical(manifest);
      fs.writeFileSync(manifestPath, `${canonicalJson(manifest)}\n`);
      assert.throws(() => importCanonicalBundle(bundleDir, dbB), /Unexpected row or column/);
      assert.equal(dbB.db.prepare('SELECT COUNT(*) FROM datasets').pluck().get(), 0);
    }
  } finally {
    dbA.close();
    dbB.close();
    for (const dir of [dirA, dirB, bundleDir]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTable(repo, names) {
  const columns = names.map((name, i) => ({ as: `c${i}`, name }));
  const make = { op: 'create_table', as: 't', title: 'Prices', columns };
  const refs = names.map((_, i) => `$c${i}`);
  const fill = { op: 'add_rows', table: '$t', columns: refs, rows: [names.map(() => 'Rose')] };
  return repo.changeData(
    { request_id: 'a-table-to-test', requests: [make, fill] },
    { actorKind: 'human', actorId: 'test' },
  ).answers[0].table;
}

test('a column name in the vault that is not one of ours never becomes part of a command', () => {
  const dir = makeTempDir('tk-r2-names-');
  const db = makeResearchDb(dir);
  try {
    const repo = new CoreRepository(db);
    const id = makeTable(repo, ['Item', 'Note', 'Cost']);
    const good = JSON.parse(db.db.prepare('SELECT columns_json FROM datasets').pluck().get());
    const put = (cols) => db.db.prepare('UPDATE datasets SET columns_json = ?').run(canonicalJson(cols));
    const column = (col) => ({ ...good[0], col });
    const evil = [[column('(SELECT group_concat(title) FROM nodes)')], [column('c_1'), column('c_1')], [column('c_0')]];
    let n = 0;
    for (const cols of [...evil, [{ ...column('c_1'), type: 'TEXT, x' }], [null], {}]) {
      put(cols);
      n += 1;
      const why = /Unsafe column/;
      const add = { op: 'add_rows', table: id, columns: [{ id: 'c_1', kind_rev: 1 }], rows: [['x']] };
      assert.throws(() => repo.readData(id, {}, { actorKind: 'human', actorId: 'test' }), why);
      assert.throws(
        () =>
          repo.changeData({ request_id: `not-safe-${n}`, requests: [add] }, { actorKind: 'human', actorId: 'test' }),
        why,
      );
      assert.throws(() => exportCanonicalBundle(db, path.join(dir, 'bundle')), why);
    }
    // A gap in the numbers is fine.
    put([good[0], good[2]]);
    assert.deepEqual(repo.readData(id, {}, { actorKind: 'human', actorId: 'test' }).rows, [
      { row: 1, c_1: 'Rose', c_3: 'Rose' },
    ]);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('default-on trust gating covers decisions/mission stores and strips verifiedAt and verified_at', () => {
  assert.throws(
    () =>
      checkRecordSave({
        collection: 'decisions',
        id: 'dec-1',
        zone: 'research',
        record: { topic: 't1', title: 'Approve', status: 'accepted', trust_status: 'official', rev: 1 },
        source: 'page',
      }),
    /Confirm button/,
  );

  const workflowOk = checkRecordSave({
    collection: 'now',
    id: 'now-1',
    zone: 'research',
    record: { topic: 't1', title: 'Task', status: 'open', verified_at: '2026-12-30T00:00:00Z', rev: 1 },
    source: 'page',
  });
  assert.equal(workflowOk.status, 'open');
  assert.equal(workflowOk.verified_at, undefined);

  const demoted = checkRecordSave({
    collection: 'decisions',
    id: 'dec-2',
    zone: 'research',
    stored: {
      id: 'dec-2',
      topic: 't1',
      title: 'Old',
      status: 'accepted',
      trust_status: 'official',
      verifiedAt: '2026-12-29T00:00:00Z',
      verified_at: '2026-12-29T00:00:00Z',
      rev: 1,
    },
    record: {
      id: 'dec-2',
      topic: 't1',
      title: 'Changed',
      status: 'accepted',
      trust_status: 'official',
      verifiedAt: '2026-12-29T00:00:00Z',
      verified_at: '2026-12-29T00:00:00Z',
      rev: 2,
    },
    source: 'page',
  });
  assert.equal(demoted.trust_status, 'not checked');
  assert.equal(demoted.verifiedAt, undefined);
  assert.equal(demoted.verified_at, undefined);
});

test('actorKind defaults to ai, SqlCipherHttpAdapter forwards it, and SqliteMissionAdapter blocks cross-store writes', async () => {
  const seen = [];
  const fakeAdapter = {
    async create(args) {
      seen.push(['create', args]);
      return { itemId: 'now-1', item: { payload: args.payload } };
    },
    async patch(args) {
      seen.push(['patch', args]);
      return { itemId: args.id, item: { payload: args.patch } };
    },
    async remove(args) {
      seen.push(['remove', args]);
      return { deleted: true };
    },
    async get() {
      return { id: 'now-1', store: 'now', payload: { id: 'now-1', title: 'Old' } };
    },
  };

  const dir = makeTempDir();
  const db = makeResearchDb(dir);
  try {
    const store = new VaultStore(dir);
    await handleAppWriteTools(
      1,
      'thoughtknot_app_save',
      { collection: 'now', source: 'human', record: { id: 'now-1', title: 'X' } },
      {
        store,
        sqlcipherAdapter: fakeAdapter,
        sqlcipherConfigured: true,
        ensureStarterTopic: () => {},
        recordJournal: () => {},
        collectSnapshot: async () => ({}),
      },
    );
    await handleWorkbackToolCall(
      2,
      'thoughtknot_workback_propose_steps',
      { steps: [{ id: 'wb-1', title: 'Step' }] },
      { store, sqlcipherAdapter: fakeAdapter, sqlcipherConfigured: true, collectSnapshot: async () => ({}) },
    );
    assert.equal(seen[0][1].actorKind, 'ai');
    assert.equal(seen[1][1].actorKind, 'ai');

    const sentBodies = [];
    const httpAdapter = new SqlCipherHttpAdapter({
      baseUrl: 'http://127.0.0.1:8788',
      token: ['mock', 'adapter', 'val'].join('-'),
      fetchImpl: async (_u, init) => {
        sentBodies.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    });
    await httpAdapter.create({ store: 'now', payload: { title: 'A' }, actorKind: 'ai' });
    await httpAdapter.patch({ store: 'now', id: 'n1', patch: { title: 'B' }, expectedEtag: 'rev:1', actorKind: 'ai' });
    await httpAdapter.remove({ store: 'now', id: 'n1', expectedEtag: 'rev:1', actorKind: 'ai' });
    assert.deepEqual(
      sentBodies.map((b) => b.actorKind),
      ['ai', 'ai', 'ai'],
    );

    const repo = new CoreRepository(db);
    const mission = new SqliteMissionAdapter({ studioDb: db, repo, vaultRoot: dir });
    const created = await mission.create({ store: 'now', payload: { id: 'item-a', title: 'A' } });
    await assert.rejects(
      () => mission.patch({ store: 'risks', id: 'item-a', patch: { title: 'B' }, expectedEtag: created.etag }),
      /not found/i,
    );
    await assert.rejects(
      () => mission.remove({ store: 'risks', id: 'item-a', expectedEtag: created.etag }),
      /not found/i,
    );
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('captureReference caps bytes, screens Tier 1 markers in PDF/text/cc, and fastmail checks to/cc', async () => {
  const dir = makeTempDir();
  try {
    const store = new VaultStore(dir);
    assert.throws(
      () => captureReference(store, { zone: 'research', filename: 'big.txt', bodyText: 'abcdefghij', maxBytes: 4 }),
      /exceeds max limit/,
    );
    assert.throws(
      () =>
        captureReference(store, {
          zone: 'research',
          filename: 'big.bin',
          rawBase64: Buffer.from('abcdefghij').toString('base64'),
          maxBytes: 4,
        }),
      /exceeds max limit/,
    );
    assert.throws(
      () =>
        captureReference(store, {
          zone: 'research',
          filename: 'note.txt',
          bodyText: 'Contains passport number 123',
        }),
      /Tier 1 marker/,
    );
    const pdfBuf = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Length 44 >>\nstream\nBT (Medical record summary) Tj ET\nendstream\n%%EOF',
    );
    assert.throws(
      () =>
        captureReference(store, {
          zone: 'research',
          filename: 'doc.pdf',
          rawBase64: pdfBuf.toString('base64'),
        }),
      /Tier 1 marker/,
    );

    const emlWithCc = Buffer.from('From: a@example.com\r\nCc: passport-desk@example.com\r\nSubject: Hi\r\n\r\nHello');
    assert.equal(
      screenRawEmailBuffer(emlWithCc, {
        zone: 'research',
        tier1Markers: DEFAULT_TIER1_MARKERS,
        screenPromptInjection: true,
        detectHeaderMismatch: () => null,
        detectTier1: detectTier1Marker,
        parseEmail: extractEmailEml,
      }),
      'tier1_marker_detected',
    );

    const fmRes = await pullFastmailReferences(store, {
      zone: 'research',
      token: ['mock', 'fm', 'val'].join('-'),
      allowLoopbackForTest: true,
      sessionUrl: 'http://127.0.0.1:19999/jmap/session',
      fetchImpl: async (url) => {
        if (String(url).includes('/session')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              apiUrl: 'http://127.0.0.1:19999/jmap/api/',
              downloadUrl: 'http://127.0.0.1:19999/jmap/dl/{blobId}',
              primaryAccounts: { 'urn:ietf:params:jmap:mail': 'u1' },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            methodResponses: [
              ['Mailbox/get', { list: [{ id: 'mb1', name: 'References', role: 'inbox' }] }, 'mb0'],
              [
                'Email/get',
                {
                  list: [
                    {
                      id: 'e1',
                      blobId: 'b1',
                      subject: 'General note',
                      from: [{ email: 'sender@example.com' }],
                      cc: [{ email: 'medical@example.com' }],
                      attachments: [],
                    },
                  ],
                },
                'g0',
              ],
            ],
          }),
        };
      },
    });
    assert.equal(fmRes.skipped_tier1, 1);
    assert.equal(fmRes.captured_emails, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AppSettings validates Keychain ids on read and connection tests scope saved secrets by origin', async () => {
  const cfgDir = makeTempDir('tk-r2-cfg-');
  try {
    const appSettings = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
    appSettings.updateSettings({
      omlxUrl: 'http://127.0.0.1:8080/v1',
      sqlcipherUrl: 'http://127.0.0.1:8788',
    });
    appSettings.setSecret('omlxApiKey', 'omlx-secret-token');
    appSettings.setSecret('sqlcipherToken', 'sql-secret-token');

    const seenAuth = [];
    const mockFetch = async (url, init = {}) => {
      seenAuth.push([String(url), init.headers?.Authorization || init.headers?.authorization || '']);
      return { ok: true, status: 200, json: async () => ({ data: [{ id: 'm1' }], writable: true }) };
    };
    await testOmlxConnection({ url: 'http://127.0.0.1:9090/v1', appSettings, fetchImpl: mockFetch, startupWaitMs: 0 });
    await testOmlxConnection({ url: 'http://127.0.0.1:8080/v1', appSettings, fetchImpl: mockFetch, startupWaitMs: 0 });
    await testSqlCipherConnection({ url: 'http://127.0.0.1:9999', appSettings, fetchImpl: mockFetch });
    assert.equal(seenAuth[0][1], '');
    assert.equal(seenAuth[1][1], 'Bearer omlx-secret-token');
    assert.equal(seenAuth.length, 2);

    fs.writeFileSync(
      path.join(cfgDir, 'thoughtknot.json'),
      JSON.stringify({ settingsKeychainService: 'bad-service-name\nrm' }),
    );
    assert.throws(() => appSettings.getSettings(), /must not contain control characters|must start with "thoughtknot"/);
  } finally {
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('DNS-pinned SSRF guard and strict JMAP host/port/credential checks fail closed', async () => {
  assert.equal(isPrivateOrLoopbackHost('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackHost('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrLoopbackHost('203.0.113.10'), true);
  assert.equal(isPrivateOrLoopbackHost('2001:db8::1'), true);

  await assert.rejects(
    () =>
      assertSafeResolvedHost('rebind.example.com', {
        lookupImpl: async () => [{ address: '::ffff:127.0.0.1' }],
      }),
    /blocked local or private/,
  );
  await assert.rejects(
    () =>
      fetchFeedSafely({
        url: 'https://rebind.example.com/feed.xml',
        allowedHosts: ['rebind.example.com'],
        lookupImpl: async () => [{ address: '169.254.169.254' }],
        fetchImpl: async () => {
          throw new Error('must not fetch');
        },
      }),
    /blocked local or private/,
  );

  assert.equal(
    assertAllowedJmapUrl('https://www.fastmailusercontent.com/jmap/download/a/b/c'),
    'https://www.fastmailusercontent.com/jmap/download/a/b/c',
  );
  for (const region of ['ams', 'phl', 'stl']) {
    assert.ok(assertAllowedJmapUrl(`https://${region}.api.fastmail.com/jmap/api/`));
    assert.ok(assertAllowedJmapUrl(`https://${region}-www.fastmailusercontent.com/jmap/download/a/b/c`));
  }
  for (const host of [
    'evil.api.fastmail.com',
    'phl.api.fastmail.com.evil.example',
    'phl-api.fastmail.com',
    'x-www.fastmailusercontent.com',
  ]) {
    assert.throws(() => assertAllowedJmapUrl(`https://${host}/jmap/api/`), host);
  }
  assert.throws(() => assertAllowedJmapUrl('https://evil.fastmail.com/jmap/session'));
  assert.throws(() => assertAllowedJmapUrl('https://api.fastmail.com:8443/jmap/session'));
  const credJmapUrl = new URL('https://api.fastmail.com/jmap/session');
  credJmapUrl.username = 'u';
  credJmapUrl.password = 'p';
  assert.throws(() => assertAllowedJmapUrl(credJmapUrl.toString()));
});

test('media URI, SVG magic, referrer-policy, passkey rate limit, and decodeRouteParam guards hold', async () => {
  assert.equal(isSafeMediaUrl('data:image/png;base64,AA=='), true);
  assert.equal(isSafeMediaUrl('data:audio/wav;base64,AA=='), true);
  assert.equal(isSafeMediaUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeMediaUrl('data:text/html;base64,PHNjcmlwdD4='), false);

  const dir = makeTempDir('tk-r2-svg-');
  try {
    for (const [name, svg] of [
      ['fo.svg', '<svg><foreignObject><div>x</div></foreignObject></svg>'],
      ['evt.svg', '<svg onload="alert(1)"></svg>'],
      ['js.svg', '<svg><a href="javascript:alert(1)">x</a></svg>'],
    ]) {
      const p = path.join(dir, name);
      fs.writeFileSync(p, svg);
      assert.equal(validateInboxFile(p, { zone: 'research' }).ok, false, `${name} must be rejected`);
    }

    const appRes = makeRes();
    serveStaticOrStudio('GET', '/app', appRes);
    assert.equal(appRes.state.headers['referrer-policy'], 'no-referrer');
    const idxRes = makeRes();
    serveStaticOrStudio('GET', '/', idxRes);
    assert.equal(idxRes.state.headers['referrer-policy'], 'no-referrer');

    const passkeyAuth = new PasskeyAuthService({ configDir: dir, optionsRateMax: 2 });
    const req = {
      headers: { host: 'localhost:8787' },
      socket: { remoteAddress: '127.0.0.1', encrypted: false },
    };
    const r1 = makeRes();
    await handlePublicPasskeyRoutes({
      req,
      res: r1,
      method: 'POST',
      pathname: '/api/auth/passkeys/login/options',
      passkeyAuth,
      sessions: new Map(),
      issueSession: () => {},
    });
    assert.equal(r1.state.status, 200);
    await handlePublicPasskeyRoutes({
      req,
      res: makeRes(),
      method: 'POST',
      pathname: '/api/auth/passkeys/login/options',
      passkeyAuth,
      sessions: new Map(),
      issueSession: () => {},
    });
    await assert.rejects(
      () =>
        handlePublicPasskeyRoutes({
          req,
          res: makeRes(),
          method: 'POST',
          pathname: '/api/auth/passkeys/login/options',
          passkeyAuth,
          sessions: new Map(),
          issueSession: () => {},
        }),
      (err) => err.code === 'rate_limited',
    );

    const stubSub = {
      req: {},
      res: makeRes(),
      url: new URL('http://127.0.0.1/'),
      studioDb: {},
      repo: {},
      actorCtxFrom: () => ({}),
    };
    await assert.rejects(
      () => handleCoreSearchAndGroupingRoutes({ ...stubSub, method: 'GET', rest: '/groupings/%E0%A4%A' }),
      /Malformed URL encoding/,
    );
    await assert.rejects(
      () => handleCoreTagsAndFocusRoutes({ ...stubSub, method: 'GET', rest: '/nodes/%E0%A4%A/tags' }),
      /Malformed URL encoding/,
    );
    await assert.rejects(
      () => handleCoreStage4Routes({ ...stubSub, method: 'GET', rest: '/ink/for-target/%E0%A4%A' }),
      /Malformed URL encoding/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
