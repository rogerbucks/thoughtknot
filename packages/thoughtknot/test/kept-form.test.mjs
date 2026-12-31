// Forms with a Save button (#3497): what is typed in New Note and in the older panels is kept, comes back, is saved
// later, and never replaces what someone else wrote without a word.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { APP_WINDOW } from '../src/core-revisions.mjs';
import { putDraft } from '../src/kept-drafts.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { createPageKeeping } from '../web/page-keeping.js';
import { createVaultTyping } from '../web/vault-typing.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { makeStorage, makeVault } from './note-screen-fixture.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(isTrue, what) {
  for (let i = 0; i < 200; i += 1) {
    if (isTrue()) return;
    await wait(10);
  }
  assert.fail(`never happened: ${what}`);
}

/** The real routes: as the user, as the user's window in Antigravity, or as an assistant. */
const serve =
  ({ db, repo }, who, net) =>
  async (at, { method = 'GET', body } = {}) => {
    if (net.isDown) throw new TypeError('Failed to fetch');
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    const as = { user: {}, window: { _trustedActorKind: 'ai', _aiName: APP_WINDOW }, ai: { _trustedActorKind: 'ai' } };
    Object.assign(req, { method, headers: {} }, as[who]);
    let [status, text] = [200, ''];
    const res = { writeHead: (code) => ((status = code), res), end: (part = '') => (text += part) };
    const url = new URL(at, 'http://127.0.0.1');
    await handleCoreRoutes({
      req,
      res,
      method,
      pathname: url.pathname,
      url,
      coordinator: { researchDb: db, researchRepo: repo },
    });
    const answer = JSON.parse(text || '{}');
    if (status >= 400) throw Object.assign(new Error(String(answer.error)), { status });
    return answer;
  };

/** One page of the app. `inAntigravity` has no storage and no door for the user. */
function openPage(vault, { storage = makeStorage(), inAntigravity = false, net = { isDown: false } } = {}) {
  const doc = makeFakeDoc();
  const user = serve(vault, 'user', net);
  const keeping = createPageKeeping({
    doc,
    storage: inAntigravity ? null : storage,
    userApi: () => (inAntigravity ? null : user),
    bridge: inAntigravity ? serve(vault, 'window', net) : null,
    getZone: () => page.zone,
    ping: () => user('/api/core/research/tags?limit=1'),
    tell: () => {},
  });
  const page = { doc, keeping, net, storage, zone: 'research', sent: [] };
  /** A panel for a record that has these values now. */
  page.form = (record, more = {}) => {
    const host = doc.createElement('div');
    const controls = Object.fromEntries(
      Object.entries(record.values).map(([key, value]) => [key, Object.assign(doc.createElement('input'), { value })]),
    );
    const form = keeping.forms.open({
      name: record.name,
      title: record.name,
      host,
      fields: Object.entries(controls).map(([key, control]) => ({ key, label: key, control })),
      latest: more.isNew
        ? null
        : async () => ({
            ...(await keeping.saving.listen(async () => {
              if (net.isDown) throw new TypeError('Failed to fetch');
              return record.values;
            })()),
          }),
      save: async () => {
        if (net.isDown) throw new TypeError('Failed to fetch');
        if (record.refuse) throw new Error(record.refuse);
        for (const [key, control] of Object.entries(controls)) record.values[key] = control.value;
        page.sent.push({ ...record.values });
      },
      ...more,
    });
    const type = (key, value) => {
      controls[key].value = value;
      controls[key].dispatch('input', { target: controls[key] });
    };
    return { form, controls, host, type, notice: host.children[0] };
  };
  page.sign = () => keeping.saving.state();
  /** The window closes. The browser lets go of what it had, and in Antigravity the window says so. */
  page.close = () => keeping.kept.forget('research');
  return page;
}

const textOf = (el) => [el._text, ...el.children.map(textOf)].join(' ');
const press = (el, name) => {
  const all = (one) => [one, ...one.children.flatMap(all)];
  all(el)
    .find((one) => one._text === name)
    .onclick();
};
const note = (values, more = {}) => ({ name: 'record/items/gate', values, ...more });

