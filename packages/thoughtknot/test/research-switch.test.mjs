// proves: security_contract
// The switch "Research steps" in Settings (#3573): the user's own, per workspace, and in the history.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listHistory } from '../src/core-repo-history.mjs';
import { hasSteps } from '../src/research-steps.mjs';
import { createResearchSwitch } from '../web/research-switch.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const AT = '/api/core/research/research/switch';

test('the user turns the research steps on and off in Settings, and it is in the history', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const doc = makeFakeDoc();
  const host = { ask: (at, options) => fx.api(at, options) };
  const card = createResearchSwitch({ doc, host, setStatus: () => {} }).settingsCard();
  const box = card.children[1].children[0];
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual([box.checked, box.disabled, hasSteps(fx.db)], [false, false, false]);
  box.checked = true;
  box.dispatch('change', {});
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(hasSteps(fx.db), true);
  assert.match(JSON.stringify(listHistory(fx.db, {})), /Research steps/);
  assert.deepEqual(await fx.api(AT, { method: 'POST', body: { isOn: false } }), { isOn: false });
});

test('the notes are read again after a change, and a failure there leaves the box as it was saved', async () => {
  const said = [];
  const host = {
    ask: async (at, options) => ({ isOn: Boolean(options?.body.isOn) }),
    changed: async () => {
      throw new Error('Not read again.');
    },
  };
  const card = createResearchSwitch({
    doc: makeFakeDoc(),
    host,
    setStatus: (words) => said.push(words),
  }).settingsCard();
  const box = card.children[1].children[0];
  await new Promise((done) => setTimeout(done, 5));
  box.checked = true;
  box.dispatch('change', {});
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual([box.checked, said], [true, ['Not read again.']]);
});

test('a workspace with only private notes says why there is no switch', (t) => {
  globalThis.__TK_SPACE__ = { isPrivateOnly: () => true };
  t.after(() => delete globalThis.__TK_SPACE__);
  const host = { ask: () => assert.fail('nothing to ask') };
  const card = createResearchSwitch({ doc: makeFakeDoc(), host, setStatus: () => {} }).settingsCard();
  assert.equal(card.children.length, 2);
  assert.match(card.children[1].textContent, /only private ones/);
});

test('a refused change is taken back, and the card says why', async () => {
  const host = {
    ask: async (at, options) => {
      if (options) throw new Error('Not now.');
      return { isOn: false };
    },
  };
  const card = createResearchSwitch({ doc: makeFakeDoc(), host, setStatus: () => {} }).settingsCard();
  const box = card.children[1].children[0];
  await new Promise((done) => setTimeout(done, 5));
  box.checked = true;
  box.dispatch('change', {});
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual([box.checked, card.children.at(-1).textContent], [false, 'Not now.']);
});

test('beside an assistant there is no switch, only where to find it', () => {
  const card = createResearchSwitch({ doc: makeFakeDoc(), host: {}, setStatus: () => {} }).settingsCard();
  assert.equal(card.children.length, 2);
  assert.match(card.children[1].textContent, /in your browser/);
});
