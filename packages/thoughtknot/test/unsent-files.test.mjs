// Requirements: container_layouts, storage_contract
// A recording or a file that is not stored yet stays in the page until it is, or until the user throws it away (#3503).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { capture } from '../web/note-files.js';
import { recordVoice } from '../web/note-timeline-sound-add.js';
import { keepPrivateIn } from '../web/private-lock.js';
import { createSaveState } from '../web/save-state.js';
import {
  bindDropAndPasteCapture,
  buildCapturePlan,
  extractCaptureItems,
  showUndoToast,
} from '../web/uxin-capture-and-tabs.js';
import { createUnsent, unsent } from '../web/unsent-files.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const bytes = Buffer.from('\x1aE\xdf\xa3voice', 'latin1');
const voice = (name = 'My voice, 2 Jan.webm') => ({ name, type: 'audio/webm', size: bytes.length, bytes });
const planFor = (files) =>
  buildCapturePlan({ containerId: 'garden', defaultTopic: 'garden', items: extractCaptureItems({ files }) });
const rest = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Long enough for the next press to be one of its own. */
const waitABit = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 1000 });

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
  const buttons = (key) => all(doc.body).filter((el) => el.dataset.k === `unsent-${key}`);
  return { doc, words, button, buttons, asksFirst: () => asks.size > 0 };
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
  // The second click of a double-click lands on that button too.
  page.button('drop').onclick({ detail: 2 });
  page.button('drop').onclick({ detail: 1 });
  assert.equal(unsent.isBusy(), true);
  let isStopped = false;
  page.button('drop').onkeydown({ key: 'Enter', repeat: true, preventDefault: () => (isStopped = true) });
  assert.equal(isStopped, true, 'and so does a key that is held down');
  waitABit(t);
  page.button('drop').onclick({ detail: 1 });
  assert.equal(unsent.isBusy(), false);
});

test('what was pasted stays while the user is signed out, and is stored once also when an answer gets lost', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const page = makePage(fx.doc);
  const ctx = fx.ws.inner();
  const stored = () => fx.repo.studioDb.db.prepare("SELECT count(*) FROM nodes WHERE kind = 'media'").pluck().get();
  const on = {};
  let going = null;
  bindDropAndPasteCapture({
    containerEl: { classList: { remove() {} }, addEventListener: (type, fn) => (on[type] = fn) },
    containerId: 'garden',
    onCapture: (plan, more) => (going = capture(ctx, plan, undefined, more)),
  });
  const ev = { preventDefault() {}, stopPropagation() {} };
  for (const status of [401, 403, 423]) {
    fx.before = (_method, at) => {
      if (at.includes('/files?')) throw Object.assign(new Error('Sign in first.'), { status });
    };
    // Dropped files are held too, but the user still has those.
    on.drop({ ...ev, dataTransfer: { files: [voice('Dropped.webm')] } });
    await going;
    assert.deepEqual([Boolean(page.button('again')), Boolean(page.button('save'))], [true, false]);
    page.button('drop').onclick();
  }
  on.paste({ ...ev, clipboardData: { files: [voice('image.webm')] } });
  await going;
  assert.ok(Boolean(page.button('save')), 'a picture that was copied can be nowhere else');
  await page.button('again').onclick();
  for (let i = 0; i < 50; i += 1) await rest();
  assert.match(page.words(), /"image\.webm" is not stored yet\. Sign in first/);
  // Now it arrives, and the answer is lost on the way back.
  fx.before = null;
  let isLost = false;
  fx.after = (method) => {
    if (method !== 'POST' || isLost) return;
    isLost = true;
    throw new TypeError('Failed to fetch');
  };
  page.button('again').onclick();
  for (let i = 0; i < 200 && !/Failed to fetch/.test(page.words()); i += 1) await rest();
  assert.deepEqual([stored(), unsent.isBusy()], [1, true]);
  page.button('again').onclick();
  for (let i = 0; i < 200 && unsent.isBusy(); i += 1) await rest();
  assert.deepEqual([stored(), unsent.isBusy()], [1, false], 'it is there once');
  assert.ok(fx.inside('garden').some((id) => id.startsWith('node-')));
});