test('what is typed in a panel is kept, and is back when the app is opened again', async (t) => {
  const vault = makeVault(t);
  const page = openPage(vault);
  const values = { title: 'Gate', body: 'Green' };
  const first = page.form(note(values));
  first.type('body', 'Blue, not green');
  assert.equal(page.sign(), 'waiting');
  await until(() => page.storage.kept.size === 1, 'it is kept');
  assert.ok(![...page.storage.kept.values()].some((one) => one.includes('Blue')), 'nothing can be read in the browser');
  first.form.close();
  page.close();

  const again = openPage(vault, { storage: page.storage });
  const panel = again.form(note(values));
  await until(() => panel.controls.body.value === 'Blue, not green', 'it is back');
  assert.match(textOf(panel.notice), /is back\. It is not saved yet/);
  await panel.form.save();
  assert.deepEqual(again.sent, [{ title: 'Gate', body: 'Blue, not green' }]);
  assert.equal(again.sign(), 'saved');
  await until(() => page.storage.kept.size === 0, 'nothing is kept any more');
});

test('a save without an answer is sent again by itself, also after the app was closed', async (t) => {
  const vault = makeVault(t);
  const page = openPage(vault);
  const values = { title: 'Gate' };
  const panel = page.form(note(values));
  await page.keeping.kept.ready('research');
  page.net.isDown = true;
  panel.type('title', 'Garden gate');
  await assert.rejects(panel.form.save(), /fetch/);
  assert.equal(page.sign(), 'offline');
  await until(() => page.storage.kept.size === 1, 'it is kept');
  panel.form.close();
  page.close();

  const again = openPage(vault, { storage: page.storage });
  const opened = [];
  again.keeping.forms.onReopen((name) => (opened.push(name), again.form(note(values)), true));
  await again.keeping.forms.load();
  await until(() => again.sent.length === 1, 'it is sent');
  assert.deepEqual(opened, ['record/items/gate']);
  assert.deepEqual(again.sent, [{ title: 'Garden gate' }]);

  page.net.isDown = false;
  values.title = 'Gate';
  await page.keeping.saving.lookAgain();
  await until(() => page.sent.length === 1, 'this page sends it as well when there is an answer');
  assert.equal(page.sign(), 'saved');
});

test('when the record was changed somewhere else, both versions are there and the user chooses', async (t) => {
  const page = openPage(makeVault(t));
  const values = { title: 'Gate', body: 'Green' };
  const panel = page.form(note(values));
  panel.type('body', 'Blue');
  Object.assign(values, { title: 'North gate', body: 'Red' });
  await assert.rejects(panel.form.save(), /changed somewhere else/);
  assert.equal(page.sent.length, 0);
  assert.equal(page.sign(), 'failed');
  assert.equal(panel.controls.body.value, 'Red');
  assert.equal(panel.controls.title.value, 'North gate', 'what the user did not touch follows');
  assert.match(textOf(panel.notice), /You typed: Blue/);
  await assert.rejects(panel.form.save(), /Choose/, 'pressing Save does not choose');
  press(panel.notice, 'Use mine');
  await panel.form.save();
  assert.deepEqual(page.sent, [{ title: 'North gate', body: 'Blue' }]);
  assert.equal(page.sign(), 'saved');
});

test('one change of someone else can be kept without losing what was typed beside it', async (t) => {
  const page = openPage(makeVault(t));
  const values = { title: 'Gate', body: 'Green' };
  const panel = page.form(note(values));
  panel.type('title', 'Garden gate');
  panel.type('body', 'Blue');
  values.body = 'Red';
  await assert.rejects(panel.form.save(), /Choose/);
  press(panel.notice, 'Keep theirs');
  await panel.form.save();
  assert.deepEqual(page.sent, [{ title: 'Garden gate', body: 'Red' }]);
  assert.equal(page.sign(), 'saved');
});

test('words from both versions can be put together, and saved', async (t) => {
  const page = openPage(makeVault(t));
  const values = { title: 'Gate', body: 'Green' };
  const panel = page.form(note(values));
  panel.type('body', 'Blue');
  values.body = 'Red';
  await assert.rejects(panel.form.save(), /Choose/);
  panel.type('body', 'Red and blue');
  assert.match(textOf(panel.notice), /You typed: Blue/, 'still there to read');
  await panel.form.save();
  assert.deepEqual(page.sent, [{ title: 'Gate', body: 'Red and blue' }]);
  assert.equal(page.sign(), 'saved');
});

