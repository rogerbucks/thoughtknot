// proves: security_contract, baselines
// What private notes say of a research note (#3573). The user sees it over the note while Private is open. The research
// vault keeps no trace of it, so no assistant, copy or log can have one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { joinSteps } from '../src/research-links.mjs';
import { aboutResearch } from '../src/research-private.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { settle } from '../src/research-settle.mjs';
import { setSteps } from '../src/research-steps.mjs';
import { asOwner, writingAs } from '../src/who-writes.mjs';
import { Readable } from 'node:stream';
import { ME, openVault, user } from './baseline-vault.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const BY_ME = { ...ME, txId: undefined };
const SECRET = 'My own soil test';
function open(t, ...notes) {
  const v = openVault(t);
  user(() => setSteps(v.db, true));
  for (const id of notes) v.add(id);
  v.store.keyRing.init('a long enough passphrase');
  v.coordinator.openPrivate(v.store.keyRing);
  const own = v.coordinator.privateRepo;
  const hide = (id, title = SECRET) =>
    user(() => own.createNode({ id, role: 'container', kind: 'note', topic: 'garden', title, content_json: {} }));
  hide('secret');
  const send = async (route, method, at, body) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { method, headers: {} });
    const url = new URL(`/api/core/${at}`, 'http://127.0.0.1');
    let text = '';
    const res = { writeHead: () => res, end: (part = '') => (text += part) };
    const { coordinator, store } = v;
    assert.ok(await route({ req, res, method, pathname: url.pathname, url, coordinator, store }), at);
    return JSON.parse(text);
  };
  const ask = (at, body) => send(asOwner(handleCoreRoutes), body ? 'POST' : 'GET', at, body);
  const about = (id) => ask(`private/research/about?note=${id}`);
  const tell = (at, body) => ask(`private/research/about/${at}`, body);
  /** What the screen sends: the change, and what it showed. */
  const say = async (note, change) => {
    const { rev, challenges } = await about(note);
    return tell('step', { note, rev, seen: challenges.filter((one) => one.isPrivate).map((one) => one.rev), change });
  };
  const against = (id, why = 'It was clay') => tell('links', { from: 'secret', about: id, kind: 'contradicts', why });
  const set = (id, change) => user(() => settle(v.repo, { id, rev: v.repo.getNode(id).rev, change }, BY_ME));
  const join = (kind, from, to) => user(() => joinSteps(v.repo, { kind, from, to, why: 'So' }, BY_ME));
  const review = () => user(() => listReview(v.coordinator.privateDb, aboutResearch(both))).changes;
  const both = { research: v.db, privateRepo: own };
  return { ...v, own, hide, send, ask, about, tell, say, against, set, join, review };
}

/** Every row of every table of a vault. */
function allOf({ db }) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
  const rowsOf = (name) => {
    try {
      return db.prepare(`SELECT * FROM "${name}"`).all();
    } catch {
      return [];
    }
  };
  return JSON.stringify(tables.map((name) => [name, rowsOf(name)]));
}

test('a private note speaks against a research note, and the research vault stays exactly as it was', async (t) => {
  const v = open(t, 'claim', 'plan');
  v.set('claim', { step: 'hypothesis' });
  v.set('plan', { step: 'thesis' });
  v.join('supports', 'plan', 'claim');
  v.join('rests_on', 'plan', 'claim');
  const before = allOf(v.db);
  const plain = await v.ask('research/research?note=claim');

  await v.against('claim');
  const seen = await v.about('claim');
  assert.deepEqual(
    seen.challenges.map((one) => [one.source, one.state, one.isPrivate, one.from]),
    [[SECRET, 'open', true, 'secret']],
  );
  const [challenge] = seen.challenges;
  const given = {
    note: 'claim',
    id: challenge.id,
    seen: challenge.rev,
    kind: 'keep',
    why: 'Another bed',
    tests: ['size'],
  };
  const { saved } = await v.tell('answer', given);
  assert.equal(saved.state, 'answered');
  await v.say('claim', { likelihood: { is: 'unlikely', why: 'The clay' } });
  await v.say('claim', { result: { is: 'refuted', why: 'The clay, again' } });
  const told = (await v.about('claim')).privateStep;
  assert.deepEqual([told.result.is, told.result.why], ['refuted', 'The clay, again']);
  const causes = (await v.about('plan')).recheck;
  assert.deepEqual(
    causes.map((one) => [one.id, one.why, one.isPrivate]),
    [['claim', 'refuted', true]],
  );
  await v.tell('recheck', { note: 'plan', why: 'Still fine', causes: causes.map((one) => `${one.id} ${one.version}`) });
  assert.deepEqual((await v.about('plan')).recheck, []);

  assert.equal(allOf(v.db), before, 'no row, version, date or entry of the history');
  assert.deepEqual(await v.ask('research/research?note=claim'), plain);
  for (const [name, args] of [
    ['thoughtknot_core_request', { method: 'GET', path: '/nodes' }],
    ['thoughtknot_core_request', { method: 'GET', path: '/edges' }],
    ['thoughtknot_core_request', { method: 'GET', path: '/revisions?record_id=claim' }],
    ['thoughtknot_core_request', { method: 'GET', path: '/research/about?note=claim' }],
    ['thoughtknot_core_request', { method: 'GET', path: '/../private/research/about?note=claim' }],
    ['thoughtknot_search', { query: 'clay' }],
  ]) {
    assert.doesNotMatch(JSON.stringify(await v.tool(name, args)) ?? '', /soil test|clay,|Another bed|isPrivate/);
  }
});

