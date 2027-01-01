// proves: note_screen
// Evidence for and against a note, on the note screen with the real routes (#3573).
import assert from 'node:assert/strict';
import test from 'node:test';
import { setSteps } from '../src/research-steps.mjs';
import { joinSteps, linksOf } from '../src/research-links.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { privateClosed } from '../web/note-research-private.js';
import { draftsAt } from '../web/research-drafts.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const turn = (fx, isOn) => writingAs({ kind: 'owner' }, () => setSteps(fx.db, isOn));
async function again(fx) {
  await fx.ws.load();
  await untilQuiet();
}
const line = (fx) => fx.byKey('research')?.getAttribute('aria-label');
const shown = (fx) => fx.panel('research').replace(/\s+/g, ' ');

async function open(t) {
  const fx = await openRealScreen(t);
  turn(fx, true);
  await again(fx);
  const suggest = (kind, from, why) =>
    writingAs({ kind: 'assistant', name: 'Sara' }, () =>
      fx.repo.createEdge(
        { from_id: from, to_id: 'garden', kind, properties_json: why ? { why } : {} },
        { actorKind: 'ai', actorId: 'mcp' },
      ),
    );
  const write = async (words) => {
    const box = fx.byKey('research-why');
    box.value = words;
    box.dispatch('input', {});
    await fx.press('research-save');
    await untilQuiet();
  };
  return { ...fx, fx, suggest, write };
}

test('with the steps off the screen shows nothing of them', async (t) => {
  const fx = await openRealScreen(t);
  await untilQuiet();
  await fx.press('more');
  assert.equal(fx.byKey('research'), undefined);
  assert.equal(fx.byKey('note-research'), undefined);
});

test('the user adds evidence against a note, with a reason, and it shows on both notes', async (t) => {
  const { fx, write } = await open(t);
  assert.equal(line(fx), undefined, 'nothing to say yet');
  await fx.press('more');
  await fx.press('note-research');
  assert.match(shown(fx), /Nothing is joined to this note yet/);
  await fx.press('research-addAgainst');
  await fx.press('research-to-gate');
  assert.match(shown(fx), /How does gate contradict this\?/);
  assert.equal(fx.byKey('research-save').disabled, true, 'a reason is needed');
  await write('It was left open');
  assert.match(fx.said(), /The link to gate was saved/);
  assert.match(line(fx), /0 for · 1 against/);
  await fx.press('research');
  assert.match(shown(fx), /This speaks against the note.*gate.*It was left open/);
  await fx.ws.focusContainer('gate');
  await untilQuiet();
  await fx.press('research');
  assert.match(shown(fx), /This is evidence against.*garden.*It was left open/);
  await fx.press('research-open-' + linksOf(fx.db, 'gate')[0].id);
  await untilQuiet();
  assert.match(line(fx), /1 against/);
});

test('what was typed is there again when the panel was closed', async (t) => {
  const { fx } = await open(t);
  const start = async () => {
    await fx.press('more');
    await fx.press('note-research');
    await fx.press('research-addFor');
    await fx.press('research-to-seeds');
  };
  await start();
  Object.assign(fx.byKey('research-why'), { value: 'Half a thought' }).dispatch('input', {});
  await fx.press('research-close');
  await start();
  assert.equal(fx.byKey('research-why').value, 'Half a thought');
});

test('a suggestion waits until the user agrees, and a link can be changed and taken away', async (t) => {
  const { fx, suggest, write } = await open(t);
  const one = suggest('supports', 'seeds', 'They grew');
  const bare = suggest('contradicts', 'diary', '');
  await again(fx);
  assert.match(line(fx), /^Evidence: 2 to check$/);
  await fx.press('research');
  assert.match(shown(fx), /They grew.*It does not count until you agree/);
  await fx.press(`research-keep-${one.id}`);
  await untilQuiet();
  assert.match(line(fx), /1 for · 0 against · 1 to check/);
  // One without a reason asks for it first.
  await fx.press('research');
  await fx.press(`research-keep-${bare.id}`);
  await write('It says frost');
  assert.match(line(fx), /1 for · 1 against$/);
  await fx.press('research');
  await fx.press(`research-edit-${one.id}`);
  assert.equal(fx.byKey('research-why').value, 'They grew');
  await write('All of them grew');
  await fx.press('research');
  assert.match(shown(fx), /All of them grew/);
  await fx.press(`research-remove-${bare.id}`);
  await untilQuiet();
  assert.match(line(fx), /1 for · 0 against$/);
  await fx.click(fx.toastButton('Undo'));
  await untilQuiet();
  assert.match(line(fx), /1 for · 1 against$/);
});

