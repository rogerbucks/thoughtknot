// Requirements: container_layouts, storage_contract
// Adding photos, sounds and other files to a note, and showing them (#3345).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { openHistory } from '../web/note-history.js';
import { addToNote, capture, fileUrl, replaceFile, replaceRow, whyNot } from '../web/note-files.js';
import { renderUnifiedMultimediaBody } from '../web/multimedia-block-view.js';
import { buildCapturePlan, extractCaptureItems } from '../web/uxin-capture-and-tabs.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

async function until(isTrue) {
  for (let i = 0; i < 200 && !isTrue(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(isTrue(), String(isTrue));
}

const HERE = '/api/core/research';
const MB = 1024 * 1024;
const file = (name, type, text) => {
  const bytes = Buffer.from(text, 'latin1');
  return { name, type, size: bytes.length, bytes };
};
const photo = () => file('Raised beds.png', 'image/png', '\x89PNG\r\n\x1a\nbeds');
const planFor = (files) =>
  buildCapturePlan({ containerId: 'garden', defaultTopic: 'garden', items: extractCaptureItems({ files }) });
const inGarden = (fx) => {
  const ids = fx.repo.studioDb.db
    .prepare("SELECT child_id FROM placements WHERE parent_id = 'garden' AND deleted_at IS NULL")
    .pluck()
    .all();
  return ids.map((id) => fx.repo.getNode(id)).filter((node) => node?.kind === 'media');
};

test('files that are dropped are kept with their items in one step of Undo, and one that is too big loses no other', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  const huge = { name: 'Walk.mov', type: 'video/quicktime', size: 240 * MB };
  await capture(ctx, planFor([photo(), huge, file('Quote.pdf', 'application/pdf', '%PDF-1.7')]));
  const [first, second] = inGarden(fx);
  assert.deepEqual([first.title, second.title], ['Raised beds', 'Quote']);
  assert.match(JSON.parse(first.representations).original, /^media\//);
  assert.match(fx.said(), /Added 2 items\. "Walk\.mov" is 240 MB\. A video can be up to 100 MB\./);
  assert.equal(
    fileUrl(
      ctx,
      ctx.local.nodes.find((n) => n.id === first.id),
    ),
    `${HERE}/files/${first.id}?v=${JSON.parse(first.representations).original.slice(6, 22)}`,
  );
  await fx.click(fx.toastButton('Undo'));
  assert.equal(inGarden(fx).length, 0);
});

test('an assistant window adds no file, and says where it can be done', async (t) => {
  const fx = await openRealScreen(t, 'garden', { assistant: true });
  const ctx = fx.ws.inner();
  const said = [];
  await capture({ ...ctx, setStatus: (words) => said.push(words) }, planFor([photo()]));
  assert.equal(inGarden(fx).length, 0);
  assert.deepEqual(said, ['Photos, sounds and other files can only be added in ThoughtKnot itself.']);
  assert.equal(fileUrl(ctx, { id: 'a', representations: '{"original":"media/x"}' }), null);
});

test('the address of a file names the workspace of the page', (t) => {
  globalThis.__TK_SPACE__ = { at: (url) => `/s/abcdefghijkl${url}` };
  t.after(() => delete globalThis.__TK_SPACE__);
  const ctx = { coreBase: () => '/api/core/research', userApi: () => () => {} };
  const node = { id: 'a', representations: '{"original":"media/x"}' };
  assert.equal(fileUrl(ctx, node), '/s/abcdefghijkl/api/core/research/files/a?v=x');
});

test('a file is shown as what it is, and one that can carry a script is only saved', () => {
  const doc = makeFakeDoc();
  const draw = (mime, more = {}) => {
    const node = { id: 'a', kind: 'media', title: 'a', content_json: { filename: 'a.x', mime, size: 2048 } };
    const body = renderUnifiedMultimediaBody({ doc, node, callbacks: { fileUrl: () => '/api/files/a' }, ...more });
    const all = (el) => [el, ...el.children.flatMap(all)];
    return all(body);
  };
  const find = (els, tag) => els.find((el) => el.tagName?.toLowerCase() === tag);
  assert.equal(find(draw('image/png'), 'img').getAttribute('src'), '/api/files/a');
  assert.equal(find(draw('audio/mpeg'), 'audio').getAttribute('src'), '/api/files/a');
  assert.equal(find(draw('video/mp4'), 'video').getAttribute('src'), '/api/files/a');
  const link = find(draw('application/pdf'), 'a');
  assert.deepEqual([link.href, link.getAttribute('download')], ['/api/files/a', 'a.x']);
  assert.equal(find(draw('application/pdf', { callbacks: {} }), 'a'), undefined);
});

test('an address that was written in a note is never something to press', () => {
  const doc = makeFakeDoc();
  const bad = ['javascript:alert(1)', 'https://example.com/a.pdf', '/api/files/b'];
  const all = (el) => [el, ...(el.children ?? []).flatMap(all)];
  for (const href of bad) {
    const about = { filename: 'Report.pdf', mime: 'application/pdf', size: 9, href, 'own file': href };
    for (const content_json of [about, { blocks: [{ type: 'file', ...about }] }]) {
      const node = { id: 'a', kind: 'media', title: 'a', content_json };
      const drawn = all(renderUnifiedMultimediaBody({ doc, node, callbacks: {} }));
      assert.equal(
        drawn.find((el) => el.tagName?.toLowerCase() === 'a'),
        undefined,
      );
      assert.ok(drawn.some((el) => String(el.textContent).includes('Report.pdf')));
    }
  }
});

test('a file that is kept but gets no place says where it is, and Undo takes it away', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  const { inOwnStep } = ctx;
  const noPlace = (door) => async (at, opts) => {
    if (at.includes('/placements')) throw new Error('The connection was lost.');
    return door(at, opts);
  };
  await capture({ ...ctx, inOwnStep: (step) => noPlace(inOwnStep(step)) }, planFor([photo()]));
  const there = () =>
    fx.repo.studioDb.db.prepare("SELECT count(*) FROM nodes WHERE kind = 'media' AND deleted_at IS NULL").pluck().get();
  assert.match(fx.said(), /was not added\. The connection was lost\. It is kept.*"Not in any note"/);
  assert.equal(there(), 1);
  await fx.click(fx.toastButton('Undo'));
  assert.equal(there(), 0);

  const note = { id: 'garden', topic: 'garden' };
  const failed = await addToNote({ door: noPlace(ctx.userApi()), base: HERE, note }, [photo()]);
  assert.match(failed[0], /"Not in any note"/);
});

test("in an assistant's window, words that are dropped still have Undo", async (t) => {
  const fx = await openRealScreen(t, 'garden', { assistant: true, bridge: true });
  const plan = buildCapturePlan({
    containerId: 'garden',
    defaultTopic: 'garden',
    items: extractCaptureItems({ getData: () => 'Water the peas' }),
  });
  await capture(fx.ws.inner(), plan);
  assert.match(fx.said(), /Added/);
  assert.ok(fx.toastButton('Undo'));
});

test('what can not be kept is said in plain words', () => {
  assert.equal(whyNot({ name: 'a.png', type: 'image/png', size: MB }), null);
  assert.match(whyNot({ name: 'Trip', size: 0 }), /"Trip" is empty, or it is a folder\./);
  assert.match(whyNot({ name: 'b.zip', type: 'application/zip', size: 26 * MB }), /A file can be up to 25 MB/);
});

/** The New Note box, with every part of it as a plain element. */
function openBox(given) {
  const window = { ...PAGE_WORDS };
  const doc = makeFakeDoc();
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.createTextNode = (text) => Object.assign(doc.createElement('span'), { textContent: text });
  const code = fs.readFileSync(new URL('../web/floating-note-composer.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, { window, globalThis: { document: doc } });
  const parts = {};
  const dialogEl = doc.createElement('dialog');
  dialogEl.closedBy = 'any';
  dialogEl.querySelector = (id) => (parts[id] ??= doc.createElement('div'));
  Object.assign(dialogEl, { open: true, close: () => (dialogEl.open = false) });
  window.__TK_FLOATING_NOTE__.createFloatingNoteComposer({ doc, dialogEl, ...given });
  const choose = async (files) => {
    parts['#fnFileInput'].files = files;
    parts['#fnFileInput'].onchange();
    await new Promise((go) => setTimeout(go, 5));
  };
  const save = async () => {
    parts['#fnSaveBtn'].onclick();
    // The button can be pressed again once it is done.
    while (parts['#fnSaveBtn'].disabled) await new Promise((go) => setTimeout(go, 5));
  };
  return { dialogEl, choose, save, said: () => parts['#fnFeedback'].textContent, part: (id) => parts[id] };
}

test('the New Note box keeps every file as an item in the note, and says which one is not there', async (t) => {
  const fx = await openRealScreen(t);
  const ctx = fx.ws.inner();
  let failed = [];
  const onSave = async ({ itemRecord, files }) => {
    assert.equal(itemRecord.blocks.length, 0);
    const { id, topic, role, kind, name: title } = itemRecord;
    const { node } = await ctx.userApi()(`${HERE}/nodes`, { method: 'POST', body: { id, topic, role, kind, title } });
    const door = async (at, opts) => {
      if (opts.file?.name === 'Rain.wav') throw new Error('The disk is full.');
      return ctx.userApi()(at, opts);
    };
    failed = await addToNote({ door, base: HERE, note: node }, files);
    return { failed };
  };
  const box = openBox({ onSave, fileCheck: () => whyNot });
  await box.choose([{ name: 'Walk.mov', type: 'video/quicktime', size: 240 * MB }]);
  assert.match(box.said(), /"Walk\.mov" is 240 MB/);
  // Larger than what fits in the words of a note.
  const large = file('Beds.png', 'image/png', `\x89PNG\r\n\x1a\n${'x'.repeat(300 * 1024)}`);
  await box.choose([large, file('Quote.pdf', 'application/pdf', '%PDF-1.7')]);
  await box.save();
  assert.deepEqual([failed, box.dialogEl.open], [[], false]);
  const note = fx.repo.studioDb.db.prepare("SELECT * FROM nodes WHERE title = 'Beds.png'").get();
  const inside = fx.repo.studioDb.db
    .prepare('SELECT child_id FROM placements WHERE parent_id = ?')
    .pluck()
    .all(note.id);
  assert.deepEqual(
    inside.map((id) => fx.repo.getNode(id).title),
    ['Beds', 'Quote'],
  );
  const steps = fx.repo.studioDb.db
    .prepare('SELECT DISTINCT tx_id FROM revisions WHERE record_id IN (SELECT id FROM placements WHERE parent_id = ?)')
    .pluck()
    .all(note.id);
  assert.deepEqual([steps.length, steps[0]?.startsWith('step/')], [1, true], 'its files are one step of Undo');
  box.dialogEl.open = true;
  await box.choose([file('Rain.wav', 'audio/wav', 'RIFF1234WAVE')]);
  await box.save();
  assert.equal(box.dialogEl.open, true);
  assert.match(
    box.said(),
    /The note is saved, but not all of its files\. "Rain\.wav" was not added\. The disk is full\./,
  );
});

test('nothing can be typed or added while files are sent, and closing the box loses no message', async () => {
  let done;
  const said = [];
  const onSave = () => new Promise((resolve) => (done = resolve));
  const box = openBox({ onSave, fileCheck: () => whyNot, onStatus: (words) => said.push(words) });
  await box.choose([photo()]);
  const saving = box.save();
  assert.equal(box.part('#fnBodyInput').disabled, true);
  assert.match(box.said(), /Saving/);
  await box.choose([file('Quote.pdf', 'application/pdf', '%PDF-1.7')]);
  assert.equal(box.part('#fnAttachmentsList').children.length, 1, 'the second is not taken');
  box.dialogEl.close();
  done({ failed: ['"Raised beds.png" was not added.'] });
  await saving;
  assert.match(said.at(-1), /The note is saved, but not all of its files/);
  assert.equal(box.part('#fnBodyInput').disabled, false);
});

test('a note that could not be saved after the box was closed says so, and is still in the box', async () => {
  let fail;
  const said = [];
  const onSave = () => new Promise((_resolve, reject) => (fail = reject));
  const box = openBox({ onSave, fileCheck: () => whyNot, onStatus: (words) => said.push(words) });
  await box.choose([photo()]);
  const saving = box.save();
  box.dialogEl.close();
  fail(new Error('The vault is locked.'));
  await saving;
  assert.match(said.at(-1), /Could not save note: The vault is locked\. It is still in the New Note box/);
  assert.equal(box.part('#fnAttachmentsList').children.length, 1);
});

test("the New Note box in an assistant's window says that a file can't be added there", async () => {
  const box = openBox({ onSave: () => assert.fail('nothing was added') });
  await box.choose([file('Quote.pdf', 'application/pdf', '%PDF-1.7')]);
  assert.match(box.said(), /1 file was not added\. Only a picture up to 256 KB can be added here\./);
});

test('the user puts another file in the place of one, and History shows both and opens each', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  await capture(ctx, planFor([photo()]));
  const [first] = inGarden(fx);
  const rows = { appendChild: (row) => (rows.row = row) };
  replaceRow(ctx, rows, { node: first, key: 'item-replace-file', run: (fn) => fn() });
  assert.match(fx.words(rows.row), /Replace the file/);
  replaceRow(ctx, { appendChild: () => assert.fail('a note has no file') }, { node: fx.repo.getNode('diary') });
  await replaceFile(ctx, first, file('Tune.mp3', 'audio/mpeg', 'ID3'));
  assert.match(fx.said(), /The file was not replaced\. This item is a photo, and "Tune\.mp3" is not/);
  await replaceFile(ctx, first, file('New.png', 'image/png', '\x89PNG\r\n\x1a\nother'));
  const now = fx.repo.getNode(first.id);
  assert.notEqual(now.representations, first.representations);
  assert.equal(now.title, 'Raised beds', 'the item keeps its name');
  const urls = [first, now].map((node) => fileUrl(ctx, node));
  assert.notEqual(...urls);
  await openHistory(ctx, { node: now });
  await until(() => /Replaced the file of "Raised beds"/.test(fx.panel('history')));
  const isRow = (el) => el.classList.contains('tk-hist-head') && /Replaced the file/.test(fx.words(el));
  await fx.click(fx.all().find(isRow));
  await until(() => /The file before: PNG.*The new file: PNG/s.test(fx.panel('history')));
  const links = fx.all().filter((el) => el.classList.contains('tk-file-open'));
  assert.deepEqual(links.map((el) => el.href), urls); // prettier-ignore
  await fx.click(fx.toastButton('Undo'));
  assert.equal(fx.repo.getNode(first.id).representations, first.representations);
});
