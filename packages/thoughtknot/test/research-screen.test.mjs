// proves: note_screen
// Evidence for and against a note, on the note screen with the real routes (#3573).
import assert from 'node:assert/strict';
import test from 'node:test';
import { setSteps } from '../src/research-steps.mjs';
import { linksOf } from '../src/research-links.mjs';
import { writingAs } from '../src/who-writes.mjs';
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
  assert.match(shown(fx), /Against this.*gate.*It was left open/);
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
