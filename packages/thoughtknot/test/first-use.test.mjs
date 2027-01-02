// The welcome and the help (#3496), and Less on screen (#3499).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SHELL_ACTIONS } from '../web/app-shell-actions.js';
import { createWelcome, isWanted, newOnes } from '../web/app-welcome.js';
import { HELP_TOPICS, askedFor, readTopics, topicsFor } from '../web/help-topics.js';
import { groupParts, nextStep, partName } from '../web/less-on-screen.js';
import { NOTE_ACTIONS } from '../web/note-screen-actions.js';
import { createSearch } from '../web/palette-search.js';
import { makeFakeDoc } from './fake-dom.mjs';

const WEB = path.resolve(import.meta.dirname, '..', 'web');
const read = (name) => fs.readFileSync(path.join(WEB, name), 'utf8');
const PAGES = ['index.html', 'mcp-shell.html'].map(read);
const topics = readTopics({ search: 'Ctrl K', undo: 'Ctrl Z' });
const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

test('what a new person types finds the right help first', () => {
  const search = createSearch();
  for (const [query, wanted] of [
    ['make a note', 'write'],
    ['lost my note', 'find'],
    ['rename column', 'column'],
    ['how do I rename a column', 'column'],
    ['trash', 'bin'],
    ['delete', 'bin'],
    ['restore', 'bin'],
    ['pdf', 'print'],
    ['too busy', 'less'],
    ['bigger text', 'bigger'],
    ['grid', 'layout'],
    ['shortcuts', 'keys'],
    ['is it private?', 'safe'],
    ['How do I delete a note', 'bin'],
    ['where are my notes kept', 'safe'],
    ['undo', 'undo'],
    ['folder', 'inside'],
    ['import my notes', 'loadFolder'],
    ['load a folder', 'loadFolder'],
    ['export my notes', 'exportAll'],
  ]) {
    assert.equal(search.rank(topics, askedFor(query))[0]?.id, wanted, query);
  }
});

test('every help topic is short, its button does something, and each screen has a few of them', () => {
  const more = ['app.reminders', 'app.problem', 'app.check', 'app.load-folder', 'app.export-all', 'app.workspaces'];
  const known = ['write', 'find', 'layout', 'app.settings', 'app.keys', ...more];
  const actions = [...known, ...SHELL_ACTIONS.map(([id]) => id), ...NOTE_ACTIONS.map(([id]) => `note.${id}`)];
  for (const { id, steps, run, at = [] } of HELP_TOPICS) {
    assert.ok(steps.length >= 2 && steps.length <= 3, `${id} has ${steps.length} steps`);
    if (run) assert.ok(actions.includes(run), `${id} starts ${run}, which no screen has`);
    for (const place of at.filter((one) => one && one !== 'notes')) {
      assert.ok(
        PAGES.some((html) => html.includes(`id="${place}"`)),
        `${id} is for ${place}, which neither app has`,
      );
    }
  }
  assert.doesNotMatch(JSON.stringify(topics), /\{\w+\}/, 'every shortcut is filled in');
  for (const place of ['', 'notes', 'btnReview', 'lensPlan']) {
    const some = topicsFor(topics, place);
    assert.ok(some.length > 0 && some.length <= 3, place);
  }
  assert.equal(topicsFor(topics, 'btnReview')[0].id, 'review');
});

test('both apps have the help button and the same styles', () => {
  for (const html of PAGES) assert.match(html, /id="btnHelp"[^>]*aria-label="Help"/);
  for (const html of PAGES)
    assert.match(html, /id="btnFloatingHelp"[^>]*aria-label="Help"/, 'it stays when the page scrolls');
  assert.match(
    read('note-screen.js'),
    /append\(where, ctx\.saveSign, noteLinkButton\(ctx, view\.activeNode\), helpButton\(doc\), right\)/,
    'notes cover both',
  );
  // Settings, Help and Sign out stand together at the foot of the left bar (Roger, 1 Jan 2027).
  const home = /<div class="host-home">([\s\S]*?)<\/div>/.exec(PAGES[0])[1];
  assert.deepEqual(
    [...home.matchAll(/\sid="([\w-]+)"/g)].map(([, id]) => id),
    ['btn-settings', 'btnHelp', 'btn-auth'],
  );
  for (const file of ['app-help.css', 'less-on-screen.css']) {
    assert.ok(PAGES[0].includes(`/${file}`), file);
    assert.ok(fs.readFileSync(path.join(WEB, '../src/mcp-stage2-bundle.mjs'), 'utf8').includes(`'${file}'`), file);
  }
});

