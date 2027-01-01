// The flag that says TEST at the top of every screen, and the card "Version" in Settings (#3827).
import assert from 'node:assert/strict';
import test from 'node:test';
import { flagOf, showVersion, versionCard } from '../web/app-version.js';
import { makeFakeDoc } from './fake-dom.mjs';

test('only a copy that is not for real notes has a flag at the top, and TEST names its ship', () => {
  assert.equal(flagOf({ mode: 'test', ship: 4, version: '1.0.0' }), 'TEST · Ship 4');
  assert.equal(flagOf({ mode: 'test', ship: null, version: '1.0.0' }), 'TEST');
  assert.equal(flagOf({ mode: 'dev', version: '1.0.0' }), 'v1.0.0 · dev');
  assert.equal(flagOf({ mode: 'release', ship: 4, version: '1.0.0' }), '');
});

test('the card in Settings fills in when the app has said which version it is', () => {
  const doc = makeFakeDoc();
  const [, which, more] = versionCard(doc).children;
  assert.match(more.textContent, /Sign in/);
  const flag = doc.createElement('span');
  showVersion(flag, { mode: 'test', ship: 4, version: '1.0.0', commit: '1633403f46baeac6' });
  assert.equal(which.textContent, 'Ship 4 · v1.0.0');
  assert.match(more.textContent, /TEST copy, with sample notes.* Commit 1633403f4$/);
  assert.deepEqual([flag.hidden, flag.textContent], [false, 'TEST · Ship 4']);
  showVersion(flag, { mode: 'release', ship: null, version: '1.0.0', commit: null });
  assert.deepEqual([flag.hidden, which.textContent, more.textContent], [true, 'v1.0.0', '']);
  showVersion(flag, null);
  assert.equal(which.textContent, 'v1.0.0', 'an answer without a version changes nothing');
});