test('the user says what a note is, how likely it is and how it came out, and what was typed is kept', async (t) => {
  const { fx } = await open(t);
  const type = (words) => Object.assign(fx.byKey('research-text'), { value: words }).dispatch('input', {});
  const send = async () => {
    await fx.press('research-text-save');
    await untilQuiet();
  };
  const press = async (...keys) => {
    for (const key of keys) await fx.press(`research-${key}`);
    await untilQuiet();
  };
  await fx.press('more');
  await fx.press('note-research');
  assert.match(shown(fx), /What is this note\?/);
  await press('step-hypothesis');
  assert.match(line(fx), /^Evidence: Hypothesis · Untested$/);
  assert.match(shown(fx), /Hypothesis · Untested.*Confidence: low\. There is no evidence yet/, 'the panel stays');
  await press('addRefute');
  type('A dry bed');
  await press('text-back', 'addRefute');
  assert.equal(fx.byKey('research-text').value, 'A dry bed', 'what was typed is still there');
  await send();
  assert.match(shown(fx), /What would refute it.*A dry bed/);
  await press('addLikelihood');
  type('Wet years');
  assert.equal(fx.byKey('research-text-save').disabled, true, 'it needs a choice too');
  await press('is-likely');
  await send();
  assert.match(shown(fx), /How likely it is.*Likely\. Wet years/);
  await press('settle', 'is-refuted');
  type('It was dry');
  await send();
  assert.match(line(fx), /Hypothesis · Refuted/);
  assert.match(shown(fx), /Hypothesis · Refuted, .*It was dry.*Earlier.*Likely, .*Wet years/);
  await press('reopen');
  assert.match(line(fx), /Hypothesis · Untested/);
});

test('a thesis is held, then revised in a new note, and the older one says where that is', async (t) => {
  const { fx } = await open(t);
  await fx.press('more');
  await fx.press('note-research');
  for (const key of ['step-thesis', 'hold']) {
    await fx.press(`research-${key}`);
    await untilQuiet();
  }
  assert.match(line(fx), /Thesis · Held/);
  await fx.press('research-revise');
  await untilQuiet();
  assert.match(line(fx), /Thesis · Draft/);
  await fx.press('research');
  await fx.press('research-hold');
  await untilQuiet();
  fx.ws.inner().openNote('garden');
  await again(fx);
  await untilQuiet();
  assert.match(line(fx), /Thesis · Withdrawn/);
  await fx.press('research');
  assert.match(shown(fx), /Revised: \[?garden/);
});

test('a save that is refused shows what is there now, and keeps what was typed for the next try', async (t) => {
  const { fx } = await open(t);
  const change = (rev) => ({ method: 'POST', body: { id: 'garden', rev, change: { step: 'hypothesis' } } });
  await fx.api('/api/core/research/research/step', change(fx.repo.getNode('garden').rev));
  await again(fx);
  await fx.press('research');
  await fx.press('research-settle');
  await fx.press('research-is-refuted');
  const box = fx.byKey('research-text');
  box.value = 'No rain';
  box.dispatch('input', {});
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { title: 'garden now' });
  await fx.press('research-text-save').catch(() => {});
  await untilQuiet();
  assert.match(shown(fx), /Hypothesis · Untested/);
  await fx.press('research-settle');
  assert.equal(fx.byKey('research-text').value, 'No rain');
  await fx.press('research-text-save');
  await untilQuiet();
  assert.match(shown(fx), /Hypothesis · Refuted/);
});

test('what speaks against a note stays under its title until the user answers it, and it can be opened again', async (t) => {
  const { fx, write } = await open(t);
  const press = async (...keys) => {
    for (const key of keys) await fx.press(`research-${key}`);
    await untilQuiet();
  };
  await fx.press('more');
  await fx.press('note-research');
  await press('addAgainst', 'to-gate');
  await write('It was left open');
  assert.match(line(fx), /^Evidence: Challenged · 0 for · 1 against/);
  await press();
  await fx.press('research');
  assert.match(shown(fx), /This speaks against the note.*gate.*It was left open/);
  const [{ id }] = linksOf(fx.db, 'garden');
  await press(`answer-${id}`);
  await press('do-later', 'test-flips');
  assert.match(shown(fx), /it can’t wait/);
  assert.equal(fx.byKey('research-do-later'), undefined);
  assert.equal(fx.byKey('research-mark-save').disabled, true);
  await press('do-keep');
  Object.assign(fx.byKey('research-mark-why'), { value: 'Only once' }).dispatch('input', {});
  await press('mark-back', `answer-${id}`);
  assert.equal(fx.byKey('research-mark-why').value, 'Only once', 'what was typed is still there');
  await press('mark-save');
  assert.match(line(fx), /^Evidence: 0 for · 1 against/);
  assert.match(shown(fx), /Answered.*You kept the note, .*Only once/);
  await press(`again-${id}`);
  assert.match(line(fx), /Challenged/);
});

test('with the steps off again a warning still shows, and nothing else of them', async (t) => {
  const { fx } = await open(t);
  writingAs({ kind: 'owner' }, () =>
    joinSteps(fx.repo, { kind: 'contradicts', from: 'gate', to: 'garden', why: 'It was open' }),
  );
  turn(fx, false);
  await again(fx);
  assert.match(line(fx), /Challenged/);
  await fx.press('research');
  assert.match(shown(fx), /This speaks against the note/);
  assert.doesNotMatch(shown(fx), /What is this note|Add evidence/);
});

