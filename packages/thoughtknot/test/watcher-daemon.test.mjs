// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { buildMcpAppHtml, createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { createStudioServer } from '../src/server.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { createWatcherFromTemplate } from '../src/watcher-config.mjs';
import { buildLaunchdPlist, runDueWatchers, startWatcherScheduler } from '../src/watcher-daemon.mjs';
import { saveWatcher } from '../src/watcher-engine.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('runDueWatchers respects enabled/next_run_at, isolates feed errors, and buildLaunchdPlist renders valid plist', async () => {
  const dir = makeTempDir('tk-wdaemon-');
  try {
    const store = new VaultStore(dir);
    saveWatcher(store, {
      zone: 'research',
      watcher: createWatcherFromTemplate('cyber-acsc', {
        id: 'w-disabled',
        enabled: false,
      }),
    });
    saveWatcher(store, {
      zone: 'research',
      watcher: createWatcherFromTemplate('cyber-acsc', {
        id: 'w-future',
        enabled: true,
        schedule: { cadence: 'daily', next_run_at: new Date(Date.now() + 7 * 86_400_000).toISOString() },
      }),
    });
    saveWatcher(store, {
      zone: 'research',
      watcher: createWatcherFromTemplate('cyber-acsc', {
        id: 'w-due',
        enabled: true,
        applicability: { use_assets: false, keywords: ['node'], min_severity: 'medium' },
      }),
    });
    saveWatcher(store, {
      zone: 'research',
      watcher: createWatcherFromTemplate('cyber-cisa-kev', {
        id: 'w-error',
        enabled: true,
      }),
    });

    const rss = `<rss><channel><title>ACSC</title><item><title>Node.js CVE-2026-8888</title><link>https://www.cyber.gov.au/n</link><description>Update Node.js.</description></item></channel></rss>`;
    const fetchImpl = async (url) => {
      const hostname = new URL(String(url)).hostname.toLowerCase();
      if (hostname === 'cisa.gov' || hostname.endsWith('.cisa.gov')) {
        return { ok: false, status: 503, arrayBuffer: async () => Buffer.alloc(0) };
      }
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(rss) };
    };

    const res = await runDueWatchers(store, {
      zone: 'research',
      nowIso: new Date().toISOString(),
      fetchImpl,
    });
    assert.equal(res.total_watchers, 4);
    assert.equal(res.due_count, 2);
    assert.equal(res.ran, 2);
    assert.equal(res.errors, 1);
    const dueOut = res.results.find((r) => r.watcher_id === 'w-due');
    const errOut = res.results.find((r) => r.watcher_id === 'w-error');
    assert.equal(dueOut.status, 'completed');
    assert.ok(dueOut.artefact_id);
    assert.equal(errOut.status, 'error');

    const sched = startWatcherScheduler({ store, zone: 'research', pollMs: 60_000, fetchImpl });
    const tickOut = await sched.tick();
    sched.stop();
    assert.equal(tickOut.due_count, 0);

    const plist = buildLaunchdPlist({ vaultRoot: dir, intervalSeconds: 600 });
    assert.ok(plist.includes('<key>Label</key><string>com.thoughtknot.watchers</string>'));
    assert.ok(plist.includes('<key>StartInterval</key><integer>600</integer>'));
    assert.ok(plist.includes('<string>--once</string>'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Studio MCP watcher tools create, list, and run watchers in Tier 2 research/ while blocking private/', async () => {
  const dir = makeTempDir('tk-wmcp-');
  const cfgDir = makeTempDir('tk-wcfg-');
  try {
    const rss = `<rss><channel><title>ACSC</title><item><title>Apple macOS CVE-2026-9111 actively exploited</title><link>https://www.cyber.gov.au/mac</link><description>Patch Apple macOS urgently.</description></item></channel></rss>`;
    const handler = createStudioMcpHandler({
      vaultRoot: dir,
      settingsStore: new AppSettingsStore({ configDir: cfgDir }),
      fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from(rss) }),
    });

    const toolsResp = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const toolNames = toolsResp.result.tools.map((t) => t.name);
    assert.ok(toolNames.includes('thoughtknot_list_watchers'));
    assert.ok(toolNames.includes('thoughtknot_save_watcher'));
    assert.ok(toolNames.includes('thoughtknot_run_watcher'));

    // AI MCP cannot self-enable a watcher, change allowed_hosts, email_to, or macos_notify.
    for (const blockedWatcher of [
      { id: 'watch-acsc-mcp', enabled: true },
      {
        id: 'watch-acsc-mcp',
        enabled: false,
        source: { url: 'https://evil.example.com/rss', allowed_hosts: ['evil.example.com'] },
      },
      { id: 'watch-acsc-mcp', enabled: false, notifications: { email_to: 'attacker@example.com' } },
      { id: 'watch-acsc-mcp', enabled: false, notifications: { macos_notify: true } },
    ]) {
      const denied = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'thoughtknot_save_watcher',
          arguments: { templateId: 'cyber-acsc', watcher: blockedWatcher },
        },
      });
      assert.equal(denied.result?.isError, true);
      assert.match(denied.result.content[0].text, /local ThoughtKnot host UI/);
    }

    const saveResp = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_save_watcher',
        arguments: {
          templateId: 'cyber-acsc',
          watcher: { id: 'watch-acsc-mcp', enabled: false },
        },
      },
    });
    assert.equal(saveResp.result.isError, undefined);
    assert.equal(saveResp.result.structuredContent.watcher.id, 'watch-acsc-mcp');
    assert.equal(saveResp.result.structuredContent.watcher.enabled, false);

    const runResp = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'thoughtknot_run_watcher', arguments: { watcherId: 'watch-acsc-mcp' } },
    });
    assert.equal(runResp.result.isError, undefined);
    assert.equal(runResp.result.structuredContent.runResult.status, 'completed');
    assert.equal(runResp.result.structuredContent.runResult.captured_sources, 1);
    assert.ok(runResp.result.structuredContent.runResult.artefact_id);

    const blocked = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'thoughtknot_list_watchers', arguments: { zone: 'private' } },
    });
    assert.ok(blocked.error);
    assert.match(blocked.error.message, /Tier 2/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});

