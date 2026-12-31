// Requirements: #3345
// The name of a moment and the words of a sound are never lost (#3497): not without a connection, not when a save is
// refused, and not when the app closes. With the real vault and the real screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listViewOverrides, updateViewOverride } from '../src/core-repo-crud.mjs';
import { capture } from '../web/note-files.js';
import { addSound } from '../web/note-timeline-sounds.js';
import { buildCapturePlan, extractCaptureItems } from '../web/uxin-capture-and-tabs.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(isSo, what) {
  for (let i = 0; i < 300; i += 1) {
    if (await isSo()) return;
    await wait();
  }
  assert.fail(`never: ${what}`);
}
const down = () => {
  throw new TypeError('Failed to fetch');
};
const refuse = (method) => {
  if (method !== 'GET') throw Object.assign(new Error('The disk is full.'), { status: 507 });
};
const sign = (fx) => fx.byKey('save-sign').getAttribute('aria-label');
const shown = (fx) =>
  fx
    .all()
    .map((el) => el._text)
    .join(' ');
const rowOf = (fx) => listViewOverrides(fx.repo.studioDb, { ownerId: 'app:timeline' })[0];
/** What the vault holds, not what the screen thinks. */
const stored = (fx) => {
  const row = rowOf(fx);
  return JSON.parse(row?.deltas_json ?? '{}');
};
const nameIn = (fx) => stored(fx).moments?.at(-1).name;
const wordsIn = (fx) => Object.values(stored(fx).sounds ?? {})[0]?.words;

function type(fx, key, words) {
  const box = fx.byKey(key);
  box.value = words;
  box.oninput();
  return box;
}

/** The app closes: nothing that this screen still wants to do reaches the vault. */
async function close(fx) {
  fx.before = down;
  fx.ws.inner().kept.forget('research');
  await wait(50);
}

async function withMoment(t) {
  const fx = await open(t, 'garden');
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'), 'the timeline is there');
  fx.ws.inner().timeline.player.seek(3000);
  await fx.press('tl-add-moment');
  await until(() => fx.byKey('tl-moment-name'), 'a moment is there');
  return fx;
}

async function withSpeech(t) {
  const fx = await open(t, 'garden');
  const ctx = fx.ws.inner();
  const make = ctx.doc.createElement.bind(ctx.doc);
  ctx.doc.createElement = (tag) => {
    const el = make(tag);
    if (tag !== 'audio') return el;
    // Every file lasts nine seconds here.
    Object.defineProperty(el, 'src', {
      get: () => 'talk',
      set() {
        setTimeout(() => el.ondurationchange?.(), 0);
      },
    });
    return Object.assign(el, { duration: 9, currentTime: 0, volume: 1, play: async () => {}, pause() {} });
  };
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'), 'the timeline is there');
  const bytes = Buffer.from('ID3\x04\0\0\0\0\0\0bell', 'latin1');
  const items = extractCaptureItems({ files: [{ name: 'Talk.mp3', type: 'audio/mpeg', size: bytes.length, bytes }] });
  const [node] = await capture(ctx, buildCapturePlan({ containerId: 'garden', defaultTopic: 'garden', items }));
  await fx.press('tl-sounds');
  await addSound(ctx, ctx.timeline, node, 'speech');
  await until(() => fx.byKey('tl-sound-words'), 'the box for its words is there');
  return fx;
}

test('the name of a moment is typed without a connection: it stays, and is saved when there is one again', async (t) => {
  const fx = await withMoment(t);
  fx.before = down;
  type(fx, 'tl-moment-name', 'Prices').onchange();
  await until(() => /Not saved: "Prices"/.test(shown(fx)), 'it says so');
  assert.equal(fx.byKey('tl-moment-name').value, 'Prices', 'and it is still in its box');
  assert.notEqual(nameIn(fx), 'Prices');
  fx.before = null;
  await until(() => nameIn(fx) === 'Prices' && sign(fx) === 'Saved', 'it is saved without a press');
  await until(() => !/Not saved/.test(shown(fx)) && fx.storage.kept.size === 0, 'and nothing waits any more');
});

