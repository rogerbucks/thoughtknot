// Requirements: container_layouts
// The zoom of a note: how it is chosen, what is kept, and that the note itself never changes (#3398).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const plain = { ctrlKey: false };
const treeOf = (fx) => fx.all().find((el) => el.classList.contains('tk-tree-host'));
const scrollOf = (fx) => fx.all().find((el) => el.classList.contains('tk-note-scroll'));
const zoomOf = (fx) => Number(treeOf(fx).style.zoom || 1);
const optionsIn = (fx) =>
  fx.db.db
    .prepare('SELECT deltas_json AS d FROM view_overrides WHERE deleted_at IS NULL')
    .all()
    .map(({ d }) => JSON.parse(d));

/** The test's document has no sizes, so these say how large the note and the screen are. */
function measureAs(fx, { note, screen }) {
  Object.assign(treeOf(fx), { offsetWidth: note[0], offsetHeight: note[1] });
  Object.assign(scrollOf(fx), { offsetWidth: screen[0], offsetHeight: screen[1] });
}

test('the keys and the buttons zoom, and zooming out keeps the width that the note was drawn in', async (t) => {
  const fx = await openRealScreen(t);
  await fx.pressKey('-', plain);
  assert.ok(zoomOf(fx) < 1);
  assert.equal(treeOf(fx).style.width, `${zoomOf(fx) * 100}%`);
  await fx.pressKey('0', plain);
  assert.deepEqual([zoomOf(fx), treeOf(fx).style.width], [1, '']);
  await fx.pressKey('+', plain);
  assert.ok(zoomOf(fx) > 1);
  assert.equal(treeOf(fx).style.width, '', 'larger words wrap again');
  await fx.press('zoom');
  assert.equal(fx.isOpen('zoom'), true);
  await fx.press('zoom-200');
  assert.equal(zoomOf(fx), 2);
  assert.match(fx.panel('zoom'), /Now 200%/);
  assert.deepEqual(optionsIn(fx), [], 'nothing is saved');
});

test('typing a number in a title does not zoom', async (t) => {
  const fx = await openRealScreen(t);
  fx.byKey('title').focus();
  Object.assign(fx.byKey('title'), { isContentEditable: true });
  await fx.pressKey('+', plain);
  assert.equal(zoomOf(fx), 1);
});

test('all of a note fits on the screen, and words are not made larger for that', async (t) => {
  const fx = await openRealScreen(t);
  measureAs(fx, { note: [1000, 2000], screen: [1000, 1000] });
  await fx.pressKey('1', plain);
  assert.ok(zoomOf(fx) <= 0.5 && zoomOf(fx) > 0.49);
  await fx.pressKey('2', plain);
  assert.equal(zoomOf(fx), 1);
  measureAs(fx, { note: [1000, 300], screen: [1000, 1000] });
  await fx.pressKey('1', plain);
  assert.equal(zoomOf(fx), 1);
  measureAs(fx, { note: [1000, 90_000], screen: [1000, 1000] });
  await fx.pressKey('1', plain);
  assert.equal(zoomOf(fx), 0.25);
});

test('a large canvas is shown whole, and zooming goes on from there', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  await rest();
  measureAs(fx, { note: [1000, 10_000], screen: [1000, 1000] });
  await fx.pressKey('1', plain);
  const whole = zoomOf(fx);
  assert.ok(whole > 0.09 && whole <= 0.1, String(whole));
  await fx.pressKey('-', plain);
  assert.ok(zoomOf(fx) < whole, String(zoomOf(fx)));
  await fx.pressKey('+', plain);
  assert.ok(zoomOf(fx) < 0.12, String(zoomOf(fx)));
  for (let i = 0; i < 12; i += 1) await fx.pressKey('-', plain);
  assert.equal(zoomOf(fx), 0.05);
});

test('a note opens at the zoom that is kept for it, and Undo takes that back', async (t) => {
  const fx = await openRealScreen(t, 'garden', { width: 1190 });
  await fx.press('zoom');
  await fx.press('zoom-150');
  await fx.press('zoom-keep-now');
  await rest();
  assert.deepEqual(optionsIn(fx)[0].zoom, { desktop: 1.5 });
  assert.equal(fx.isOpen('zoom'), true);
  assert.match(fx.panel('zoom'), /Open at 150%/);
  await fx.press('zoom-75');
  await fx.press('zoom-keep-now');
  await rest();
  assert.deepEqual(optionsIn(fx)[0].zoom, { desktop: 1.5 }, 'the row says 150%, so it keeps that');
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(optionsIn(fx), []);
  await fx.press('zoom-keep-fit');
  await rest();
  assert.deepEqual(optionsIn(fx)[0].zoom, { desktop: 'fit' });
});

