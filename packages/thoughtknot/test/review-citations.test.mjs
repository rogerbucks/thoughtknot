// What an assistant cites on a note that the user already accepted, took off or put off waits in Review by itself (#3770).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { withFingerprint } from '../src/core-repo-checks.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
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
  return { titleOf, tick, fold, save, cite, waiting, byAi };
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
  assert.deepEqual(waiting(), ['found']);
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
