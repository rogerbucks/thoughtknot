// Requirements: #3753
// A note that the user writes in Ideate is theirs, so it does not wait in Review. One that anything else wrote does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { promoteNodeToContainer } from '../src/core-constraints.mjs';
import { listPlacements, softDeletePlacement } from '../src/core-repo-crud.mjs';
import { listFields } from '../src/core-repo-fields.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { start } from './folder-load-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

test('your own note does not wait in Review, and one that anything else wrote or changed does', async (t) => {
  const app = await start(t);
  const { store } = app.srv;
  const page = { window: { ...PAGE_WORDS } };
  vm.runInNewContext(fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8'), page);
  const listed = () => store.list('research', 'items');
  const waiting = () =>
    Array.from(
      page.window.__TK_REVIEW_INBOX__.computeInboxSummary({ items: listed() }).needsCheck,
      ({ rec }) => rec.id,
    );
  const save = (id, more = {}, how = {}) =>
    store.save({
      zone: 'research',
      collection: 'items',
      id,
      record: { id, topic: 'garden', name: id, ...more },
      ...how,
    });

  save('own');
  save('own', { note: 'More words' });
  assert.deepEqual(waiting(), []);
  // What an assistant cites on it is shown by itself, because the note is not there to show it with.
  const cites = { id: 'c', from: 'items/own', to: 'sources/s', kind: 'cites', trust_status: 'not checked' };
  const source = { id: 's', title: 'A page', trust_status: 'not checked' };
  const inbox = page.window.__TK_REVIEW_INBOX__;
  const cited = inbox.computeInboxSummary({ items: listed(), relations: [cites], sources: [source] });
  assert.deepEqual(Array.from(cited.needsCheck, ({ rec }) => rec.id).sort(), ['c', 's']);
  // What the page read comes back to be saved. The sign is not kept with it.
  save(
    'own',
    listed().find((one) => one.id === 'own'),
  );
  assert.equal('is_own_note' in store.get('research', 'items', 'own'), false);
  assert.deepEqual(waiting(), []);

  save('theirs', { is_own_note: true }, { source: 'ai' });
  save('job', { is_own_note: true }, { source: 'fastmail_intake' });
  save('by-ai', {}, { by: 'ai' });
  assert.deepEqual(waiting().sort(), ['by-ai', 'job', 'theirs'], 'saying that it is the user’s does not help');

  // An assistant can write what a note keeps beside its words, and that is not believed either.
  const hidden = { _legacy_collection: 'items', _lens_meta: { is_own_note: true } };
  const more = { content_json: { is_own_note: true }, properties_json: hidden };
  const ai = { actorKind: 'ai', actorId: 'mcp', source: 'mcp_core' };
  app.srv.coordinator.researchRepo.createNode(
    { id: 'sly', role: 'element', kind: 'items', title: 'Sly', topic: 'garden', ...more },
    ai,
  );
  assert.ok(waiting().includes('sly'));
  assert.equal('is_own_note' in store.get('research', 'items', 'sly'), false);

  // The user's window beside an assistant saves with the assistant's rights, under its own name.
  writingAs({ kind: 'window' }, () => save('window', {}, { source: 'mcp_app' }));
  assert.ok(!waiting().includes('window'));
  // And in their own browser, where they signed in, as themselves.
  writingAs({ kind: 'window', isSignedIn: true }, () => save('signed-in', {}, { source: 'mcp_app' }));
  assert.ok(!waiting().includes('signed-in'));

  save('own', { note: 'Other words', is_own_note: true }, { source: 'ai' });
  assert.ok(waiting().includes('own'), 'an assistant changed it');
  save('own', { note: 'My words again' });
  assert.ok(waiting().includes('own'), 'and part of it can still be the assistant’s');

  for (const key of ['ocr_model', 'copied_from', 'promoted_from_relation']) {
    save(key, { properties: { [key]: 'made-up' } });
    assert.ok(waiting().includes(key), `${key}: words that the user took over`);
  }

  // Both apps say which signal the words came from, and that is no field of the user's.
  for (const file of ['app.js', 'mcp-app.js'])
    assert.match(
      fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8'),
      /copied_from: `feeds\/\$\{sig\.id\}`/,
    );
  assert.ok(!listFields(app.srv.coordinator.researchDb.db).some(({ name }) => /copied/.test(name)));

  save('back');
  store.delete('research', 'items', 'back');
  save('back');
  assert.ok(!waiting().includes('back'), 'the user took it away and put it back');

  // A vault that was moved from an older form has notes without a log. Who wrote them is not known.
  save('older', {}, { source: 'ai' });
  app.srv.coordinator.researchDb.db.prepare("DELETE FROM revisions WHERE record_id = 'older'").run();
  save('older', { note: 'Moved on the board' });
  assert.ok(waiting().includes('older'));

  // A job's change stays in the log when old changes are folded together.
  save('mixed', { note: 'one' });
  save('mixed', { note: 'two' }, { source: 'fastmail_intake' });
  save('mixed', { note: 'three' });
  compactRevisions(app.srv.coordinator.researchDb, { olderThanIso: '2999-01-01T00:00:00.000Z', keepNewest: 0 });
  assert.ok(waiting().includes('mixed'));
});

test('a note waits in Review when an assistant wrote, moved or removed a line in it, at any depth', async (t) => {
  const app = await start(t);
  const { store } = app.srv;
  const repo = app.srv.coordinator.researchRepo;
  const user = { actorKind: 'human', actorId: 'user', source: 'http_core' };
  const ai = { actorKind: 'ai', actorId: 'mcp', source: 'mcp_core' };
  const isOwn = (id) => store.list('research', 'items').find((one) => one.id === id).is_own_note === true;
  const line = (id, by) => repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' }, by);
  const put = (child_id, parent_id, by) => repo.createPlacement({ parent_id, child_id, order_idx: 0 }, by);
  const make = (id) => {
    const record = { id, topic: 'garden', name: id };
    store.save({ zone: 'research', collection: 'items', id, record });
    for (const one of ['line', 'deep', 'last']) line(`${id}-${one}`, user);
    promoteNodeToContainer(repo.studioDb, repo, id, {}, user);
    put(`${id}-line`, id, user);
    put(`${id}-deep`, `${id}-line`, user);
    return put(`${id}-last`, id, user);
  };
  const change = (id, by) => repo.updateNode(id, repo.getNode(id).rev, { title: 'Changed' }, by);

  for (const id of ['mine', 'edited', 'added', 'placed', 'moved', 'removed', 'taken']) make(id);
  change('mine-deep', user);
  assert.ok(isOwn('mine'));
  change('edited-deep', ai);
  line('extra', ai);
  put('extra', 'added', user);
  line('loose', user);
  put('loose', 'placed', ai);
  const place = (id) => listPlacements(repo.studioDb, { parentId: id }).find((p) => p.child_id === `${id}-last`);
  const moving = { ...store.get('research', 'placements', place('moved').id), parent_id: 'mine-line', topic: 'garden' };
  store.save({ zone: 'research', collection: 'placements', id: moving.id, record: moving, source: 'ai' });
  softDeletePlacement(repo.studioDb, place('removed').id, ai);
  for (const id of ['edited', 'added', 'placed', 'moved', 'removed']) assert.equal(isOwn(id), false, id);
  assert.equal(isOwn('mine'), false, 'the assistant moved a line into it');

  // What the user takes away, puts back and moves is still theirs.
  const url = '/api/core/research';
  const headers = { 'content-type': 'application/json' };
  assert.ok((await app.ask(`${url}/nodes/taken-line`, { method: 'DELETE', headers })).ok);
  assert.ok(isOwn('taken'));
  assert.ok((await app.send('/bin/put-back', { id: 'taken-line' })).status < 300);
  assert.ok(isOwn('taken'));
});