test('what is typed after a save that got no answer waits for the user', async (t) => {
  const vault = makeVault(t);
  const page = openPage(vault);
  const values = { title: 'Gate' };
  const panel = page.form(note(values, { name: 'record/items/fence' }));
  await page.keeping.kept.ready('research');
  page.net.isDown = true;
  panel.type('title', 'Garden gate');
  await assert.rejects(panel.form.save(), /fetch/);
  panel.controls.title.dispatch('change', {});
  panel.type('title', 'Garden gate, nor');
  await wait(300);
  page.net.isDown = false;
  await page.keeping.saving.lookAgain();
  await wait(50);
  assert.deepEqual([page.sent, page.sign()], [[], 'waiting'], 'half a word is not saved by itself');
  panel.form.close();
  page.close();

  const again = openPage(vault, { storage: page.storage });
  const back = again.form(note(values, { name: 'record/items/fence' }));
  await until(() => back.controls.title.value === 'Garden gate, nor', 'it is back');
  await wait(50);
  assert.deepEqual([again.sent, again.sign()], [[], 'waiting'], 'also not after the app was closed');

  // Leaving the box is not typing: this one is still sent.
  again.net.isDown = true;
  await assert.rejects(back.form.save(), /fetch/);
  back.controls.title.dispatch('change', {});
  await wait(300);
  again.net.isDown = false;
  await again.keeping.saving.lookAgain();
  await until(() => again.sent.length === 1, 'it is sent');
});

test('words that are typed while it is being saved are not taken as saved', async (t) => {
  const page = openPage(makeVault(t));
  const values = { title: 'Gate' };
  let answer;
  const asked = [];
  const save = async ({ hasMore }) => {
    const { value } = panel.controls.title;
    await new Promise((resolve) => (answer = resolve));
    values.title = value;
    asked.push([value, hasMore()]);
  };
  const panel = page.form(note(values), { save });
  panel.type('title', 'Garden gate');
  const saving = panel.form.save();
  await until(() => answer, 'it is being saved');
  panel.type('title', 'Garden gate, north');
  answer();
  await saving;
  assert.deepEqual(asked, [['Garden gate', true]]);
  assert.equal(panel.controls.title.value, 'Garden gate, north');
  assert.equal(page.sign(), 'waiting');
  await until(() => page.storage.kept.size === 1, 'the rest is kept');
  answer = null;
  const last = panel.form.save();
  await until(() => answer, 'it is saved again');
  answer();
  await last;
  assert.deepEqual(asked[1], ['Garden gate, north', false], 'and it does not clash with itself');
  panel.controls.title.dispatch('change', {});
  await until(() => page.sign() === 'saved', 'leaving the box changes nothing');
});

test('a panel that a save draws again has no clash with the save itself', async (t) => {
  const page = openPage(makeVault(t));
  const values = { goals: '', why: '' };
  let again;
  let first;
  let fails = false;
  let late = null;
  const save = async () => {
    if (late) first.type('why', late);
    // Stored as the app writes it, and drawn again before the save is done.
    if (!fails) Object.assign(values, { goals: first.controls.goals.value.split(',').join(', ') });
    again = page.form(note(values), { save });
    await wait();
    if (fails) throw new Error('The disk is full.');
  };
  first = page.form(note(values), { save });
  first.type('goals', 'a,b');
  await first.form.save();
  assert.equal(page.sign(), 'saved');
  assert.deepEqual([again.controls.goals.value, again.notice.hidden], ['a, b', true]);
  first = again;
  first.type('goals', 'a,c');
  await first.form.save();
  assert.equal(again.controls.goals.value, 'a, c', 'and the next save is not refused');

  first = again;
  late = 'Because';
  first.type('goals', 'd,e');
  await first.form.save();
  assert.deepEqual([again.controls.goals.value, again.controls.why.value], ['d, e', 'Because'], 'what came after it');
  assert.equal(page.sign(), 'waiting');

  first = again;
  late = null;
  fails = true;
  first.type('goals', 'f,g');
  await assert.rejects(first.form.save(), /disk is full/);
  assert.equal(again.controls.goals.value, 'f,g', 'a save that fails puts the words in the new panel');
});

