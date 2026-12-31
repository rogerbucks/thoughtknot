// Requirements: container_layouts, storage_contract
// A place in the words of a note that follows what the user stands behind, or is frozen, on the real screen (#3459).
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { hideEmbeds } from '../src/embed-privacy.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { embedIdsIn, readEmbed, writeEmbed } from '../web/note-embed-line.js';
import { addEmbed } from '../web/note-embed-put.js';
import { whatIsAt } from '../web/note-screen-drag.js';
import { noteAsMarkdown, wholeAsMarkdown } from '../web/note-markdown.js';
import { openTable } from './note-table-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const line = (id, as = 'card') => writeEmbed({ id, as });
const NODES = '/api/core/research/nodes';

async function open(t, note, { before = null, ...options } = {}) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = { ...PAGE_WORDS };
  await import(`../web/mm-markdown.js?places=${Math.random()}`);
  const fx = await openTable(t, options);
  fx.doc.createTextNode = (words) => Object.assign(fx.doc.createElement('#text'), { textContent: words });
  const { repo } = fx;
  repo.updateNode('diary', repo.getNode('diary').rev, { content_json: { note } });
  /** A change by the user, or by an assistant. */
  fx.change = (id, patch, by = fx.api) =>
    by(`${NODES}/${id}`, { method: 'PATCH', body: { expected_rev: repo.getNode(id).rev, patch } });
  await before?.(fx);
  fx.reload = async () => (await fx.ws.load(), await wait());
  await fx.ws.load();
  await fx.ws.focusContainer('diary');
  await wait();
  fx.stored = () => JSON.parse(repo.getNode('diary').content_json).note;
  fx.box = () => fx.all().find((el) => el.classList.contains('tk-embed-box'));
  fx.press = async (key) => (await fx.click(fx.byKey(key)), wait());
  fx.menu = async () => {
    fx.pressOn(fx.box());
    await wait();
    await fx.press('item-more');
  };
  return fx;
}

/** The app knows who writes from the door that a change comes in by. */
const asUser = (fn) => writingAs({ kind: 'owner' }, fn);

const tick = ({ db, repo }, ...ids) => {
  const items = ids.map((id) => withFingerprint(repo.getNode(id))).map(({ id, fingerprint }) => ({ id, fingerprint }));
  assert.deepEqual(asUser(() => checkItems(db, { noteId: ids[0], items })).changed, []);
};

test('an empty item shown in the words has a place for its first words, but not in an older version (#3698)', async (t) => {
  const asList = (fx) => fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'list' });
  const places = (fx) =>
    fx
      .box()
      .querySelectorAll('.tk-write-here')
      .map((el) => el.dataset.hint);
  const fx = await open(t, line('jobs'), { before: asList });
  assert.deepEqual(places(fx), ['Add words…'], 'also when it came after the rest of the screen');
  tick(fx, 'jobs', 'gate', 'seeds');
  await fx.change('gate', { title: 'Its gate' }, fx.assistant);
  await fx.reload();
  assert.ok(fx.box().classList.contains('is-fixed'));
  assert.deepEqual(places(fx), []);
});

test("an assistant's change to what the user checked waits, and nothing can be changed in the older version", async (t) => {
  const fx = await open(t, line('jobs', 'table'), { before: (fx) => tick(fx, 'jobs', 'gate', 'seeds') });
  assert.equal(fx.box().classList.contains('is-fixed'), false, 'what is the same as the note is changed right here');
  await fx.change('gate', { title: 'Its gate' }, fx.assistant);
  await fx.reload();
  assert.match(fx.words(fx.box()), /gate.*\$420\.50.*This is the version you checked on/);
  assert.doesNotMatch(fx.words(fx.box()), /Its gate/);
  assert.equal(fx.box().querySelectorAll('.tk-t-new-row').length, 0);
  const rows = fx.box().querySelectorAll('tr');
  assert.ok(rows.length > 2 && rows.every((el) => el.dataset.nodeId === undefined), 'no item of it can be chosen');
  assert.equal(whatIsAt(fx.ws.inner(), fx.box()), null);
  const { text } = noteAsMarkdown(fx.ws.inner(), fx.repo.getNode('diary'), 'flow');
  assert.match(text, /\| gate \|/, 'a copy of the note says what the page says');
  assert.doesNotMatch(text, /Its gate/);
  tick(fx, 'gate');
  tick(fx, 'jobs');
  await fx.reload();
  assert.match(fx.words(fx.box()), /Its gate/);
  assert.equal(fx.box().classList.contains('is-fixed'), false);
});