test('Less on screen hides only what is there, and never a warning, a lock or a filter that is on', () => {
  const css = read('less-on-screen.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, id] of css.matchAll(/#([\w-]+)/g)) {
    if (/^(?:0f|15)/.test(id)) continue;
    const isThere = PAGES.some((html) => html.includes(`id="${id}"`)) || read('app.js').includes(`'${id}'`);
    assert.ok(isThere, `#${id} is in neither app`);
  }
  assert.doesNotMatch(css, /hostAuthBar|btn-vault-lock|btn-confirms|btn-auth|tk-note-sub|setupRepair|zone-badge/);
  assert.match(css, /#themeMenuBtn:not\(:has\(#settingsAlertDot:not\(\[hidden\]\)\)\)/);
});

test('the next step is what waits for the user, and a new note otherwise', () => {
  assert.equal(nextStep({ waiting: 1 }).label, 'Check 1 new thing');
  assert.equal(nextStep({ waiting: 4 }).label, 'Check 4 new things');
  assert.equal(nextStep({ waiting: 4, isReviewing: true }).id, 'write');
  assert.equal(nextStep().id, 'write');
});

test('the cards of a screen become parts, and none is lost', () => {
  const card = (el, name = '') => ({ el, name });
  const parts = groupParts([card('strip'), card('a', 'A'), card('more of a'), card('b', 'B')]);
  assert.deepEqual(parts, [
    { name: 'A', els: ['strip', 'a', 'more of a'] },
    { name: 'B', els: ['b'] },
  ]);
  assert.deepEqual(groupParts([card('x'), card('y')]), [], 'with no names it stays whole');
  assert.equal(partName('⚠ Risks, Issues (3)'), 'Risks, Issues');
  assert.equal(partName('🗓️ 14-Day Focus Agenda'), '14-Day Focus Agenda');
  assert.equal(partName('⚠ 4×4 Risk Appetite Heatmap'), '4×4 Risk Appetite Heatmap');
});

test('the welcome comes by itself only to someone with no notes, or who was halfway', () => {
  assert.ok(isWanted(undefined, []));
  assert.ok(!isWanted(undefined, [{ id: 'a' }]));
  assert.ok(isWanted(2, [{ id: 'a' }]));
  assert.ok(!isWanted('done', []));
});

test('in a new workspace the welcome does not come by itself', async () => {
  const doc = Object.assign(makeFakeDoc(), { querySelectorAll: () => [], querySelector: () => null });
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  const welcome = createWelcome({
    ...{ doc, list: { can: () => true }, isNote: () => true, openNote() {}, openPalette() {}, setStatus: assert.fail },
    prefs: () => ({ getPrefs: () => ({}), setPref() {} }),
    readNotes: async () => ({ nodes: [] }),
    space: { isFirst: () => false },
  });
  await welcome.offer();
  assert.equal(welcome.isOpen(), false);
});

test('an old note that was just changed is not taken for the new one', () => {
  const old = { id: 'a', created_at: '2026-12-02' };
  const older = { id: 'b', created_at: '2026-12-01' };
  const made = { id: 'c', created_at: '2026-12-03' };
  assert.deepEqual(newOnes([old], [older, old]), []);
  assert.deepEqual(newOnes([old], [made, older, old]), [made]);
  assert.deepEqual(newOnes([], [older]), [older]);
});

test('the welcome goes on when the user does the step, can be left, and is then not shown again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    t.mock.timers.tick(1300);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  t.after(() => delete globalThis.MutationObserver);
  const doc = Object.assign(makeFakeDoc(), { querySelectorAll: () => [], querySelector: () => null });
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  const saved = {};
  const prefs = () => ({ getPrefs: () => saved, setPref: (key, value) => (saved[key] = value) });
  let nodes = [];
  const list = { can: () => true, run: async () => '' };
  const welcome = createWelcome({
    ...{ doc, list, prefs, isNote: () => true, openNote() {}, openPalette() {}, setStatus: assert.fail },
    readNotes: async () => ({ nodes }),
  });
  const title = () => doc.body.querySelector('.tk-welcome')?.querySelector('h2').textContent;
  const press = (name) => {
    const all = doc.body.querySelector('.tk-welcome').querySelectorAll('button');
    [...all].find((b) => b.textContent === name).onclick();
  };
  await welcome.offer();
  assert.equal(title(), 'Welcome to ThoughtKnot');
  press('Start');
  await turn();
  assert.equal(title(), 'Write a note');
  nodes = [{ id: 'new', created_at: '2026-12-31', topic: 'garden' }];
  await turn();
  assert.equal(title(), 'Find it again');
  assert.equal(saved.welcome, 2, 'it goes on from here after a restart');
  welcome.found();
  await turn();
  assert.equal(title(), 'Change how notes are laid out');
  press('Skip this step');
  assert.equal(title(), 'That’s it');
  press('Done');
  assert.equal(welcome.isOpen(), false);
  assert.equal(saved.less, undefined, 'nothing was turned on');
  nodes = [];
  await welcome.offer();
  assert.equal(welcome.isOpen(), false);
  t.mock.timers.reset();
  await pause();
});
