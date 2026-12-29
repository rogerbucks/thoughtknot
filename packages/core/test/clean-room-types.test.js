// Clean-Room Query Gate shared allowlist constants and TTLs (editor spec §19, never_credential).
// proves: never_credential
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLEAN_ROOM_INTENTS,
  DEFAULT_ALLOWED_AUTHORITIES,
  INTENT_TTL_MS,
  SKIP_WEB_LENSES,
} from '../src/clean-room-types.ts';

test('every allowlisted intent has a positive TTL and primary authorities are non-empty', () => {
  assert.equal(CLEAN_ROOM_INTENTS.length, 8);
  for (const intent of CLEAN_ROOM_INTENTS) {
    assert.ok(INTENT_TTL_MS[intent] > 0, intent);
  }
  assert.ok(DEFAULT_ALLOWED_AUTHORITIES.includes('ato.gov.au'));
  assert.ok(SKIP_WEB_LENSES.includes('prose'));
});
