// Reminders and quiet time (#3498): off until turned on, held in quiet time, only for the user, and no words of a private
// note anywhere but in the private notes.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { APP_WINDOW } from '../src/core-revisions.mjs';
import { createNotices } from '../src/reminder-notices.mjs';
import {
  addReminder,
  dropReminder,
  listReminders,
  moveReminder,
  readSettings,
  saveSettings,
} from '../src/reminders.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { FIRST_SETTINGS, dueNow, instantAt, offeredTimes, quietUntil } from '../web/reminder-times.js';
import { clockAt, useRegion } from '../web/region.js';
import { createReminders } from '../web/reminders.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { makeVault } from './note-screen-fixture.mjs';

const BNE = 'Australia/Brisbane';
const at = (day, time, zone = BNE) => instantAt(day, time, zone);
const HOUR = 60 * 60 * 1000;
const NOW = at('2027-01-05', '18:00');
const ON = { ...FIRST_SETTINGS, isOn: true, zone: BNE };

const write = ({ repo }, id, note) => {
  const node = repo.getNode(id);
  return repo.updateNode(id, node.rev, { content_json: { note } }, { actorKind: 'human', actorId: 'human' });
};
const toDo = (words, place, more) => ({ kind: 'to-do', node_id: 'diary', part: 'note', at: place, words, ...more });

test('times are those of the clock there, also when the clocks change', () => {
  assert.equal(new Date(NOW).toISOString(), '2027-01-05T08:00:00.000Z');
  assert.deepEqual(clockAt(NOW, 'Europe/London'), { day: '2027-01-05', time: '08:00' });
  for (const day of ['2027-03-27', '2027-03-28', '2027-03-29', '2027-10-31']) {
    assert.deepEqual(clockAt(at(day, '09:00', 'Europe/London'), 'Europe/London'), { day, time: '09:00' });
  }
  assert.equal(
    clockAt(at('2027-03-28', '01:30', 'Europe/London'), 'Europe/London').time,
    '02:30',
    'a time that is skipped',
  );
});

test('quiet time is over night or in the day, and tells when it ends', () => {
  const night = { isQuiet: true, from: '21:00', to: '08:00' };
  assert.equal(quietUntil(night, at('2027-01-05', '20:59'), BNE), null);
  assert.equal(quietUntil(night, at('2027-01-05', '21:00'), BNE), at('2027-01-06', '08:00'));
  assert.equal(quietUntil(night, at('2027-01-06', '07:59'), BNE), at('2027-01-06', '08:00'));
  assert.equal(quietUntil(night, at('2027-01-06', '08:00'), BNE), null);
  const work = { isQuiet: true, from: '09:00', to: '12:00' };
  assert.equal(quietUntil(work, at('2027-01-06', '10:00'), BNE), at('2027-01-06', '12:00'));
  assert.equal(quietUntil({ ...work, isQuiet: false }, at('2027-01-06', '10:00'), BNE), null);
});

test('nothing shows while it is off, and quiet time shows all it held together', () => {
  const some = [22, 20, 26].map((hours) => ({ id: String(hours), due: at('2027-01-05', '00:00') + hours * HOUR }));
  const later = at('2027-01-06', '03:00');
  assert.deepEqual(dueNow(some, { ...ON, isOn: false }, later).due, []);
  assert.deepEqual(dueNow(some, ON, later), { due: [], held: 3, until: at('2027-01-06', '08:00') });
  assert.deepEqual(
    dueNow(some, ON, at('2027-01-06', '08:00')).due.map(({ id }) => id),
    ['20', '22', '26'],
  );
});

test('the times that are offered are all still to come', () => {
  assert.deepEqual(
    offeredTimes(at('2027-01-05', '10:00'), BNE).map(([key, due]) => [key, clockAt(due, BNE)]),
    [
      ['hour', { day: '2027-01-05', time: '11:00' }],
      ['evening', { day: '2027-01-05', time: '18:00' }],
      ['tomorrow', { day: '2027-01-06', time: '09:00' }],
      ['week', { day: '2027-01-12', time: '09:00' }],
    ],
  );
  assert.equal(offeredTimes(NOW, BNE).length, 3);
});

test('a reminder follows its to-do, and rests while it is done or in the Bin', (t) => {
  const fx = makeVault(t);
  write(fx, 'diary', '- [ ] prune\n- [ ] water');
  addReminder(fx.db, toDo('prune', 3, { due: NOW + HOUR }), NOW);
  const only = () => listReminders(fx.db)[0];
  assert.equal(only().words, 'prune');
  write(fx, 'diary', '- [ ] first\n- [ ] prune\n- [ ] water');
  assert.deepEqual([only().words, only().at], ['prune', 15]);
  write(fx, 'diary', '- [ ] first\n- [x] prune');
  assert.equal(only(), undefined);
  write(fx, 'diary', '- [ ] first\n- [ ] prune');
  assert.equal(only().words, 'prune');
  write(fx, 'diary', '- [ ] first\n- [ ] prune the roses');
  assert.deepEqual([only().title, only().words], ['diary', undefined], 'rewritten, so only the note is named');
  fx.repo.softDeleteNode('diary', fx.repo.getNode('diary').rev, { actorKind: 'human', actorId: 'human' });
  assert.equal(only(), undefined);
});

