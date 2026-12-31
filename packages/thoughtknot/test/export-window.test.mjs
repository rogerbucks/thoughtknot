// The window that saves a copy of everything (#3590): what it asks, sends and says.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createExportAll } from '../web/export-all.js';
import { makeFakeDoc } from './fake-dom.mjs';

const COUNTS = {
  notes: 2,
  folders: 1,
  files: 1,
  drawings: 0,
  tables: 1,
  comments: 0,
  bytes: 3 * 1024 * 1024,
  locked: 1,
  gone: 2,
};
const pause = () => new Promise((done) => setTimeout(done));

/** The window, with the answers of the server. `states` are what it says of the download, one after another. */
function open({ states = [], start = () => ({ id: 'abc' }) } = {}) {
  const doc = makeFakeDoc();
  const make = doc.createElement;
  const links = [];
  doc.body = make('body');
  doc.createElement = (tag) => {
    const el = make(tag);
    el.replaceChildren = (...parts) => {
      el.children = [];
      el.append(...parts);
    };
    if (tag === 'dialog') Object.assign(el, { showModal: () => (el.open = true), close: () => (el.open = false) });
    if (tag === 'a') el.click = () => links.push(el.href);
    return el;
  };
  const leaving = new Set();
  doc.defaultView.addEventListener = (name) => leaving.add(name);
  doc.defaultView.removeEventListener = (name) => leaving.delete(name);
  const calls = [];
  const api = async (path, { body } = {}) => {
    calls.push([path, body]);
    if (path.endsWith('/check')) return COUNTS;
    if (path.endsWith('/start')) return start(body);
    if (path.endsWith('/state')) return states.length > 1 ? states.shift() : states[0];
    return {};
  };
  const win = createExportAll({ doc, api, wait: pause });
  win.open();
  const all = (el = doc.body) => [el, ...el.children.flatMap(all)];
  const step = () => doc.body.querySelector('.tk-load-step');
  const pick = async (zone) => {
    all()
      .find((el) => el.type === 'radio' && el.value === zone)
      .onchange();
    await pause();
  };
  const submit = async () => {
    doc.body.querySelector('form').onsubmit({ preventDefault() {} });
    for (let i = 0; i < 12; i += 1) await pause();
  };
  const said = () => all(step()).map((el) => el.textContent).join('\n'); // prettier-ignore
  const ask = () => all().find((el) => el.type === 'password');
  return { pick, submit, said, ask, calls, links, leaving };
}

test('nothing is chosen or counted before the user picks a part, and Research asks for no passphrase', async () => {
  const done = { state: 'done', at: 3, of: 3, missing: [] };
  const w = open({ states: [{ state: 'waiting', at: 0, of: 0 }, { state: 'running', at: 1, of: 3 }, done] });
  assert.deepEqual(w.calls, []);
  await w.pick('research');
  assert.match(w.said(), /2 notes.*\n?.*1 note that only holds others.*\(3 MB\)/s);
  assert.match(w.said(), /not protected/);
  assert.match(w.said(), /1 part of a research note/);
  assert.match(w.said(), /2 links lead to something/);
  assert.equal(w.ask(), undefined);
  await w.submit();
  assert.deepEqual(w.calls[1], ['/api/core/research/exports/start', {}]);
  assert.deepEqual(w.links, ['/api/core/research/exports/abc']);
  assert.match(w.said(), /The copy is complete/);
  assert.equal(w.leaving.size, 0);
});

test('Private says more, and sends the passphrase once it is typed', async () => {
  const wrong = Object.assign(new Error('Incorrect passphrase.'), { status: 403, code: 'wrong_key' });
  let isRight = false;
  const start = () => {
    if (!isRight) throw wrong;
    return { id: 'abc' };
  };
  const w = open({ start, states: [{ state: 'done', at: 1, of: 1, missing: ['Notes/Lost.pdf'] }] });
  await w.pick('private');
  assert.match(w.said(), /Downloads folder may also be copied/);
  await w.submit();
  assert.equal(w.calls.length, 1, 'nothing is sent without one');
  assert.match(w.said(), /Type your passphrase first/);
  Object.assign(w.ask(), { value: 'made-up words', select() {} });
  await w.submit();
  assert.deepEqual(w.calls[1], ['/api/core/private/exports/start', { passphrase: 'made-up words' }]);
  assert.match(w.said(), /Incorrect passphrase/);
  assert.deepEqual(w.links, []);
  isRight = true;
  await w.submit();
  assert.match(w.said(), /without 1 file[^]*Notes\/Lost\.pdf/);
  assert.doesNotMatch(w.said(), /The copy is complete/);
});

test('a copy that failed, or that never started, is not called complete', async () => {
  for (const [states, why] of [
    [[{ state: 'failed', at: 1, of: 3, why: 'The download was stopped.' }], /was not saved[^]*stopped/],
    [[{ state: 'waiting', at: 0, of: 0 }], /did not start the download/],
  ]) {
    const w = open({ states });
    await w.pick('research');
    await w.submit();
    for (let i = 0; i < 200; i += 1) await pause();
    assert.match(w.said(), why);
    assert.doesNotMatch(w.said(), /complete/);
    assert.equal(w.leaving.size, 0);
  }
});