test('what was typed for something that is gone does not wait for ever', async (t) => {
  const vault = makeVault(t);
  const page = openPage(vault);
  const panel = page.form(note({ title: 'Gate' }));
  panel.type('title', 'Garden gate');
  await until(() => page.storage.kept.size === 1, 'it is kept');
  panel.form.close();
  const asked = [];
  globalThis.window = { __TK_CONFIRM__: async (what) => (asked.push(what.message), asked.length > 1) };
  t.after(() => delete globalThis.window);
  const opened = [];
  page.keeping.forms.onReopen((name) => (opened.push(name), false));
  assert.equal(page.keeping.forms.showWaiting(), true);
  await wait();
  assert.deepEqual(opened, ['record/items/gate']);
  assert.match(asked[0], /Garden gate/, 'the words can be read first');
  assert.equal(page.sign(), 'waiting', 'and stay when the user says no');
  page.keeping.forms.showWaiting();
  await until(() => page.sign() === 'saved' && page.storage.kept.size === 0, 'it is let go');

  const next = page.form(note({ title: 'Gate' }));
  next.type('title', 'Shed');
  page.keeping.forms.forget('record/items/gate');
  assert.equal(page.sign(), 'saved', 'a record that was deleted has nothing that waits');

  // The browser app has no shared question, so this asks by itself.
  globalThis.window = {};
  page.doc.body = page.doc.createElement('body');
  const make = page.doc.createElement.bind(page.doc);
  page.doc.createElement = (tag) => {
    const el = make(tag);
    if (tag !== 'dialog') return el;
    const close = (how) => ((el.returnValue = how), el.dispatch('close', {}));
    return Object.assign(el, { showModal: () => (page.box = el), close });
  };
  const lost = page.form(note({ title: 'Gate' }));
  lost.type('title', 'Fence');
  lost.form.close();
  page.keeping.forms.showWaiting();
  assert.match(textOf(page.box), /Fence/);
  press(page.box, 'Keep it');
  await wait();
  assert.equal(page.sign(), 'waiting');
  page.keeping.forms.showWaiting();
  press(page.box, 'Let it go');
  await until(() => page.sign() === 'saved', 'it is let go here as well');

  next.type('title', 'Barn');
  await until(() => page.storage.kept.size === 1, 'it is kept');
  const [[name, text]] = page.storage.kept;
  page.storage.setItem(name, JSON.stringify({ ...JSON.parse(text), at: Date.now() - 31 * 24 * 60 * 60 * 1000 }));
  page.close();
  const later = openPage(vault, { storage: page.storage });
  await later.keeping.forms.load();
  assert.deepEqual([later.sign(), page.storage.kept.size], ['saved', 0], 'after a month it goes');
});

test('in Antigravity a second window leaves alone what the first one is still typing', async (t) => {
  const vault = makeVault(t);
  const first = openPage(vault, { inAntigravity: true });
  await first.keeping.forms.load();
  const panel = first.form(note({ title: 'Gate' }));
  panel.type('title', 'Garden gate');
  const user = serve(vault, 'user', { isDown: false });
  const drafts = async () => (await user('/api/core/research/drafts')).drafts;
  for (let i = 0; i < 100 && (await drafts()).length === 0; i += 1) await wait(10);
  assert.ok((await drafts())[0].held_by);
  const second = openPage(vault, { inAntigravity: true });
  const beside = second.form(note({ title: 'Gate' }));
  await second.keeping.forms.load();
  assert.equal(beside.controls.title.value, 'Gate');
  panel.form.close();
  first.close();
  for (let i = 0; i < 100 && (await drafts())[0].held_by; i += 1) await wait(10);
  const third = openPage(vault, { inAntigravity: true });
  const later = third.form(note({ title: 'Gate' }));
  await until(() => later.controls.title.value === 'Garden gate', 'a closed one is taken over');

  putDraft(vault.db.db ?? vault.db, 'form/x', { kind: 'form', name: 'x' }, { by: 'gone', now: Date.now() - 200_000 });
  assert.equal(
    (await drafts()).find((one) => one.id === 'form/x').held_by,
    null,
    'one that stopped saying so is closed',
  );
});