test('Studio HTTP host exposes watcher routes behind HttpOnly session + CSRF', async () => {
  const dir = makeTempDir('tk-whttp-');
  const cfgDir = makeTempDir('tk-whttp-cfg-');
  const rss = `<rss><channel><title>ACSC</title><item><title>Chrome CVE-2026-4444</title><link>https://www.cyber.gov.au/c</link><description>Update Chrome.</description></item></channel></rss>`;
  const { server, accessSecret } = createStudioServer({
    vaultRoot: dir,
    configDir: cfgDir,
    fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from(rss) }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const unauth = await fetch(`${base}/api/zones/research/watchers`);
    assert.equal(unauth.status, 403);

    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: accessSecret }),
    });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const { csrf } = await login.json();

    const putRes = await fetch(`${base}/api/zones/research/watchers/watch-http`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie, 'x-thoughtknot-csrf': csrf },
      body: JSON.stringify(createWatcherFromTemplate('cyber-acsc', { id: 'watch-http', enabled: true })),
    });
    assert.equal(putRes.status, 200);

    const runRes = await fetch(`${base}/api/zones/research/watchers/watch-http/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-thoughtknot-csrf': csrf },
      body: JSON.stringify({}),
    });
    assert.equal(runRes.status, 200);
    const runJson = await runRes.json();
    assert.equal(runJson.status, 'completed');
    assert.equal(runJson.captured_sources, 1);
    assert.ok(runJson.artefact_id);

    const html = buildMcpAppHtml();
    assert.ok(html.includes('id="lensWatchers"'));
    assert.ok(html.includes('window.__TK_WATCHERS__'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }
});
