// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { VaultStore } from '../src/vault-store.mjs';
import { createWatcherFromTemplate, normaliseWatcherRecord } from '../src/watcher-config.mjs';
import { runWatcher, saveWatcher } from '../src/watcher-engine.mjs';
import { dispatchWatcherNotifications } from '../src/watcher-notify.mjs';

function makeTempVault() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-watcher-notify-'));
  return { dir, store: new VaultStore(dir) };
}

function makeFakeSettings({
  auth = ['jmap', 'test', 'auth'].join('-'),
  sessionUrl = 'https://api.fastmail.com/jmap/session',
} = {}) {
  return {
    getSecret: (key) => (key === 'fastmailToken' ? auth : ''),
    getSettings: () => ({ fastmailSessionUrl: sessionUrl }),
  };
}

function makeJmapMock({ emailNotCreated = null, subNotCreated = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method, headers: init.headers, body });
    if (init.method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          apiUrl: 'https://api.fastmail.com/jmap/api/',
          primaryAccounts: {
            'urn:ietf:params:jmap:mail': 'u-mail-1',
            'urn:ietf:params:jmap:submission': 'u-mail-1',
          },
        }),
      };
    }
    const methods = (body?.methodCalls || []).map(([name, , callId]) => {
      if (name === 'Mailbox/get') {
        return [
          name,
          {
            list: [
              { id: 'mb-drafts', name: 'Drafts', role: 'drafts' },
              { id: 'mb-sent', name: 'Sent', role: 'sent' },
            ],
          },
          callId,
        ];
      }
      if (name === 'Identity/get') {
        return [name, { list: [{ id: 'id-self', email: 'alerts@example.com', name: 'Alerts' }] }, callId];
      }
      if (name === 'Email/set') {
        return [
          name,
          emailNotCreated
            ? { notCreated: { alertEmail: emailNotCreated } }
            : { created: { alertEmail: { id: 'em-123' } } },
          callId,
        ];
      }
      if (name === 'EmailSubmission/set') {
        return [
          name,
          subNotCreated ? { notCreated: { alertSub: subNotCreated } } : { created: { alertSub: { id: 'sub-456' } } },
          callId,
        ];
      }
      return [name, {}, callId];
    });
    return { ok: true, status: 200, json: async () => ({ methodResponses: methods }) };
  };
  return { calls, fetchImpl };
}

test('cyber-ncsc-uk template and notification schema defaults/validation work safely', () => {
  const w = createWatcherFromTemplate('cyber-ncsc-uk');
  assert.equal(w.source.adapter, 'rss');
  assert.equal(w.source.url, 'https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml');
  assert.deepEqual(w.source.allowed_hosts, ['www.ncsc.gov.uk', 'ncsc.gov.uk']);
  assert.deepEqual(w.notifications, { min_priority: 'high', macos_notify: false, email_to: '' });

  const updated = normaliseWatcherRecord(
    {
      ...w,
      notifications: { min_priority: 'not_applicable', macos_notify: true, email_to: '  ops@example.com  ' },
    },
    w,
  );
  assert.equal(updated.notifications.min_priority, 'high');
  assert.equal(updated.notifications.macos_notify, true);
  assert.equal(updated.notifications.email_to, 'ops@example.com');

  const preserved = normaliseWatcherRecord({ id: w.id, name: 'Renamed', source: w.source }, updated);
  assert.deepEqual(preserved.notifications, updated.notifications);

  assert.throws(
    () => normaliseWatcherRecord({ ...w, notifications: { email_to: 'a@example.com,b@example.com' } }),
    /Invalid notification email/,
  );
  assert.throws(
    () => normaliseWatcherRecord({ ...w, notifications: { email_to: 'bad\r\nheader@example.com' } }),
    /Invalid notification email/,
  );
  assert.throws(
    () => normaliseWatcherRecord({ ...w, notifications: { email_to: 'not-an-email' } }),
    /Invalid notification email/,
  );
});

