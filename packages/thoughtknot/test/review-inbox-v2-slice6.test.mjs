// Review Inbox v2 Slice 6 (#3250): Host-gated non-watcher working auto-rules + conflict-alert safety net.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { pullFastmailReferences } from '../src/fastmail-intake.mjs';
import { runIntake } from '../src/intake.mjs';
import { Refusal } from '../src/schema.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import {
  listWorkingAutoRules,
  matchWorkingAutoRule,
  normaliseAutoRule,
  saveWorkingAutoRule,
} from '../src/working-autorules.mjs';
import { PAGE_WORDS } from './page-words.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-autorules-'));
  const store = new VaultStore(dir, { autoLockMs: 0 });
  return Promise.resolve()
    .then(() => fn(store, dir))
    .finally(() => {
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
}

function loadInboxAndScoring() {
  const scoringCode = fs.readFileSync(new URL('../web/mm-review-scoring.js', import.meta.url), 'utf8');
  const inboxCode = fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8');
  const makeEl = (tag) => ({
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    style: {},
    children: [],
    open: false,
    appendChild(c) {
      this.children.push(c);
      return c;
    },
  });
  const sandbox = { window: { ...PAGE_WORDS }, document: { createElement: makeEl } };
  vm.runInNewContext(scoringCode, sandbox);
  vm.runInNewContext(inboxCode, sandbox);
  return {
    scoring: sandbox.window.__TK_REVIEW_SCORING__,
    inbox: sandbox.window.__TK_REVIEW_INBOX__,
    scoringCode,
    inboxCode,
  };
}

function collectText(node) {
  if (!node) return '';
  return [node.textContent, ...(node.children || []).map(collectText)].filter(Boolean).join(' | ');
}

function createMockFastmailFetch(messages) {
  const emlByBlob = new Map(messages.map((m) => [m.blobId, m.eml]));
  return async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://api.fastmail.com/jmap/session') {
      return new Response(
        JSON.stringify({
          primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acct-1' },
          apiUrl: 'https://api.fastmail.com/jmap/api/',
          downloadUrl: 'https://www.fastmailusercontent.com/download/{accountId}/{blobId}/{name}?type={type}',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u === 'https://api.fastmail.com/jmap/api/') {
      const body = JSON.parse(init.body || '{}');
      const methodResponses = body.methodCalls.map(([name, _args, id]) => {
        if (name === 'Mailbox/get') {
          return ['Mailbox/get', { list: [{ id: 'mb-ref', name: 'References' }] }, id];
        }
        if (name === 'Email/query') {
          return ['Email/query', { ids: messages.map((m) => m.id) }, id];
        }
        if (name === 'Email/get') {
          return ['Email/get', { list: messages.map(({ eml: _eml, ...rest }) => rest) }, id];
        }
        return [name, {}, id];
      });
      return new Response(JSON.stringify({ methodResponses }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const m = /\/download\/[^/]+\/([^/]+)\//.exec(u);
    if (m && emlByBlob.has(decodeURIComponent(m[1]))) {
      return new Response(emlByBlob.get(decodeURIComponent(m[1])), {
        status: 200,
        headers: { 'content-type': 'message/rfc822' },
      });
    }
    return new Response('not found', { status: 404 });
  };
}

test('Slice 6: AI/unapproved callers cannot create, enable, or broaden working auto-rules', async () => {
  await withTempStore((store) => {
    const baseRule = {
      id: 'rule-vendor-mail',
      name: 'Vendor Bulletins',
      source: 'fastmail',
      match: { senders: ['bulletins@example.com'] },
      enabled: false,
    };

    for (const badCtx of [{ actorKind: 'ai', hostApproved: true }, { actorKind: 'human', hostApproved: false }, {}]) {
      assert.throws(
        () => saveWorkingAutoRule(store, { zone: 'research', rule: baseRule, ...badCtx }),
        (err) => err instanceof Refusal && err.code === 'trust',
      );
    }
    assert.equal(listWorkingAutoRules(store, 'research').length, 0);

    // Human host creates disabled-by-default rule.
    const saved = saveWorkingAutoRule(store, {
      zone: 'research',
      rule: { ...baseRule, enabled: undefined },
      actorKind: 'human',
      hostApproved: true,
    });
    assert.equal(saved.enabled, false);
    assert.equal(saved.kind, 'working_autorule');
    assert.equal(saved.trust_status, 'working');
    assert.equal(saved.working_ttl_days, 30);

    // AI cannot enable or broaden an existing rule.
    assert.throws(
      () =>
        saveWorkingAutoRule(store, {
          zone: 'research',
          rule: { ...saved, enabled: true },
          actorKind: 'ai',
          hostApproved: false,
        }),
      (err) => err instanceof Refusal && err.code === 'trust',
    );
    assert.throws(
      () =>
        saveWorkingAutoRule(store, {
          zone: 'research',
          rule: { ...saved, match: { senders: ['bulletins@example.com', 'example.net'] } },
          actorKind: 'ai',
          hostApproved: true,
        }),
      (err) => err instanceof Refusal && err.code === 'trust',
    );
  });
});

test('Slice 6: hard ceiling rejects official, wildcard-all, empty, and traversal patterns; clamps TTL 1..365', () => {
  assert.throws(
    () =>
      normaliseAutoRule({
        id: 'rule-bad-trust',
        source: 'fastmail',
        trust_status: 'official',
        match: { senders: ['alerts@example.com'] },
      }),
    (err) => err instanceof Refusal && err.code === 'trust',
  );
  assert.throws(
    () =>
      normaliseAutoRule({
        id: 'rule-bad-level',
        source: 'intake',
        trust_level: 'official',
        match: { folders: ['notes'] },
      }),
    (err) => err instanceof Refusal && err.code === 'trust',
  );

  for (const badSender of ['', '*', '@', '*@*', '*@example.com', '@*', 'localhost']) {
    assert.throws(
      () => normaliseAutoRule({ id: 'rule-wild', source: 'fastmail', match: { senders: [badSender] } }),
      (err) => err instanceof Refusal && err.code === 'schema',
      `should reject sender pattern ${JSON.stringify(badSender)}`,
    );
  }
  for (const badFolder of ['', '*', '../escape', '.hidden', 'a/../b', 'receipts/*']) {
    assert.throws(
      () => normaliseAutoRule({ id: 'rule-folder', source: 'intake', match: { folders: [badFolder] } }),
      (err) => err instanceof Refusal && err.code === 'schema',
      `should reject folder pattern ${JSON.stringify(badFolder)}`,
    );
  }

  const low = normaliseAutoRule({
    id: 'rule-ttl-low',
    source: 'intake',
    working_ttl_days: 0,
    match: { folders: ['receipts'] },
  });
  assert.equal(low.working_ttl_days, 1);

  const high = normaliseAutoRule({
    id: 'rule-ttl-high',
    source: 'intake',
    working_ttl_days: 999,
    match: { folders: ['receipts'] },
  });
  assert.equal(high.working_ttl_days, 365);

  const disabledMatch = matchWorkingAutoRule([high], {
    source: 'intake',
    folder: 'receipts',
  });
  assert.equal(disabledMatch, null, 'disabled auto-rule must never match');
});

test('Slice 6: Fastmail auto-rule stamps matching sender/domain working and leaves non-matching not checked', async () => {
  await withTempStore(async (store) => {
    saveWorkingAutoRule(store, {
      zone: 'research',
      actorKind: 'human',
      hostApproved: true,
      rule: {
        id: 'rule-fm-trusted',
        source: 'fastmail',
        enabled: true,
        working_ttl_days: 14,
        match: { senders: ['digest@example.com', '@example.net'] },
      },
    });

    const nowIso = '2026-06-01T00:00:00.000Z';
    const messages = [
      {
        id: 'em-1',
        blobId: 'b-1',
        messageId: ['<m1@example.com>'],
        subject: 'Alpha Weekly Digest',
        from: [{ name: 'Alpha', email: 'digest@example.com' }],
        to: [{ email: 'reader@example.org' }],
        receivedAt: nowIso,
        attachments: [],
        eml: 'From: Alpha <digest@example.com>\r\nTo: reader@example.org\r\nSubject: Alpha Weekly Digest\r\n\r\nRoutine update.\r\n',
      },
      {
        id: 'em-2',
        blobId: 'b-2',
        messageId: ['<m2@example.net>'],
        subject: 'Beta Release Notes',
        from: [{ name: 'Beta Bot', email: 'releases@example.net' }],
        to: [{ email: 'reader@example.org' }],
        receivedAt: nowIso,
        attachments: [],
        eml: 'From: Beta Bot <releases@example.net>\r\nTo: reader@example.org\r\nSubject: Beta Release Notes\r\n\r\nMinor notes.\r\n',
      },
      {
        id: 'em-3',
        blobId: 'b-3',
        messageId: ['<m3@example.org>'],
        subject: 'Unknown Sender Note',
        from: [{ name: 'Stranger', email: 'hi@example.org' }],
        to: [{ email: 'reader@example.org' }],
        receivedAt: nowIso,
        attachments: [],
        eml: 'From: Stranger <hi@example.org>\r\nTo: reader@example.org\r\nSubject: Unknown Sender Note\r\n\r\nNeeds review.\r\n',
      },
    ];

    const res = await pullFastmailReferences(store, {
      zone: 'research',
      mailbox: 'References',
      token: ['jmap', 'test', 'auth'].join('-'),
      fetchImpl: createMockFastmailFetch(messages),
      nowIso,
    });
    assert.equal(res.captured_emails, 3);

    const sources = store.list('research', 'sources');
    const byTitle = new Map(sources.map((r) => [r.title, r]));
    const alpha = byTitle.get('Alpha Weekly Digest');
    const beta = byTitle.get('Beta Release Notes');
    const unknown = byTitle.get('Unknown Sender Note');

    assert.equal(alpha.trust_status, 'working');
    assert.equal(alpha.working_expires_at, '2026-06-15T00:00:00.000Z');
    assert.equal(alpha.expires_at, '2026-06-15T00:00:00.000Z');
    assert.equal(alpha.properties.working_autorule_id, 'rule-fm-trusted');

    assert.equal(beta.trust_status, 'working');
    assert.equal(beta.working_expires_at, '2026-06-15T00:00:00.000Z');
    assert.equal(beta.properties.working_autorule_id, 'rule-fm-trusted');

    assert.equal(unknown.trust_status, 'not checked');
    assert.equal(unknown.working_expires_at, undefined);
    assert.equal(unknown.properties.working_autorule_id, undefined);
  });
});

test('Slice 6: Intake subfolder auto-rule stamps matching folder working and leaves root/unmatched not checked', async () => {
  await withTempStore(async (store) => {
    saveWorkingAutoRule(store, {
      zone: 'research',
      actorKind: 'human',
      hostApproved: true,
      rule: {
        id: 'rule-intake-vendors',
        source: 'intake',
        enabled: true,
        working_ttl_days: 20,
        match: { folders: ['trusted-notes'] },
      },
    });

    const inboxDir = path.join(store.zoneDir('research'), 'inbox');
    fs.mkdirSync(path.join(inboxDir, 'trusted-notes', 'sub'), { recursive: true });
    fs.mkdirSync(path.join(inboxDir, 'other-notes'), { recursive: true });
    fs.writeFileSync(path.join(inboxDir, 'trusted-notes', 'sub', 'ok.md'), '# Trusted subfolder note\nHello.\n');
    fs.writeFileSync(path.join(inboxDir, 'other-notes', 'check.md'), '# Other subfolder note\nCheck me.\n');
    fs.writeFileSync(path.join(inboxDir, 'root.md'), '# Root inbox note\nCheck me too.\n');

    const res = await runIntake(store, { zone: 'research', collection: 'items', topic: 'workspace-main' });
    assert.equal(res.ingested, 3);
    assert.equal(res.quarantined, 0);

    const items = store.list('research', 'items');
    const byName = new Map(items.map((r) => [r.name, r]));
    const trusted = byName.get('ok');
    const other = byName.get('check');
    const root = byName.get('root');

    assert.equal(trusted.trust_status, 'working');
    assert.ok(trusted.working_expires_at && trusted.expires_at === trusted.working_expires_at);
    assert.equal(trusted.properties.working_autorule_id, 'rule-intake-vendors');

    assert.equal(other.trust_status, 'not checked');
    assert.equal(other.properties.working_autorule_id, undefined);

    assert.equal(root.trust_status, 'not checked');
    assert.equal(root.properties.working_autorule_id, undefined);
  });
});

test('Slice 6: clean working items stay out of Review Inbox; hard conflicts surface in Conflicts & Checks', () => {
  const { scoring, inbox, scoringCode, inboxCode } = loadInboxAndScoring();
  const autoruleSrc = fs.readFileSync(new URL('../src/working-autorules.mjs', import.meta.url), 'utf8');
  for (const [label, src] of [
    ['working-autorules.mjs', autoruleSrc],
    ['mm-review-scoring.js', scoringCode],
    ['mm-review-inbox.js', inboxCode],
  ]) {
    const stripped = src.replace(/\/\/.*$/gm, '');
    assert.equal(
      /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|window\.prompt\s*\(/.test(stripped),
      false,
      `${label} must not contain unsafe HTML sinks or window.prompt`,
    );
  }

  const nowMs = Date.parse('2026-06-10T00:00:00.000Z');
  const input = {
    nowMs,
    items: [
      {
        id: 'w-clean-watcher',
        name: 'Clean watcher item',
        trust_status: 'working',
        control: { source: 'watcher_capture' },
        updated_at: '2026-06-09T00:00:00.000Z',
      },
      {
        id: 'w-clean-autorule',
        name: 'Clean autorule item',
        trust_status: 'working',
        properties: { working_autorule_id: 'rule-intake-vendors' },
        updated_at: '2026-06-09T00:00:00.000Z',
      },
      {
        id: 'w-soft-only',
        name: 'High impact unanchored working note',
        trust_status: 'working',
        priority: 'high',
        properties: { working_autorule_id: 'rule-intake-vendors' },
      },
      {
        id: 'off-policy',
        name: 'Release Freeze Policy',
        subject: 'release_freeze',
        stance: 'approved',
        trust_status: 'official',
      },
      {
        id: 'w-contradict',
        name: 'Release Freeze Counter-note',
        subject: 'release_freeze',
        stance: 'rejected',
        trust_status: 'working',
        control: { source: 'watcher_capture' },
      },
      {
        id: 'w-date-a',
        name: 'Migration Sprint A',
        owner: 'alex',
        effort: 'high',
        due_date: '2026-07-10',
        trust_status: 'working',
        properties: { working_autorule_id: 'rule-intake-vendors' },
      },
      {
        id: 'off-date-b',
        name: 'Audit Sprint B',
        owner: 'alex',
        effort: 'high',
        due_date: '2026-07-12',
        trust_status: 'official',
      },
      {
        id: 'w-budget',
        name: 'Renewal Forecast',
        due_date: '2026-08-05',
        trust_status: 'working',
        properties: { working_autorule_id: 'rule-intake-vendors' },
      },
    ],
    derived: {
      spend_plan: { crunch_months: ['2026-08'] },
    },
  };

  const alerts = scoring.collectWorkingConflictAlerts({
    collections: { items: input.items },
    context: { derived: input.derived },
    nowMs,
  });
  const alertIds = Array.from(alerts, (a) => a.id).sort();
  assert.deepEqual(alertIds, ['w-budget', 'w-contradict', 'w-date-a']);

  const summary = inbox.computeInboxSummary(input);
  assert.equal(summary.needsCheck.length, 0);
  assert.equal(summary.workingConflictAlerts.length, 3);
  assert.equal(summary.totalOpen, 3);

  const conflictLane = summary.clusters.find((c) => c.key === 'conflicts');
  assert.ok(conflictLane, 'Conflicts & Checks lane must be present');
  assert.equal(conflictLane.itemCount, 3);

  const tree = inbox.renderReviewInbox(input);
  const text = collectText(tree);
  assert.ok(text.includes('Conflicts & Checks'));
  assert.ok(text.includes('Release Freeze Counter-note'));
  assert.ok(text.includes('Migration Sprint A'));
  assert.ok(text.includes('Renewal Forecast'));
  assert.equal(text.includes('Clean watcher item'), false);
  assert.equal(text.includes('Clean autorule item'), false);
  assert.equal(text.includes('High impact unanchored working note'), false);
});
