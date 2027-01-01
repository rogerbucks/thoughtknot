// Requirements: storage_contract
// Undo and redo, pressed on the real screen against the real change log (#3359).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createDoors, readUndoKey } from '../web/note-screen-undo.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const HERE = '/api/core/research';
const rename = async (fx, id, title) => {
  fx.repo.updateNode(id, fx.repo.getNode(id).rev, { title }, { actorKind: 'human', actorId: 'human/other-device' });
  await fx.ws.load();
};
/** A change made on this screen, by its own title field. */
const retitle = async (fx, title) => {
  fx.byKey('title').textContent = title;
  fx.byKey('title').onblur();
  await new Promise((resolve) => setTimeout(resolve, 5));
};
/** Drops words on a note and does something else at once. Answers with the log's name for the drop. */
const dropBeside = async (fx, frame, act) => {
  const dataTransfer = { getData: (type) => (type === 'text/plain' ? 'Compost needs turning' : ''), types: [] };
  frame.dispatch('drop', { dataTransfer });
  await act();
  await new Promise((resolve) => setTimeout(resolve, 60));
  const { changes } = await fx.api(`${HERE}/steps/changes?by=${fx.device}`);
  return changes.find((one) => /Compost/.test(one.label));
};
const row = (fx, key) =>
  fx
    .all(fx.byKey(key))
    .map((el) => el._text)
    .join(' ');

test('the menu names what Undo and Redo will do, and the keys do the same', async (t) => {
  const fx = await open(t);
  assert.ok(fx.byKey('more-undo').disabled);
  assert.match(row(fx, 'more-undo'), /nothing yet/);
  await retitle(fx, 'Garden plan');
  assert.match(row(fx, 'more-undo'), /Renamed "garden" to "Garden plan"/);
  await fx.press('more-undo');
  assert.equal(fx.repo.getNode('garden').title, 'garden');
  assert.match(fx.said(), /Undone: Renamed "garden" to "Garden plan"\./);
  assert.match(row(fx, 'more-redo'), /Renamed "garden" to "Garden plan"/);
  assert.equal(await fx.pressKey('y'), true);
  assert.equal(fx.repo.getNode('garden').title, 'Garden plan');
  assert.match(fx.said(), /Done again:/);
  assert.equal(await fx.pressKey('z'), true);
  assert.equal(await fx.pressKey('z', { shiftKey: true }), true);
  assert.equal(fx.repo.getNode('garden').title, 'Garden plan');
});

test('keys pressed quickly step back one change each, in order', async (t) => {
  const fx = await open(t);
  for (const title of ['One', 'Two', 'Three']) await retitle(fx, title);
  await Promise.all([fx.pressKey('z'), fx.pressKey('z')]);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fx.repo.getNode('garden').title, 'One');
});

test('while typing, or behind another window, the keys are left alone', async (t) => {
  const fx = await open(t);
  await retitle(fx, 'Garden plan');
  for (const active of [{ tagName: 'TEXTAREA' }, { tagName: 'INPUT' }, { tagName: 'DIV', isContentEditable: true }]) {
    fx.doc.activeElement = active;
    assert.equal(await fx.pressKey('z'), false);
  }
  fx.doc.activeElement = null;
  fx.doc.querySelectorAll = () => [{ contains: () => false }];
  assert.equal(await fx.pressKey('z'), false);
  assert.equal(fx.repo.getNode('garden').title, 'Garden plan');
  assert.equal(readUndoKey({ key: 'z', metaKey: true, altKey: true }), null);
  assert.equal(readUndoKey({ key: 'y', metaKey: true }), null, 'on a Mac this key opens the browser history');
});

test('right after a tick the keys take it back, because nothing is typed in a box', async (t) => {
  const fx = await open(t);
  await retitle(fx, 'Garden plan');
  fx.doc.activeElement = { tagName: 'INPUT', type: 'text' };
  assert.equal(await fx.pressKey('z'), false);
  fx.doc.activeElement = { tagName: 'INPUT', type: 'checkbox' };
  assert.equal(await fx.pressKey('z'), true);
  assert.notEqual(fx.repo.getNode('garden').title, 'Garden plan');
});

