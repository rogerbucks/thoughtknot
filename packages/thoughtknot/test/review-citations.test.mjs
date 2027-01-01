// What an assistant cites on a note that the user already accepted, took off or put off waits in Review by itself (#3770).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { withFingerprint } from '../src/core-repo-checks.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
import { citeReference } from '../src/references.mjs';
import { start } from './folder-load-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const LATER = '2999-01-01T00:00:00.000Z';
async function open(t) {
  const app = await start(t);
  const { store } = app.srv;
  const page = { window: { ...PAGE_WORDS } };
  vm.runInNewContext(fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8'), page);
  const needsCheck = () => {
    const [items, relations, sources] = ['items', 'relations', 'sources'].map((one) => store.list('research', one));
    return Array.from(page.window.__TK_REVIEW_INBOX__.computeInboxSummary({ items, relations, sources }).needsCheck);
  };
  const waiting = () =>
    needsCheck()
      .map(({ rec }) => rec.id)
      .sort();
  const titleOf = (id) => needsCheck().find(({ rec }) => rec.id === id).title;
  const save = (collection, id, more = {}, how = {}) => {
    const was = store.get('research', collection, id);
    const record = { ...was, id, topic: 'garden', ...(was?.rev && { rev: was.rev + 1 }), ...more };
    return store.save({ zone: 'research', collection, id, record, ...how });
  };
  const byAi = { source: 'ai' };
  /** An assistant finds a source and cites it on the note. */
  const cite = (name, note = 'note', how = byAi) => {
    save('sources', `${name}-page`, { title: name }, how);
    save('relations', name, { from: `items/${note}`, to: `sources/${name}-page`, kind: 'cites' }, how);
  };
  save('items', 'note', { name: 'Roses' }, byAi);
  cite('first');
  const fold = () => compactRevisions(app.srv.coordinator.researchDb, { olderThanIso: LATER, keepNewest: 0 });
  const tick = async () => {
    const { id, fingerprint } = withFingerprint(app.srv.coordinator.researchRepo.getNode('note'));
    assert.ok((await app.send('/checks', { note_id: id, items: [{ id, fingerprint }] })).status < 300);
  };
  /** The official button in Review, and then Confirm. */
  const confirm = (collection, id) => {
    const asked = save(collection, id, { trust_status: 'official', status: 'official' });
    assert.equal(asked.status, 'confirm_required');
    store.resolveConfirm(asked.confirmId, 'confirm', { expectedDigest: asked.proposedDigest });
  };
  return { app, confirm, titleOf, tick, fold, save, cite, waiting, byAi };
}

const DECISIONS = {
  accepted: { trust_status: 'my link', status: 'my link' },
  dismissed: { properties: { review: { state: 'dismissed' } } },
  'put off until later': { properties: { review: { snoozed_until: LATER, snooze_count: 1 } } },
};
for (const [name, decision] of Object.entries(DECISIONS))
  test(`a source that is added after a note was ${name} is listed, and one from before is not`, async (t) => {
    const { save, cite, waiting, byAi, fold, tick, titleOf } = await open(t);
    assert.deepEqual(waiting(), ['note'], 'while the note waits, what it cites shows with it');
    save('items', 'note', decision);
    assert.deepEqual(waiting(), [], 'the user saw it with the note');
    cite('second');
    assert.deepEqual(waiting(), ['second', 'second-page']);
    assert.equal(titleOf('second'), '"second", cited on "Roses"');
    save('items', 'note', { note: 'More of my own words' });
    assert.deepEqual(waiting(), ['second', 'second-page'], 'to type in the note is no decision');
    fold();
    assert.deepEqual(waiting(), ['second', 'second-page'], 'also when old changes are folded together');
    save('relations', 'first', { quote: 'Other words' }, byAi);
    assert.ok(waiting().includes('first'), 'an assistant changed it since');
    await tick();
    assert.deepEqual(waiting(), [], 'a tick on the note itself is a decision too');
  });

test('what the user cites does not wait, and the source that they cite still does', async (t) => {
  const { save, cite, waiting, byAi } = await open(t);
  save('items', 'note', DECISIONS.accepted);
  save('sources', 'found', { title: 'Found by an assistant' }, byAi);
  save('relations', 'mine', { from: 'items/note', to: 'sources/found', kind: 'cites' });
  save('sources', 'own', { title: 'Saved by the user' });
  save('relations', 'both', { from: 'items/note', to: 'sources/own', kind: 'cites' });
  assert.deepEqual(waiting(), ['found'], 'a source that the user saved and cited is not new to them');
  cite('sly');
  save('relations', 'sly', { seen_by_user: 'decided', properties: { seen_by_user: 'decided' } }, byAi);
  assert.deepEqual(waiting(), ['found', 'sly', 'sly-page'], 'an assistant can not say that the user saw it');
});

test('an assistant can not decide for the user', async (t) => {
  const { save, cite, waiting, byAi } = await open(t);
  save('items', 'note', DECISIONS.accepted);
  cite('second');
  save('items', 'note', DECISIONS.dismissed, byAi);
  assert.ok(waiting().includes('second'));
});

test('what is made official with Confirm is a decision of the user', async (t) => {
  const { save, cite, waiting, confirm } = await open(t);
  confirm('items', 'note');
  assert.deepEqual(waiting(), [], 'the sources were there when the user confirmed the note');
  cite('second');
  assert.deepEqual(waiting(), ['second', 'second-page']);
  // An official note that changes loses its check, so it waits again, with what is cited on it.
  save('items', 'note', { note: 'By a job of the app' }, { source: 'host' });
  assert.deepEqual(waiting(), ['note']);
});

test('a change by a job of the app is no decision, and a citation that was confirmed does not bring its source back', async (t) => {
  const { save, cite, waiting, confirm, byAi } = await open(t);
  save('items', 'note', DECISIONS.accepted);
  cite('second');
  save('items', 'note', DECISIONS.dismissed, { source: 'host' });
  assert.ok(waiting().includes('second'));
  confirm('relations', 'first');
  assert.ok(!waiting().includes('first-page'));
  save('relations', 'first', { quote: 'Other words' }, byAi);
  assert.ok(waiting().includes('first-page'));
});

test('what the user links with Link citation is theirs, in the browser and in the window of the app', async (t) => {
  const { app, save, waiting, byAi } = await open(t);
  save('items', 'note', DECISIONS.accepted);
  const cited = { targetCollection: 'items', targetId: 'note' };
  const post = async (at, body) => {
    const headers = { 'content-type': 'application/json' };
    assert.ok((await app.ask(at, { method: 'POST', headers, body: JSON.stringify(body) })).ok);
  };
  for (const id of ['page', 'book']) save('sources', id, { title: id }, byAi);
  await post('/api/thoughtknot/rpc', {
    name: 'thoughtknot_cite_reference',
    arguments: { ...cited, referenceId: 'page' },
  });
  await post('/api/zones/research/references/cite', { ...cited, referenceId: 'book' });
  assert.deepEqual(waiting(), ['book', 'page'], 'only the sources that an assistant found');
});

test('on the user’s own note a citation waits until they look at it, also when they trust the note', async (t) => {
  const { save, cite, waiting } = await open(t);
  save('items', 'own', { name: 'Mine' });
  cite('third', 'own');
  assert.deepEqual(waiting(), ['note', 'third', 'third-page']);
  save('items', 'own', DECISIONS.accepted);
  assert.deepEqual(waiting(), ['note', 'third', 'third-page']);
});

test('a note that something else trusted, or an older vault, does not fill Review with old citations', async (t) => {
  const { app, save, cite, waiting } = await open(t);
  save('items', 'note', { trust_status: 'working', status: 'working' }, { source: 'watcher_artefact' });
  assert.deepEqual(waiting(), []);
  cite('second');
  assert.deepEqual(waiting(), ['second', 'second-page']);
  app.srv.coordinator.researchDb.db.prepare("DELETE FROM revisions WHERE record_id IN ('first', 'note')").run();
  assert.deepEqual(waiting(), ['second', 'second-page'], 'only what the log says came later');
});

test('an assistant that sends a checked citation back as it was listed changes nothing', async (t) => {
  const { app, save, confirm } = await open(t);
  confirm('relations', 'first');
  save('items', 'note', DECISIONS.accepted);
  const { store } = app.srv;
  const listed = store.list('research', 'relations').find(({ id }) => id === 'first');
  assert.equal(listed.seen_by_user, 'decided');
  const record = { ...listed, rev: listed.rev + 1 };
  store.save({ zone: 'research', collection: 'relations', id: 'first', record, source: 'ai' });
  const after = store.get('research', 'relations', 'first');
  assert.equal(after.trust_status, 'official');
  assert.equal(after.rev, listed.rev, 'it was not saved again');
});

test('the same citation again says nothing new', async (t) => {
  const { app, save, waiting, byAi } = await open(t);
  save('sources', 'page', { title: 'Page' }, byAi);
  const sent = { referenceId: 'page', targetCollection: 'items', targetId: 'note', source: 'watcher_artefact' };
  const { store } = app.srv;
  citeReference(store, { ...sent, quote: 'Prune in June' });
  save('items', 'note', DECISIONS.accepted);
  assert.deepEqual(waiting(), []);
  const again = citeReference(store, { ...sent, quote: 'Prune in June' });
  assert.deepEqual([again.status, again.relation.rev, waiting()], ['cited', 1, []]);
  citeReference(store, { ...sent, quote: 'Prune in July' });
  assert.equal(waiting().length, 2, 'other words are new');
});

test('a source that the user linked to a note before they accepted it was counted there', async (t) => {
  const { save, waiting, byAi } = await open(t);
  save('sources', 'found', { title: 'Found by an assistant' }, byAi);
  save('relations', 'mine', { from: 'items/note', to: 'sources/found', kind: 'cites' });
  assert.deepEqual(waiting(), ['note']);
  save('items', 'note', DECISIONS.accepted);
  assert.deepEqual(waiting(), []);
});

test('a source from the form of the user is theirs, and one that an assistant captured is not', async (t) => {
  const { save, waiting } = await open(t);
  save('items', 'note', DECISIONS.accepted);
  for (const [id, how] of Object.entries({ form: {}, helper: { by: 'ai' } })) {
    save('sources', id, { title: id }, { source: 'mcp_reference_capture', ...how });
    save('relations', `to-${id}`, { from: 'items/note', to: `sources/${id}`, kind: 'cites' });
  }
  assert.deepEqual(waiting(), ['helper']);
});

for (const who of ['an assistant', 'the user'])
  test(`a source that an assistant changes after the user accepted its note is listed, cited by ${who}`, async (t) => {
    const { save, cite, waiting, byAi } = await open(t);
    cite('second', 'note', who === 'the user' ? {} : byAi);
    save('sources', 'second-page', { note: 'First words' }, byAi);
    save('items', 'note', DECISIONS.accepted);
    assert.deepEqual(waiting(), []);
    save('sources', 'second-page', { note: 'Words of the user' });
    assert.deepEqual(waiting(), [], 'what the user changes is not new to them');
    save('sources', 'second-page', { note: 'Other words' }, byAi);
    assert.deepEqual(waiting(), ['second-page'], 'the link itself is not new');
    save('items', 'note', DECISIONS.dismissed);
    assert.deepEqual(waiting(), [], 'the user decided about the note again');
  });

test('on the user’s own note a source of an assistant that they linked keeps waiting', async (t) => {
  const { save, waiting, byAi } = await open(t);
  save('items', 'note', DECISIONS.accepted);
  save('items', 'mine', { name: 'My own' });
  save('sources', 'found', { title: 'Found by an assistant' }, byAi);
  save('relations', 'link', { from: 'items/mine', to: 'sources/found', kind: 'cites' });
  save('items', 'mine', DECISIONS.accepted);
  assert.deepEqual(waiting(), ['found']);
});
