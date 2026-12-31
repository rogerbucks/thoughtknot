// Requirements: #3588
// A timeline that plays on a click: its button on the note, playing, pausing, and the note as it always looks after it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (isSo) => {
  for (let i = 0; i < 400 && !isSo(); i += 1) await rest();
  assert.ok(isSo());
};
const isSeen = (fx, key) => {
  const el = fx.byKey(key);
  return Boolean(el && !el.hidden && !el.parentNode.hidden);
};

/** A note whose timeline has one effect of a second, and is closed. */
async function start(t) {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add-timeline');
  await until(() => fx.byKey('tl-play'));
  await fx.select('diary');
  await fx.press('tl-fx-dim');
  const tl = () => fx.ws.inner().timeline;
  await until(() => tl().data.cues.length > 0);
  tl().halt();
  const choose = async (starts) => {
    await fx.press('tl-set');
    await fx.press(`tl-starts-${starts}`);
    await until(() => tl().data.starts === starts);
  };
  return { ...fx, tl, choose, close: () => fx.press('tl-close'), looks: () => tl().shown.size };
}

test('the button is there only when it was chosen, and only while the panel is closed', async (t) => {
  const fx = await start(t);
  await fx.close();
  assert.equal(isSeen(fx, 'tl-press'), false, 'not by itself');
  await fx.press('tl-open');
  await fx.choose('press');
  assert.equal(isSeen(fx, 'tl-press'), false, 'the panel has its own');
  await fx.close();
  assert.equal(isSeen(fx, 'tl-press'), true);
  await fx.ws.load();
  assert.equal(isSeen(fx, 'tl-press'), true, 'it is kept with the note');
  await fx.press('tl-open');
  await fx.choose('bar');
  await fx.close();
  assert.equal(isSeen(fx, 'tl-press'), false);
});

test('a click plays on the note, a second one pauses, and Stop gives the note back', async (t) => {
  const fx = await start(t);
  await fx.choose('press');
  await fx.close();
  await fx.press('tl-press');
  const { player } = fx.tl();
  assert.equal(player.playing, true);
  assert.deepEqual([isSeen(fx, 'tl-press'), isSeen(fx, 'tl-press-hold')], [false, true]);
  assert.equal(isSeen(fx, 'tl-close'), false, 'the panel stays closed');
  player.seek(200);
  assert.ok(fx.looks() > 0);
  await fx.press('tl-press-hold');
  assert.equal(player.playing, false);
  assert.ok(fx.looks() > 0, 'it stands still where it was');
  assert.equal(fx.byKey('tl-press').getAttribute('aria-label'), 'Play on');
  await fx.press('tl-press-stop');
  assert.deepEqual([fx.looks(), player.currentTimeMs, isSeen(fx, 'tl-press-stop')], [0, 0, false]);
});

test('at the end the note is itself again, also when the panel is opened or another note is', async (t) => {
  const fx = await start(t);
  await fx.choose('press');
  await fx.close();
  const { player } = fx.tl();
  await fx.press('tl-press');
  player.seek(player.until);
  player.pause();
  assert.ok(fx.looks() > 0, 'the last look can be seen for a moment');
  await rest(1600);
  assert.equal(fx.looks(), 0);
  assert.equal(isSeen(fx, 'tl-press'), true);

  await fx.press('tl-press');
  await fx.press('tl-open');
  assert.deepEqual([player.playing, player.currentTimeMs, isSeen(fx, 'tl-press-hold')], [false, 0, false]);
});

test('the first click plays from the start, wherever the panel left the playhead', async (t) => {
  const fx = await start(t);
  await fx.choose('press');
  const { player } = fx.tl();
  player.seek(300);
  await fx.close();
  await fx.press('tl-press');
  assert.ok(player.playing && player.currentTimeMs < 200, `it began at ${player.currentTimeMs}`);
  player.seek(400);
  await fx.press('tl-press-hold');
  await fx.press('tl-press');
  assert.ok(player.playing && player.currentTimeMs >= 400, 'after a pause it goes on from there');
  fx.tl().halt();
});