test('only the user can ask for it, and only while Private is open', async (t) => {
  const v = open(t, 'claim');
  await v.against('claim');
  for (const kind of ['window', 'assistant']) {
    const ask = () =>
      writingAs({ kind }, () => v.send(handleCoreRoutes, 'GET', 'private/research/about?note=claim', null));
    await assert.rejects(ask, /Only you/);
  }
  v.coordinator.lockPrivate();
  await assert.rejects(v.about('claim'), /locked/);
  assert.deepEqual((await v.ask('research/research?note=claim')).challenges, []);
});

test('an answer is asked for again when the research note says something else, and Review in Private has it', async (t) => {
  const v = open(t, 'claim');
  await v.against('claim');
  const label = () => v.review().map((one) => [one.label, one.note.about?.id, one.note.about?.isGone]);
  assert.deepEqual(label(), [[`“${SECRET}” speaks against “claim”`, 'claim', false]]);
  const [one] = (await v.about('claim')).challenges;
  await v.tell('answer', { note: 'claim', id: one.id, seen: one.rev, kind: 'keep', why: 'Another bed' });
  assert.deepEqual(label(), []);
  v.type('claim', 'claim again');
  const [back] = (await v.about('claim')).challenges;
  assert.equal(back.back, 'statement');
  assert.deepEqual(label(), [[`“${SECRET}” speaks against “claim again”`, 'claim', false]]);
  await v.tell('answer', { note: 'claim', id: back.id, seen: back.rev, kind: 'again' });
  user(() => v.repo.softDeleteNode('claim', BY_ME));
  await assert.rejects(v.about('claim'), /no longer in Research/);
  assert.equal(v.own.studioDb.db.prepare("SELECT COUNT(*) FROM nodes WHERE kind = 'external_ref'").pluck().get(), 1);
  assert.deepEqual(label(), [[`“${SECRET}” speaks against “claim”`, 'claim', true]]);
  const [link] = (await v.ask('private/research?note=secret')).links;
  assert.deepEqual(link.about, { id: 'claim', isGone: true });
});

test('what a private note and a research note say is answered apart', async (t) => {
  const v = open(t, 'claim', 'plan', 'doubt');
  v.set('claim', { step: 'hypothesis' });
  v.join('rests_on', 'plan', 'claim');
  v.join('contradicts', 'doubt', 'claim');
  await v.against('claim');
  const whys = async () => (await v.about('plan')).recheck.map((one) => `${one.why} ${Boolean(one.isPrivate)}`);
  assert.deepEqual(await whys(), ['challenged false', 'challenged true']);
  const causes = (await v.about('plan')).recheck.map((one) => `${one.id} ${one.version}`);
  await v.tell('recheck', { note: 'plan', why: 'Fine', causes });
  assert.deepEqual(await whys(), ['challenged false'], 'the other one is answered in Research');
  await v.ask('research/research/recheck', { note: 'plan', why: 'Fine', causes });
  assert.deepEqual(await whys(), []);
});

