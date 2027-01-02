// Requirements: #3345
// Presenting a note by the moments of its timeline and as a tour, by keyboard, by touch and by itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { effectStops } from '../web/note-show-effects.js';
import { fitIn } from '../web/note-show-view.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const MOMENTS = [
  { id: 'a', at: 0, name: 'Start' },
  { id: 'b', at: 1000, name: 'Diary', see: 'diary' },
  { id: 'c', at: 3000, name: 'Jobs', see: 'jobs' },
  { id: 'd', at: 5000, name: 'End' },
];
const until = async (isSo) => {
  for (let i = 0; i < 400 && !(await isSo()); i += 1) await new Promise((r) => setTimeout(r, 5));
  assert.ok(await isSo());
};

async function withMoments(t) {
  const fx = await openRealScreen(t);
  const post = (at, body) => fx.api(`${HERE}${at}`, { method: 'POST', body });
  await post('/timelines', { id: 'tour', container_id: 'garden', name: 'Tour' });
  const row = {
    track_id: 'tour',
    target_node_id: 'diary',
    at_ms: 1000,
    props_json: { fx: { v: 1, id: 'f', name: 'appear' } },
  };
  const props = (opacity) => ({ ...row.props_json, opacity });
  await post('/timeline-cues/change', {
    create: [
      { ...row, duration_ms: 0, props_json: props(0) },
      { ...row, duration_ms: 800, props_json: props(1) },
    ],
  });
  const deltas_json = { v: 1, unit: 'click', moments: MOMENTS };
  await post('/view-overrides', {
    target_container_id: 'garden',
    owner_id: 'app:timeline',
    persistence: 'saved',
    deltas_json,
  });
  await fx.ws.load();
  t.after(() => fx.ws.inner().show.stop());
  const at = () => fx.all().find((el) => el.classList.contains('tk-show-count'))?._text;
  const key = (name) => fx.pressKey(name, { ctrlKey: false });
  return Object.assign(fx, { at, key, player: fx.ws.inner().timeline.player });
}

test('the note itself is not among what is hidden while it is presented', async (t) => {
  const fx = await withMoments(t);
  let at = fx.ws.inner().ui.scroll;
  while (at.parentNode !== fx.ws.inner().hostEl) at = at.parentNode;
  const css = fs.readFileSync(new URL('../web/note-show.css', import.meta.url), 'utf8');
  const [, kept] = /\.tk-note-screen\.is-show\s*> :not\(([^)]*)\)/.exec(css);
  const names = kept.split(',').map((one) => one.trim().slice(1));
  assert.ok(names.some((name) => at.classList.contains(name)), at.className); // prettier-ignore
});

test('Moments shows the whole note, then plays from one moment to the next, by keyboard', async (t) => {
  const fx = await withMoments(t);
  await fx.press('present');
  await fx.press('present-moments');
  assert.equal(fx.at(), '1 of 5');
  await fx.key('ArrowRight');
  assert.deepEqual([fx.at(), fx.player.currentTimeMs < 1000], ['2 of 5', true]);
  // A press while it still plays shows how it ends, and the next one goes on.
  await fx.key('ArrowRight');
  assert.deepEqual([fx.at(), fx.player.currentTimeMs, fx.player.playing], ['2 of 5', 980, false]);
  await fx.key('ArrowRight');
  assert.equal(fx.at(), '3 of 5');
  fx.player.tick(9000);
  assert.deepEqual([fx.player.currentTimeMs, fx.player.playing], [2980, false]);
  await fx.key('ArrowLeft');
  assert.deepEqual([fx.at(), fx.player.currentTimeMs, fx.player.playing], ['2 of 5', 980, false]);
  await fx.key('Home');
  assert.equal(fx.at(), '1 of 5');
  await fx.key('Escape');
  assert.equal(fx.ws.inner().show.isOn(), false);
  assert.equal(fx.ws.inner().hostEl.classList.contains('is-show'), false);
  assert.equal(fx.all().filter((el) => el.classList.contains('is-show-dim')).length, 0);
});

