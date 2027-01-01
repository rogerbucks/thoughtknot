// The steps of the screen that loads a folder (#3589), against the real server, with made-up files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createRun, undoLoad } from '../web/folder-load-run.js';
import { createFolderLoad } from '../web/folder-load.js';
import { unsent } from '../web/unsent-files.js';
import { createKeptTyping } from '../web/kept-typing.js';
import { typedOn } from '../web/typed-on.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { PASS, start } from './folder-load-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const FOLDER = {
  'Plan.md': 'Start with [[North]] and [the costs](Papers/Costs.xlsx) #beans',
  'Beds/North.md': 'Back to [[Plan]]',
  'Papers/Costs.xlsx': 'PK made-up',
  'Papers/Empty.pdf': '',
  '.DS_Store': 'x',
};

function pick(tree, name = 'Garden') {
  return Object.entries(tree).map(([at, words]) => {
    const file = new globalThis.File([words], at.split('/').at(-1), { lastModified: 1e12 });
    return Object.defineProperty(file, 'webkitRelativePath', { value: `${name}/${at}` });
  });
}

/** What the page has: the same calls, and an error with the status. */
const apiOf = (app, sent = []) => {
  return async (at, { method = 'GET', body, file } = {}) => {
    sent.push(at);
    const headers = file
      ? { 'content-type': file.type, 'x-thoughtknot-name': encodeURIComponent(file.name) }
      : { 'content-type': 'application/json' };
    const r = await app.ask(at, { method, headers, body: file ?? (body && JSON.stringify(body)) });
    const data = await r.json();
    if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
    return data;
  };
};
const runOf = (api, picked) => createRun({ api, zone: 'research', picked, say: (why) => why });
const nodesOf = async (app) => (await app.read('/nodes?limit=1000')).nodes;

test('the list comes first and stores nothing, then links and tags work, and undo takes it all out', async (t) => {
  const app = await start(t);
  const api = apiOf(app);
  const run = runOf(api, pick(FOLDER));
  const plan = await run.check();
  assert.deepEqual(
    [plan.folder, plan.total, plan.notes, plan.files],
    ['Garden', 5, ['Beds/North.md', 'Plan.md'], ['Papers/Costs.xlsx']],
  );
  assert.deepEqual(plan.refused, [
    { path: '.DS_Store', why: 'system' },
    { path: 'Papers/Empty.pdf', why: 'empty' },
  ]);
  assert.deepEqual(await nodesOf(app), []);

  const end = await run.load();
  assert.deepEqual([end.total, end.loaded, end.refused.length, end.lost], [5, 3, 2, 0]);
  const nodes = await nodesOf(app);
  const idOf = (title) => nodes.find((n) => n.title === title).id;
  const plain = nodes.find((n) => n.title === 'Plan');
  const [{ text }] = JSON.parse(plain.content_json).blocks;
  assert.equal(text, `Start with [North](tk:note/${idOf('North')}) and [the costs](tk:note/${idOf('Costs')}) #beans`);
  assert.deepEqual(JSON.parse(plain.properties_json).tags, ['beans']);
  assert.equal((await app.read('/edges?limit=100')).count, 3);
  // The user wrote these links, so not one of them waits in Review. An assistant can't pass one off as such.
  const from = { from_id: idOf('Plan'), to_id: idOf('North'), kind: 'relates_to' };
  const ctx = { actorKind: 'ai', actorId: 'made-up', source: 'mcp_core' };
  app.srv.coordinator.researchRepo.createEdge({ ...from, properties_json: { loaded: { load: end.load } } }, ctx);
  const relations = app.srv.store.list('research', 'relations');
  assert.equal(relations.length, 4);
  const page = { window: { ...PAGE_WORDS } };
  vm.runInNewContext(fs.readFileSync(new URL('../web/mm-review-inbox.js', import.meta.url), 'utf8'), page);
  const inbox = page.window.__TK_REVIEW_INBOX__;
  assert.equal(inbox.computeInboxSummary({ relations }).needsCheck.length, 1);

  const undone = await undoLoad({ api, zone: 'research', load: end.load });
  assert.deepEqual([undone.removed, undone.kept.length], [1, 2], 'what an assistant linked since is asked about');
  assert.equal((await undoLoad({ api, zone: 'research', load: end.load, all: true })).removed, 2);
  assert.deepEqual(await nodesOf(app), []);
});