test('with the steps off in Research nothing private can be joined, and what is there still shows', async (t) => {
  const v = open(t, 'claim');
  await v.against('claim');
  user(() => setSteps(v.db, false));
  await assert.rejects(v.against('claim', 'Again'), /steps are off/);
  const seen = await v.about('claim');
  assert.deepEqual([seen.isOn, seen.challenges.length], [false, 1]);
});

test('a private result is for the words and the evidence that the user saw', async (t) => {
  const v = open(t, 'claim', 'plan');
  v.set('claim', { step: 'hypothesis' });
  v.join('rests_on', 'plan', 'claim');
  await v.against('claim');
  const { rev, challenges } = await v.about('claim');
  const seen = challenges.map((one) => one.rev);
  const result = { is: 'refuted', why: 'The clay' };
  v.hide('second', 'Another test');
  await v.tell('links', { from: 'second', about: 'claim', kind: 'contradicts', why: 'Sand' });
  await assert.rejects(v.tell('step', { note: 'claim', rev, seen, change: { result } }), /changed while/);
  await v.say('claim', { result });
  v.type('claim', 'claim again');
  const likelihood = { is: 'unlikely', why: 'The clay' };
  await assert.rejects(v.tell('step', { note: 'claim', rev, seen, change: { likelihood } }), /changed while/);
  const whys = (await v.about('plan')).recheck.map((one) => `${one.why} ${Boolean(one.isPrivate)}`);
  assert.deepEqual(whys, ['challenged true'], 'the new words open both again');
  const [link] = (await v.ask('private/research?note=secret')).links;
  assert.equal(link.note.title, 'claim again', 'its name of now');
});

test('a new reason for evidence that a refuted note is right after all opens it again', async (t) => {
  const v = open(t, 'claim');
  v.set('claim', { step: 'hypothesis' });
  v.set('claim', { result: { is: 'refuted', why: 'Dry' } });
  await v.tell('links', { from: 'secret', about: 'claim', kind: 'supports', why: 'It rained' });
  const [one] = (await v.about('claim')).challenges;
  await v.tell('answer', { note: 'claim', id: one.id, seen: one.rev, kind: 'keep', why: 'Once' });
  const seen = await v.about('claim');
  assert.deepEqual([seen.challenges[0].state, seen.confidence.title], ['answered', SECRET]);
  const [link] = seen.links;
  await v.ask('private/research/links/keep', { id: link.id, rev: link.rev, why: 'It rained twice' });
  const [back] = (await v.about('claim')).challenges;
  assert.deepEqual([back.state, back.why], ['open', 'It rained twice']);
});

/** The note screen with the private vault beside it. `went` has where the screen was asked to go. */
async function openScreen(t) {
  const made = open(t);
  const own = made.own;
  const went = [];
  let isOpen = true;
  const host = { isThere: () => true, isOpen: () => isOpen, openIn: (...to) => void went.push(to) };
  const vault = { privateDb: own.studioDb, privateRepo: own };
  const fx = await openRealScreen(t, 'garden', { beside: { vault, host } });
  user(() => setSteps(fx.db, true));
  const again = async () => {
    await fx.ws.load();
    await untilQuiet();
  };
  const shown = () => fx.panel('research').replace(/\s+/g, ' ');
  const tell = (at, body) => fx.api(`/api/core/private/research/about/${at}`, { method: 'POST', body });
  const write = async (key, words) => {
    const box = fx.byKey(key);
    box.value = words;
    box.dispatch('input', {});
  };
  const lock = () => {
    isOpen = false;
    fx.ws.privateClosed();
  };
  return { fx, went, again, shown, tell, write, lock };
}

test('the screen of a research note shows what a private note says, and its answer is saved in Private', async (t) => {
  const { fx, went, again, shown, tell, write, lock } = await openScreen(t);
  await tell('links', { from: 'secret', about: 'garden', kind: 'contradicts', why: 'It was clay' });
  await again();
  assert.match(fx.byKey('research').getAttribute('aria-label'), /Challenged/);
  await fx.press('research');
  assert.match(shown(), /My own soil test.*Private.*It was clay/);
  const before = allOf(fx.db);
  const key = fx.all().find((el) => el.dataset.k?.startsWith('research-answer-')).dataset.k;
  await fx.press(key);
  await fx.press('research-do-keep');
  await write('research-mark-why', 'Another bed');
  await fx.press('research-mark-save');
  await untilQuiet();
  assert.match(shown(), /Answered.*Another bed/);
  assert.equal(allOf(fx.db), before);
  const name = fx.all().find((el) => el.dataset.k?.startsWith('research-from-')).dataset.k;
  await fx.press(name);
  assert.deepEqual(went.at(-1), ['secret', 'private', { isEvidence: true }]);
  await fx.press('research');
  lock();
  assert.doesNotMatch(shown(), /soil test|Another bed/, 'gone from the screen at once');
  await again();
  await fx.press('more');
  await fx.press('note-research');
  assert.match(shown(), /Private notes are locked and not counted/);
});