test('a file dropped in Private that arrives too late is said to be missing', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const page = makePage(fx.doc);
  const ctx = Object.assign(Object.create(fx.ws.inner()), { coreBase: () => '/api/core/private' });
  ctx.inOwnStep = () => async () => {
    // Private closes while the file is on its way.
    unsent.privateIs(false);
    throw Object.assign(new Error('Sign in first.'), { status: 403 });
  };
  t.after(() => unsent.privateIs(true));
  await capture(ctx, planFor([voice('Scan.webm')]));
  assert.match(fx.said(), /"Scan\.webm" was not added\. Sign in first/);
  assert.deepEqual([unsent.isBusy(), Boolean(page.button('again'))], [false, false]);
});

test('a private recording is not named or saved while Private is closed, and a dropped file leaves the page', () => {
  const page = makePage();
  const files = createUnsent();
  const saving = createSaveState();
  const one = { doc: page.doc, saving, why: 'It is locked.', isPrivate: true, again: async () => {} };
  files.hold({ ...one, file: voice('Diary.webm'), isOnly: true });
  files.hold({ ...one, file: voice('Scan.pdf') });
  assert.match(page.words(), /Diary.*Anyone who can use the device.*Scan/s);
  // While the page is covered, also when the server says again that Private is open.
  const uncover = files.cover(page.doc, 'lock');
  files.privateIs(true);
  assert.doesNotMatch(page.words(), /Diary|Scan/);
  assert.doesNotMatch(saving.why(), /Diary|Scan/);
  uncover();
  assert.match(page.words(), /Diary.*Scan/s, 'nothing is let go of when it could not be locked');
  files.privateIs(false);
  assert.equal(files.hold({ ...one, file: voice('Late.pdf') }), false, 'it says that it did not keep this one');
  assert.doesNotMatch(page.words(), /Diary|Scan|Late/);
  assert.match(page.words(), /file from Private is not stored yet/);
  assert.match(saving.why(), /^A file from Private/, 'the sign does not name it either');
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
  const isDone = files.begin(doc, { stop: () => (isRecording = false), isPrivate: true });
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
  const isDone = files.begin(doc, { stop: () => (isStopped = true) });
  await files.finish(60_000, { isPrivate: true });
  assert.equal(isStopped, false, 'locking Private leaves a recording for Research alone');
  await files.finish(10);
  assert.deepEqual([isStopped, files.isBusy()], [true, true]);
  setTimeout(isDone, 5);
  await files.finish(60_000);
  assert.equal(files.isBusy(), false);
});

test('it stands in an open dialog, because nothing behind one can be pressed, and moves when that changes', () => {
  const { doc } = makePage();
  let changed = null;
  doc.defaultView.MutationObserver = class {
    constructor(fn) {
      changed = fn;
    }
    observe() {}
    disconnect() {
      changed = null;
    }
  };
  const dialog = doc.createElement('dialog');
  doc.body.append(dialog);
  const isIn = (el) => el.children.some((one) => one.classList.contains('tk-unsent'));
  let open = [dialog];
  doc.querySelectorAll = () => open;
  const files = createUnsent();
  files.hold({ doc, file: voice(), why: 'No answer.', isOnly: true, again: async () => {} });
  assert.deepEqual([isIn(dialog), isIn(doc.body)], [true, false]);
  open = [];
  changed();
  assert.deepEqual([isIn(dialog), isIn(doc.body)], [false, true]);
});

test('with two of them each button is about its own one, and a copy that may have failed changes nothing', async (t) => {
  const { doc, words, buttons } = makePage();
  const files = createUnsent();
  const again = async () => {};
  for (const name of ['One.webm', 'Two.webm']) files.hold({ doc, file: voice(name), why: '-', isOnly: true, again });
  const first = buttons('drop')[0];
  buttons('drop')[1].onclick();
  assert.equal(doc.activeElement === buttons('drop')[1], true);
  assert.equal(buttons('drop')[0] === first, true, 'the other one is not drawn again');
  waitABit(t);
  buttons('drop')[1].onclick();
  assert.match(words(), /One\.webm/);
  assert.doesNotMatch(words(), /Two\.webm/);
  // Without a way to choose the place, the browser never says whether the download was stored.
  Object.assign(doc.defaultView, {
    Blob,
    URL: { createObjectURL: () => 'blob:1', revokeObjectURL() {} },
  });
  const make = doc.createElement;
  doc.createElement = (tag) => Object.assign(make(tag), tag === 'a' ? { click() {} } : {});
  buttons('save')[0].onclick();
  await rest();
  assert.match(words(), /went to the downloads/);
  buttons('drop')[0].onclick();
  assert.equal(files.isBusy(), true);
  t.mock.timers.tick(1000);
  buttons('drop')[0].onclick();
  assert.equal(files.isBusy(), false);
});