test('dispatchWatcherNotifications gates alerts by PRIORITY_ORDER and sends nothing below threshold', async () => {
  let execCalls = 0;
  let fetchCalls = 0;
  const watcher = createWatcherFromTemplate('cyber-ncsc-uk', {
    notifications: { min_priority: 'high', macos_notify: true, email_to: 'alerts@example.com' },
  });
  const assessed = [
    { applicable: true, priority: 'medium', reference_id: 'r1', item: { title: 'Medium Advisory' } },
    { applicable: false, priority: 'critical', reference_id: 'r2', item: { title: 'Not Applicable Critical' } },
  ];
  const res = await dispatchWatcherNotifications({
    zone: 'research',
    watcher,
    assessed,
    settingsStore: makeFakeSettings(),
    execFileImpl: () => {
      execCalls += 1;
    },
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error('must not fetch');
    },
    platform: 'darwin',
  });
  assert.equal(res.sent, false);
  assert.equal(res.skipped, 'below_threshold');
  assert.equal(res.matching_count, 0);
  assert.equal(execCalls, 0);
  assert.equal(fetchCalls, 0);
});

test('dispatchWatcherNotifications invokes osascript via safe argv with sanitised quotes and newlines', async () => {
  const captured = [];
  const watcher = createWatcherFromTemplate('cyber-ncsc-uk', {
    name: 'NCSC "Feed"\nLine2\t\x07',
    notifications: { min_priority: 'high', macos_notify: true, email_to: '' },
  });
  const assessed = [
    {
      applicable: true,
      priority: 'critical',
      reference_id: 'r-crit',
      item: { title: 'Zero-Day "Quote"\r\n$(touch /tmp/pwned) advisory' },
    },
  ];
  const res = await dispatchWatcherNotifications({
    zone: 'research',
    watcher,
    assessed,
    platform: 'darwin',
    execFileImpl: (cmd, args) => {
      captured.push({ cmd, args });
    },
  });
  assert.equal(res.sent, true);
  assert.equal(res.channels.macos.sent, true);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].cmd, 'osascript');
  const args = captured[0].args;
  assert.deepEqual(args.slice(0, 7), [
    '-e',
    'on run argv',
    '-e',
    'display notification (item 2 of argv) with title (item 1 of argv)',
    '-e',
    'end run',
    '--',
  ]);
  const [title, body] = args.slice(7);
  // eslint-disable-next-line no-control-regex
  const ctrlRe = /[\r\n\t\x07]/;
  assert.ok(!ctrlRe.test(title));
  assert.ok(!ctrlRe.test(body));
  assert.ok(body.includes('Zero-Day "Quote"'));
});