test('Effects needs no moments: a press plays the next one, and how it goes on is kept', async (t) => {
  const fx = await withMoments(t);
  const create = [[2000, 500], [2300, 700], [4000, 1000]].map(([at_ms, duration_ms]) => ({ track_id: 'tour', target_node_id: 'jobs', at_ms, duration_ms, props_json: { opacity: 0.5 } })); // prettier-ignore
  await fx.api(`${HERE}/timeline-cues/change`, { method: 'POST', body: { create } });
  await fx.ws.load();
  const { show, timeline: tl } = fx.ws.inner();
  assert.deepEqual(effectStops(tl.data, 'effect').map(({ to }) => to), [1800, 3000, 5000]); // prettier-ignore
  assert.deepEqual(effectStops(tl.data, 'effect').map(({ near }) => near), ['diary', 'jobs', 'jobs']); // prettier-ignore
  assert.deepEqual(effectStops(tl.data, 'all'), [{ id: null, near: null, from: 0, to: 5000 }]);
  await fx.press('present');
  await fx.press('present-speed-2');
  await fx.press('present-loop');
  await until(() => !show.isKeeping && tl.data.deltas.present?.loop);
  assert.deepEqual(tl.data.deltas.present, { by: 'effect', auto: false, loop: true, speed: 2 });
  await fx.press('present-effects');
  assert.deepEqual([fx.at(), fx.player.speed], ['1 of 4', 2]);
  await fx.key('ArrowRight');
  await fx.key('ArrowRight');
  assert.deepEqual([fx.at(), fx.player.currentTimeMs, fx.player.playing], ['2 of 4', 1800, false]);
  await fx.key('ArrowRight');
  await fx.key('ArrowRight');
  assert.equal(fx.player.currentTimeMs, 3000);
  // A change while presenting keeps the place, and is only for this time.
  await fx.press('show-set');
  await fx.press('present-shows-all');
  assert.deepEqual([fx.at(), fx.player.currentTimeMs], ['1 of 2', 3000]);
  await fx.press('present-shows-effect');
  assert.equal(fx.at(), '3 of 4');
  show.stop();
  assert.deepEqual([fx.player.speed, tl.data.deltas.present.by], [1, 'effect']);
});

test('Tour goes to each item and dims the others, and a press never opens or selects one', async (t) => {
  const fx = await withMoments(t);
  await fx.press('present');
  await fx.press('present-tour');
  assert.equal(fx.at(), '1 of 3');
  await fx.key('ArrowRight');
  const isDim = (id) =>
    fx
      .all()
      .find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'))
      .classList.contains('is-show-dim');
  assert.deepEqual([isDim('jobs'), isDim('diary')], [false, true]);
  await fx.key('ArrowRight');
  assert.deepEqual([isDim('jobs'), isDim('diary')], [true, false]);
  assert.equal(await fx.key('ArrowRight'), true);
  assert.equal(fx.at(), '3 of 3');
  // The keys of the note, such as the ones for zoom, do nothing meanwhile.
  await fx.key('e');
  assert.equal(fx.ws.getActiveContainerId(), 'garden');
});

test('Tour goes to an item in its own place, not to where the words of another item show it too', async (t) => {
  const fx = await withMoments(t);
  const { ui, doc } = fx.ws.inner();
  const [jobs, diary] = ['jobs', 'diary'].map((id) =>
    fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root')),
  );
  const inWords = doc.createElement('div');
  inWords.className = 'tk-embed';
  const copy = doc.createElement('div');
  copy.className = diary.className;
  copy.dataset.nodeId = 'diary';
  inWords.append(copy);
  jobs.append(inWords);
  const all = [...ui.treeHost.querySelectorAll('[data-node-id]')];
  assert.ok(all.indexOf(copy) > -1 && all.indexOf(copy) < all.indexOf(diary), 'the copy comes first on the page');
  fx.ws.inner().show.start('tour');
  await fx.key('ArrowRight');
  await fx.key('ArrowRight');
  const isDim = (el) => el.classList.contains('is-show-dim');
  assert.deepEqual([fx.at(), isDim(jobs), isDim(diary)], ['3 of 3', true, false]);
});

test('by itself it goes on after a while, can be paused, and starts again when it should', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.timers.reset();
  const fx = await withMoments(t);
  const show = fx.ws.inner().show;
  // Chosen before it starts.
  await fx.press('present');
  await fx.press('present-auto');
  await fx.press('present-loop');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  fx.ws.inner().screen.panels.close();
  show.start('tour');
  t.mock.timers.tick(5000);
  assert.equal(show.at, 1);
  show.pause(true);
  t.mock.timers.tick(60_000);
  assert.equal(show.at, 1);
  show.pause(false);
  t.mock.timers.tick(5000);
  assert.equal(show.at, 2);
  t.mock.timers.tick(5000);
  assert.equal(show.at, 0);
  // Stopped in the middle of a moment, nothing goes on.
  show.set({ how: 'moments' });
  show.go(2);
  assert.equal(fx.player.playing, true);
  show.go(3);
  fx.player.tick(100);
  assert.deepEqual([show.at, fx.player.playing], [3, true]);
  show.stop();
  t.mock.timers.tick(60_000);
  assert.equal(show.isOn(), false);
  t.mock.timers.reset();
});

test('only checked items can be shown, and undoing the timeline while presenting it stops', async (t) => {
  const fx = await withMoments(t);
  await fx.press('present');
  await fx.press('present-tour');
  await fx.press('show-set');
  await fx.press('present-checked');
  assert.equal(fx.all().filter((el) => el.classList.contains('is-show-out')).length > 0, true);
  fx.ws.inner().show.set({ isOnlyChecked: false, how: 'moments' });
  await fx.api(`${HERE}/timelines/tour`, { method: 'DELETE', body: {} });
  await fx.ws.load();
  await until(() => !fx.ws.inner().show.isOn());
  await fx.press('present');
  assert.equal(Boolean(fx.byKey('present-moments')), false);
});