test('a refused name says why, and can be typed again or let go of', async (t) => {
  const fx = await withMoment(t);
  const before = nameIn(fx);
  fx.before = refuse;
  type(fx, 'tl-moment-name', 'Prices').onchange();
  await until(() => sign(fx) === 'Not saved', 'the sign says so');
  assert.match(shown(fx), /The disk is full/);
  assert.deepEqual(fx.ws.unsavedIn(`${HERE}/`), ['Prices']);
  type(fx, 'tl-moment-name', 'Costs');
  assert.deepEqual(fx.ws.unsavedIn(`${HERE}/`), ['Costs'], 'what is typed now counts');
  // Typed back to what it was: nothing is left to save.
  type(fx, 'tl-moment-name', before).onblur();
  assert.deepEqual([fx.ws.unsavedIn(`${HERE}/`).length, /Not saved: /.test(shown(fx))], [0, false]);
  type(fx, 'tl-moment-name', 'Costs').onchange();
  await until(() => /Not saved: "Costs"/.test(shown(fx)), 'the next one is refused too');
  fx.before = null;
  await fx.press(fx.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')).dataset.k);
  await until(() => nameIn(fx) === 'Costs' && sign(fx) === 'Saved', 'Try again saves it');
  assert.doesNotMatch(shown(fx), /Not saved: /, 'and its line goes');
});

test('the app closes while a name is typed: it is saved when the app opens again', async (t) => {
  const fx = await withMoment(t);
  type(fx, 'tl-moment-name', 'Pri');
  await until(() => fx.storage.kept.size === 1, 'it is kept');
  assert.ok(!/Pri"/.test([...fx.storage.kept].flat().join()), 'nothing readable is left on the disk');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => nameIn(again) === 'Pri', 'it is saved');
  await until(() => again.storage.kept.size === 0 && sign(again) === 'Saved', 'and let go');
});

/** Another window gives the last moment this name. */
function renameElsewhere(fx, name) {
  const row = rowOf(fx);
  const { moments, ...rest } = stored(fx);
  const deltas_json = { ...rest, moments: moments.map((m, i) => (i === moments.length - 1 ? { ...m, name } : m)) };
  updateViewOverride(fx.repo.studioDb, row.id, row.rev, { deltas_json });
}

test('a name that was changed somewhere else meanwhile is not written over until the user says so', async (t) => {
  const fx = await withMoment(t);
  fx.before = down;
  type(fx, 'tl-moment-name', 'Mine').onchange();
  await until(() => /Not saved: "Mine"/.test(shown(fx)), 'it waits');
  renameElsewhere(fx, 'Theirs');
  fx.before = null;
  await until(() => /changed somewhere else meanwhile, to "Theirs"/.test(shown(fx)), 'it says so');
  assert.deepEqual([nameIn(fx), sign(fx)], ['Theirs', 'Not saved']);
  // The app closes: it asks again, and does not count as read.
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => /to "Theirs"/.test(shown(again)), 'it still says so');
  assert.equal(nameIn(again), 'Theirs');
  await again.press(again.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')).dataset.k);
  await until(() => nameIn(again) === 'Mine' && sign(again) === 'Saved', 'now it is saved');
});

test('typing on without a connection does not count as having read what was changed somewhere else', async (t) => {
  const fx = await withMoment(t);
  fx.before = down;
  type(fx, 'tl-moment-name', 'Mine').onchange();
  await until(() => /Not saved: "Mine"/.test(shown(fx)), 'it waits');
  const [line] = [...fx.ws.inner().local.unsaved.values()];
  renameElsewhere(fx, 'Theirs');
  fx.before = null;
  await until(() => /to "Theirs"/.test(shown(fx)), 'it says so');
  fx.before = down;
  type(fx, 'tl-moment-name', 'Mine, longer').onchange();
  await until(() => /Not saved: "Mine, longer"/.test(shown(fx)), 'the newest words wait');
  fx.before = null;
  await until(() => sign(fx) !== 'Offline', 'there is a connection again');
  await wait(100);
  assert.match(shown(fx), /to "Theirs"/, 'and it still asks');
  assert.equal(nameIn(fx), 'Theirs');
  // Let go of while the ones before it are being saved: there is nothing left to try.
  line.drop();
  assert.equal(await line.again(), false);
  assert.equal(nameIn(fx), 'Theirs');
});

test('typing on while the words before are being saved is not taken for a change somewhere else', async (t) => {
  const fx = await withMoment(t);
  type(fx, 'tl-moment-name', 'Pri').onchange();
  type(fx, 'tl-moment-name', 'Prices');
  await until(() => nameIn(fx) === 'Pri', 'the first is saved');
  await until(() => fx.byKey('tl-moment-name').value === 'Prices', 'and the rest is still in the box');
  await wait(50);
  fx.byKey('tl-moment-name').onblur();
  await until(() => nameIn(fx) === 'Prices' && sign(fx) === 'Saved', 'then the rest');
  assert.doesNotMatch(shown(fx), /Not saved: /);
});

test('the words of a sound stay without a connection, also when more is typed meanwhile', async (t) => {
  const fx = await withSpeech(t);
  fx.before = down;
  type(fx, 'tl-sound-words', 'Good morning').onchange();
  await until(() => /Not saved: "Good morning"/.test(shown(fx)), 'it says so');
  type(fx, 'tl-sound-words', 'Good morning, all').onchange();
  await until(() => /Not saved: "Good morning, all"/.test(shown(fx)), 'the newest words count');
  fx.before = null;
  await until(() => wordsIn(fx) === 'Good morning, all' && sign(fx) === 'Saved', 'they are saved');
});

test('words for a sound that is gone stay, to copy or to let go', async (t) => {
  const fx = await withSpeech(t);
  fx.before = down;
  type(fx, 'tl-sound-words', 'Good morning').onchange();
  await until(() => /Not saved: /.test(shown(fx)), 'it says so');
  // It is taken off in another window meanwhile.
  const row = rowOf(fx);
  fx.repo.studioDb.db.prepare('DELETE FROM timeline_tracks WHERE audio_node_id IS NOT NULL').run();
  updateViewOverride(fx.repo.studioDb, row.id, row.rev, { deltas_json: { ...stored(fx), sounds: {} } });
  fx.before = null;
  await until(() => /no longer on the timeline/.test(shown(fx)), 'it says why');
  assert.deepEqual(fx.ws.unsavedIn(`${HERE}/`), ['Good morning']);
});

test('Escape closes the timeline while a name or the words of a sound are typed, and they are saved', async (t) => {
  const fx = await withMoment(t);
  type(fx, 'tl-moment-name', 'Prices');
  // The box goes with the panel, and no browser has to say that it was left.
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(fx.ws.inner().local.timelineOpen, false);
  await until(() => nameIn(fx) === 'Prices' && sign(fx) === 'Saved', 'the name is saved');
  await until(() => fx.storage.kept.size === 0, 'and nothing waits');

  const other = await withSpeech(t);
  type(other, 'tl-sound-words', 'Good morning');
  // The panel is drawn again meanwhile, and what is typed stays in its box and is not saved yet.
  other.ws.inner().timeline.redraw();
  assert.equal(other.byKey('tl-sound-words').value, 'Good morning');
  assert.notEqual(wordsIn(other), 'Good morning');
  other.ws.inner().screen.panels.close();
  await other.pressKey('Escape', { ctrlKey: false });
  other.byKey('tl-sound-words')?.onblur();
  await until(() => wordsIn(other) === 'Good morning' && sign(other) === 'Saved', 'the words are saved');
});

test('a name that is typed while the panel is drawn again waits until its box is left', async (t) => {
  const fx = await withMoment(t);
  const before = nameIn(fx);
  type(fx, 'tl-moment-name', 'Pri');
  fx.ws.inner().timeline.redraw();
  await wait(50);
  assert.deepEqual([fx.byKey('tl-moment-name').value, nameIn(fx)], ['Pri', before]);
  // Nothing more is typed in the new box, and it goes too.
  await fx.pressKey('Escape', { ctrlKey: false });
  await until(() => nameIn(fx) === 'Pri' && sign(fx) === 'Saved', 'it is saved');
});