test('dispatchWatcherNotifications sends Fastmail JMAP self-alert and strictly refuses private zone', async () => {
  const jmap = makeJmapMock();
  const watcher = createWatcherFromTemplate('cyber-ncsc-uk', {
    notifications: { min_priority: 'high', macos_notify: false, email_to: 'alerts@example.com' },
  });
  const assessed = [
    {
      applicable: true,
      priority: 'high',
      reference_id: 'src-1',
      matched_assets: ['Mac Studio'],
      item: { title: 'NCSC OpenSSL Advisory', cve_ids: ['CVE-2026-9001'] },
    },
  ];

  const okRes = await dispatchWatcherNotifications({
    zone: 'research',
    watcher,
    assessed,
    artefactId: 'art-1',
    settingsStore: makeFakeSettings(),
    fetchImpl: jmap.fetchImpl,
  });
  assert.equal(okRes.sent, true);
  assert.equal(okRes.channels.email.sent, true);
  assert.equal(okRes.channels.email.email_id, 'em-123');
  assert.equal(okRes.channels.email.submission_id, 'sub-456');
  assert.equal(okRes.errors.length, 0);
  const sendCall = jmap.calls[2];
  assert.ok(sendCall.body.using.includes('urn:ietf:params:jmap:core'));
  assert.ok(sendCall.body.using.includes('urn:ietf:params:jmap:mail'));
  assert.ok(sendCall.body.using.includes('urn:ietf:params:jmap:submission'));
  const emailPayload = sendCall.body.methodCalls[0][1].create.alertEmail;
  assert.deepEqual(emailPayload.to, [{ email: 'alerts@example.com' }]);
  assert.ok(emailPayload.bodyValues.body.value.includes('CVE-2026-9001'));
  assert.equal(emailPayload.bodyValues.body.value.includes('Mac Studio'), false);

  const optInJmap = makeJmapMock();
  const optInWatcher = createWatcherFromTemplate('cyber-ncsc-uk', {
    notifications: {
      min_priority: 'high',
      macos_notify: false,
      email_to: 'alerts@example.com',
      include_matched_assets: true,
    },
  });
  await dispatchWatcherNotifications({
    zone: 'research',
    watcher: optInWatcher,
    assessed,
    artefactId: 'art-1',
    settingsStore: makeFakeSettings(),
    fetchImpl: optInJmap.fetchImpl,
  });
  assert.ok(optInJmap.calls[2].body.methodCalls[0][1].create.alertEmail.bodyValues.body.value.includes('Mac Studio'));

  const privJmap = makeJmapMock();
  const privRes = await dispatchWatcherNotifications({
    zone: 'private',
    watcher,
    assessed,
    settingsStore: makeFakeSettings(),
    fetchImpl: privJmap.fetchImpl,
  });
  assert.equal(privRes.sent, false);
  assert.equal(privRes.channels.email.skipped, 'private_zone_refused');
  assert.equal(privRes.errors.length, 1);
  assert.equal(privJmap.calls.length, 0);

  // macOS keeps the text of a notification, so it doesn't say what was found in private.
  const shown = [];
  const onMac = await dispatchWatcherNotifications({
    zone: 'private',
    watcher: { ...watcher, name: 'Marked watcher', notifications: { min_priority: 'high', macos_notify: true } },
    assessed: assessed.map((row) => ({ ...row, item: { ...row.item, title: 'Marked words' } })),
    platform: 'darwin',
    execFileImpl: (cmd, args) => shown.push(...args),
  });
  assert.equal(onMac.channels.macos.sent, true);
  assert.doesNotMatch(shown.join(' '), /Marked/);
});

test('runWatcher captures notification errors gracefully without aborting watcher run', async () => {
  const { dir, store } = makeTempVault();
  try {
    const w = createWatcherFromTemplate('cyber-ncsc-uk', {
      id: 'watch-ncsc-err',
      enabled: true,
      applicability: { use_assets: false, keywords: ['openssl'], min_severity: 'medium' },
      notifications: { min_priority: 'high', macos_notify: true, email_to: 'alerts@example.com' },
    });
    saveWatcher(store, { zone: 'research', watcher: w });
    const rss = `<rss><channel><title>NCSC</title><item><title>Critical OpenSSL CVE-2026-8888</title><link>https://www.ncsc.gov.uk/x</link><description>Actively exploited zero-day in OpenSSL.</description></item></channel></rss>`;
    const jmapFail = makeJmapMock({ subNotCreated: { description: 'quota exceeded' } });
    const fetchImpl = async (url, init) => {
      if (String(url).startsWith('https://www.ncsc.gov.uk/')) {
        return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(rss) };
      }
      return jmapFail.fetchImpl(url, init);
    };

    const out = await runWatcher(store, {
      zone: 'research',
      watcherId: 'watch-ncsc-err',
      fetchImpl,
      settingsStore: makeFakeSettings(),
      platform: 'darwin',
      execFileImpl: () => {
        throw new Error('osascript failed');
      },
      nowIso: '2026-12-29T08:00:00.000Z',
    });

    assert.equal(out.status, 'completed');
    assert.ok(out.artefact_id);
    assert.equal(out.notifications.sent, false);
    assert.equal(out.notifications.matching_count, 1);
    assert.equal(out.notifications.errors.length, 2);
    assert.ok(out.notifications.errors.some((e) => e.includes('osascript failed')));
    assert.ok(out.notifications.errors.some((e) => e.includes('quota exceeded')));
    const persisted = store.get('research', 'recipes', 'watch-ncsc-err');
    assert.deepEqual(persisted.last_summary.notifications, out.notifications);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