test('a refusal is shown with its reason, and letting it go puts back what is stored', async (t) => {
  const page = openPage(makeVault(t));
  const panel = page.form(note({ title: 'Gate' }, { refuse: 'Too long.' }));
  panel.type('title', 'Gate '.repeat(9));
  await assert.rejects(panel.form.save(), /Too long/);
  assert.equal(page.sign(), 'failed');
  assert.equal(page.keeping.saving.why(), 'Too long.');
  await until(() => page.storage.kept.size === 1, 'it is still kept');
  const again = page.form(note({ title: 'Gate' }));
  press(again.notice, 'Let it go');
  assert.equal(again.controls.title.value, 'Gate');
  assert.equal(page.sign(), 'saved');
  await until(() => page.storage.kept.size === 0, 'it is gone');
});

test('a save that waits never goes into another vault', async (t) => {
  const page = openPage(makeVault(t));
  const panel = page.form(note({ title: 'Gate' }));
  page.net.isDown = true;
  panel.type('title', 'Private gate');
  await assert.rejects(panel.form.save());
  page.net.isDown = false;
  page.zone = 'private';
  await page.keeping.saving.lookAgain();
  await wait(50);
  assert.equal(page.sent.length, 0);
  page.zone = 'research';
  await page.keeping.forms.load();
  assert.deepEqual(page.sent, [{ title: 'Private gate' }]);
});