test('a click or a swipe goes on, a drag with the mouse goes on once, and a link keeps its own press', async (t) => {
  const fx = await withMoments(t);
  await fx.press('present');
  await fx.press('present-tour');
  const { show, ui, screen } = fx.ws.inner();
  const item = fx.all().find((el) => el.dataset.nodeId === 'jobs' && !el.classList.contains('is-root'));
  const send = (type, x, target = item) => fx.pressKey('', { type, target, clientX: x, clientY: 0, ctrlKey: false });
  const drag = async (x) => {
    await send('pointerdown', 200);
    await send('pointerup', 200 + x);
  };
  assert.equal(await send('click', 0), true);
  assert.equal(show.at, 1);
  await drag(-120);
  assert.equal(show.at, 2);
  await drag(120);
  // A mouse sends a click after it.
  await send('click', 0);
  assert.equal(show.at, 1);
  await drag(10);
  await send('click', 0);
  assert.equal(show.at, 2);
  // In a page that starts from the right, the bar is turned around, and so are the arrows and a swipe.
  ui.showBar.ownerDocument = { documentElement: { dir: 'rtl' } };
  await fx.key('ArrowRight');
  assert.equal(show.at, 1);
  await fx.key('ArrowLeft');
  assert.equal(show.at, 2);
  await drag(-120);
  assert.equal(show.at, 1);
  await drag(120);
  assert.equal(show.at, 2);
  delete ui.showBar.ownerDocument;
  show.go(0);
  // An open panel closes first.
  await fx.press('show-set');
  assert.equal(screen.panels.current(), 'present');
  await send('click', 0);
  assert.deepEqual([screen.panels.current() ?? null, show.at], [null, 0]);
  const link = item.appendChild(fx.doc.createElement('a'));
  link.closest = (what) => (what.includes('a[href]') ? link : null);
  assert.equal(await send('click', 0, link), false);
  assert.equal(show.at, 0);
  // So does the play button of a note inside.
  const play = item.appendChild(fx.doc.createElement('button'));
  play.closest = (what) => (what === '.tk-tl-press' ? play : null);
  for (const type of ['pointerdown', 'pointerup', 'click']) assert.equal(await send(type, 0, play), false);
  play.focus();
  for (const key of [' ', 'Enter']) assert.equal(await fx.pressKey(key, { ctrlKey: false }), false);
  assert.equal(show.at, 0);
  // And the button that pauses what moves.
  play.closest = (what) => (what === '.tk-note-still' ? play : null);
  for (const key of [' ', 'Enter']) assert.equal(await fx.pressKey(key, { ctrlKey: false }), false);
  assert.equal(show.at, 0);
  assert.equal(await fx.pressKey('ArrowRight', { ctrlKey: false }), true, 'the other keys still go on');
  assert.equal(ui.scroll.contains(link), true);
});

test('it starts with only checked items when that was chosen before, and the playhead goes back to where it was', async (t) => {
  const fx = await withMoments(t);
  const { show } = fx.ws.inner();
  fx.player.seek(1500);
  await fx.press('present');
  await fx.press('present-checked');
  await fx.press('present-tour');
  assert.ok(fx.all().some((el) => el.classList.contains('is-show-out')));
  show.set({ isOnlyChecked: false, how: 'moments' });
  show.go(3);
  show.stop();
  assert.equal(fx.player.currentTimeMs, 1500);
});

test('when another screen takes its place, the keys belong to that one and presenting ends', async (t) => {
  const fx = await withMoments(t);
  await fx.press('present');
  await fx.press('present-tour');
  const { show } = fx.ws.inner();
  const shown = fx.hostEl.getClientRects;
  fx.hostEl.getClientRects = () => [];
  assert.equal(await fx.key(' '), false);
  assert.equal(show.at, 0);
  show.again();
  assert.equal(show.isOn(), false);
  fx.hostEl.getClientRects = shown;
});

test('an item fills the screen, and a very tall one is shown from its top at a size that can be read', () => {
  const room = { w: 1440, h: 900 };
  const small = fitIn({ x: 0, y: 500, w: 500, h: 100 }, room, { isItem: true });
  assert.equal(small.by, 2.4);
  assert.ok(Math.abs(small.x + 250 * small.by - 720) < 1);
  const tall = fitIn({ x: 0, y: 500, w: 1000, h: 5000 }, room, { isItem: true });
  assert.deepEqual([tall.by, tall.y + 500 * tall.by], [1, 40]);
  const phone = fitIn({ x: 10, y: 0, w: 370, h: 90 }, { w: 390, h: 844 }, { isItem: true });
  assert.ok(phone.by <= 1.6 && phone.x + 10 * phone.by >= 0);
});
