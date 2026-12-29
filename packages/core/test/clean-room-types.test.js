// Clean-Room Query Gate types and deterministic helpers tests (ES§19: seen_before_sent, never_credential).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLEAN_ROOM_INTENTS, shouldRunCleanRoomCheck } from '../src/clean-room-types.ts';

test('supports all 8 allowlisted intents and skips prose/pure-logic lenses', () => {
  assert.equal(CLEAN_ROOM_INTENTS.length, 8);
  assert.equal(shouldRunCleanRoomCheck('prose').status, 'skipped');
  assert.equal(shouldRunCleanRoomCheck('voice').code, 'LENS_NO_WEB_NEEDED');
  assert.equal(shouldRunCleanRoomCheck('code').status, 'pass');
});