test('Freeze keeps a place as it is, Update brings it up to date, and Follow lets it change again', async (t) => {
  const fx = await open(t, `Before.\n\n${line('gate')}\n\nAfter.`);
  await fx.menu();
  await fx.press('embed-freeze');
  const first = readEmbed(fx.stored().split('\n\n')[1]);
  assert.ok(first.kept);
  assert.equal(fx.stored().split('\n\n').length, 3);
  assert.match(fx.words(fx.box()), /Frozen, \d/);
  assert.equal(fx.byKey('embed-since-gate'), undefined, 'there is nothing newer');
  await fx.change('gate', { title: 'New gate' });
  await fx.reload();
  assert.doesNotMatch(fx.words(fx.box()), /New gate/);
  await fx.press('embed-since-gate');
  assert.match(
    fx.panel('since'),
    /1 change since \d.*New gate.*Update to the newest.*Stay on/s,
    'what changed shows first',
  );
  await fx.press('since-stay');
  assert.equal(fx.byKey('embed-since-gate'), undefined, 'to stay is remembered');
  assert.equal(readEmbed(fx.stored().split('\n\n')[1]).kept, first.kept);
  await fx.menu();
  await fx.press('embed-since');
  await fx.press('since-update');
  const second = readEmbed(fx.stored().split('\n\n')[1]);
  assert.ok(second.kept !== first.kept);
  assert.match(fx.words(fx.box()), /New gate/);
  await fx.pressKey('z');
  await wait();
  assert.equal(readEmbed(fx.stored().split('\n\n')[1]).kept, first.kept, 'one Undo goes back to the first copy');
  assert.doesNotMatch(fx.words(fx.box()), /New gate/);
  await fx.menu();
  await fx.press('embed-follow');
  assert.equal(fx.stored(), `Before.\n\n${line('gate')}\n\nAfter.`);
  assert.match(fx.words(fx.box()), /New gate/);
});

test('what is added to a decision starts frozen, and a frozen place that lost its copy can still follow', async (t) => {
  const fx = await open(t, 'Words.', {
    before: ({ db }) => db.db.prepare("UPDATE nodes SET kind = 'decision' WHERE id = 'diary'").run(),
  });
  await addEmbed(fx.ws.inner(), 'diary', { id: 'gate', as: 'card' });
  await wait();
  const { kept } = readEmbed(fx.stored().split('\n\n')[1]);
  assert.ok(kept);
  fx.db.db.prepare('DELETE FROM snapshots WHERE id = ?').run(kept);
  await fx.reload();
  const gone = fx.all().find((el) => el.classList.contains('tk-embed-gone'));
  assert.match(fx.words(gone), /The dated copy that was shown here is gone/);
  fx.pressOn(gone);
  await wait();
  await fx.press('item-more');
  await fx.press('embed-follow');
  assert.equal(fx.stored(), `Words.\n\n${line('gate')}`);
});