test('it keeps no words, and shows none that were made private since', (t) => {
  const fx = makeVault(t);
  // As an older version stored it. Today a private block in a research note is refused.
  const save = (tier) => {
    const blocks = [{ type: 'text', text: '- [ ] call the clinic', ...(tier && { privacy_tier: tier }) }];
    fx.db.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'diary'").run(JSON.stringify({ blocks }));
  };
  save(null);
  addReminder(fx.db, toDo('call the clinic', 3, { part: 'b0', due: NOW + HOUR }), NOW);
  save('private');
  const kept = fx.db.db.prepare("SELECT value FROM vault_meta WHERE key LIKE 'reminder/%'").all();
  assert.doesNotMatch(JSON.stringify([kept, listReminders(fx.db)]), /clinic/);
});

test('the same thing has one reminder, which can be put off and turned off', (t) => {
  const fx = makeVault(t);
  const note = { kind: 'note', node_id: 'diary' };
  addReminder(fx.db, { ...note, due: NOW + HOUR }, NOW);
  const { id } = addReminder(fx.db, { ...note, due: NOW + 2 * HOUR }, NOW);
  addReminder(fx.db, { kind: 'review', due: NOW + HOUR }, NOW);
  assert.equal(listReminders(fx.db).length, 2);
  moveReminder(fx.db, { id, due: NOW + 9 * HOUR }, NOW);
  assert.equal(listReminders(fx.db).find((one) => one.id === id).due, NOW + 9 * HOUR);
  dropReminder(fx.db, id);
  assert.deepEqual(
    listReminders(fx.db).map(({ kind }) => kind),
    ['review'],
  );
  assert.throws(() => moveReminder(fx.db, { id, due: NOW + HOUR }, NOW), /not there/);
  assert.throws(() => addReminder(fx.db, { ...note, due: NOW }, NOW), /still to come/);
  assert.throws(() => addReminder(fx.db, toDo('nothing', 3, { due: NOW + HOUR }), NOW), /have changed/);
});

test('it is off at first, and only right settings are kept', (t) => {
  const { db } = makeVault(t).db;
  assert.equal(readSettings(db).isOn, false);
  assert.equal(readSettings(db).onMac, false);
  assert.equal(saveSettings(db, { isOn: true, zone: BNE }).isOn, true);
  for (const wrong of [{ from: '25:00' }, { from: '08:00' }, { zone: 'Mars/Base' }, { isOn: 'yes' }, { other: true }])
    assert.throws(() => saveSettings(db, wrong), { name: 'Refusal' });
  assert.deepEqual(readSettings(db), { ...FIRST_SETTINGS, isOn: true, zone: BNE });
});

test('the clock of the Mac follows the region, also back to that of the device', async (t) => {
  t.after(() => useRegion({}));
  let settings = { ...ON, zone: null };
  const sent = [];
  const remind = async (_vault, body) => {
    if (body?.settings) (sent.push(body.settings), (settings = { ...settings, ...body.settings }));
    return { reminders: [], settings };
  };
  const doc = makeFakeDoc();
  let isRead = false;
  doc.getElementById = () => null;
  doc.defaultView = { __TK_LANGUAGE__: { isRead: () => isRead } };
  const { refresh } = createReminders({ doc, host: { remind }, setStatus() {} });
  useRegion({ timeZone: BNE });
  await refresh();
  assert.deepEqual(sent, [{ zone: BNE }]);
  useRegion({});
  await refresh();
  assert.equal(sent.length, 1, 'a window that does not know the region yet changes nothing');
  isRead = true;
  await refresh();
  await refresh();
  assert.deepEqual(sent.slice(1), [{ zone: null }]);
});

test('the review inbox is reminded of in Research, also while Private is on the screen', async () => {
  const doc = makeFakeDoc();
  doc.getElementById = () => null;
  doc.body = doc.createElement('body');
  const make = doc.createElement;
  doc.createElement = (tag) => {
    const el = make.call(doc, tag);
    return tag === 'dialog'
      ? Object.assign(el, { showModal: () => (el.open = true), close: () => (el.open = false) })
      : el;
  };
  const asked = [];
  const remind = async (vault, body) => {
    if (body) asked.push([vault, body.add?.kind]);
    return { reminders: [], ...(vault === 'research' && { settings: { ...ON, isQuiet: false }, is_mac: false }) };
  };
  const host = { remind, vaults: () => ['research', 'private'], vault: () => 'private' };
  const { open } = createReminders({ doc, host, setStatus() {}, now: () => NOW });
  const all = (el = doc.body) => [el, ...el.children.flatMap((c) => all(c))];
  await open();
  all()
    .find((el) => /review inbox/.test(el._text) && el.onclick)
    .onclick();
  await all()
    .find((el) => el.dataset.k === 'hour')
    .onclick();
  assert.deepEqual(asked, [['research', 'review']]);
});