test('what the user makes of a research note for a private reason stays in Private', async (t) => {
  const { fx, again, shown, tell, write } = await openScreen(t);
  await fx.api('/api/core/research/research/step', {
    method: 'POST',
    body: { id: 'garden', rev: fx.repo.getNode('garden').rev, change: { step: 'hypothesis' } },
  });
  await tell('links', { from: 'secret', about: 'garden', kind: 'contradicts', why: 'It was clay' });
  await again();
  await fx.press('research');
  const before = allOf(fx.db);
  await fx.press('research-settle');
  assert.match(shown(), /The reason is private/);
  await fx.press('research-is-refuted');
  await write('research-text', 'The clay');
  await fx.press('research-text-save');
  await untilQuiet();
  assert.match(shown(), /For a private reason you said: Refuted.*The clay/);
  assert.match(shown(), /Hypothesis · Testing/, 'the note itself says what it said');
  assert.equal(allOf(fx.db), before);
  await fx.press('research-private-result');
  await untilQuiet();
  assert.doesNotMatch(shown(), /For a private reason/);
  // Unticked, it is saved in Research as always.
  await fx.press('research-settle');
  await fx.press('research-private');
  await fx.press('research-is-supported');
  await write('research-text', 'It rained');
  await fx.press('research-text-save');
  await untilQuiet();
  assert.match(shown(), /Hypothesis · Supported/);
});

test('a private note is used as evidence for a research note, from its own screen', async (t) => {
  const { fx, went, again, shown, write } = await openScreen(t);
  fx.zone = 'private';
  await fx.ws.focusContainer('secret');
  await again();
  await fx.press('more');
  await fx.press('note-research');
  await fx.press('research-about-contradicts');
  await untilQuiet();
  await fx.press('research-about-garden');
  await write('research-why', 'It was clay');
  const before = allOf(fx.db);
  await fx.press('research-save');
  await untilQuiet();
  assert.equal(allOf(fx.db), before);
  await fx.press('research');
  assert.match(shown(), /This is evidence against.*garden.*In Research.*It was clay/);
  const name = fx.all().find((el) => el.dataset.k?.startsWith('research-open-')).dataset.k;
  await fx.press(name);
  assert.deepEqual(went.at(-1), ['garden', 'research', { isEvidence: true }]);
});

test('a note that rests on one with something private against it asks whether the reason is private', async (t) => {
  const { fx, again, shown, tell } = await openScreen(t);
  const step = (id, change) => ({ method: 'POST', body: { id, rev: fx.repo.getNode(id).rev, change } });
  await fx.api('/api/core/research/research/step', step('garden', { step: 'hypothesis' }));
  user(() => joinSteps(fx.repo, { kind: 'rests_on', from: 'garden', to: 'gate', why: 'So' }, BY_ME));
  await tell('links', { from: 'secret', about: 'gate', kind: 'contradicts', why: 'It was clay' });
  await again();
  await fx.press('research');
  assert.match(shown(), /“gate” is challenged.\s+Private/);
  await fx.press('research-settle');
  assert.match(shown(), /The reason is private/);
});

test('the buttons that change the research note say so when a private note speaks of it', async (t) => {
  const { fx, again, shown, tell } = await openScreen(t);
  await fx.api('/api/core/research/research/step', {
    method: 'POST',
    body: { id: 'garden', rev: fx.repo.getNode('garden').rev, change: { step: 'thesis' } },
  });
  await tell('links', { from: 'secret', about: 'garden', kind: 'contradicts', why: 'It was clay' });
  await again();
  await fx.press('research');
  assert.match(shown(), /These buttons change the research note, which assistants can read/);
});
