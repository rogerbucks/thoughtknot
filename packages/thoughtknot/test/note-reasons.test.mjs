// How we got here (#3457): the reasons of a note, pressed on the real screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { freezePlace } from '../src/baseline-places.mjs';
import { changesSince } from '../src/place-changes.mjs';
import { ME, openVault, user } from './baseline-vault.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const ai = { actorKind: 'ai', actorId: 'mcp' };
const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for something that is saved in the background. */
async function until(isTrue) {
  for (let i = 0; i < 100 && !isTrue(); i += 1) await wait(20);
}

/** Diary says two things, and has a reason for one of them and one for all of it. */
async function open(t, options) {
  const fx = await openRealScreen(t, 'garden', options);
  const reasons = {
    a: { why: 'You asked for it' },
    b: { words: 'Feed **every** 6 weeks', why: 'The guide says so', from: 'Rose guide', ruled_out: 'Each month' },
    c: { words: 'Gone now', why: 'It was there' },
    d: 'not a reason',
  };
  const content = { note: 'Water twice a week. Feed every 6 weeks.', reasons };
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: content });
  fx.hostEl.clientWidth = 1200;
  await fx.ws.load();
  await wait();
  const { click } = fx;
  const press = async (key) => {
    await click(fx.byKey(key));
    await wait();
  };
  const side = () => fx.all().find((el) => el.classList.contains('tk-note-reasons'));
  const saved = () => JSON.parse(fx.repo.getNode('diary').content_json);
  return Object.assign(fx, { press, side, saved });
}

test('the reasons show beside the note, in its order, and what is no reason is left out', async (t) => {
  const fx = await open(t);
  assert.equal(fx.side().hidden, false);
  const text = fx.words(fx.side());
  assert.match(text, /diary.*You asked for it.*Feed every 6 weeks.*The guide says so.*Rose guide/s);
  assert.match(text, /Gone now.*These words are no longer in the note/s);
  assert.doesNotMatch(text, /not a reason/);
  await fx.press('why-hide');
  assert.equal(fx.side().hidden, true, 'one press turns them off');
  await fx.press('why-where-inside');
  assert.equal(fx.side().hidden, true);
  assert.doesNotMatch(fx.words(fx.hostEl), /The guide says so/);
  await fx.press('why-diary-b');
  assert.match(fx.words(fx.hostEl), /The guide says so/, 'inside the note it opens under its words');
  await fx.press('why-where-beside');
  assert.equal(fx.side().hidden, false);
});

test('the user changes a reason, takes one out and adds one, and the words of the note stay', async (t) => {
  const fx = await open(t);
  const { note } = fx.saved();
  await fx.press('why-change-diary-b');
  fx.byKey('reason-why').value = 'The new guide says so';
  await fx.press('reason-save');
  await until(() => fx.saved().reasons.b.why !== 'The guide says so');
  assert.equal(fx.saved().reasons.b.why, 'The new guide says so');
  assert.equal(fx.saved().reasons.b.ruled_out, 'Each month', 'the rest of it stays');
  await fx.press('why-remove-diary-a');
  await until(() => !fx.saved().reasons.a);
  assert.deepEqual(Object.keys(fx.saved().reasons), ['b', 'c', 'd']);
  await fx.press('note-reason');
  assert.equal(fx.byKey('reason-save').disabled, true, 'a reason says why');
  fx.byKey('reason-why').value = 'All of it is about roses';
  fx.byKey('reason-why').dispatch('input');
  await fx.press('reason-save');
  await until(() => fx.repo.getNode('garden').rev > 1);
  assert.ok(Object.values(JSON.parse(fx.repo.getNode('garden').content_json).reasons).length === 1);
  assert.equal(fx.saved().note, note);
});

test("an assistant's window shows them, and has no way to change them", async (t) => {
  const fx = await open(t, { assistant: true });
  assert.match(fx.words(fx.side()), /The guide says so/);
  for (const key of ['why-change-diary-b', 'why-remove-diary-b', 'why-add', 'note-reason'])
    assert.equal(fx.byKey(key), undefined);
});

