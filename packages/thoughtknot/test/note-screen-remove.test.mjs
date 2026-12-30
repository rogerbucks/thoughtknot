// Requirements: storage_contract
// Take out, Delete, the Bin and Not in any note, pressed on the real screen against the real change log (#3359).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin, listNotInAnyNote } from '../src/core-repo-bin-lists.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { listEdges, listPlacements, softDeletePlacement } from '../src/core-repo-crud.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { describeDeleted, describeEmptied } from '../web/note-screen-bin.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { makeFakeDoc } from './fake-dom.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** garden > (jobs > (gate, seeds), diary); allotment > diary. */
async function open(t, at = 'garden', { assistant = false, bridge = false, area = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-remove-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const repo = new CoreRepository(db);
  for (const id of ['garden', 'allotment', 'jobs']) {
    const props = area && id === 'garden' ? { _legacy_collection: 'topics', _legacy_id: id } : {};
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', properties_json: props });
  }
  for (const id of ['gate', 'seeds', 'diary'])
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
  for (const [i, [parent_id, child_id]] of [
    ['garden', 'jobs'],
    ['garden', 'diary'],
    ['jobs', 'gate'],
    ['jobs', 'seeds'],
    ['allotment', 'diary'],
  ].entries())
    repo.createPlacement({ id: `${parent_id}>${child_id}`, parent_id, child_id, order_idx: i, col_span: 2 });

  const refreshed = [];
  const serve =
    (user) =>
    async (url, opts = {}) => {
      const rest = url.replace('/api/core/research', '').split('?')[0];
      const [, , id] = rest.split('/').map(decodeURIComponent);
      const actorKind = user ? 'human' : 'ai';
      if (rest.startsWith('/bin') && !user) throw new Error('not for an assistant');
      if (rest === '/bin') return { ...listBin(db), backups: ['~/copies'] };
      if (rest === '/bin/empty') return emptyBin(db, { asAt: opts.body.as_at, zoneDir: dir, blobsDir: dir });
      if (rest === '/bin/not-in-any-note') return listNotInAnyNote(db);
      if (rest === '/bin/put-back') return putBackNode(db, opts.body.id);
      if (rest === '/nodes') return { nodes: repo.queryNodes({ limit: 1000 }, 'guard_v1', { maxLimit: 1000 }) };
      if (opts.method === 'DELETE' && rest.startsWith('/nodes/')) return repo.softDeleteNode(id, { actorKind });
      if (opts.method === 'DELETE' && rest.startsWith('/placements/'))
        return softDeletePlacement(db, id, repo._ctx({ actorKind }));
      if (opts.method === 'POST' && rest === '/placements')
        return { placement: repo.createPlacement(opts.body, { actorKind }) };
      if (rest === '/placements') return { placements: listPlacements(db) };
      if (rest === '/edges') return { edges: listEdges(db) };
      return {};
    };
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const ws = createStage2Workspace({
    doc,
    hostEl,
    inspectorEl: doc.createElement('div'),
    getZone: () => 'research',
    // On the Antigravity app's own local page the ordinary door is the assistant's, and the user has one beside it.
    api: serve(!assistant && !bridge),
    host: {
      userApi: () => (assistant ? null : serve(true)),
      checkUrl: (id) => `http://127.0.0.1:1/app?note=${id}`,
      onChecked: async () => refreshed.push(1),
    },
  });
  await ws.load();
  await ws.focusContainer(at);
  const all = (el = hostEl) => el.children.flatMap((c) => [c, ...all(c)]);
  const words = (el) => [el, ...all(el)].map((x) => x._text).join(' ');
  const byKey = (key) => all().find((el) => el.dataset.k === key);
  const toast = () => all().findLast((el) => el.classList.contains('tk-undo-toast'));
  const click = async (el) => {
    await el.onclick({ stopPropagation() {}, target: el });
    await settle();
  };
  return {
    db,
    ws,
    byKey,
    refreshed,
    click,
    press: (key) => click(byKey(key)),
    select: (id) => click(all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'))),
    said: () => words(toast()),
    toastButton: (label) => all(toast()).find((el) => el._text === label),
    panel: (key) => words(all().find((el) => el.classList.contains(`tk-nm-${key}`))),
    isOpen: (key) => !all().find((el) => el.classList.contains(`tk-nm-${key}`)).hidden,
    inside: (id) => listPlacements(db, { parentId: id }).map((p) => p.child_id),
  };
}

test('Take out leaves an item in its other notes, and Undo puts it back as it was', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-take-out');
  assert.deepEqual([fx.inside('garden'), fx.inside('allotment')], [['jobs'], ['diary']]);
  assert.match(fx.said(), /Took "diary" out of "garden"\. It is still in 1 other note\./);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
  assert.equal(listPlacements(fx.db, { parentId: 'garden' })[1].col_span, 2);
});

test('taking an item out of its only note lists it under Not in any note, and it can go back in from there', async (t) => {
  const fx = await open(t, 'jobs');
  await fx.select('gate');
  await fx.press('item-take-out');
  assert.match(fx.said(), /now under "Not in any note"/);
  await fx.click(fx.toastButton('Show'));
  assert.ok(fx.isOpen('loose'));
  assert.match(fx.panel('loose'), /gate/);
  await fx.press('loose-add-gate');
  assert.deepEqual(fx.inside('jobs'), ['seeds', 'gate']);
});

test('Put here is the user’s own move, also on a page where the ordinary door is an assistant’s', async (t) => {
  const fx = await open(t, 'jobs', { bridge: true });
  await fx.select('gate');
  await fx.press('item-take-out');
  await fx.click(fx.toastButton('Show'));
  await fx.press('loose-add-gate');
  assert.equal(listPlacements(fx.db, { childId: 'gate' })[0].created_by_kind, 'human');
});

test('Delete moves the contents up, names the note they went to, and Undo returns all of it', async (t) => {
  const fx = await open(t);
  await fx.select('jobs');
  await fx.press('note-delete');
  assert.deepEqual(fx.inside('garden'), ['gate', 'seeds', 'diary']);
  assert.match(fx.said(), /Deleted "jobs"\. What was in it is now in "garden"\./);
  assert.ok(fx.toastButton('Show'));
  assert.ok(fx.refreshed.length > 0, 'the rest of the app lets go of its old copy');
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(
    [fx.inside('garden'), fx.inside('jobs')],
    [
      ['jobs', 'diary'],
      ['gate', 'seeds'],
    ],
  );
});

test('an item in several notes asks first, with Take out before Delete everywhere', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-bar-delete');
  assert.equal(listBin(fx.db).count, 0);
  assert.ok(fx.isOpen('remove'));
  assert.match(fx.panel('remove'), /Take out of this note.*Delete everywhere.*it is in 2 notes/s);
  await fx.press('ask-delete');
  assert.deepEqual([fx.inside('garden'), fx.inside('allotment'), listBin(fx.db).count], [['jobs'], [], 1]);
});

