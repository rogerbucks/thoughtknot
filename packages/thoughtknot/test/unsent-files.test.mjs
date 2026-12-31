// Requirements: container_layouts, storage_contract
// A recording or a file that is not stored yet stays in the page until it is, or until the user throws it away (#3503).
import assert from 'node:assert/strict';
import test from 'node:test';
import { capture } from '../web/note-files.js';
import { keepPrivateIn } from '../web/private-lock.js';
import { createSaveState } from '../web/save-state.js';
import { buildCapturePlan, extractCaptureItems } from '../web/uxin-capture-and-tabs.js';
import { createUnsent, unsent } from '../web/unsent-files.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const bytes = Buffer.from('\x1aE\xdf\xa3voice', 'latin1');
const voice = (name = 'My voice, 2 Jan.webm') => ({ name, type: 'audio/webm', size: bytes.length, bytes });
const planFor = (files) =>
  buildCapturePlan({ containerId: 'garden', defaultTopic: 'garden', items: extractCaptureItems({ files }) });
const rest = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A page with a body, and a window that remembers whether closing it asks first. */
function makePage(doc = makeFakeDoc()) {
  doc.body = doc.createElement('body');
  const asks = new Set();
  Object.assign(doc.defaultView, {
    addEventListener: (type, fn) => type === 'beforeunload' && asks.add(fn),
    removeEventListener: (_type, fn) => asks.delete(fn),
  });
  const all = (el) => [el, ...el.children.flatMap(all)];
  const words = () => all(doc.body).map((el) => el._text).join(' '); // prettier-ignore
  const button = (key) => all(doc.body).find((el) => el.dataset.k === `unsent-${key}`);
  return { doc, words, button, asksFirst: () => asks.size > 0 };
}

test('a recording that could not be sent stays, and Try again stores it and gives it to the timeline', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const page = makePage(fx.doc);
  const saving = createSaveState();
  const states = [];
  saving.watch((state) => states.push(state));
  const ctx = Object.assign(Object.create(fx.ws.inner()), { saving });
  const stored = () => fx.repo.studioDb.db.prepare("SELECT count(*) FROM nodes WHERE kind = 'media'").pluck().get();
  const made = [];
  const isAskedWhileSending = [];
  fx.before = (method, at) => {
    if (!at.includes('/files?')) return;
    isAskedWhileSending.push(page.asksFirst(), saving.state());
    throw new Error('Failed to fetch');
  };
  await capture(ctx, planFor([voice()]), ctx.coreBase(), { isOnly: true, onMade: (node) => made.push(node.title) });
  assert.deepEqual(isAskedWhileSending, [true, 'saving'], 'the sign never says Saved while it is on its way');
  assert.match(page.words(), /"My voice, 2 Jan\.webm" is not stored yet\. Failed to fetch/);
  assert.ok(Boolean(page.button('save')));
  assert.deepEqual([saving.state(), page.asksFirst(), stored()], ['failed', true, 0]);
  assert.match(saving.why(), /My voice/);

  await page.button('again').onclick();
  await fx.ws.load();
  assert.ok(Boolean(page.button('again')), 'it is still there when that fails too');
  assert.equal(saving.state(), 'failed');

  fx.before = null;
  page.button('again').onclick();
  assert.match(page.words(), /Storing/);
  for (let i = 0; i < 200 && unsent.isBusy(); i += 1) await rest();
  assert.deepEqual([made, stored()], [['My voice, 2 Jan'], 1]);
  assert.deepEqual([saving.state(), page.asksFirst(), page.words().trim()], ['saved', false, '']);
  assert.ok(fx.inside('garden').length > 0);
});

test('a dropped file that is refused is not kept, one that got no answer is, and a recording always is', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const page = makePage(fx.doc);
  const ctx = fx.ws.inner();
  t.after(() => page.button('drop')?.onclick());
  let status = 415;
  fx.before = (_method, at) => {
    if (at.includes('/files?')) throw Object.assign(new Error('That is not allowed.'), { status });
  };
  await capture(ctx, planFor([voice()]));
  assert.match(fx.said(), /was not added\. That is not allowed/);
  assert.equal(Boolean(page.button('again')), false);
  status = 503;
  await capture(ctx, planFor([voice()]));
  assert.ok(Boolean(page.button('again')));
  assert.equal(Boolean(page.button('save')), false, 'the user still has that file');
  page.button('drop').onclick();
  assert.equal(Boolean(page.button('drop')), false);
  status = 423;
  await capture(ctx, planFor([voice()]), ctx.coreBase(), { isOnly: true });
  page.button('drop').onclick();
  assert.match(page.words(), /Yes, throw it away/, 'one press by accident loses nothing');
  assert.equal(unsent.isBusy(), true);
  page.button('drop').onclick();
  assert.equal(unsent.isBusy(), false);
});

test('a private recording is not named or saved while Private is closed, and a dropped file leaves the page', () => {
  const page = makePage();
  const files = createUnsent();
  const one = { doc: page.doc, why: 'It is locked.', isPrivate: true, again: async () => {} };
  files.hold({ ...one, file: voice('Diary.webm'), isOnly: true });
  files.hold({ ...one, file: voice('Scan.pdf') });
  assert.match(page.words(), /Diary.*Anyone who can use the device.*Scan/s);
  files.privateIs(false);
  assert.doesNotMatch(page.words(), /Diary|Scan/);
  assert.match(page.words(), /recording from Private is not stored yet/);
  assert.equal(Boolean(page.button('save')), false);
  files.hold({ ...one, file: voice('Later.pdf') });
  assert.doesNotMatch(page.words(), /Later/);
  files.privateIs(true);
  assert.match(page.words(), /Diary/);
});

test('when Private locks, the recording is ended first and the page starts again only when it is stored', async () => {
  const { doc, button } = makePage();
  const files = createUnsent();
  const screen = doc.createElement('main');
  doc.body.append(screen);
  let isRecording = true;
  const isDone = files.begin(doc, () => (isRecording = false));
  let reloads = 0;
  const view = {
    document: doc,
    sessionStorage: { setItem() {} },
    location: { reload: () => (reloads += 1) },
  };
  const notes = keepPrivateIn({
    view,
    isPrivateOpen: () => true,
    isAtWork: () => false,
    files: () => files.allOver(),
  });
  const earlier = { doc, file: voice('Earlier.webm'), why: 'No answer.', isOnly: true, again: async () => {} };
  files.hold(earlier);
  notes.wasRead();
  notes.tell({ unlocked: false });
  assert.equal(isRecording, false, 'the microphone goes off at once');
  assert.equal(doc.body.children.includes(screen), false, 'and nothing private is on the screen');
  files.hold({ doc, file: voice(), why: 'It is locked.', isPrivate: true, isOnly: true, again: async () => {} });
  isDone();
  await rest();
  assert.equal(reloads, 0);
  assert.ok(Boolean(button('again')), 'one from before the page was emptied is still there to send');
  button('again').onclick();
  await rest();
  assert.equal(reloads, 0, 'there is another one');
  button('again').onclick();
  await rest();
  assert.equal(reloads, 1);
});

test('locking by a press waits for what is on its way, but not for ever', async () => {
  const files = createUnsent();
  const { doc } = makePage();
  let isStopped = false;
  const isDone = files.begin(doc, () => (isStopped = true));
  await files.finish(10);
  assert.deepEqual([isStopped, files.isBusy()], [true, true]);
  setTimeout(isDone, 5);
  await files.finish(60_000);
  assert.equal(files.isBusy(), false);
});