test('a list of changes is short at first, says why, and leaves out what is not reviewed', async (t) => {
  const fx = await open(t, 'Words.', {
    before: async (fx) => {
      tick(fx, 'jobs', 'gate', 'seeds');
      const { kept } = await fx.api('/api/core/research/places/freeze', { method: 'POST', body: { note: 'jobs' } });
      await fx.change('diary', { content_json: { note: writeEmbed({ id: 'jobs', as: 'table', kept }) } });
      const reasons = { a: { words: 'Blue seeds', why: 'The shop has no others' } };
      await fx.change('seeds', { title: 'Blue seeds', content_json: { note: 'Blue seeds', reasons } });
      await fx.change('jobs', { title: 'All jobs' });
      tick(fx, 'jobs', 'gate', 'seeds');
      await fx.change('gate', { title: 'A gate by Sara' }, fx.assistant);
    },
  });
  await fx.press('embed-since-jobs');
  const said = fx.panel('since');
  assert.match(said, /2 changes since/);
  assert.match(said, /Blue seeds.*The shop has no others/s);
  assert.match(said, /Not reviewed yet.*A gate by Sara.*Update to the newest/s);
  await fx.press('since-update');
  assert.match(fx.words(fx.box()), /All jobs.*Blue seeds/s);
  assert.doesNotMatch(fx.words(fx.box()), /A gate by Sara/);
});

test("an assistant's window has no dated copies, and an assistant is told only that something is hidden", async (t) => {
  const kept = writeEmbed({ id: 'gate', as: 'card', kept: 'copy-1' });
  const fx = await open(t, `${kept}\n\n${line('gate')}`, { assistant: true });
  const places = fx.all().filter((el) => el.classList.contains('tk-embed'));
  assert.match(fx.words(places[0]), /can't be shown here/);
  assert.match(fx.words(places[1]), /gate/);
  const store = { get: () => ({ id: 'gate' }), list: () => [] };
  const { text } = hideEmbeds({ text: `A ${kept} B` }, { scope: null, store });
  assert.equal(text, 'A [Something is hidden here](tk:hidden) B');
  assert.deepEqual(embedIdsIn({ note: kept }), ['gate'], 'the note still counts as used here');
});

test('a to-do, a highlight and a place inside an older version are not those of the note now', async (t) => {
  const words = (inner) => `- [ ] Paint\n\nDry for a day.\n\n${line('seeds')}${inner}`;
  const fx = await open(t, 'Words.', {
    before: async (fx) => {
      await fx.change('gate', { content_json: { note: words('') } });
      const { kept } = await fx.api('/api/core/research/places/freeze', { method: 'POST', body: { note: 'gate' } });
      await fx.change('diary', { content_json: { note: writeEmbed({ id: 'gate', as: 'card', kept }) } });
      await fx.change('gate', { content_json: { note: `- [ ] Sand\n${words('\n\nMore.')}` } });
      await fx.change('seeds', { title: 'New seeds', content_json: { note: 'Sown later.' } });
    },
  });
  const box = fx.box();
  assert.ok(box.classList.contains('is-fixed'));
  const [tick] = box.querySelectorAll('.tk-md-check');
  assert.equal(tick.disabled, true, 'a tick here would be one in other words');
  assert.equal(box.querySelectorAll('[data-words]').length, 0, 'so no highlight or comment is put on them either');
  assert.equal(box.querySelectorAll('.tk-embed-box').length, 0);
  assert.ok(fx.byKey('embed-link-seeds'), 'what is shown inside it is a line that opens it');
  assert.doesNotMatch(fx.words(box), /Sown later/);
  const { text } = noteAsMarkdown(fx.ws.inner(), fx.repo.getNode('diary'), 'flow');
  assert.match(text, /Paint/);
  assert.doesNotMatch(text, /Sand|Sown later/, 'a copy says the same');
});

test('a copy of the note asks for places that are not on the screen', async (t) => {
  const fx = await open(t, 'Words.', {
    before: async (fx) => {
      const { kept } = await fx.api('/api/core/research/places/freeze', { method: 'POST', body: { note: 'gate' } });
      await fx.change('seeds', { content_json: { note: writeEmbed({ id: 'gate', as: 'card', kept }) } });
      await fx.change('gate', { title: 'New gate' });
    },
  });
  const ctx = fx.ws.inner();
  const { text, left } = await wholeAsMarkdown(ctx, fx.repo.getNode('seeds'), 'flow');
  assert.match(text, /> \*\*gate\*\*/);
  assert.equal(left.gone, 0);
});
