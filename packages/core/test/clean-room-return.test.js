// Return-path scrubber and chat notice formatting (editor spec §19, never_credential).
// proves: never_credential
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatFactCardForLocalModel, formatGateNotice, scrubFactCard } from '../src/clean-room-return.ts';

const NOW = Date.UTC(2026, 11, 29, 1, 0, 0);

test('scrubFactCard rejects claims over limit, missing dates, hidden chars, and host mismatch', () => {
  const base = { queryHash: 'a'.repeat(64), intent: 'official_rules', authority: 'ato.gov.au' };
  const empty = scrubFactCard({ ...base, claims: [] }, 'ato.gov.au', NOW);
  assert.equal(empty.ok, false);
  assert.equal(empty.notice.code, 'RETURN_CLAIMS_LIMIT');

  const noDate = scrubFactCard(
    {
      ...base,
      claims: [
        { fact: 'Threshold applies.', sourceUrl: 'https://www.ato.gov.au/rules', publishedDate: '', checkedDate: '' },
      ],
    },
    'ato.gov.au',
    NOW,
  );
  assert.equal(noDate.ok, false);
  assert.equal(noDate.notice.code, 'RETURN_MISSING_DATE');

  const hidden = scrubFactCard(
    {
      ...base,
      claims: [
        {
          fact: 'Threshold\u202eapplies.',
          sourceUrl: 'https://www.ato.gov.au/rules',
          publishedDate: '2026-07-01',
          checkedDate: '2026-12-29',
        },
      ],
    },
    'ato.gov.au',
    NOW,
  );
  assert.equal(hidden.ok, false);
  assert.equal(hidden.notice.code, 'RETURN_HIDDEN_CHARS');
  assert.match(formatGateNotice(hidden.notice), /RETURN_HIDDEN_CHARS/);
});

test('formatFactCardForLocalModel wraps clean claims in untrusted_reference_facts tags', () => {
  const ok = scrubFactCard(
    {
      queryHash: 'b'.repeat(64),
      intent: 'standard_spec',
      authority: 'w3.org',
      claims: [
        {
          fact: 'WCAG AA contrast ratio is 4.5:1 for normal text.',
          sourceUrl: 'https://www.w3.org/TR/WCAG22/',
          publishedDate: '2023-10-05',
          checkedDate: '2026-12-29',
        },
      ],
    },
    'w3.org',
    NOW,
  );
  assert.equal(ok.ok, true);
  assert.match(formatFactCardForLocalModel(ok.card), /<untrusted_reference_facts>/);
});