test('undo leaves a note that the user is still typing in, as this browser keeps it', async (t) => {
  const app = await start(t);
  const api = apiOf(app);
  const run = runOf(api, pick(FOLDER));
  await run.check();
  const end = await run.load();
  const { id } = (await nodesOf(app)).find((n) => n.title === 'North');
  const stored = new Map();
  const storage = {
    get length() {
      return stored.size;
    },
    key: (i) => [...stored.keys()][i],
    getItem: (name) => stored.get(name) ?? null,
    setItem: (name, value) => void stored.set(name, value),
    removeItem: (name) => void stored.delete(name),
  };
  const readKey = async (zone) => (await api(`/api/core/${zone}/typing-key`)).key;
  const window = createKeptTyping({ readKey, storage });
  assert.equal(await window.put('research', `title/${id}~abc`, { kind: 'title', id, title: 'Nor' }), true);
  const typed = typedOn(await createKeptTyping({ readKey, storage }).all('research'));
  const { removed, kept } = await undoLoad({ api, zone: 'research', load: end.load, typed });
  assert.deepEqual([removed, kept], [2, [{ id, title: 'North' }]]);
});

test('a load that stops in the middle goes on, also with the window opened again', async (t) => {
  const app = await start(t);
  const tree = Object.fromEntries(Array.from({ length: 130 }, (_one, i) => [`Note ${i}.md`, `[[Note ${i + 1}]]`]));
  const first = runOf(apiOf(app), pick(tree));
  await first.check();
  const onProgress = ({ at }) => at >= 50 && first.stop();
  await assert.rejects(first.load({ onProgress }), (err) => err.isStop === true);
  assert.equal((await nodesOf(app)).length, 51);

  // The connection goes too, and then it is opened again.
  let calls = 0;
  const api = apiOf(app);
  const broken = runOf((...args) => {
    calls += 1;
    if (calls > 3) throw new Error('no connection');
    return api(...args);
  }, pick(tree));
  assert.equal((await broken.check()).isAgain, true);
  await assert.rejects(broken.load(), /no connection/);

  const last = runOf(api, pick(tree));
  assert.equal((await last.check()).done.length, 100);
  const end = await last.load();
  assert.deepEqual([end.loaded, end.lost], [130, 1]);
  assert.equal((await app.read('/edges?limit=500')).count, 129, 'the links of the notes before the stop are there too');
  assert.equal((await runOf(api, pick(tree)).check()).here.length, 130);
});

test('a folder that changed after a stop is still finished, and older words are not passed off as the new ones', async (t) => {
  const app = await start(t);
  const tree = Object.fromEntries(Array.from({ length: 120 }, (_one, i) => [`Note ${i}.md`, `Words ${i}`]));
  const first = runOf(apiOf(app), pick(tree));
  await first.check();
  await assert.rejects(first.load({ onProgress: ({ at }) => at >= 50 && first.stop() }));
  const { 'Note 1.md': _gone, ...next } = { ...tree, 'Note 0.md': 'Newer words', 'More.md': 'more' };
  const second = runOf(apiOf(app), pick(next));
  assert.deepEqual((await second.check()).changed, ['Note 0.md']);
  const end = await second.load({ withChanged: true });
  assert.deepEqual([end.total, end.loaded, end.here, end.changed], [120, 120, 0, 0]);
  const zero = (await nodesOf(app)).filter((n) => n.title === 'Note 0').map((n) => n.content_json);
  assert.equal(zero.length, 2);
  assert.ok(zero.some((words) => words.includes('Newer words')));
});

test('any number of files can be left out', async (t) => {
  const app = await start(t);
  const hidden = Object.fromEntries(Array.from({ length: 20_001 }, (_one, i) => [`.git/${i}`, 'x']));
  const run = runOf(apiOf(app), pick({ ...hidden, 'One.md': 'one' }));
  await run.check();
  const end = await run.load();
  assert.deepEqual([end.total, end.loaded, end.refused.length], [20_002, 1, 20_001]);
});

