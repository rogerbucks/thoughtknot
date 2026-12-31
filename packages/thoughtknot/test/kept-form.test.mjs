// Forms with a Save button (#3497): what is typed in New Note and in the older panels is kept, comes back, is saved
// later, and never replaces what someone else wrote without a word.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { APP_WINDOW } from '../src/core-revisions.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { createPageKeeping } from '../web/page-keeping.js';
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
  page.form(blank(), { isNew: true }).type('body', 'Ask about the gate');
  const asUser = serve(vault, 'user', { isDown: false });
  const drafts = async () => (await asUser('/api/core/research/drafts')).drafts;
  for (let i = 0; i < 100 && (await drafts()).length === 0; i += 1) await wait(10);
  assert.equal((await drafts())[0].id, 'form/new-note');
  await assert.rejects(serve(vault, 'ai', { isDown: false })('/api/core/research/drafts'), /Privileged/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-kept-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(vault.db, path.join(dir, 'out'));
  const files = fs
    .readdirSync(path.join(dir, 'out'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile());
  for (const f of files)
    assert.ok(!fs.readFileSync(path.join(f.parentPath, f.name), 'utf8').includes('Ask about the gate'), f.name);

  const again = openPage(vault, { inAntigravity: true });
  const panel = again.form(blank(), { isNew: true });
  await until(() => panel.controls.body.value === 'Ask about the gate', 'it is back');
  await panel.form.save();
  for (let i = 0; i < 100 && (await drafts()).length > 0; i += 1) await wait(10);
  assert.deepEqual(await drafts(), []);
});
