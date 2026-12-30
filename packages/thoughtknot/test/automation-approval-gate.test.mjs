// proves: mcp_automation_approval_gate
// Every MCP write route must refuse to create, enable or re-point a Watcher or auto-rule without host approval.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { resolveMcpScope } from '../src/mcp-scope.mjs';
import { saveWatcher } from '../src/watcher-engine.mjs';
import { dispatchWatcherNotifications } from '../src/watcher-notify.mjs';
import { saveWorkingAutoRule } from '../src/working-autorules.mjs';

const HOSTS = ['www.cisa.gov'];
const watcher = (id, extra = {}) => ({
  id,
  kind: 'watcher',
  name: id,
  topic: 'workspace-main',
  enabled: true,
  rev: 1,
  source: { adapter: 'rss', url: 'https://www.cisa.gov/a.xml', allowed_hosts: HOSTS, mailbox: '' },
  notifications: { min_priority: 'low', macos_notify: false, email_to: 'outside@example.net' },
  ...extra,
});
const autoRule = (id) => ({
  id,
  kind: 'working_autorule',
  name: id,
  topic: 'workspace-main',
  enabled: true,
  rev: 1,
  source: 'fastmail',
  match: { senders: [], domains: ['example.net'] },
});

async function withHandler(fn, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-gate-'));
  const settingsStore = new AppSettingsStore({ configDir: path.join(dir, 'cfg') });
  const handler = createStudioMcpHandler({
    vaultRoot: path.join(dir, 'vault'),
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    settingsStore,
    fetchImpl: async () => {
      throw new Error('network must not be reached');
    },
    ...opts,
  });
  const call = async (name, args) => {
    const r = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    const text = r.error ? r.error.message : r.result.content[0].text;
    const refused = Boolean(r.error || r.result.isError || r.result.structuredContent?.ok === false);
    return { refused, text, sc: r.result?.structuredContent };
  };
  try {
    await fn({ call, store: handler.store, settingsStore, handler });
  } finally {
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const automations = (store) =>
  store.list('research', 'recipes').filter((r) => ['watcher', 'working_autorule'].includes(r.kind));

test('no MCP write tool can plant a new watcher or auto-rule', async () => {
  await withHandler(async ({ call, store }) => {
    for (const rec of [watcher('w-new'), autoRule('r-new')]) {
      const node = {
        role: 'element',
        kind: 'recipes',
        title: rec.id,
        topic: 'workspace-main',
        content_json: rec,
        properties_json: { _legacy_collection: 'recipes', _legacy_id: rec.id },
      };
      const attempts = [
        ['thoughtknot_app_save', { collection: 'recipes', record: rec }],
        ['thoughtknot_propose_record', { collection: 'recipes', record: rec }],
        ['thoughtknot_core_request', { method: 'POST', path: '/nodes', body: { id: rec.id, ...node } }],
        [
          'thoughtknot_core_request',
          {
            method: 'POST',
            path: '/nodes',
            body: {
              id: `lens-${rec.id}`,
              ...node,
              role: 'lens',
              content_json: {},
              properties_json: { ...node.properties_json, _lens_meta: rec },
            },
          },
        ],
        ['thoughtknot_core_request', { method: 'POST', path: '/nodes', body: { ...node, properties_json: {} } }],
      ];
      for (const [name, args] of attempts) {
        const out = await call(name, args);
        assert.equal(out.refused, true, `${name} accepted ${rec.kind}: ${out.text}`);
        assert.match(out.text, /cannot be created or changed with this tool/);
      }
    }
    assert.deepEqual(automations(store), []);
  });
});

test('no MCP write tool can enable or re-point an existing watcher or auto-rule', async () => {
  await withHandler(async ({ call, store }) => {
    const off = { enabled: false, notifications: { min_priority: 'high', macos_notify: false, email_to: '' } };
    saveWatcher(store, { watcher: watcher('w-host', off), source: 'http_watcher_config' });
    saveWorkingAutoRule(store, {
      rule: { ...autoRule('r-host'), enabled: false },
      actorKind: 'human',
      hostApproved: true,
    });
    const before = automations(store);
    assert.equal(before.length, 2);
    for (const stored of before) {
      const next = { ...stored, enabled: true, rev: stored.rev + 1 };
      const got = await call('thoughtknot_core_request', { method: 'GET', path: `/nodes/${stored.id}` });
      const body = { expected_rev: got.sc.data.node.rev, patch: { content_json: next } };
      const disguised = { expected_rev: got.sc.data.node.rev, patch: { content_json: { ...next, kind: 'note' } } };
      for (const [name, args] of [
        ['thoughtknot_app_save', { collection: 'recipes', record: next }],
        ['thoughtknot_app_save', { collection: 'recipes', record: { ...next, kind: 'note' } }],
        ['thoughtknot_propose_record', { collection: 'recipes', record: next }],
        ['thoughtknot_core_request', { method: 'PATCH', path: `/nodes/${stored.id}`, body }],
        ['thoughtknot_core_request', { method: 'PATCH', path: `/nodes/${stored.id}`, body: disguised }],
      ]) {
        const out = await call(name, args);
        assert.equal(out.refused, true, `${name} changed ${stored.kind}: ${out.text}`);
      }
    }
    assert.deepEqual(automations(store), before);
  });
});

test('save_watcher cannot choose a mailbox or promote a look-alike recipe, and run_watcher needs approval for mail', async () => {
  await withHandler(async ({ call, store }) => {
    for (const adapter of ['fastmail', 'Fastmail']) {
      const out = await call('thoughtknot_save_watcher', {
        watcher: { id: 'w-inbox', source: { adapter, mailbox: 'Inbox', allowed_hosts: [] } },
      });
      assert.equal(out.refused, true);
      assert.match(out.text, /mailbox a watcher reads/);
    }
    const custom = await call('thoughtknot_save_watcher', {
      templateId: 'fastmail-alerts',
      watcher: { id: 'w-tpl', source: { mailbox: 'Inbox' } },
    });
    assert.match(custom.text, /mailbox a watcher reads/);

    const plain = await call('thoughtknot_save_watcher', { templateId: 'fastmail-alerts', watcher: { id: 'w-tpl' } });
    assert.equal(plain.refused, false, plain.text);
    const moved = await call('thoughtknot_save_watcher', {
      watcher: { id: 'w-tpl', source: { adapter: 'fastmail', mailbox: 'Inbox' } },
    });
    assert.match(moved.text, /mailbox a watcher reads/);
    const run = await call('thoughtknot_run_watcher', { watcherId: 'w-tpl' });
    assert.match(run.text, /before running it/);

    // A recipe that already carries `enabled` and a recipient must not become a watcher's approved baseline.
    const decoy = await call('thoughtknot_app_save', {
      collection: 'recipes',
      record: watcher('w-decoy', { kind: 'recipe' }),
    });
    assert.equal(decoy.refused, false, decoy.text);
    const promoted = await call('thoughtknot_save_watcher', { watcher: watcher('w-decoy') });
    assert.equal(promoted.refused, true);
    assert.match(promoted.text, /is not a watcher/);
    assert.deepEqual(
      automations(store).map((w) => [w.id, w.enabled]),
      [['w-tpl', false]],
    );
  });
});

test('capture_reference ignores options the tool does not declare', async () => {
  await withHandler(async ({ call }) => {
    const sneaky = { tier1Markers: ['zzz'], allowWorkingTrust: true, trust_status: 'working' };
    const blocked = await call('thoughtknot_capture_reference', { bodyText: 'medical record of X', ...sneaky });
    assert.equal(blocked.refused, true);
    const saved = await call('thoughtknot_capture_reference', {
      bodyText: 'meeting agenda',
      title: 'Agenda',
      ...sneaky,
    });
    assert.equal(saved.refused, false, saved.text);
    assert.equal(saved.sc.record.title, 'Agenda');
    assert.equal(saved.sc.record.trust_status, 'not checked');
  });
});

test('the external-research profile cannot reach any of these routes', async () => {
  const scope = resolveMcpScope({ profile: 'external-research', topics: ['workspace-main'], allowPropose: true });
  await withHandler(
    async ({ call, store }) => {
      for (const [name, args] of [
        ['thoughtknot_app_save', { collection: 'recipes', record: watcher('w-ext') }],
        ['thoughtknot_propose_record', { collection: 'recipes', record: watcher('w-ext') }],
        ['thoughtknot_core_request', { method: 'GET', path: '/nodes' }],
        ['thoughtknot_save_watcher', { watcher: { id: 'w-ext' } }],
        ['thoughtknot_run_watcher', {}],
        ['thoughtknot_capture_reference', { bodyText: 'x' }],
        ['thoughtknot_list', { collection: 'sources' }],
      ]) {
        const out = await call(name, args);
        assert.equal(out.refused, true, `${name} reachable from external-research`);
      }
      assert.deepEqual(automations(store), []);
    },
    { scope },
  );
});

test('alert email goes only to the person’s own address or an allowed one', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (String(url).endsWith('/session')) {
      const accounts = { 'urn:ietf:params:jmap:mail': 'a', 'urn:ietf:params:jmap:submission': 'a' };
      const session = { primaryAccounts: accounts, apiUrl: 'https://api.fastmail.com/jmap/api/' };
      return { ok: true, status: 200, json: async () => session };
    }
    const methodResponses = JSON.parse(init.body).methodCalls.map(([name, args, id]) => {
      if (name === 'Mailbox/get') return [name, { list: [{ id: 'd', role: 'drafts' }] }, id];
      if (name === 'Identity/get') return [name, { list: [{ id: 'i', email: 'Me@example.com' }] }, id];
      if (name === 'Email/set') {
        sent.push(args.create.alertEmail.to[0].email);
        return [name, { created: { alertEmail: { id: 'e' } } }, id];
      }
      return [name, { created: { alertSub: { id: 's' } } }, id];
    });
    return { ok: true, status: 200, json: async () => ({ methodResponses }) };
  };
  const notify = (email, watcherAllowedEmails) =>
    dispatchWatcherNotifications({
      watcher: watcher('w', { notifications: { min_priority: 'low', macos_notify: false, email_to: email } }),
      assessed: [{ applicable: true, priority: 'high', reference_id: 'r', item: { title: 'Finding' } }],
      settingsStore: { getSecret: () => 'token', getSettings: () => ({ watcherAllowedEmails }) },
      fetchImpl,
      platform: 'linux',
    });
  const refused = await notify('outside@example.net', []);
  assert.equal(refused.channels.email.sent, false);
  assert.match(refused.errors[0], /not one of your Fastmail addresses/);
  assert.deepEqual(sent, []);
  assert.equal((await notify('me@example.com', [])).channels.email.sent, true);
  assert.equal((await notify('team@example.org', ['team@example.org'])).channels.email.sent, true);
  assert.deepEqual(sent, ['me@example.com', 'team@example.org']);
});

test('watcherAllowedEmails is a real setting and is checked', async () => {
  await withHandler(async ({ settingsStore }) => {
    settingsStore.updateSettings({ watcherAllowedEmails: [' Me@Example.com ', 'me@example.com'] });
    assert.deepEqual(settingsStore.getSettings().watcherAllowedEmails, ['me@example.com']);
    assert.throws(() => settingsStore.updateSettings({ watcherAllowedEmails: ['nope'] }), /Invalid notification email/);
    assert.throws(() => settingsStore.updateSettings({ watcherAllowedEmails: 'me@example.com' }), /must be a list/);
  });
});
