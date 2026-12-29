// Local TTL Fact Cache and per-review session (editor spec §19, record_every_send).
// proves: record_every_send
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CleanRoomFactCache, CleanRoomReviewSession } from '../src/clean-room-session.ts';

const NOW = Date.UTC(2026, 11, 29, 1, 0, 0);

test('CleanRoomFactCache expires stale cards and supports JSON export/import', () => {
  const cache = new CleanRoomFactCache();
  cache.set({
    queryHash: 'h1',
    intent: 'security_advisory',
    authority: 'nvd.nist.gov',
    claims: [
      {
        fact: 'Patched in v2.1.0.',
        sourceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2026-0001',
        publishedDate: '2026-12-28',
        checkedDate: '2026-12-29',
      },
    ],
    cachedAtMs: NOW,
    expiresAtMs: NOW + 1000,
  });
  assert.ok(cache.get('h1', NOW + 500));
  const exported = cache.export();
  const restored = new CleanRoomFactCache();
  restored.import(exported, NOW + 500);
  assert.ok(restored.get('h1', NOW + 500));
  assert.equal(restored.prune(NOW + 2000), 1);
  assert.equal(restored.get('h1', NOW + 2000), null);
});

test('CleanRoomReviewSession supports per-intent autoApproveIntents and records audit entries', () => {
  const session = new CleanRoomReviewSession({ autoApproveIntents: ['standard_spec'] });
  const res = session.prepareOutbound(
    { intent: 'standard_spec', authority: 'w3.org', topic: 'wcag contrast ratio' },
    NOW,
  );
  assert.equal(res.notice.status, 'pass');
  assert.equal(res.notice.code, 'AUTO_APPROVED_INTENT');
  assert.equal(session.getAuditLog().length, 1);
});
