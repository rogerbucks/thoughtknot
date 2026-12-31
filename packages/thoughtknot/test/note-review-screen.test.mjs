// The review and the history, pressed on the real screen against the real change log (#3457, #3509).
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ai = { actorKind: 'ai', actorId: 'mcp' };

/** Garden with ticked notes, and what an assistant did to them since. */
async function open(t, changes, options) {
  const fx = await openRealScreen(t, 'garden', options);
  writingAs({ kind: 'owner' }, () => {
    const items = ['gate', 'seeds', 'diary'].map((id) => withFingerprint(fx.repo.getNode(id)));
    checkItems(fx.db, { noteId: 'garden', items: items.map(({ id, fingerprint }) => ({ id, fingerprint })) });
  });
  for (const [id, title, why] of changes) {
    const who = { kind: 'assistant', name: 'Sara', why, job: 'Spring' };
    writingAs(who, () => fx.repo.updateNode(id, fx.repo.getNode(id).rev, { title }, ai));
  }
  await fx.ws.load();
  const title = (id) => fx.repo.getNode(id).title;
  // A decision is sent, and then what waits is read again.
  const { click } = fx;
  const act = async (el) => {
    await click(el);
    await wait(40);
  };
  return Object.assign(fx, { click: act, press: (key) => act(fx.byKey(key)), title, button: () => fx.byKey('review') });
}

test('one change shows at a time, with its reason, and the next one opens by itself', async (t) => {
  const fx = await open(t, [
    ['gate', 'Green gate', 'It was painted'],
    ['seeds', 'Old seeds', null],
  ]);
  assert.match(fx.words(fx.button()), /Review 2 changes/);
  await fx.press('review');
  const seen = [];
  for (const press of ['keep', 'undo']) {
    const text = fx.panel('review');
    assert.equal(/gate/.test(text) && /seeds/.test(text), false, 'never two at once');
    assert.match(text, /Until you decide/);
    seen.push(text);
    await fx.press(`review-${press}`);
  }
  assert.match(seen.join(' '), /1 of 2/);
  assert.match(
    seen.find((text) => /gate/.test(text)),
    /Why: It was painted.*part of: Spring.*Sara/s,
  );
  assert.match(
    seen.find((text) => /seeds/.test(text)),
    /No reason was given/,
  );
  assert.match(fx.panel('review'), /Nothing is waiting for you/);
  assert.equal(fx.button(), undefined, 'the button goes when nothing waits');
  const isGateFirst = /gate/.test(seen[0]);
  assert.deepEqual(
    [fx.title('gate'), fx.title('seeds')],
    isGateFirst ? ['Green gate', 'seeds'] : ['gate', 'Old seeds'],
  );
});

test('what was kept can be opened again from the message, and one can be put off', async (t) => {
  const fx = await open(t, [
    ['gate', 'Green gate'],
    ['seeds', 'Old seeds'],
  ]);
  await fx.press('review');
  const first = fx.panel('review');
  await fx.press('review-menu');
  await fx.press('review-later');
  assert.notEqual(/gate/.test(fx.panel('review')), /gate/.test(first));
  assert.match(fx.words(fx.button()), /Review 2 changes/, 'putting it off decides nothing');
  await fx.press('review-keep');
  assert.match(fx.words(fx.button()), /Review 1 change/);
  await fx.click(fx.toastButton('Undo'));
  assert.match(fx.words(fx.button()), /Review 2 changes/);
});

test('a link opens the review at the change that it names', async (t) => {
  const fx = await open(t, [
    ['gate', 'Green gate'],
    ['seeds', 'Old seeds'],
  ]);
  const { changes } = await fx.api('/api/core/research/review');
  for (const { id, note } of changes) {
    await fx.ws.focusContainer('garden', `review:${id}`);
    await wait(40);
    assert.ok(fx.isOpen('review'));
    assert.match(fx.panel('review'), new RegExp(note.title));
  }
});

test('the history is searched and filtered, and a change in it is put back', async (t) => {
  const fx = await open(t, [['gate', 'Green gate', 'It was painted']]);
  await fx.press('more-history');
  assert.match(fx.panel('history'), /Checked "gate"|Checked/);
  const find = fx.byKey('history-find');
  find.value = 'painted';
  find.oninput();
  await wait(350);
  assert.match(fx.panel('history'), /to "Green gate"/);
  assert.doesNotMatch(fx.panel('history'), /Checked/);
  await fx.press('history-filter');
  await fx.press('history-by-me');
  assert.match(fx.panel('history'), /No change fits that/);
  await fx.press('history-by-assistant');
  await fx.click(fx.all().find((el) => el.classList.contains('tk-hist-head')));
  assert.match(fx.panel('history'), /Why: It was painted/);
  await fx.press('history-back');
  assert.equal(fx.title('gate'), 'gate');
});

test('nobody but the user can read what waits or decide it', async (t) => {
  const fx = await open(t, [['gate', 'Green gate']]);
  for (const [at, options] of [
    ['review', {}],
    ['history', {}],
    ['review/finish', { method: 'POST', body: {} }],
  ])
    await assert.rejects(fx.assistant(`/api/core/research/${at}`, options));
  assert.equal((await fx.assistant('/api/core/research/steps')).waiting, undefined);
});

test('all of a new reason shows, and "no source" only when the note names none', async (t) => {
  /** What the review says after an assistant wrote this in a note. */
  const see = async (note, reasons) => {
    const fx = await open(t, []);
    writingAs({ kind: 'assistant', name: 'Sara' }, () => {
      const node = fx.repo.getNode('gate');
      const content_json = { ...JSON.parse(node.content_json), note, reasons };
      fx.repo.updateNode('gate', node.rev, { content_json }, ai);
    });
    await fx.ws.load();
    await fx.press('review');
    return fx.panel('review');
  };
  const text = await see('Paint it green', {
    a: { words: 'Paint it green', why: 'It lasts longer', affects: 'The fence has to match' },
    b: { why: 'All of the garden is green', ruled_out: 'Blue fades in the sun' },
    ...Object.fromEntries(['c', 'd', 'e'].map((id) => [id, { words: 'green', why: `Reason ${id}` }])),
  });
  for (const said of [
    'It lasts longer',
    'The fence has to match',
    'All of the garden',
    'Blue fades',
    'Reason c',
    'Reason e',
  ]) {
    assert.match(text, new RegExp(said));
  }
  assert.equal(text.split('It lasts longer').length, 2, 'and once');
  assert.match(text, /Confidence: low/, 'over all of them');
  assert.doesNotMatch(text, /No source was given for these words/);

  const ofAll = { a: { why: 'x', from: 'The packet' } };
  assert.doesNotMatch(
    await see('Sow in March', ofAll),
    /No source was given for these words/,
    'a reason about all of it counts',
  );
  assert.match(await see('It rained', {}), /No source was given for these words/);
});

test('a new name is no claim that needs a source', async (t) => {
  const fx = await open(t, [['gate', 'Green gate']]);
  await fx.press('review');
  assert.doesNotMatch(fx.panel('review'), /No source was given/);
});