test('a recording keeps Private awake, and one that ends by itself is kept until it is stored', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add-timeline');
  const page = makePage(fx.doc);
  let recorder = null;
  Object.assign(fx.doc.defaultView, {
    MediaRecorder: class {
      static isTypeSupported = () => true;
      state = 'recording';
      mimeType = 'audio/webm';
      constructor() {
        recorder = this;
      }
      start() {}
      stop() {
        this.state = 'inactive';
        return this.onstop();
      }
    },
    File: function File(_parts, name, { type }) {
      return { ...voice(name), type };
    },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } },
  });
  const asked = [];
  const door = async (at) => {
    asked.push(at.split('?')[0]);
    throw Object.assign(new Error('Private is locked.'), { status: 423 });
  };
  const ctx = Object.assign(Object.create(fx.ws.inner()), {
    coreBase: () => '/api/core/private',
    userApi: () => door,
    inOwnStep: () => door,
  });
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  await recordVoice(ctx, ctx.timeline, () => {});
  assert.equal(page.asksFirst(), true);
  t.mock.timers.tick(45_000);
  assert.deepEqual(asked, Array(4).fill('/api/core/private/typing-key'));
  recorder.ondataavailable({ data: { size: 9 } });
  await recorder.stop();
  assert.equal(asked.at(-1), '/api/core/private/files');
  t.mock.timers.tick(60_000);
  assert.equal(asked.length, 5, 'and then no more');
  assert.match(page.words(), /My voice.*is not stored yet\. Private is locked/);
  page.button('drop').onclick();
  t.mock.timers.tick(1000);
  page.button('drop').onclick();
  assert.equal(unsent.isBusy(), false);
});

test('a sound that was put on a timeline says so last, with its own Undo', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const ctx = fx.ws.inner();
  const put = () => showUndoToast({ doc: fx.doc, hostEl: fx.hostEl, message: 'Added at 0:05.', durationMs: 0 });
  await capture(ctx, planFor([voice()]), ctx.coreBase(), { onMade: put });
  assert.match(fx.said(), /Added at 0:05/);
});

test('while presenting, the sign that the microphone is on stays in sight', () => {
  const css = fs.readFileSync(new URL('../web/note-show.css', import.meta.url), 'utf8');
  assert.match(css, /\.is-show\s+> :not\([^)]*\.tk-tl-recording[^)]*\)/);
});

test('both apps store a recording before Private locks and before signing out', () => {
  const read = (name) => fs.readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
  const before = (at, app) => new RegExp(`unsent\\??\\.finish\\([^)]*\\);[^}]{0,120}?'${at}'`).test(app);
  for (const name of ['app.js', 'mcp-app.js'])
    for (const at of ['/api/host/vault/lock', '/api/auth/logout'])
      assert.equal(before(at, read(name)), true, `${name} ${at}`);
  // A lock from another window starts the page again only when nothing is left.
  assert.match(
    read('app.js'),
    /isAtWork: \(\) => unsent\.isBusy\(\) \|\| isAtWork\(\),\s+files: \(\) => unsent\.allOver\(\),/,
  );
});