test('Review names what speaks against a note and what to look at again, and leads to both sides', async (t) => {
  const { fx } = await open(t);
  writingAs({ kind: 'owner' }, () => {
    joinSteps(fx.repo, { kind: 'contradicts', from: 'gate', to: 'garden', why: 'It was open' });
    joinSteps(fx.repo, { kind: 'rests_on', from: 'diary', to: 'garden', why: 'It is about it' });
  });
  await fx.ws.focusContainer('seeds');
  await untilQuiet();
  await fx.press('review');
  await untilQuiet();
  assert.match(fx.panel('review'), /“gate” speaks against “garden”.*It was open/s);
  await fx.press('review-answer');
  await untilQuiet();
  assert.match(shown(fx), /This speaks against the note/);
  await fx.press(
    'research-answer-' + linksOf(fx.db, 'garden').find((one) => !one.isFrom && one.kind === 'contradicts').id,
  );
  await fx.press('research-do-later');
  await fx.press('research-mark-save');
  await untilQuiet();
  await fx.press('more');
  await fx.press('more-review');
  await untilQuiet();
  assert.match(fx.panel('review'), /Nothing is waiting/, 'once answered, the note above it is fine as well');
});

test('what was typed in a form of the steps is there after the app is opened again, and counts as unsaved', async (t) => {
  const { fx } = await open(t);
  await fx.press('more');
  await fx.press('note-research');
  for (const key of ['step-hypothesis', 'settle', 'is-supported']) {
    await fx.press(`research-${key}`);
    await untilQuiet();
  }
  Object.assign(fx.byKey('research-text'), { value: 'It rained all June' }).dispatch('input', {});
  await untilQuiet();
  assert.ok(fx.ws.unsavedIn('/api/core/research/').includes('It rained all June'));
  assert.ok(![...fx.storage.kept.values()].some((text) => text.includes('rained')), 'nothing readable is kept');
  // As after a switch of workspace: the page is gone, and a new one opens in the same browser.
  fx.ws.inner().kept.forget('research');
  const next = await openRealScreen(t, 'garden', { from: fx });
  await untilQuiet();
  await next.press('research');
  await next.press('research-settle');
  assert.equal(next.byKey('research-text').value, 'It rained all June');
});

test('when Private locks, what was typed for it leaves the memory of the page, and the rest stays', () => {
  const kept = [];
  const ctx = { local: {}, screen: {}, keep: async (zone) => void kept.push(zone) };
  draftsAt(ctx, '/api/core/private/about/').set('a', { text: 'Private reason' });
  draftsAt(ctx, '/api/core/research/').set('b', 'Open reason');
  assert.deepEqual(kept, ['private', 'research'], 'each is kept with the key of its own vault');
  privateClosed(ctx);
  assert.deepEqual([...ctx.local.researchDrafts.values()], ['Open reason']);
});

test('steps turned off elsewhere leave a line in the open panel, and not a blank one', async (t) => {
  const { fx } = await open(t);
  await fx.press('more');
  await fx.press('note-research');
  turn(fx, false);
  await fx.press('research-step-hypothesis');
  await untilQuiet();
  assert.match(shown(fx), /Research steps are off in this workspace/);
});

test('what was typed in a form is there again after a look at Private and back', async (t) => {
  const { fx } = await open(t);
  await fx.press('more');
  await fx.press('note-research');
  for (const key of ['step-hypothesis', 'settle', 'is-supported']) {
    await fx.press(`research-${key}`);
    await untilQuiet();
  }
  Object.assign(fx.byKey('research-text'), { value: 'It rained all June' }).dispatch('input', {});
  await untilQuiet();
  // What the switch to the other notes does: it lets go of all that is about these notes.
  await fx.ws.leaveVault();
  fx.ws.enterVault();
  await fx.ws.load();
  await fx.ws.focusContainer('garden');
  await untilQuiet();
  await fx.press('research');
  await fx.press('research-settle');
  assert.equal(fx.byKey('research-text').value, 'It rained all June');
});

test('an old draft of a reason says when the saved words changed since it was begun', async (t) => {
  const { fx, write } = await open(t);
  await fx.press('more');
  await fx.press('note-research');
  await fx.press('research-addFor');
  await fx.press('research-to-seeds');
  await write('They grew');
  const [link] = linksOf(fx.db, 'garden');
  const edit = async () => {
    await fx.press('research');
    await fx.press(`research-edit-${link.id}`);
  };
  await edit();
  Object.assign(fx.byKey('research-why'), { value: 'They all grew' }).dispatch('input', {});
  await fx.press('research-close');
  writingAs({ kind: 'owner' }, () =>
    fx.db.db
      .prepare('UPDATE edges SET properties_json = ?, rev = rev + 1 WHERE id = ?')
      .run(JSON.stringify({ why: 'Half of them grew' }), link.id),
  );
  await again(fx);
  await edit();
  assert.equal(fx.byKey('research-why').value, 'They all grew');
  assert.match(shown(fx), /saved words changed since you began typing: “Half of them grew”/);
});
