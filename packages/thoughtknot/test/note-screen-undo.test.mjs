// Requirements: storage_contract
// Undo and redo, pressed on the real screen against the real change log (#3359).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createDoors, readUndoKey } from '../web/note-screen-undo.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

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

test('Recent changes lists changes from anywhere, and any of them can be undone and redone', async (t) => {
  const fx = await open(t);
  await rename(fx, 'jobs', 'Jobs list');
  fx.repo.updateNode('gate', 1, { title: 'Mend the gate' }, { actorKind: 'ai', actorId: 'mcp/window' });
  await fx.press('more-changes');
  assert.match(fx.panel('changes'), /to "Mend the gate".*An AI tool.*to "Jobs list".*on another device/s);
  await fx.press('change-1');
  assert.equal(fx.repo.getNode('jobs').title, 'jobs');
  assert.equal(fx.repo.getNode('gate').title, 'Mend the gate');
  assert.match(fx.panel('changes'), /Undone\..*Redo this/s);
  await fx.press('change-1');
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
  await fx.press('more-changes');
  assert.match(fx.panel('changes'), /Only you can see this/);
  assert.doesNotMatch(fx.panel('changes'), /Jobs list/);
});

test('everything one press does shares a mark, and an action that changed nothing offers no Undo', async () => {
  const seen = [];
  const doors = createDoors({ api: async (url) => void seen.push(url), userApi: () => null });
  await doors.asStep(async () => {
    await doors.api(`${HERE}/nodes`, { method: 'POST' });
    await doors.asStep(() => doors.api(`${HERE}/placements`, { method: 'POST' }));
    await doors.api(`${HERE}/nodes?limit=5`);
  });
  await doors.api(`${HERE}/nodes`, { method: 'POST' });
  const step = (url) => new URL(url, 'http://x').searchParams.get('step');
  assert.ok(step(seen[0]));
  assert.equal(step(seen[0]), step(seen[1]));
  assert.deepEqual([seen[2], step(seen[3])], [`${HERE}/nodes?limit=5`, null]);

  const last = { undo: { step: 'older', label: 'x' } };
  const quiet = createDoors({ api: async () => last, userApi: () => null });
  const ctx = { coreBase: () => HERE };
  await quiet.readSteps(ctx);
  await quiet.asStep(() => quiet.readSteps(ctx));
  assert.equal(ctx.steps.justMade, null);
});
