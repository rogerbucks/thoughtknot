// proves: ui_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { createSpaces, lineOf } from '../web/spaces-ui.js';
import { makeFakeDoc } from './fake-dom.mjs';

const HERE = 'aaaaaaaaaaaa';
const THERE = 'bbbbbbbbbbbb';
const line = (code, name, more = {}) => ({
  code,
  name,
  colour: 'blue',
  symbol: 'circle',
  state: 'ready',
  isFirst: code === HERE,
  backup: null,
  ...more,
});

/** The window, with a pretend app behind it that remembers what it was asked. */
async function opened({ spaces = [line(HERE, 'My notes'), line(THERE, 'Client A')], saving, fail = null } = {}) {
  const doc = makeFakeDoc();
  const { createElement } = doc;
  doc.createElement = (tag) => {
    const el = createElement(tag);
    if (tag === 'dialog') {
      el.open = false;
      el.showModal = () => (el.open = true);
      el.close = () => ((el.open = false), el.dispatch('close'));
    }
    return el;
  };
  doc.body = doc.createElement('body');
  doc.defaultView.location = { pathname: `/s/${HERE}/app`, href: 'http://localhost/now' };
  const [asked, went] = [[], []];
  const answer = { isOn: true, spaces, looks: { colours: ['blue', 'red'], symbols: ['circle', 'star'] } };
  const api = async (url, { body } = {}) => {
    if (body) asked.push([url, body]);
    if (fail && body) throw new Error(fail);
    if (url.endsWith('/backups')) {
      return { research: [{ id: 'r1', createdAt: '2027-01-01T00:00:00Z', isDamaged: false }], private: [] };
    }
    return body && url === '/api/host/spaces' ? { code: 'cccccccccccc' } : answer;
  };
  const go = (to) => went.push(to);
  const ui = createSpaces({ doc, api, setStatus: () => {}, go, saving, space: { code: HERE } });
  doc.body.append(ui.chip);
  await ui.open();
  const dialog = doc.body.children.find((one) => one.tagName === 'DIALOG');
  const text = (el) => [el.textContent, ...el.children.map(text)].filter(Boolean).join(' ');
  const press = async (words) => {
    const is = (one) => text(one) === words || one.getAttribute('aria-label') === words;
    const button = dialog.querySelectorAll('button').find(is);
    assert.ok(button, `${words} in: ${text(dialog)}`);
    button.onclick();
    await tick();
  };
  const submit = async () => {
    dialog.querySelector('form').onsubmit({ preventDefault() {} });
    await tick();
  };
  return {
    ui,
    doc,
    dialog,
    asked,
    went,
    press,
    submit,
    read: () => text(dialog),
    field: (i) => dialog.querySelectorAll('input')[i],
  };
}

test('the top bar names this workspace, and another one opens as another page', async () => {
  const { ui, went, press, read, doc, dialog } = await opened();
  assert.match(ui.chip.getAttribute('aria-label'), /My notes/);
  assert.match(read(), /My notes You are here/);
  await press('My notes You are here');
  assert.deepEqual([went, dialog.open], [[], false]);
  await ui.open();
  await press('Client A No backup yet');
  assert.deepEqual(went, [`/s/${THERE}/app`]);
  assert.ok(doc.activeElement);
});

test('typing that is not saved is named before the user leaves', async () => {
  let isKept = true;
  const saving = { state: () => 'waiting', isKept: () => isKept };
  const { ui, went, press, read, dialog } = await opened({ saving });
  await press('Client A No backup yet');
  assert.match(read(), /waits in My notes/);
  await press('Stay here');
  assert.deepEqual([went, dialog.open], [[], false]);
  isKept = false;
  await ui.open();
  await press('Client A No backup yet');
  assert.match(read(), /is lost/);
  await press('Switch');
  assert.deepEqual(went, [`/s/${THERE}/app`]);
});

test('a new one is made and opened, and a name that is refused stays in its field', async () => {
  const good = await opened();
  await good.press('New workspace');
  good.field(0).value = 'Garden';
  await good.submit();
  assert.deepEqual(good.asked, [['/api/host/spaces', { name: 'Garden', kind: 'client' }]]);
  assert.deepEqual(good.went, ['/s/cccccccccccc/app']);

  const bad = await opened({ fail: 'That name is used.' });
  await bad.press('New workspace');
  bad.field(0).value = 'Client A';
  await bad.submit();
  assert.match(bad.read(), /did not work\. That name is used\./);
  assert.deepEqual([bad.field(0).value, bad.went], ['Client A', []]);
});

test('going back to a backup asks first, and only the first workspace has no such choices', async () => {
  const { press, asked, read } = await opened();
  await press('Change My notes');
  assert.doesNotMatch(read(), /Go back to a backup/);
  await press('Back');
  await press('Change Client A');
  await press('Go back to a backup');
  assert.match(read(), /Research notes, /);
  await press('Use this one');
  assert.deepEqual(asked, []);
  assert.match(read(), /Put back the notes from/);
  await press('Use this one');
  assert.deepEqual(asked, [[`/api/host/spaces/${THERE}/restore`, { research: 'r1' }]]);
});

test('each line says what matters most about its workspace', () => {
  const goodAt = '2027-01-01T00:00:00Z';
  const say = (more) => lineOf(line(THERE, 'x', more), HERE);
  assert.equal(say({ state: 'repair', backup: { ok: true, goodAt } }), 'Busy, or needs repair');
  assert.equal(say({ backup: { ok: false, goodAt } }), 'The last backup did not work');
  assert.match(say({ backup: { ok: true, goodAt, missingFiles: 2 } }), /some files were left out/);
  assert.match(say({ backup: { ok: true, goodAt } }), /^Backed up /);
});