test('a private reminder shows its words only in the private notes, also in a notice of the browser', async () => {
  const doc = makeFakeDoc();
  doc.getElementById = () => null;
  doc.body = doc.createElement('body');
  doc.hidden = true;
  const notices = [];
  class Notification {
    static permission = 'granted';
    constructor(_title, { body }) {
      notices.push(body);
    }
  }
  doc.defaultView = { isSecureContext: true, Notification, navigator: {} };
  let vault = 'research';
  const one = { id: 'a', due: NOW - HOUR, kind: 'note', node_id: 'n', title: 'Clinic visit' };
  const remind = async (from) => ({
    reminders: from === 'private' ? [one] : [],
    ...(from === 'research' && { settings: { ...ON, isQuiet: false }, is_mac: false }),
  });
  const host = { remind, vaults: () => ['research', 'private'], vault: () => vault };
  const { refresh } = createReminders({ doc, host, setStatus() {}, now: () => NOW, storage: { getItem: () => 'on' } });
  const words = (el = doc.body) => [el._text, ...el.children.map((c) => words(c))].join(' ');
  await refresh();
  assert.match(words(), /A private reminder/);
  assert.ok(!words().includes('Clinic'));
  assert.equal(notices.length, 1);
  assert.ok(!notices[0].includes('Clinic'), notices[0]);
  vault = 'private';
  await refresh();
  assert.match(words(), /Clinic visit/);

  // Pressing Open in the other vault goes there and opens it at once.
  vault = 'research';
  const opened = [];
  const goTo = async (to) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    vault = to;
  };
  Object.assign(host, { goTo, openNote: (id) => opened.push([vault, id]) });
  await refresh();
  const all = (el) => [el, ...el.children.flatMap(all)];
  all(doc.body)
    .find((el) => el._text === 'Open')
    .onclick();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(opened, [['private', 'n']]);
});

test('only the user and the window of the app can use them', async (t) => {
  const { db, repo } = makeVault(t);
  const ask = async (as, body) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    const method = body ? 'POST' : 'GET';
    Object.assign(req, { method, headers: {} }, as);
    let text = '';
    const res = { writeHead: () => res, end: (part = '') => (text += part) };
    const url = new URL('http://127.0.0.1/api/core/research/reminders');
    const coordinator = { researchDb: db, researchRepo: repo };
    await handleCoreRoutes({ req, res, method, pathname: url.pathname, url, coordinator });
    return JSON.parse(text);
  };
  const add = { add: { kind: 'note', node_id: 'diary', due: Date.now() + HOUR } };
  assert.equal((await ask({}, add)).reminders.length, 1);
  const inside = await ask({ _trustedActorKind: 'ai', _aiName: APP_WINDOW });
  assert.equal(inside.reminders.length, 1);
  assert.equal(inside.settings.isOn, false);
  await assert.rejects(ask({ _trustedActorKind: 'ai' }), { name: 'Refusal' });
  await assert.rejects(ask({ _trustedActorKind: 'ai' }, add), { name: 'Refusal' });
});

test('the Mac shows one notice for all that are due, once, and no words of a private note', (t) => {
  const research = makeVault(t);
  const secret = makeVault(t);
  const sent = [];
  const coordinator = { researchDb: research.db, privateDb: secret.db };
  const check = createNotices(coordinator, { send: ({ body }) => sent.push(body), platform: 'darwin' });
  const add = (fx, id, due) => addReminder(fx.db, { kind: 'note', node_id: id, due }, NOW);
  add(secret, 'diary', NOW + HOUR);
  check(NOW + HOUR);
  assert.deepEqual(sent, [], 'off until it is turned on');
  saveSettings(research.db.db, { isOn: true, zone: BNE });
  check(NOW + HOUR);
  assert.deepEqual(sent, [], 'and outside the app it is turned on by itself');
  saveSettings(research.db.db, { onMac: true });
  check(NOW);
  assert.deepEqual(sent, []);
  check(NOW + HOUR);
  check(NOW + HOUR);
  assert.deepEqual(sent, ['A reminder is due.']);
  // In quiet time, with the private notes locked before it ends.
  add(secret, 'gate', NOW + 5 * HOUR);
  add(research, 'jobs', NOW + 6 * HOUR);
  check(NOW + 7 * HOUR);
  coordinator.privateDb = null;
  check(NOW + 8 * HOUR);
  assert.equal(sent.length, 1);
  const morning = at('2027-01-06', '08:00');
  check(morning);
  check(morning + HOUR);
  coordinator.privateDb = secret.db;
  check(morning + 2 * HOUR);
  assert.deepEqual(sent.slice(1), ['2 reminders are due.']);
});