test('deleting the open note goes back to where it was opened from, and Undo opens it again', async (t) => {
  const fx = await open(t);
  await fx.select('jobs');
  await fx.press('note-delete');
  assert.equal(fx.ws.getActiveContainerId(), 'garden');
  await fx.click(fx.toastButton('Undo'));
  assert.equal(fx.ws.getActiveContainerId(), 'jobs');
  assert.match(fx.said(), /Put "jobs" back\./);
});

test('the Bin says where each item was and puts it back', async (t) => {
  const fx = await open(t);
  await fx.press('more-bin');
  assert.match(fx.panel('bin'), /The Bin is empty\./);
  await fx.select('jobs');
  await fx.press('note-delete');
  await fx.press('more-bin');
  assert.match(fx.panel('bin'), /jobs.*From garden\. Deleted .*Held 2 items\./s);
  await fx.press('back-jobs');
  assert.match(fx.panel('bin'), /The Bin is empty\./);
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
  const old = { title: 'x', deleted_at: '2026-12-01T00:00:00.000Z', complete: false, was_in: [], held: 0 };
  assert.match(describeDeleted(old), /Only the item itself can come back/);
});

test('emptying the Bin needs a second press on another button, and says what still holds the items', async (t) => {
  const fx = await open(t);
  await fx.press('more-bin');
  assert.equal(fx.byKey('bin-empty'), undefined, 'nothing to empty');
  await fx.select('jobs');
  await fx.press('note-delete');
  await fx.press('more-bin');
  await fx.press('bin-empty');
  assert.match(fx.panel('bin'), /Remove 1 item for good\? This can’t be undone\..*Backups.*Look in ~\/copies\./s);
  assert.equal(listBin(fx.db).count, 1);
  await fx.press('bin-empty-keep');
  assert.equal(fx.byKey('bin-empty-yes'), undefined);
  await fx.press('bin-empty');
  await fx.press('bin-empty-yes');
  assert.match(fx.panel('bin'), /The Bin is empty\./);
  assert.match(fx.said(), /1 item removed for good\./);
  assert.equal(fx.toastButton('Undo'), undefined);
  assert.equal(fx.db.db.prepare("SELECT count(*) AS n FROM nodes WHERE id = 'jobs'").get().n, 0);
  const words = describeEmptied({ removed: 3, kept: 1, files_left: 2 });
  assert.match(words, /3 items removed.*1 item stayed.*2 files could not/);
});

test('beside an assistant, items can go but the Bin and Undo of a delete are only in ThoughtKnot', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await fx.select('jobs');
  await fx.press('note-delete');
  assert.equal(listBin(fx.db).items[0].deleted_by, 'ai');
  assert.equal(fx.toastButton('Undo'), undefined);
  assert.equal(fx.toastButton('Open ThoughtKnot').href, 'http://127.0.0.1:1/app?note=garden');
  for (const key of ['bin', 'loose']) {
    await fx.press(`more-${key}`);
    assert.match(fx.panel(key), /Only you can see this/);
    assert.doesNotMatch(fx.panel(key), /jobs/);
  }
});

test('the open note can be taken out of the note it was reached through', async (t) => {
  const fx = await open(t);
  await fx.select('jobs');
  await fx.press('note-take-out');
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['diary'], ['gate', 'seeds']]);
  assert.equal(fx.ws.getActiveContainerId(), 'garden');
  assert.match(fx.said(), /Took "jobs" out of "garden"\. It is now under "Not in any note"\./);
});

test('a note that is in two notes is taken out of the one it was opened from', async (t) => {
  const fx = await open(t, 'allotment');
  await fx.select('diary');
  await fx.press('item-open');
  await fx.press('note-take-out');
  assert.deepEqual([fx.inside('garden'), fx.inside('allotment')], [['jobs', 'diary'], []]);
  assert.equal(fx.ws.getActiveContainerId(), 'allotment');
});

test('an area offers no Delete of itself, and says why an item of its own can not be taken out', async (t) => {
  const fx = await open(t, 'garden', { area: true });
  assert.equal(fx.byKey('note-delete'), undefined);
  await fx.select('jobs');
  assert.ok(fx.byKey('note-take-out').disabled);
  assert.ok(fx.byKey('note-delete'));
});