test('the review shows what the note says of the words that changed, and not its other reasons', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const reasons = { a: { words: 'Water daily', why: 'It is hot' }, b: { words: 'Prune', why: 'It is July' } };
  const set = (note) =>
    fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note, reasons } }, ai);
  writingAs({ kind: 'owner' }, () => {
    set('Water weekly.\n\nPrune.');
    const { id, fingerprint } = withFingerprint(fx.repo.getNode('diary'));
    checkItems(fx.db, { noteId: 'garden', items: [{ id, fingerprint }] });
  });
  writingAs({ kind: 'assistant', name: 'Sara' }, () => set('Water daily.\n\nPrune.'));
  await fx.ws.load();
  await fx.press('review');
  await wait(100);
  assert.match(fx.panel('review'), /Water.*daily.*It is hot/s);
  assert.doesNotMatch(fx.panel('review'), /No reason was given/);
  assert.doesNotMatch(fx.panel('review'), /It is July/);
  assert.match(fx.panel('review'), /Who wrote this: An assistant.*It is hot/s);
  const [{ note }] = (await fx.api('/api/core/research/review')).changes;
  assert.deepEqual(note.writers.a, { by: 'assistant', who: null });
  assert.deepEqual(note.reasons, reasons, 'they come with the change, as its note may not be on the screen');
});

test('nothing of a reason goes in the box where words are typed', async (t) => {
  const fx = await open(t);
  await fx.press('why-where-inside');
  assert.ok(fx.byKey('why-diary-b'));
  await fx.select('diary');
  await fx.press('item-edit');
  const box = fx.all().find((el) => el.classList.contains('tk-edit-box'));
  assert.ok(box, 'the words are open');
  // A browser shows each line that is typed in an element of its own.
  const line = fx.doc.createElement('div');
  line.classList.add('tk-w-line');
  line.textContent = 'Feed every 6 weeks.';
  box.append(line);
  fx.ws.inner().drawMarks();
  assert.doesNotMatch(fx.words(box), /Why/);
});

test('a reason says who wrote it, from the change log and not from the reason', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.hostEl.clientWidth = 1200;
  const set = (reasons, how) =>
    writingAs(how, () =>
      fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: 'Prune.', reasons } }, how.ctx),
    );
  const me = { kind: 'owner', ctx: { actorKind: 'human' } };
  const sara = { kind: 'assistant', name: 'Sara', ctx: ai };
  const mine = { why: 'It is my rule' };
  const hers = { why: 'I read it', by: 'me', who: 'You' };
  set({ mine }, me);
  set({ mine, hers }, sara);
  const ask = async () => (await fx.api('/api/core/research/reasons?notes=diary')).writers.diary;
  const said = { mine: { by: 'me', who: null }, hers: { by: 'assistant', who: 'Sara' } };
  assert.deepEqual(await ask(), said);
  // The user takes it out and puts it back, and the assistant does that with the user's.
  set({ mine }, me);
  set({ hers }, sara);
  set({ mine, hers }, me);
  assert.deepEqual(await ask(), said);
  await fx.ws.load();
  await wait(100);
  const boxes = fx.all().filter((el) => el.classList.contains('tk-why-one')).map(fx.words); // prettier-ignore
  assert.match(
    boxes.find((text) => text.includes('I read it')),
    /Who wrote this: Sara \(an assistant\)/,
  );
  assert.doesNotMatch(
    boxes.find((text) => text.includes('my rule')),
    /wrote this/,
  );
  // Once the user changes it, it is theirs.
  set({ mine, hers: { why: 'I checked it' } }, me);
  assert.equal((await ask()).hers.by, 'me');
  fx.db.db.exec("DELETE FROM revisions WHERE table_name = 'nodes'");
  assert.equal((await ask()).mine.by, 'unknown');
});

test('what changed since a dated copy also says who wrote a reason', async (t) => {
  const v = openVault(t);
  v.add('plan');
  v.tick('plan');
  const { kept } = user(() => freezePlace(v.db, { note: 'plan' }, ME));
  await v.change('plan', {
    content_json: { kind: 'note', name: 'plan', note: 'Dig', reasons: { a: { why: 'So', from: 'My shed' } } },
  });
  v.tick('plan');
  const { changes } = changesSince(v.db, { note: 'plan', kept });
  assert.deepEqual(changes[0].writers, { a: { by: 'assistant', who: null } });
  assert.equal(changes[0].evidence.a.state, 'outside', 'and what was found of its source');
});

test('two notes with a reason of the same id each open their own', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, {
    content_json: { reasons: { a: { why: 'All of it is roses' } } },
  });
  await fx.ws.load();
  await wait();
  await fx.press('why-where-inside');
  await fx.press('why-diary-a');
  assert.match(fx.words(fx.hostEl), /You asked for it/);
  assert.doesNotMatch(fx.words(fx.hostEl), /All of it is roses/);
});

const type = (fx, key, words) => {
  fx.byKey(key).value = words;
  fx.byKey(key).dispatch('input');
};
const sign = (fx) => fx.words(fx.byKey('save-sign')).trim();

