// Requirements: container_layouts
// The Notes screen lists records that are no notes, such as plans and risks, one press away from the notes (#3931).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { scopeActiveContainer } from '../web/stage2-scope.js';
import { ALL_AREAS } from '../web/research-scope.js';
import { othersOf, recordAt } from '../web/other-records.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const ALL = othersOf('garden');
const titled = (fx, id) =>
  fx.all().filter((el) => el.dataset?.nodeId === id && /tk-container |tk-element/.test(`${el.className} `));
const arrow = (fx, id) => titled(fx, id)[0].querySelector('.tk-expander');

/** garden has notes, two risks, a bill and a comment. One more risk is in a topic that is not there. */
async function open(t, { all = false } = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true });
  const add = (id, kind, title, content_json = {}, topic = 'garden') => {
    const properties_json = { _legacy_collection: kind, _legacy_id: id };
    fx.repo.createNode({ id, role: 'element', kind, title, topic, content_json, properties_json });
  };
  add('frost', 'risks', 'Late frost', { severity: 'high', mitigation: 'Cover them', created_by: 'zebra' });
  add('roof', 'risks', 'Roof leaks');
  add('water', 'spend_ongoing', 'Water bill', { monthly: 40, currency: 'AUD' });
  add('remark', 'comments', 'A remark', { itemId: 'gate' });
  add('lost', 'risks', 'Lost risk', {}, 'elsewhere');
  const at = all ? ALL_AREAS : 'garden';
  Object.assign(fx.ws.inner().local, { rootNodeId: at, activeContainerId: at });
  await fx.ws.load();
  return fx;
}

test('a topic says how many other records it has, and does not mix them with its notes', async (t) => {
  const fx = await open(t);
  assert.match(fx.words(fx.byKey('others')), /3 other records/);
  for (const id of ['frost', 'water', ALL]) assert.equal(titled(fx, id).length, 0);
  assert.equal(titled(fx, 'jobs').length, 1);
});

test('one press opens them by kind, a kind opens to its records, and Back goes to the topic', async (t) => {
  const fx = await open(t);
  await fx.press('others');
  await rest();
  assert.match(fx.words(titled(fx, `${ALL}|risks`)[0]), /Risks.*2 items/s);
  assert.equal(titled(fx, 'frost').length, 0);
  await fx.click(arrow(fx, `${ALL}|risks`));
  await rest();
  const words = fx.words(titled(fx, 'frost')[0]);
  assert.match(words, /Severity.*high.*Mitigation.*Cover them/s);
  assert.ok(!words.includes('zebra'), 'what the app keeps for itself is not shown');
  assert.equal(titled(fx, 'remark').length, 0, 'a comment belongs to its note');
  assert.equal(fx.ws.inner().backTo().id, 'garden');
});

test('Enter opens and closes a kind, and a record opens with what it says', async (t) => {
  const fx = await open(t);
  await fx.press('others');
  await rest();
  const row = () => titled(fx, `${ALL}|spend_ongoing`)[0];
  const enter = async () => {
    const ev = { key: 'Enter', target: row(), preventDefault() {}, stopPropagation() {} };
    row().closest('.tk-tree-host').dispatch('keydown', ev);
    await rest();
  };
  await enter();
  assert.equal(titled(fx, 'water').length, 1);
  await enter();
  assert.equal(titled(fx, 'water').length, 0);
  fx.ws.inner().openNote('water');
  await rest();
  assert.match(fx.words(fx.hostEl), /Monthly.*40\.00/s);
  assert.deepEqual(recordAt(fx.ws.getNodes().find((one) => one.id === 'water')), {
    collection: 'spend_ongoing',
    id: 'water',
  });
  assert.equal(fx.ws.inner().backTo().id, ALL);
});

test('the list of everything has them in each topic, and those of no topic under everything else', async (t) => {
  const fx = await open(t, { all: true });
  assert.match(fx.words(titled(fx, 'garden')[0]), /8 items/);
  for (const id of ['garden', ALL, `${ALL}|risks`]) await fx.click(arrow(fx, id));
  assert.deepEqual([titled(fx, 'frost').length, titled(fx, 'roof').length], [1, 1]);
  assert.match(fx.words(titled(fx, '*no-topic')[0]), /1 item/);
});

test('a record that is in a note is not listed a second time', async (t) => {
  const fx = await open(t);
  fx.repo.createPlacement({ id: 'jobs>roof', parent_id: 'jobs', child_id: 'roof', order_idx: 9 });
  await fx.ws.load();
  assert.match(fx.words(fx.byKey('others')), /2 other records/);
});

test('what is added while the other records are open goes in their topic', async (t) => {
  const fx = await open(t);
  await fx.press('others');
  const { whereToAdd } = await import('../web/stage2-slash-actions.js');
  assert.equal(whereToAdd(fx.ws.inner().local).id, 'garden');
});