test('Redo in the message does it again, and Undo in a message takes back that change only', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-take-out');
  const undo = fx.toastButton('Undo');
  await retitle(fx, 'Garden plan');
  await fx.click(undo);
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
  assert.equal(fx.repo.getNode('garden').title, 'Garden plan');
  await fx.click(fx.toastButton('Redo'));
  assert.deepEqual(fx.inside('garden'), ['jobs']);
});

test('the history lists changes from anywhere, and any of them can be undone and redone', async (t) => {
  const fx = await open(t);
  await rename(fx, 'jobs', 'Jobs list');
  fx.repo.updateNode('gate', 1, { title: 'Mend the gate' }, { actorKind: 'ai', actorId: 'mcp/window' });
  await fx.press('more-history');
  assert.match(fx.panel('history'), /to "Mend the gate".*An assistant.*to "Jobs list".*You/s);
  const step = fx.db.db
    .prepare("SELECT tx_id FROM revisions WHERE record_id = 'jobs' ORDER BY rev_id DESC")
    .pluck()
    .get();
  await fx.press(`history-${step}`);
  await fx.press('history-back');
  assert.equal(fx.repo.getNode('jobs').title, 'jobs');
  assert.equal(fx.repo.getNode('gate').title, 'Mend the gate');
  assert.match(fx.panel('history'), /Taken back\..*Do it again/s);
  await fx.press('history-back');
  assert.equal(fx.repo.getNode('jobs').title, 'Jobs list');
});

test('what has changed since is shown side by side, and nothing is written until one is chosen', async (t) => {
  for (const [key, title] of [
    ['pick-now', 'Third name'],
    ['pick-earlier', 'garden'],
  ]) {
    const fx = await open(t);
    await retitle(fx, 'Second name');
    await rename(fx, 'garden', 'Third name');
    await fx.press('more-undo');
    assert.ok(fx.isOpen('pick'));
    assert.match(fx.panel('pick'), /changed since.*Earlier.*garden.*Now.*Third name/s);
    assert.equal(fx.repo.getNode('garden').title, 'Third name');
    await fx.press(key);
    assert.equal(fx.repo.getNode('garden').title, title);
    assert.equal(fx.isOpen('pick'), false);
  }
});

test('beside an assistant, Undo is for that window only and the list is not shown', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await rename(fx, 'jobs', 'Jobs list');
  assert.ok(fx.byKey('more-undo').disabled, 'the user’s own change is not offered');
  await retitle(fx, 'Garden plan');
  await fx.press('more-undo');
  assert.equal(fx.repo.getNode('garden').title, 'garden');
  for (const [key, said] of [
    ['history', /Only you can see this/],
    ['review', /Only you can decide this/],
  ]) {
    await fx.press(`more-${key}`);
    assert.match(fx.panel(key), said);
    assert.doesNotMatch(fx.panel(key), /Jobs list/);
  }
});

test('everything one press does shares a mark, and an action pressed meanwhile gets its own', async () => {
  const seen = [];
  const api = async (url) => void (await new Promise((resolve) => setTimeout(resolve, 5)), seen.push(url));
  const doors = createDoors({ api, userApi: () => null });
  const one = doors.asStep(async () => {
    await doors.api(`${HERE}/nodes`, { method: 'POST' });
    await doors.api(`${HERE}/placements`, { method: 'POST' });
    await doors.api(`${HERE}/nodes?limit=5`);
  });
  await Promise.resolve();
  const two = doors.asStep(() => doors.api(`${HERE}/edges`, { method: 'POST' }));
  await Promise.all([one, two]);
  await doors.api(`${HERE}/nodes`, { method: 'POST' });
  const step = (url) => new URL(url, 'http://x').searchParams.get('step');
  assert.ok(step(seen[0]));
  assert.equal(step(seen[0]), step(seen[1]));
  assert.equal(seen[2], `${HERE}/nodes?limit=5`);
  assert.ok(step(seen[3]) && step(seen[3]) !== step(seen[0]));
  assert.equal(step(seen[4]), null);
});