test('a half-written reason is kept when its panel shuts, and the sign says so and opens it', async (t) => {
  const fx = await open(t);
  const { local, screen } = fx.ws.inner();
  await fx.press('why-change-diary-b');
  assert.equal(sign(fx), 'Saved', 'to open it changes nothing');
  type(fx, 'reason-why', 'The new guide');
  assert.equal(sign(fx), 'Not saved yet');
  assert.deepEqual(fx.ws.unsavedIn('/api/core/research/'), ['The new guide']);
  screen.panels.close();
  await fx.press('note-reason');
  assert.equal(fx.byKey('reason-why').value, '', 'another reason has its own words');
  screen.panels.close();
  await fx.press('save-sign');
  assert.equal(screen.panels.current(), 'why');
  assert.equal(fx.byKey('reason-why').value, 'The new guide');
  assert.equal(fx.byKey('reason-from').value, 'Rose guide', 'the rest is as it is saved');
  await fx.press('reason-let-go');
  assert.equal(fx.byKey('reason-why').value, 'The guide says so');
  assert.equal(sign(fx), 'Saved');
  type(fx, 'reason-why', 'The third guide');
  await fx.press('reason-save');
  await until(() => fx.saved().reasons.b.why === 'The third guide' && screen.panels.current() === null);
  assert.deepEqual([local.reasonDrafts.size, sign(fx)], [0, 'Saved']);
});

test('a reason that saves late closes only its own panel, and keeps what was typed since', async (t) => {
  const fx = await open(t);
  const { local, screen } = fx.ws.inner();
  let answer;
  const hold = () => {
    answer = null;
    fx.before = (method) => (method === 'PATCH' ? new Promise((resolve) => (answer = resolve)) : null);
  };
  hold();
  await fx.press('note-reason');
  type(fx, 'reason-why', 'It is about roses');
  void fx.press('reason-save');
  await until(() => answer);
  screen.panels.close();
  await fx.press('more');
  answer();
  await until(() => local.reasonDrafts.size === 0);
  assert.equal(screen.panels.current(), 'more', 'the panel that is open by then stays');
  screen.panels.close();

  hold();
  await fx.press('why-change-diary-b');
  type(fx, 'reason-why', 'One');
  void fx.press('reason-save');
  await until(() => answer);
  type(fx, 'reason-why', 'One and two');
  fx.before = null;
  answer();
  await until(() => fx.saved().reasons.b.why === 'One' && !fx.byKey('reason-save').disabled);
  assert.equal(fx.byKey('reason-why').value, 'One and two');
  assert.equal(sign(fx), 'Not saved yet');
});

test('a second press after a lost answer adds no second reason', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  await fx.press('note-reason');
  type(fx, 'reason-why', 'It is about roses');
  const count = () => Object.keys(JSON.parse(fx.repo.getNode('garden').content_json).reasons ?? {}).length;
  fx.after = (method) => {
    if (method === 'PATCH') throw new Error('Failed to fetch');
  };
  await fx.press('reason-save');
  fx.after = null;
  await until(() => !fx.byKey('reason-save').disabled);
  assert.equal(local.reasonDrafts.size, 1, 'it is kept');
  await fx.press('reason-save');
  await until(() => local.reasonDrafts.size === 0);
  assert.equal(count(), 1);
});

test('the note says beside a reason whether its words are in the source', async (t) => {
  const fx = await open(t);
  const set = (id, content) =>
    fx.repo.updateNode(id, fx.repo.getNode(id).rev, { content_json: { ...JSON.parse(fx.repo.getNode(id).content_json || '{}'), ...content } }); // prettier-ignore
  set('jobs', { note: 'Feed roses every 6 weeks in spring.' });
  set('diary', { reasons: { b: { why: 'So', from: '[Jobs](tk:note/jobs)', quote: 'every 6 weeks in spring' } } });
  await fx.ws.load();
  await until(() => /Found in jobs, which you have not checked yet/.test(fx.words(fx.side())));
});

test('a note without reasons does not ask how wide the screen is when it is drawn', async (t) => {
  const fx = await open(t);
  let asked = 0;
  Object.defineProperty(fx.hostEl, 'clientWidth', { configurable: true, get: () => ((asked += 1), 1200) });
  const timesAsked = async () => {
    asked = 0;
    await fx.ws.load();
    await wait();
    return asked;
  };
  const before = await timesAsked();
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: 'Water twice a week.' } });
  await timesAsked();
  assert.ok((await timesAsked()) < before, 'it would lay out the whole note each time');
});