test('the list of other records offers nothing that needs a note, and its records still open', async (t) => {
  const fx = await open(t);
  for (const key of ['add', 'new-note', 'layout', 'more-freeze', 'note-link']) assert.ok(fx.byKey(key), key);
  await fx.press('others');
  await rest();
  const gone = ['add', 'p-add', 'new-note', 'layout', 'options', 'present', 'more-freeze', 'note-link', 'note-delete'];
  assert.deepEqual(gone.filter((key) => fx.byKey(key)), []); // prettier-ignore
  assert.ok(fx.byKey('more-undo') && fx.byKey('more-bin'), 'the rest of the menu stays');
  const { runSlash } = await import('../web/stage2-workspace-actions.js');
  const before = fx.ws.getNodes().length;
  await runSlash(fx.ws.inner(), { action: { type: 'create_element', kind: 'note' } });
  await fx.ws.load();
  assert.equal(fx.ws.getNodes().length, before, 'a typed command adds nothing either');
});

test('when the last of the open records goes, the topic opens', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  await fx.press('others');
  await rest();
  fx.ws.inner().openNote(`${ALL}|spend_ongoing`);
  await rest();
  const into = (id) => fx.repo.createPlacement({ id: `jobs>${id}`, parent_id: 'jobs', child_id: id, order_idx: 9 });
  into('water');
  await fx.ws.load();
  assert.equal(local.activeContainerId, ALL, 'there are risks left');
  for (const id of ['frost', 'roof']) into(id);
  await fx.ws.load();
  assert.equal(local.activeContainerId, 'garden');
  assert.ok(fx.byKey('add'));
});

test('a topic that is opened from the list of everything has the button, and no row among its notes', async (t) => {
  const fx = await open(t, { all: true });
  assert.ok(!fx.byKey('others'), 'the list of everything has them in its rows');
  fx.ws.inner().openNote('garden');
  await rest();
  assert.match(fx.words(fx.byKey('others')), /3 other records/);
  assert.equal(titled(fx, ALL).length, 0);
  await fx.press('others');
  await rest();
  assert.equal(titled(fx, `${ALL}|risks`).length, 1);
  assert.ok(fx.byKey('crumb-garden'), 'the path above it goes back to the topic');
});

test('the button counts what the filter leaves, and Undo stays in the list', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  local.focusFilter = { ...local.focusFilter, kind: 'risks' };
  fx.ws.inner().renderStage();
  assert.match(fx.words(fx.byKey('others')), /2 other records/);
  local.focusFilter = { ...local.focusFilter, kind: 'event' };
  fx.ws.inner().renderStage();
  assert.ok(!fx.byKey('others'));
  local.focusFilter = { ...local.focusFilter, kind: null };
  fx.byKey('title').textContent = 'Garden plan';
  fx.byKey('title').onblur();
  await rest();
  await fx.press('others');
  await rest();
  await fx.pressKey('z');
  await rest();
  assert.equal(fx.repo.getNode('garden').title, 'garden');
  assert.equal(local.activeContainerId, ALL);
});

test('the Antigravity app gets the open record with its notes, to find where its fields are kept', async () => {
  const doc = makeFakeDoc();
  const nodes = [{ id: 'water' }];
  let host = null;
  const ws = { getActiveContainerId: () => 'water', getNodes: () => nodes, api: async () => null };
  const made = { createStage2Workspace: (given) => ((host = given.host), ws) };
  const window = { ...PAGE_WORDS, __TK_STAGE2_WORKSPACE__: made };
  const code = fs.readFileSync(new URL('../web/mcp-stage2-host.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, { window, globalThis: { document: doc } });
  const asked = [];
  const app = window.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host({
    ...{ doc, callTool: async () => null, getLens: () => 'dashboard', setStatus() {} },
    menuFor: (...given) => (asked.push(given), [{ label: 'All fields' }]),
    els: { stage2Main: doc.createElement('div') },
  });
  await app.coreApi('/placements', { method: 'POST' });
  assert.equal(host.menu()[0].label, 'All fields');
  assert.deepEqual(asked, [['water', nodes]]);
});

test('a topic with only other records says so, and says when a filter hides them all', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  const properties_json = { _legacy_collection: 'topics', _legacy_id: 'elsewhere' };
  fx.repo.createNode({
    id: 'elsewhere',
    role: 'container',
    kind: 'note',
    title: 'Shed',
    topic: 'elsewhere',
    properties_json,
  });
  Object.assign(local, { rootNodeId: 'elsewhere', activeContainerId: 'elsewhere' });
  await fx.ws.load();
  const none = () => fx.words(fx.all().find((el) => el.classList.contains('tk-note-none')));
  assert.match(none(), /but there are other records/);
  local.focusFilter = { ...local.focusFilter, kind: 'event' };
  fx.ws.inner().renderStage();
  assert.match(none(), /Nothing here matches/);
});

test('a topic where the filter hides only some other records does not say that nothing matches', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  local.focusFilter = { ...local.focusFilter, kind: 'risks' };
  const { shown } = scopeActiveContainer(fx.ws.inner());
  assert.ok(shown.others > 0 && shown.hiddenOthers > 0);
  local.peekingAll = true;
  const all = scopeActiveContainer(fx.ws.inner()).shown;
  assert.deepEqual([all.others, all.hiddenOthers], [shown.others + shown.hiddenOthers, 0]);
});
