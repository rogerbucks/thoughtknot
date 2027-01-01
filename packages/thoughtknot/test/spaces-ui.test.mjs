// proves: ui_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { showSpaceName, spaceTag } from '../web/space-name.js';
import { keepPrivateIn } from '../web/private-lock.js';
import { moveRows } from '../web/note-screen-move.js';
import { whyFailed } from '../web/common-words.js';
import { copyRowFor } from '../web/spaces-copy.js';
import { createSpaces, lineOf } from '../web/spaces-ui.js';
import { makeFakeDoc } from './fake-dom.mjs';

const MADE_UP = JSON.parse(fs.readFileSync(new URL('./fixtures/made-up-recovery-key.json', import.meta.url), 'utf8'));
const HERE = 'aaaaaaaaaaaa';
const THERE = 'bbbbbbbbbbbb';
const line = (code, name, more = {}) => ({
  code,
  name,
  colour: 'blue',
  symbol: 'circle',
  state: 'ready',
  isFirst: code === HERE,
  holds: ['research'],
  backup: null,
  ...more,
});

/** The window, with a pretend app behind it that remembers what it was asked. */
async function opened({
  spaces = [line(HERE, 'My notes'), line(THERE, 'Client A')],
  saving,
  fail = null,
  assistants,
  key,
  made = {},
  more = {},
  onPost = () => {},
  copies = null,
} = {}) {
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
  doc.defaultView.location = { pathname: `/s/${HERE}/app`, href: 'http://localhost/now', origin: 'http://localhost' };
  const [asked, went] = [[], []];
  const answer = { isOn: true, spaces, looks: { colours: ['blue', 'red'], symbols: ['circle', 'star'] }, ...more };
  const api = async (url, { body } = {}) => {
    if (url.startsWith('/api/host/assistants')) return assistants(url, body);
    if (key && /\/(key|key\/saved|mend)$/.test(url)) return key(url.split('/spaces')[1], body, answer);
    if (body) asked.push([url, body]);
    if (body) onPost(doc);
    if (copies && url.includes('/copies')) return copies(url.split('/copies')[1], body);
    if (!body && url.endsWith('/workflow')) return { workflow: 'check' };
    if (fail && body) throw new Error(fail);
    if (url.endsWith('/backups')) {
      return { research: [{ id: 'r1', createdAt: '2027-01-01T00:00:00Z', isDamaged: false }], private: [] };
    }
    return body && url === '/api/host/spaces' ? { code: 'cccccccccccc', ...made } : answer;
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

test('one with only private notes has a number for a name while it is locked, and opens on the main page', async () => {
  const hidden = { holds: ['private'], isPrivateOnly: true };
  const spaces = [line(HERE, 'My notes'), line('dddddddddddd', 'Fig', hidden), line(THERE, null, hidden)];
  const { press, read, went, asked, submit } = await opened({ spaces });
  await press('Change Locked workspace 2');
  assert.match(read(), /Its name is private too/);
  assert.doesNotMatch(read(), /Assistants|How changes/);
  await submit();
  assert.deepEqual(asked, [[`/api/host/spaces/${THERE}/look`, { colour: 'blue', symbol: 'circle' }]]);
  await press('Locked workspace 2 No backup yet');
  assert.deepEqual(went, [`/s/${THERE}/`]);
});

test('the recovery key of new private notes stays on the screen until the user says that it is saved', async () => {
  // Private notes open in one workspace at a time, so those of this page lock before the answer is here. It then empties.
  let reloads = 0;
  const lock = (doc) => {
    const view = { document: doc, sessionStorage: { setItem() {} }, location: { reload: () => (reloads += 1) } };
    const isHeld = (el) => el.tagName === 'DIALOG' && el.open && el.classList.contains('is-held');
    const stays = () => doc.body.children.find(isHeld) ?? null;
    const notes = keepPrivateIn({ view, isPrivateOpen: () => true, isAtWork: () => false, stays });
    notes.wasRead();
    notes.tell({ unlocked: false });
  };
  const { press, read, went, asked, submit, field, dialog, doc } = await opened({
    made: { recoveryKey: 'made-up' },
    saving: { state: () => 'waiting', isKept: () => true },
    onPost: lock,
  });
  await press('New workspace');
  field(0).value = 'Fig';
  const kinds = dialog.querySelectorAll('input').filter((one) => one.type === 'radio');
  for (const one of kinds) one.checked = one.value === 'private';
  dialog.querySelector('fieldset').onchange();
  dialog.querySelectorAll('input').find((one) => one.type === 'password').value = 'words for a test';
  await submit();
  const body = { name: 'Fig', kind: 'private', passphrase: 'words for a test' };
  assert.deepEqual(asked, [['/api/host/spaces', body]]);
  assert.match(read(), /shown only once.*made-up/);
  assert.deepEqual([doc.body.children, reloads], [[dialog], 0], 'only the key is left');
  dialog.dispatch('click', { target: dialog });
  let isStopped = false;
  dialog.dispatch('cancel', { preventDefault: () => (isStopped = true) });
  assert.deepEqual([dialog.open, isStopped, went], [true, true, []]);
  await press('I have saved it');
  assert.match(read(), /Not everything is saved/);
  assert.equal(
    dialog.querySelectorAll('button').find((one) => one.getAttribute('aria-label') === 'Close').hidden,
    false,
  );
  await press('Switch');
  assert.deepEqual(went, ['/s/cccccccccccc/']);
  dialog.close();
  await tick();
  assert.equal(reloads, 1);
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

test('after going back to a backup, the page says what became stricter before it loads again', async () => {
  const spaces = [line(THERE, 'My notes'), line(HERE, 'Client A')].map((one) => ({
    ...one,
    isFirst: one.code === THERE,
  }));
  const { press, read, went } = await opened({ spaces, more: { isNowChecked: true } });
  await press('Change Client A');
  await press('Go back to a backup');
  await press('Use this one');
  await press('Use this one');
  assert.match(read(), /after you check them/);
  assert.deepEqual(went, []);
  await press('Open it');
  assert.deepEqual(went, ['http://localhost/now']);
});

/** The window with one assistant, and an app that wants to know who it is when an assistant gets more. */
async function withAssistants({ accepts = ['trusted'], asks = [], spaces: given = [HERE], olds = [], ...more } = {}) {
  const jobs = Object.fromEntries(
    ['write', 'tables', 'finance', 'upkeep'].map((job) => [job, { now: 'ask', most: 'yes' }]),
  );
  const one = {
    id: 'con-1',
    kind: 'plugin',
    name: 'Antigravity',
    level: 'trusted',
    isOn: true,
    spaces: given,
    jobs,
    ...more,
  };
  const view = { assistants: [one], accepts: { [HERE]: ['trusted'], [THERE]: accepts }, asks };
  view.fromBefore = { code: HERE, tokens: olds };
  const sent = [];
  const assistants = (url, body) => {
    const money = more.isFinanceOpen ? [{ id: 'money', title: 'Money', isFinance: true }] : [];
    if (url.includes('/topics/')) return { topics: [{ id: 'workspace-main', title: null }, ...money] };
    if (!body) return view;
    sent.push([url.replace('/api/host/assistants', ''), body]);
    if (body.proof?.secret === 'a slip')
      throw Object.assign(new Error('That is not the access code.'), { code: 'ask_again' });
    return body.isQuestion
      ? {
          again: null,
          isNeeded: !/take|off|refuse|say|finance-topics/.test(url) && !(more.isFinanceOpen && body.answers),
        }
      : { ...view, secret: 'made-up' };
  };
  const spaces = [line(HERE, 'My notes', { asks: asks.length + olds.length }), line(THERE, 'Client A')];
  return { ...(await opened({ spaces, assistants })), sent };
}

test('letting an assistant in asks who it is, says what it means, and stopping changes nothing', async () => {
  const { press, submit, read, field, sent, doc } = await withAssistants({ accepts: [] });
  await press('Change Client A');
  await press('Assistants');
  assert.match(read(), /No assistant can use this workspace/);
  await press('Let it in: Antigravity');
  assert.match(read(), /takes only assistants that you trust.*carry words from one to the other/);
  assert.notEqual(doc.activeElement?.textContent, 'Let it in', 'Enter pressed twice gives nothing');
  await press('Let it in');
  assert.match(read(), /Is it you\?/);
  await press('Back');
  assert.match(read(), /Assistants in Client A/);
  assert.deepEqual(
    sent.map(([, body]) => body.isQuestion),
    [true],
  );
  await press('Let it in: Antigravity');
  await press('Let it in');
  field(0).value = 'a slip';
  await submit();
  assert.match(read(), /Is it you\?.*not the access code/);
  field(0).value = 'my code';
  await submit();
  const about = { code: THERE, isAccepted: true };
  assert.deepEqual(sent.at(-1), ['/con-1/give', { ...about, proof: { secret: 'my code' } }]);
  assert.match(read(), /Saved\./);
});

test('a new outside assistant opens the workspace to strangers only after the screen said so', async () => {
  for (const [accepts, isTold] of [
    [['trusted'], true],
    [['trusted', 'untrusted'], false],
  ]) {
    const { press, submit, field, sent, dialog, read } = await withAssistants({ accepts });
    await press('Change Client A');
    await press('Assistants');
    await press('New outside assistant');
    field(0).value = 'Reader';
    const told = dialog.querySelectorAll('p').find((one) => /lets in one that you don't/.test(one.textContent));
    assert.equal(told.hidden, !isTold);
    await submit();
    assert.equal(sent.length, 0, 'the user picks what it may read');
    dialog.querySelectorAll('input').find((one) => one.type === 'checkbox').checked = true;
    await submit();
    assert.equal(sent.at(-1)[1].isAccepted, isTold ? true : undefined);
    await press('Back');
    assert.equal(field(0).value, 'Reader', 'what was filled in is still there');
    await submit();
    field(0).value = 'my code';
    await submit();
    assert.match(read(), /with this address and key/);
    const values = dialog.querySelectorAll('input').map((one) => one.value);
    assert.deepEqual(values, ['http://localhost/mcp/external', 'made-up']);
    let isStopped = false;
    dialog.dispatch('cancel', { preventDefault: () => (isStopped = true) });
    assert.ok(isStopped, 'Escape does not lose the key');
    await press('I have copied it');
    assert.match(read(), /Assistants in Client A/);
  }
});

test('what an assistant may do is saved with a button, and the screen says where it counts', async () => {
  const { press, submit, read, sent, dialog } = await withAssistants({ spaces: [HERE, THERE] });
  await press('Change Client A');
  await press('Assistants');
  await press('Change Antigravity');
  assert.match(read(), /counts in every workspace that it can use: My notes and Client A.*Turn off everywhere/);
  await submit();
  assert.deepEqual(sent, [], 'nothing was changed');
  const selects = dialog.querySelectorAll('select');
  [selects[0].value, selects[2].value] = ['yes', 'no'];
  await submit();
  const answers = { write: 'yes', finance: 'no' };
  assert.deepEqual(sent, [['/con-1/jobs', { answers, isQuestion: true }]]);
});

test('what an assistant asks is a card at the top, and saying no needs no code', async () => {
  const asks = [{ id: 'con-1', code: HERE, jobs: ['finance'], at: 1 }];
  const { ui, press, read, sent, dialog } = await withAssistants({ asks });
  assert.match(ui.chip.getAttribute('aria-label'), /asks for your OK/);
  assert.match(read(), /Antigravity asks to use finance In My notes/);
  const main = dialog.querySelectorAll('button').filter((b) => /(^| )is-main( |$)/.test(b.className));
  assert.equal(main.length, 1, 'the card has the one main button');
  await press('Allow for one hour');
  assert.match(read(), /Is it you\?/);
  await press('Back');
  await press('Not now');
  assert.equal(sent.at(-1)[0], '/con-1/refuse');
});

test('each line says what matters most about its workspace', () => {
  const goodAt = '2027-01-01T00:00:00Z';
  const say = (more) => lineOf(line(THERE, 'x', more), HERE);
  assert.equal(say({ state: 'repair', backup: { ok: true, goodAt } }), 'Needs repair');
  assert.match(say({ state: 'updating' }), /^Busy/);
  assert.equal(say({ backup: { ok: false, goodAt } }), 'The last backup did not work');
  assert.match(say({ backup: { ok: true, goodAt, missingFiles: 2 } }), /some files were left out/);
  assert.match(say({ backup: { ok: true, goodAt } }), /^Backed up /);
});

test('the recovery key is on the screen for a moment, and saved once a part of it was typed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.__TK_PASSKEYS__ = { answerAgain: async (again) => ({ challengeId: again }) };
  t.after(() => delete globalThis.__TK_PASSKEYS__);
  const { shown, part } = MADE_UP;
  const sent = [];
  const key = (path, body, answer) => {
    sent.push([path, body]);
    if (path === '/key/saved') return { ...answer, isKeySaved: true };
    return body.isQuestion ? { again: 'q1' } : { key: shown, part };
  };
  const { ui, dialog, press, submit, read, field } = await opened({ key, more: { isKeySaved: false } });
  await press('Save the key');
  await tick();
  assert.ok(read().includes(shown), read());
  t.mock.timers.tick(45_000);
  assert.match(read(), /goes away in 20 seconds/);
  await press('One more minute');
  t.mock.timers.tick(45_000);
  assert.ok(read().includes(shown));
  t.mock.timers.tick(15_000);
  assert.equal(read().includes(shown), false);
  assert.match(read(), /Type part 2 of the key.*off the screen now/);
  await press('Show it again');
  await tick();
  assert.ok(read().includes(shown));
  dialog.close();
  assert.equal(read().includes(shown), false, 'also when the window is closed');
  await ui.open();
  await press('Save the key');
  await tick();
  await press('I saved it');
  field(0).value = '22222222';
  await submit();
  assert.deepEqual(sent.at(-1), ['/key/saved', { text: '22222222' }]);
  assert.match(read(), /The recovery key is saved/);
  assert.doesNotMatch(read(), /on another Mac yet/);
});

test('a list that needs repair says so in the top bar, and has one thing to do', async () => {
  const sent = [];
  const key = (path, body, answer) => (
    sent.push([path, body]),
    { ...answer, fault: undefined, spaces: [line(HERE, 'My notes')] }
  );
  const about = (part) => ({ key, spaces: [], more: { fault: { part, message: 'Look at the folder.' } } });
  const one = await opened(about('list'));
  assert.match(one.ui.chip.getAttribute('aria-label'), /need repair/);
  await one.press('Make the list again');
  assert.match(one.read(), /are back/);
  one.dialog.close();
  assert.deepEqual(one.went, [`/s/${HERE}/app`], 'the page is loaded again');

  const two = await opened(about('app-key'));
  two.field(0).value = 'W-1';
  await two.submit();
  const three = await opened(about('app-key'));
  await three.press("I don't have it");
  await three.press('Go on without it');
  assert.match(three.read(), /The others wait for their old recovery key/);
  assert.deepEqual(sent, [
    ['/mend', {}],
    ['/mend', { key: 'W-1' }],
    ['/mend', { isNewKey: true }],
  ]);
  const four = await opened(about('place'));
  await four.press('Look again');
  assert.match(four.read(), /Look at the folder.*still needs repair/);
});

test('when changes by assistants show is one choice for each workspace', async () => {
  const { press, submit, field, read, asked } = await opened();
  await press('Change Client A');
  await press('When an assistant changes a note');
  assert.match(read(), /Show the change in other places/);
  assert.deepEqual([field(0).checked, field(1).checked], [false, true]);
  Object.assign(field(0), { checked: true });
  Object.assign(field(1), { checked: false });
  await submit();
  const at = `/api/host/spaces/${THERE}/workflow`;
  assert.deepEqual(asked, [
    [at, { workflow: 'straight', isQuestion: true }],
    [at, { workflow: 'straight' }],
  ]);
  assert.match(read(), /What waits already keeps waiting/);
});

test('the name stands beside a title only when there is more than one, and follows a change', () => {
  const doc = makeFakeDoc();
  doc.body = doc.createElement('body');
  const tag = spaceTag(doc);
  doc.body.append(tag);
  assert.equal(tag.hidden, true);
  doc.querySelectorAll = () => [tag];
  showSpaceName(doc, { name: 'Client A', colour: 'teal', symbol: 'leaf' });
  assert.deepEqual([tag.hidden, tag.children.at(-1).textContent], [false, 'Client A']);
  assert.equal(spaceTag(doc).children.length, 2, 'one that is made later has it at once');
  showSpaceName(doc, null);
  assert.deepEqual([tag.hidden, tag.children.length], [true, 0]);
});

/** The app behind the copy screens. `bad` is what it refuses, by the end of the address. */
const copying =
  ({ bad = {}, asks = false, missing = 0, readers = [] } = {}) =>
  (action, body) => {
    if (bad[action]) throw bad[action];
    if (action === '/bin' && missing > 0 && !body.isSure) return { asks: 'files' };
    if (action === '/topics') return { topics: [{ id: 'workspace-main', title: 'General' }], readers };
    if (action === '/look') {
      return {
        goes: { notes: 1, items: 4, files: 2 },
        stays: { links: 3, comments: 0, alsoUsedHere: 0 },
        notChecked: 1,
      };
    }
    if (action === '/undo') return asks && !body.isSure ? { asks: 'changed' } : { isUndone: true };
    return { openId: 'note-there', stayed: 0, missingFiles: missing, to: { code: THERE, zone: 'research' } };
  };

/** Opens the copy screen from the menu of a note, up to the choice between a copy and a move. */
async function toCopy(options = {}, isMove = false) {
  const page = await opened({ copies: copying(options), saving: options.saving });
  page.dialog.close();
  const ctx = { doc: page.doc, userApi: () => ({}), coreBase: () => '/api/core/research' };
  await copyRowFor(ctx, [{ id: 'note-here', kind: 'note' }]).run();
  await tick();
  await page.press('Client A');
  for (const one of page.dialog.querySelectorAll('input')) {
    if (one.value === 'copy') one.checked = !isMove;
    if (one.value === 'move') one.checked = isMove;
  }
  return { ...page, ctx, sent: (end) => page.asked.filter(([url]) => url.endsWith(end)).map(([, body]) => body) };
}

test('a copy says what goes and what stays, and the original goes in the Bin only when asked', async () => {
  const { read, submit, press, sent, went, dialog } = await toCopy();
  assert.match(read(), /Goes: 1 note, 4 items, 2 files\..*only here: 3 links, old versions\..*That copy has no tick/);
  await submit();
  const [body] = sent('/copies');
  assert.deepEqual([body.ids, body.to], [['note-here'], { code: THERE, zone: 'research', topic: 'workspace-main' }]);
  assert.match(read(), /Copied to Client A, and checked/);
  assert.equal(sent('/bin').length, 0);
  await press('Put the original in the Bin');
  assert.deepEqual(sent('/bin'), [{ copyId: body.copyId, isSure: false }]);
  assert.match(read(), /Moved to Client A/);
  dialog.close();
  assert.deepEqual(went, [`/s/${HERE}/app`], 'the page no longer shows what is in the Bin');
});

test('a move that can not finish leaves both, and a copy again takes the earlier one away', async () => {
  const changed = Object.assign(new Error('The original was changed.'), { code: 'conflict' });
  const { read, submit, press, sent } = await toCopy({ bad: { '/bin': changed } }, true);
  await submit();
  assert.match(read(), /in both workspaces now\..*The original was changed\./);
  const [first] = sent('/copies');
  await press('Copy again');
  const [, second] = sent('/copies');
  assert.notEqual(second.copyId, first.copyId);
  assert.deepEqual(sent('/undo'), [{ copyId: first.copyId }]);
});

test('an answer that got lost is asked for again, as the same copy', async () => {
  const bad = { '': new Error('No answer.') };
  const { submit, press, sent } = await toCopy({ bad }, true);
  await submit();
  bad[''] = null;
  bad['/bin'] = new Error('No answer.');
  await submit();
  bad['/bin'] = null;
  await press('Try again');
  const ids = [...sent('/copies'), ...sent('/bin')].map(({ copyId }) => copyId);
  assert.deepEqual([ids.length, new Set(ids).size], [4, 1]);
  assert.equal(sent('/undo').length, 0);
});

test('a file that could not be read keeps the original here until the user says so', async () => {
  const { read, submit, press, sent } = await toCopy({ missing: 2 }, true);
  await submit();
  assert.match(read(), /2 files could not be read here.*The original is still here/);
  await press('Put the original in the Bin anyway');
  assert.equal(sent('/bin').at(-1).isSure, true);
  assert.match(read(), /Moved to Client A.*undo this until you close/);
});

test('a copy says which assistants can read it there', async () => {
  const readers = [{ kind: 'plugin', name: 'Antigravity' }, { kind: 'outside', name: '' }]; // prettier-ignore
  const { read } = await toCopy({ readers });
  assert.match(read(), /Antigravity and Outside assistants from before can read that workspace/);
});

test('a changed copy is not thrown away without asking, and unsaved words stop a copy', async () => {
  const { read, submit, press, sent } = await toCopy({ asks: true });
  await submit();
  await press('Undo');
  assert.match(read(), /changed or used after it was made/);
  await press('Put the copy in the Bin');
  assert.equal(sent('/undo').at(-1).isSure, true);
  assert.match(read(), /Undone/);

  const typing = await toCopy({ saving: { state: () => 'waiting', isKept: () => true } });
  await typing.submit();
  assert.match(typing.read(), /not saved yet/);
  assert.equal(typing.sent('/copies').length, 0);
});

test('the row is not there beside an assistant, for private notes, or with one workspace', async () => {
  const { ctx } = await toCopy();
  const nodes = [{ id: 'note-here', kind: 'note' }];
  assert.ok(copyRowFor(ctx, nodes));
  assert.equal(copyRowFor({ ...ctx, userApi: () => null }, nodes), null);
  assert.equal(copyRowFor({ ...ctx, coreBase: () => '/api/core/private' }, nodes), null);
  assert.equal(copyRowFor({ ...ctx, doc: {} }, nodes), null);
  const one = await opened({ spaces: [line(HERE, 'My notes')] });
  assert.equal(copyRowFor({ ...ctx, doc: one.doc }, nodes), null);
  assert.ok(
    copyRowFor({ ...ctx, doc: one.doc }, [{ id: 'topic-here', kind: 'topics' }]),
    'a topic can start a new one',
  );
});

test('the panel is shut before the window for another workspace opens, so Escape is the window’s', async () => {
  const page = await opened({ copies: copying({}) });
  page.dialog.close();
  const done = [];
  const ctx = { doc: page.doc, userApi: () => ({}), coreBase: () => '/api/core/research' };
  ctx.panels = { close: () => done.push(page.dialog.open ? 'late' : 'panel shut') };
  const body = page.doc.createElement('div');
  moveRows(ctx, body, { target: 'item', nodes: [{ id: 'topic-here', kind: 'topics' }] });
  await body.querySelectorAll('button')[0].onclick();
  await tick();
  assert.deepEqual(done, ['panel shut']);
});

test('a note that was moved away is named in words, not by its id (G16)', () => {
  const gone = { code: 'not_found', error: 'Node not found: bed-1' };
  assert.match(whyFailed(gone, 404), /A note that this needs is no longer here/);
  assert.equal(whyFailed({ code: 'not_found', error: 'Topic not found' }, 404), 'Topic not found');
  assert.equal(whyFailed({}, 500), 'Request failed (500)');
});

test('an outside assistant from before is one card, and the answer needs no code', async () => {
  const olds = [
    { id: 'tok-1', name: 'Reader', answer: null },
    { id: 'tok-2', name: 'Helper', answer: 'keep' },
  ];
  const { press, read, sent } = await withAssistants({ olds });
  assert.match(read(), /Reader can suggest notes without asking you/);
  assert.doesNotMatch(read(), /Helper/);
  await press('Ask me each time: Reader');
  assert.deepEqual(sent.at(-1), ['/before/say', { token: 'tok-1', answer: 'ask' }]);
  assert.match(read(), /Saved\./);
});

test('one that needs repair can be looked at again from its own screen', async () => {
  const { press, asked, dialog } = await opened({
    spaces: [line(HERE, 'My notes'), line(THERE, 'Client A', { state: 'repair' })],
  });
  await press('Change Client A');
  const main = dialog.querySelectorAll('button').filter((one) => /(^| )is-main( |$)/.test(one.className));
  assert.deepEqual(
    main.map((one) => one.textContent),
    ['Check it again'],
    'one main button',
  );
  await press('Check it again');
  assert.deepEqual(asked, [[`/api/host/spaces/${THERE}/check`, {}]]);
});

test('a trusted assistant is asked about once for finance, and a topic is marked with a tick (#3584)', async () => {
  const { press, submit, read, sent, dialog } = await withAssistants({ isFinanceOpen: true, spaces: [THERE] });
  await press('Change Client A');
  await press('Assistants');
  assert.match(read(), /May Antigravity use finance\?.*never private notes/);
  await press('No: May Antigravity use finance?');
  assert.deepEqual(sent.at(-1), ['/con-1/jobs', { answers: { finance: 'no' } }]);
  await press('Finance topics');
  assert.match(read(), /can not tell that any other note is about money/);
  const boxes = dialog.querySelectorAll('input').filter((one) => one.type === 'checkbox');
  assert.deepEqual(
    boxes.map((one) => [one.value, one.checked]),
    [['money', true]],
    'the notes with no topic of their own have no box',
  );
  boxes[0].checked = false;
  await submit();
  assert.deepEqual(sent.at(-1), [`/finance-topics/${THERE}`, { topics: [] }]);
});