test('while it locks or signs out the whole page is out of sight, until nothing covers it any more', () => {
  const page = makePage();
  const files = createUnsent();
  const isOutOfSight = () => 'tkCovered' in page.doc.body.dataset;
  const locked = files.cover(page.doc, 'lock');
  assert.equal(isOutOfSight(), true);
  const signedOut = files.cover(page.doc, 'signOut');
  locked();
  assert.equal(isOutOfSight(), true, 'signing out still waits');
  files.hold({
    doc: page.doc,
    file: voice('Diary.webm'),
    why: 'It is locked.',
    isPrivate: true,
    isOnly: true,
    again: async () => {},
  });
  assert.doesNotMatch(page.words(), /Diary/);
  signedOut();
  assert.equal(isOutOfSight(), false);

  // The page and its styles name it in the same way.
  const css = fs.readFileSync(new URL('../web/save-sign.css', import.meta.url), 'utf8');
  const [, rule] = /((?:^body\[data-tk-covered\][^{]*)\{\s*visibility: hidden !important;\s*\})/m.exec(css) ?? [];
  assert.match(rule ?? '', /> :not\((\.tk-closing, \.tk-unsent[^)]*)\),\n.*> :not\(\1\) \* \{/);
  // Signing in again can be asked for while the page is covered.
  const read = (name) => fs.readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
  assert.ok(read('index.html').includes('<dialog id="auth-dialog"'));
  assert.ok(read('passkey-client.js').includes("dlg.id = 'tk-auth-dialog'"));
  assert.match(rule ?? '', /#auth-dialog, #tk-auth-dialog\)/);
});

test('when signing out or locking fails, the notes stay covered until the user chooses', () => {
  for (const [why, still] of [
    ['signOut', 'You are still signed in.'],
    ['lock', 'Private is still open.'],
  ]) {
    const page = makePage();
    const files = createUnsent();
    const isCovered = () => 'tkCovered' in page.doc.body.dataset;
    const press = (label) => {
      const all = (el) => [el, ...el.children.flatMap(all)];
      all(page.doc.body)
        .find((el) => el._text === label)
        .onclick();
    };
    let tries = 0;
    const cover = () => files.cover(page.doc, why);
    const failed = (err) =>
      cover().failed(err, () => {
        tries += 1;
        assert.equal(isCovered(), true);
        failed(Object.assign(new Error('The server is busy.'), { status: 500 }));
      });
    failed(new TypeError('Failed to fetch'));
    assert.equal(isCovered(), true);
    assert.ok(page.words().includes(`${still} ThoughtKnot did not answer.`), page.words());
    press('Try again');
    assert.equal(tries, 1);
    assert.equal(isCovered(), true, 'not in sight for a moment between two tries');
    assert.ok(page.words().includes(`${still} The server is busy.`));
    assert.doesNotMatch(page.words(), /did not answer/, 'the first one is gone');
    press('Show my notes');
    assert.equal(isCovered(), false);
    assert.doesNotMatch(page.words(), /still/);
    failed(new TypeError('Failed to fetch'));
    // The page is emptied, for example because Private locked by itself meanwhile.
    files.uncoverAll(page.doc);
    assert.equal(isCovered(), false);
    assert.doesNotMatch(page.words(), /still/);
  }
});

test('after a second try, Show my notes goes back to where the user was', () => {
  const page = makePage();
  const files = createUnsent();
  const all = (el) => [el, ...el.children.flatMap(all)];
  const button = (label) => all(page.doc.body).find((el) => el._text === label);
  const note = page.doc.createElement('textarea');
  page.doc.body.append(note);
  let went = 0;
  note.focus = () => (went += 1);
  page.doc.activeElement = note;
  const failed = () => files.cover(page.doc, 'signOut').failed(new TypeError('Failed to fetch'), failed);
  failed();
  page.doc.activeElement = button('Try again');
  button('Try again').onclick();
  button('Show my notes').onclick();
  assert.equal(went, 1);
});

test('both apps keep the notes covered when signing out or locking fails', () => {
  const read = (name) => fs.readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
  for (const name of ['app.js', 'mcp-app.js']) {
    assert.match(read(name), /\.failed\(err, signOut\)/, name);
    assert.match(read(name), /\.failed\(err, \(\) => lockPrivate\(\{ isAgain: true \}\)\)/, name);
    assert.match(
      read(name),
      /= isAgain \? unsent\??\.cover\(document, 'lock'\)/,
      `${name} is covered while it tries again`,
    );
  }
  // The page is emptied, and what comes next has to be seen.
  assert.match(read('app.js'), /letGo: \(zone\) => \{[^}]*if \(!zone\) unsent\.uncoverAll\(document\);/);
});

test('before a sign out that loses something typed, it asks, and goes on only if the user says so', () => {
  const page = makePage();
  const files = createUnsent();
  const all = (el) => [el, ...el.children.flatMap(all)];
  const press = (label) => all(page.doc.body).find((el) => el._text === label).onclick(); // prettier-ignore
  let went = 0;
  const ask = () => files.askToDrop(page.doc, () => void (went += 1));
  const focused = [];
  const make = page.doc.createElement;
  page.doc.createElement = (tag) => {
    const el = make(tag);
    el.focus = () => focused.push(el._text);
    return el;
  };
  ask();
  assert.deepEqual(focused, ['Show my notes'], 'a held Enter does not lose the to-do');
  assert.match(page.words(), /to-do that you typed was not added/);
  press('Show my notes');
  assert.deepEqual([went, 'tkCovered' in page.doc.body.dataset], [0, false]);
  ask();
  press('Sign out anyway');
  assert.deepEqual([went, 'tkCovered' in page.doc.body.dataset], [1, false]);
});
