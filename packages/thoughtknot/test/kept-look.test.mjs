// How the app looks, in a window that has no storage of its own (#3595): it is kept in the vault and comes back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import vm from 'node:vm';
import { APP_WINDOW } from '../src/core-revisions.mjs';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { createKeptLook } from '../web/kept-look.js';
import { makeStorage, makeVault } from './note-screen-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const AT = '/api/core/research/look';
const read = (name) => fs.readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');

/** The real routes, as the user's window in Antigravity or as an assistant. `net` can be down. */
const serve =
  ({ db, repo }, net = {}, name = APP_WINDOW) =>
  async (at, { method = 'GET', body } = {}) => {
    net.calls = (net.calls ?? 0) + 1;
    if (net.isDown) throw new TypeError('Failed to fetch');
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { method, headers: {}, _trustedActorKind: 'ai', _aiName: name });
    let [status, text] = [200, ''];
    const res = { writeHead: (code) => ((status = code), res), end: (part = '') => (text += part) };
    const url = new URL(at, 'http://127.0.0.1');
    const coordinator = { researchDb: db, researchRepo: repo };
    await handleCoreRoutes({ req, res, method, pathname: url.pathname, url, coordinator });
    if (status >= 400) throw new Error(JSON.parse(text).error);
    return JSON.parse(text);
  };

/** A window with the real display choices. Without `storage` it may keep nothing. */
function openWindow(api, storage = null, file = 'mm-chrome.js') {
  const root = { style: { setProperty() {} }, setAttribute() {}, removeAttribute() {}, append() {}, appendChild() {} };
  const said = { hidden: true };
  const document = {
    documentElement: root,
    readyState: 'loading',
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    getElementById: () => null,
    querySelectorAll: (q) => (q === '.tk-look-lost' ? [said] : []),
    addEventListener() {},
  };
  const window = {
    ...PAGE_WORDS,
    addEventListener() {},
    get localStorage() {
      if (!storage) throw new Error('SecurityError');
      return storage;
    },
  };
  const context = vm.createContext({ window, document, console, MutationObserver, setTimeout() {} });
  for (const one of ['ui-access.js', file]) vm.runInContext(read(one), context);
  context.__TK_SETTINGS_DIALOG__?.getUiPrefs();
  const prefs = window.__TK_UI_PREFS__;
  return { prefs, said, look: createKeptLook({ api, prefs: () => prefs }) };
}

class MutationObserver {
  observe() {}
  disconnect() {}
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

test('both pages of the app keep the look in the vault when the window may keep nothing', async (t) => {
  for (const file of ['mm-chrome.js', 'settings-dialog.js']) {
    const vault = makeVault(t);
    const first = openWindow(serve(vault), null, file);
    await first.look.load();
    first.prefs.setPref('corners', 'round');
    await settled();
    const again = openWindow(serve(vault), null, file);
    await again.look.load();
    assert.deepEqual([again.prefs.getPrefs().corners, again.prefs.isKept()], ['round', true], file);
  }
});

test('a window without storage gets its look back from the vault, and an export has none of it', async (t) => {
  const vault = makeVault(t);
  const first = openWindow(serve(vault));
  assert.deepEqual([first.prefs.isKept(), first.prefs.isSettled()], [false, false]);
  await first.look.load();
  assert.deepEqual([first.prefs.isKept(), first.prefs.isSettled()], [true, true]);
  for (const [name, value] of Object.entries({ textSize: 1.5, access: true, corners: 'round', lightTheme: 'quokka' }))
    first.prefs.setPref(name, value);
  await settled();

  const again = openWindow(serve(vault));
  await again.look.load();
  const { textSize, access, corners, lightTheme } = again.prefs.getPrefs();
  assert.deepEqual([textSize, access, corners, lightTheme], [1.5, true, 'round', 'quokka']);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-look-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(vault.db, path.join(dir, 'out'));
  const files = fs.readdirSync(path.join(dir, 'out'), { recursive: true, withFileTypes: true });
  for (const f of files.filter((one) => one.isFile()))
    assert.ok(!fs.readFileSync(path.join(f.parentPath, f.name), 'utf8').includes('quokka'), f.name);

  again.prefs.resetDefaults();
  await settled();
  const last = openWindow(serve(vault));
  await last.look.load();
  assert.deepEqual([last.prefs.getPrefs().textSize, last.prefs.getPrefs().lightTheme], [undefined, 'blue-white']);
});

test('what the user changes before the vault answers stays, beside what was kept', async (t) => {
  const vault = makeVault(t);
  await serve(vault)(AT, { method: 'POST', body: { look: { textSize: 1.3, corners: 'round' } } });
  const page = openWindow(serve(vault));
  const loading = page.look.load();
  page.prefs.setPref('corners', 'square');
  await loading;
  const { textSize, corners } = page.prefs.getPrefs();
  assert.deepEqual([textSize, corners], [1.3, 'square']);
  assert.equal((await serve(vault)(AT)).look.corners, 'square');
});

test('when the vault does not answer, the window knows that nothing is kept, and tries again', async (t) => {
  const vault = makeVault(t);
  const net = { isDown: true };
  const page = openWindow(serve(vault, net));
  await page.look.load();
  assert.deepEqual([page.prefs.isKept(), page.prefs.isSettled(), page.said.hidden], [false, true, false]);
  page.prefs.setPref('corners', 'round');
  net.isDown = false;
  await page.look.load();
  assert.deepEqual([page.prefs.isKept(), page.said.hidden], [true, true]);
  assert.equal((await serve(vault)(AT)).look.corners, 'round');
  net.isDown = true;
  page.prefs.setPref('corners', 'square');
  await settled();
  assert.equal(page.prefs.isKept(), false);
  net.isDown = false;
  page.prefs.setPref('textSize', 1.15);
  await settled();
  assert.equal(page.prefs.isKept(), true);
  assert.equal((await serve(vault)(AT)).look.corners, 'square');
});

test('a window with storage asks the vault for nothing', async (t) => {
  const net = {};
  const page = openWindow(serve(makeVault(t), net), makeStorage());
  await page.look.load();
  page.prefs.setPref('corners', 'round');
  await settled();
  assert.deepEqual([page.prefs.isKept(), net.calls], [true, undefined]);
});

test('an assistant sees none of it, and only small choices are kept', async (t) => {
  const vault = makeVault(t);
  await assert.rejects(serve(vault, {}, 'Some assistant')(AT), /Privileged/);
  for (const look of [null, [], { a: { b: 1 } }, { 'not a name': 1 }, { a: 'x'.repeat(201) }])
    await assert.rejects(serve(vault)(AT, { method: 'POST', body: { look } }), /not display choices/);
  assert.equal((await serve(vault)(AT)).look, null);
});