test('a note that is opened starts at its own zoom, and others at 100%', async (t) => {
  const fx = await openRealScreen(t);
  await fx.press('zoom');
  await fx.press('zoom-150');
  await fx.press('zoom-keep-now');
  await rest();
  // This one has not been open yet, so nothing here remembers a zoom for it.
  fx.db.db.prepare("UPDATE view_overrides SET target_container_id = 'jobs' WHERE deleted_at IS NULL").run();
  await fx.ws.load();
  await fx.press('zoom-200');
  await fx.ws.focusContainer('jobs');
  assert.equal(zoomOf(fx), 1.5);
  await fx.ws.focusContainer('allotment');
  assert.equal(zoomOf(fx), 1);
  await fx.ws.focusContainer('garden');
  assert.equal(zoomOf(fx), 2, 'for now, it is as the user left it');
});

test('an assistant’s window zooms, and keeps nothing', async (t) => {
  const fx = await openRealScreen(t, 'garden', { assistant: true });
  await fx.press('zoom');
  await fx.press('zoom-150');
  await fx.press('zoom-keep-now');
  await rest();
  assert.equal(zoomOf(fx), 1.5);
  assert.deepEqual(optionsIn(fx), []);
});

test('while the wheel turns or two fingers move only the picture is stretched, and the note is zoomed once after', async (t) => {
  const fx = await openRealScreen(t);
  const tree = treeOf(fx);
  const at = { clientX: 50, clientY: 40, preventDefault() {} };
  const turn = (more) => scrollOf(fx).dispatch('wheel', { ...at, ...more });
  for (let i = 0; i < 3; i += 1) turn({ ctrlKey: true, deltaY: -20 });
  assert.equal(zoomOf(fx), 1);
  const [, scale] = tree.style.transform.match(/scale\((.+)\)/);
  assert.ok(Number(scale) > 1.2, scale);
  await rest(260);
  assert.deepEqual([zoomOf(fx), tree.style.transform], [Number(scale), '']);
  // Scrolling on is the end of it as well.
  turn({ ctrlKey: true, deltaY: 60 });
  turn({ deltaY: 60 });
  assert.equal(tree.style.transform, '');
  const was = zoomOf(fx);
  assert.ok(was < Number(scale));
  const fingers = (far) => ({ ...at, touches: [at, { clientX: 50 + far, clientY: 40 }] });
  scrollOf(fx).dispatch('touchstart', fingers(100));
  scrollOf(fx).dispatch('touchmove', fingers(150));
  assert.equal(zoomOf(fx), was);
  scrollOf(fx).dispatch('touchend', { ...at, touches: [] });
  assert.ok(Math.abs(zoomOf(fx) - was * 1.5) < 0.01);
});

test('a pinch that Safari on a Mac tells of zooms once, when it is over', async (t) => {
  const fx = await openRealScreen(t);
  const pinch = (name, scale) => scrollOf(fx).dispatch(name, { clientX: 50, clientY: 40, scale, preventDefault() {} });
  pinch('gesturestart', 1);
  pinch('gesturechange', 1.3);
  pinch('gesturechange', 1.5);
  assert.equal(zoomOf(fx), 1);
  assert.match(treeOf(fx).style.transform, /scale\(1\.5\)/);
  pinch('gestureend', 1.5);
  assert.deepEqual([zoomOf(fx), treeOf(fx).style.transform], [1.5, '']);
});

test('a letter in the search over all notes draws the list again and not the note, unless that has tabs', async (t) => {
  const fx = await openRealScreen(t);
  const type = async (text) => {
    const input = fx.all().find((el) => el.getAttribute?.('aria-label') === 'Search query');
    Object.assign(input, { value: text });
    input.oninput();
    await rest(0);
  };
  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const old = root();
  await type('seeds');
  assert.match(fx.panel('search'), /seeds/);
  await rest(360);
  assert.ok(root() === old);
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'tabs' });
  await fx.ws.load();
  const tabs = root();
  await type('gate');
  assert.ok(root() === tabs, 'not yet');
  await rest(360);
  assert.ok(root() !== tabs);
});