test('a message undoes the change it is about, also when another tab changed something since', async (t) => {
  const fx = await open(t);
  await fx.select('jobs');
  await fx.press('item-open');
  const body = { expected_rev: 1, patch: { title: 'From the other tab' } };
  fx.afterChange = () => fx.api(`${HERE}/nodes/diary?by=${fx.device}`, { method: 'PATCH', body });
  await fx.press('note-archive');
  assert.match(fx.said(), /Archived "jobs"/);
  await fx.click(fx.toastButton('Undo'));
  assert.equal(fx.repo.getNode('jobs').lifecycle_status, 'active');
  assert.equal(fx.repo.getNode('diary').title, 'From the other tab');
});

test('what is dropped on the open note, or on one inside it, is one change with Undo in its message', async (t) => {
  const fx = await open(t);
  const all = () => fx.db.db.prepare('SELECT count(*) AS n FROM nodes WHERE deleted_at IS NULL').get().n;
  const before = all();
  for (const id of ['garden', 'jobs']) {
    const frame = fx.all().find((el) => el.dataset.nodeId === id && el.className.startsWith('tk-container'));
    const dataTransfer = { getData: (type) => (type === 'text/plain' ? 'Compost needs turning' : ''), types: [] };
    frame.dispatch('drop', { dataTransfer });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(all(), before + 1);
    assert.match(fx.said(), /Added "Compost needs turning"/);
    await fx.click(fx.toastButton('Undo'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(all(), before, 'nothing is left behind');
  }
});

test('a drawing on another screen of the Antigravity app goes through the same door as the note screen', async () => {
  const saved = [];
  const overlay = makeFakeDoc().createElement('svg');
  overlay.getBoundingClientRect = () => ({ left: 0, top: 0 });
  const doc = makeFakeDoc();
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  const api = async (url, opts) => void saved.push([url, opts.method]);
  const window = { ...PAGE_WORDS, __TK_STAGE2_WORKSPACE__: { createStage2Workspace: () => ({ api }) } };
  const code = fs.readFileSync(new URL('../web/mcp-stage2-host.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, { window, globalThis: { document: doc } });
  const host = window.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host({
    doc,
    callTool: async () => assert.fail('it was saved as an assistant'),
    getLens: () => 'dashboard',
    setStatus() {},
    els: { globalInkOverlay: overlay, stage2Main: doc.createElement('div') },
  });
  // So does a note written beside the screen, also before the note screen was ever opened.
  await host.coreApi('/placements', { method: 'POST' });
  assert.deepEqual(saved.splice(0), [['/api/core/research/placements', 'POST']]);
  host.toggleGlobalInk(true);
  overlay.dispatch('pointerdown', { clientX: 1, clientY: 1 });
  overlay.dispatch('pointermove', { clientX: 9, clientY: 9 });
  overlay.dispatch('pointerup');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(saved, [['/api/core/research/ink/annotate', 'POST']]);
});

test('beside an assistant, undoing something that was added says where it is, and offers no Redo that would fail', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await fx.press('add');
  await fx.press('add-text');
  await new Promise((resolve) => setTimeout(resolve, 20));
  await fx.click(fx.toastButton('Undo'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(fx.said(), /Undone: .*You can put it back from the Bin\./);
  assert.equal(fx.toastButton('Redo'), undefined);
});

test('a title saved while something dropped is still being saved is a change of its own', async (t) => {
  const fx = await open(t);
  const all = () => fx.db.db.prepare('SELECT count(*) AS n FROM nodes WHERE deleted_at IS NULL').get().n;
  const before = all();
  const frame = fx.all().find((el) => el.dataset.nodeId === 'garden' && el.className.startsWith('tk-container'));
  const { step } = await dropBeside(fx, frame, () => retitle(fx, 'Garden plan'));
  assert.equal(all(), before + 1);
  assert.equal(fx.repo.getNode('garden').title, 'Garden plan');
  await fx.api(`${HERE}/steps/undo?by=${fx.device}`, { method: 'POST', body: { step } });
  assert.equal(all(), before);
  assert.equal(fx.repo.getNode('garden').title, 'Garden plan');
});