test('in Antigravity a new note waits in the vault, where no assistant and no export has it', async (t) => {
  const vault = makeVault(t);
  const page = openPage(vault, { inAntigravity: true });
  await page.keeping.forms.load();
  const blank = () => ({ name: 'new-note', values: { title: '', body: '' } });
  const first = page.form(blank(), { isNew: true });
  first.type('body', 'Ask about the gate');
  const asUser = serve(vault, 'user', { isDown: false });
  const drafts = async () => (await asUser('/api/core/research/drafts')).drafts;
  for (let i = 0; i < 100 && (await drafts()).length === 0; i += 1) await wait(10);
  assert.match((await drafts())[0].id, /^form\/new-note~/);
  await assert.rejects(serve(vault, 'ai', { isDown: false })('/api/core/research/drafts'), /Privileged/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-kept-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(vault.db, path.join(dir, 'out'));
  const files = fs
    .readdirSync(path.join(dir, 'out'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile());
  for (const f of files)
    assert.ok(!fs.readFileSync(path.join(f.parentPath, f.name), 'utf8').includes('Ask about the gate'), f.name);

  first.form.close();
  page.close();
  for (let i = 0; i < 100 && (await drafts())[0].held_by; i += 1) await wait(10);
  const again = openPage(vault, { inAntigravity: true });
  const panel = again.form(blank(), { isNew: true });
  await until(() => panel.controls.body.value === 'Ask about the gate', 'it is back');
  await panel.form.save();
  for (let i = 0; i < 100 && (await drafts()).length > 0; i += 1) await wait(10);
  assert.deepEqual(await drafts(), []);
});

for (const inAntigravity of [false, true])
  test(`two windows with a new note each keep their own words${inAntigravity ? ', in Antigravity' : ''}`, async (t) => {
    const vault = makeVault(t);
    const storage = makeStorage();
    const blank = () => ({ name: 'new-note', values: { body: '' } });
    const user = serve(vault, 'user', { isDown: false });
    const count = async () =>
      inAntigravity ? (await user('/api/core/research/drafts')).drafts.length : storage.kept.size;
    const isCount = async (n) => {
      for (let i = 0; i < 100 && (await count()) !== n; i += 1) await wait(10);
      assert.equal(await count(), n);
    };
    const pageOf = async () => {
      const page = openPage(vault, { storage, inAntigravity });
      await page.keeping.forms.load();
      return Object.assign(page, { panel: page.form(blank(), { isNew: true }) });
    };
    const [one, two] = [await pageOf(), await pageOf()];
    one.panel.type('body', 'From the first');
    await isCount(1);
    two.panel.type('body', 'From the second');
    await isCount(2);
    await two.panel.form.save();
    await isCount(1);
    two.panel.controls.body.value = '';
    two.panel.form.restart();
    two.panel.type('body', 'Another');
    await isCount(2);
    for (const page of [one, two]) (page.panel.form.close(), page.close());
    await wait(50);

    const three = await pageOf();
    const now = () => three.panel.controls.body.value;
    await until(now, 'one of them is back');
    const had = now();
    // It is this window's now, though nothing was typed in it here.
    const four = await pageOf();
    await until(() => four.panel.controls.body.value, 'the other one is for the next window');
    assert.deepEqual([had, four.panel.controls.body.value].sort(), ['Another', 'From the first']);
    for (const page of [three, four]) (page.panel.form.close(), page.close());
    await wait(50);

    const five = await pageOf();
    const body = five.panel.controls.body;
    await until(() => body.value, 'one of them is back');
    const first = body.value;
    press(five.panel.notice, 'Let it go');
    await until(() => body.value && body.value !== first, 'and then the other one');
    press(five.panel.notice, 'Let it go');
    await isCount(0);
    assert.equal(five.sign(), 'saved');
  });

test('a save of a form that nobody typed in leaves nothing waiting when it fails', async (t) => {
  const page = openPage(makeVault(t));
  const panel = page.form(note({ title: 'Gate' }, { refuse: 'Too long.' }));
  await assert.rejects(panel.form.save(), /Too long/);
  assert.equal(page.sign(), 'saved');
});

test('a record that is gone is not brought back unless the user says so', async (t) => {
  const page = openPage(makeVault(t));
  await page.keeping.kept.ready('research');
  const record = note({ title: 'Gate' }, { name: 'record/items/arch' });
  const panel = page.form(record, { latest: async () => null, save: async () => void page.sent.push('it') });
  panel.type('title', 'Arch');
  await assert.rejects(panel.form.save(), /not there any more/);
  assert.equal(page.sign(), 'failed');
  await page.keeping.forms.load();
  assert.equal(page.sent.length, 0);
  await panel.form.save();
  assert.deepEqual([page.sent, page.sign()], [['it'], 'saved']);
});

test('a record that is new is saved at the first press, and what is put back says that it changed', async (t) => {
  const page = openPage(makeVault(t));
  await page.keeping.kept.ready('research');
  const more = { isNew: true, latest: async () => null, save: async () => void page.sent.push('it') };
  const record = note({ title: 'New asset' }, { name: 'new-record/assets/garden/as-1' });
  const panel = page.form(record, more);
  panel.type('title', 'Shed');
  panel.form.close();
  const heard = [];
  const host = page.doc.createElement('div');
  const control = Object.assign(page.doc.createElement('input'), {
    value: 'New asset',
    dispatchEvent: ({ type }) => heard.push(type),
  });
  const again = page.keeping.forms.open({ ...more, name: record.name, host, fields: [{ key: 'title', control }] });
  assert.deepEqual([control.value, heard], ['Shed', ['input', 'change']]);
  await again.save();
  assert.deepEqual([page.sent, page.sign()], [['it'], 'saved']);
});

test('a change without a form, such as a delete, is not called saved when it was refused', async (t) => {
  const page = openPage(makeVault(t));
  const { change, makeSign } = page.keeping;
  const sign = makeSign().children[0];
  const refuse = async () => {
    throw new Error('It is locked.');
  };
  await assert.rejects(change(refuse), /locked/);
  assert.deepEqual([page.sign(), page.keeping.saving.why()], ['failed', 'It is locked.']);
  sign.onclick();
  assert.equal(page.sign(), 'saved', 'it was read');
  await assert.rejects(change(refuse), /locked/);
  await change(async () => {});
  assert.equal(page.sign(), 'saved', 'the next one worked');
});

test('in Antigravity a draft only counts as kept when the vault says so', async () => {
  for (const [answer, isKept] of [
    [{ ok: true }, true],
    [{}, false],
    [undefined, false],
  ]) {
    const kept = createVaultTyping({ api: async () => answer });
    assert.equal(await kept.put('research', 'form/x', {}), isKept);
  }
});
