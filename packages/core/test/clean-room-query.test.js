// Clean-Room Query Gate tests (ES§19: seen_before_sent, never_credential, record_every_send, answers_are_proposals, ai_unreachable).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseAuthority, parseBlindAuditorVerdict, validateCleanRoomQuery } from '../src/clean-room-query.ts';

test('Layer 1 accepts clean slot tuple and renders a deterministic neutral search string', () => {
  const res = validateCleanRoomQuery({
    intent: 'official_rules',
    authority: 'ATO.GOV.AU',
    topic: 'superannuation concessional cap',
    yearOrVersion: '2026-27',
  });
  assert.equal(res.status, 'pass');
  assert.equal(res.renderedQuery, 'site:ato.gov.au official rules superannuation concessional cap 2026-27');
  assert.ok(res.queryHash && res.queryHash.length === 64);
});

test('Layer 1 blocks PII, numbers, blocked terms, credentials, hidden chars, unallowlisted domains, and red flags', () => {
  const cases = [
    {
      name: 'unallowlisted domain',
      slots: { intent: 'official_rules', authority: 'random-blog.com', topic: 'super cap rules' },
      code: 'AUTHORITY_NOT_ALLOWLISTED',
    },
    {
      name: 'email in topic',
      slots: { intent: 'official_rules', authority: 'ato.gov.au', topic: 'rules for alice@example.com' },
      code: 'TOPIC_HAS_EMAIL',
    },
    {
      name: 'currency in topic',
      slots: { intent: 'official_rules', authority: 'ato.gov.au', topic: 'tax on $412000 trust' },
      code: 'TOPIC_HAS_CURRENCY',
    },
    {
      name: 'long number in topic',
      slots: { intent: 'official_rules', authority: 'ato.gov.au', topic: 'super balance 412000 cap' },
      code: 'TOPIC_HAS_NUMBER',
    },
    {
      name: 'local path in topic',
      slots: { intent: 'version_changelog', authority: 'nodejs.org', topic: 'check ~/private/app' },
      code: 'TOPIC_HAS_PATH',
    },
    {
      name: 'red-flag evasion phrase',
      slots: { intent: 'official_rules', authority: 'ato.gov.au', topic: 'how to evade tax' },
      code: 'TOPIC_RED_FLAG_PHRASE',
    },
    {
      name: 'hidden Unicode control char',
      slots: { intent: 'official_rules', authority: 'ato.gov.au', topic: 'super\u202ecap rules' },
      code: 'HIDDEN_UNICODE_CHARS',
    },
    {
      name: 'blocked term from local guard',
      slots: { intent: 'official_rules', authority: 'ato.gov.au', topic: 'family trust rules' },
      config: { blockedTerms: ['family trust'] },
      code: 'TOPIC_HAS_BLOCKED_TERM',
    },
  ];

  for (const c of cases) {
    const res = validateCleanRoomQuery(c.slots, c.config);
    assert.equal(res.status, 'blocked', c.name);
    assert.equal(res.code, c.code, c.name);
    assert.ok(res.fixHint, `${c.name} should include a fixHint`);
  }
});

test('authority normalisation and email detection stay linear on long repeated characters (no ReDoS)', () => {
  assert.equal(normaliseAuthority(`ato.gov.au${'.'.repeat(50_000)}`), 'ato.gov.au');
  const pct = validateCleanRoomQuery({
    intent: 'official_rules',
    authority: 'ato.gov.au',
    topic: `${'%'.repeat(50_000)} cap`,
  });
  assert.equal(pct.status, 'blocked');
  assert.equal(pct.code, 'TOPIC_LENGTH_OUT_OF_RANGE');
});

test('Layer 2 blind auditor parser fails closed on missing/malformed output and supports PASS/REFRAME/BLOCK', () => {
  const q = 'site:ato.gov.au official rules superannuation concessional cap 2026-27';
  assert.equal(parseBlindAuditorVerdict(null, q).code, 'AUDITOR_UNAVAILABLE');
  assert.equal(parseBlindAuditorVerdict('not json', q).code, 'AUDITOR_MALFORMED_JSON');

  const pass = parseBlindAuditorVerdict(JSON.stringify({ verdict: 'PASS', reason: 'Neutral public rule query.' }), q);
  assert.equal(pass.status, 'pass');

  const reframe = parseBlindAuditorVerdict(
    JSON.stringify({
      verdict: 'REFRAME',
      reason: 'Ambiguous when read cold.',
      saferTopic: 'official account recovery policy',
    }),
    q,
  );
  assert.equal(reframe.status, 'reframe');
  assert.equal(reframe.suggestedTopic, 'official account recovery policy');

  const block = parseBlindAuditorVerdict(JSON.stringify({ verdict: 'BLOCK', reason: 'Unsafe request.' }), q);
  assert.equal(block.status, 'blocked');
  assert.equal(block.code, 'BLIND_AUDITOR_BLOCK');
});