test('a file that changes or goes while it loads is refused, and nothing is sent to change one', async (t) => {
  const app = await start(t);
  const picked = pick({ 'One.md': 'one', 'Two.md': 'two', 'Costs.xlsx': 'PK' });
  let reads = 0;
  picked[0].arrayBuffer = async () => new TextEncoder().encode((reads += 1) > 1 ? 'other' : 'one').buffer;
  let opens = 0;
  picked[2].arrayBuffer = async () => {
    if ((opens += 1) > 1) throw new Error('gone');
    return new TextEncoder().encode('PK').buffer;
  };
  const sent = [];
  const run = runOf(apiOf(app, sent), picked);
  await run.check();
  const end = await run.load();
  assert.deepEqual(
    [end.loaded, end.refused.map((r) => `${r.path} ${r.why}`)],
    [1, ['Costs.xlsx moved', 'One.md moved']],
  );
  assert.ok(
    sent.every((at) => at.startsWith('/api/core/research/loads/')),
    'only the app itself is asked',
  );
});

test('the window says that the original files of a private load stay readable, before the load and after it', async (t) => {
  const app = await start(t, 'private');
  await app.srv.store.keyRing.initAsync(PASS);
  const doc = makeFakeDoc();
  const make = doc.createElement;
  doc.body = make('body');
  Object.assign(doc.defaultView, { addEventListener() {}, removeEventListener() {} });
  doc.createElement = (tag) => {
    const el = make(tag);
    el.webkitdirectory = false;
    el.replaceChildren = (...parts) => {
      el.children = [];
      el.append(...parts);
    };
    if (tag === 'dialog') Object.assign(el, { showModal: () => (el.open = true), close: () => (el.open = false) });
    return el;
  };
  const win = createFolderLoad({ doc, api: apiOf(app), openNote: () => {}, zones: ['research', 'private'] });
  const all = (el = doc.body) => [el, ...el.children.flatMap(all)];
  const said = () => all(doc.body.querySelector('.tk-load-step')).map((el) => el.textContent).join('\n'); // prettier-ignore
  const until = async (words) => {
    for (let i = 0; i < 200 && !words.test(said()); i += 1) await new Promise((done) => setTimeout(done, 10));
    assert.match(said(), words);
  };
  for (const [zone, says] of [
    ['research', assert.doesNotMatch],
    ['private', assert.match],
  ]) {
    win.open();
    all().find((el) => el.type === 'radio' && el.value === zone).onchange(); // prettier-ignore
    const input = all().find((el) => el.type === 'file');
    input.files = pick({ 'Plan.md': 'Dig' });
    input.onchange();
    await until(/Load 1 file/);
    says(said(), /The original files stay in your folder as they are/);
    all().find((el) => el.textContent === 'Load 1 file').onclick(); // prettier-ignore
    await until(/one file is accounted for/);
    says(said(), /original files are still in your folder, not locked/);
    assert.doesNotMatch(said(), /only copy/);
    doc.body.querySelector('dialog').close();
  }
  // With a file that can't come in, the folder has the only copy of it.
  win.open();
  all().find((el) => el.type === 'radio' && el.value === 'private').onchange(); // prettier-ignore
  const input = all().find((el) => el.type === 'file');
  input.files = pick({ 'More.md': 'Sow', 'Empty.pdf': '' });
  input.onchange();
  await until(/Load 1 file/);
  all().find((el) => el.textContent === 'Load 1 file').onclick(); // prettier-ignore
  await until(/files are accounted for/);
  assert.match(said(), /keep those: your folder has the only copy/);
  // Private locks by itself: the names of the folder and its files leave the window, which shuts.
  assert.match(said(), /Empty\.pdf/);
  unsent.privateIs(false);
  t.after(() => unsent.privateIs(true));
  assert.equal(said(), '');
  assert.ok(!doc.body.querySelector('dialog').open);
});
