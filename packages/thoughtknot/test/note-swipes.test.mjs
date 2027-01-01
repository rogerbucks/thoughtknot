// Swipes (#3851): what each does in the real screen, and where there is none.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };

async function start(t, { width = 390, look = {}, prefs = null } = {}) {
  const before = globalThis.window;
  globalThis.window = { ...before, __TK_UI_PREFS__: { getPrefs: () => prefs ?? {}, subscribe() {} } };
  const style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = (el) => ({
    overflowX: el.aside ? 'auto' : 'visible',
    touchAction: el.owns ? 'none' : 'auto',
  });
  t.after(() => Object.assign(globalThis, { window: before, getComputedStyle: style }));
  const fx = await openRealScreen(t, 'garden', { area: true, width });
  const add = (name, at) =>
    fx.repo.createViewOverride(
      {
        ...{ target_container_id: 'jobs', owner_id: 'app:view', persistence: 'saved', name },
        deltas_json: { v: 1, at, layout: 'flow', ...look },
      },
      ME,
    );
  const views = [add('One', 1), add('Two', 2)];
  await fx.ws.load();
  fx.ws.inner().openNote('jobs');
  await untilQuiet();
  const { ui, screen, doc } = fx.ws.inner();
  Object.assign(doc.defaultView, { innerWidth: width, getComputedStyle: () => ({ direction: fx.direction ?? 'ltr' }) });
  const swipe = async (el, from, to, { ms = 200, fingers = 1, target = el } = {}) => {
    const touch = ([clientX, clientY]) => ({ clientX, clientY });
    el.dispatch('touchstart', { touches: Array(fingers).fill(touch(from)), target, timeStamp: 0 });
    el.dispatch('touchend', { touches: [], changedTouches: [touch(to)], target, timeStamp: ms });
    await untilQuiet();
  };
  const open = () =>
    fx.all().find((el) => el.classList.contains('tk-view') && el.classList.contains('is-open')).dataset.view;
  return Object.assign(fx, { ui, screen, swipe, view: open, views: views.map((one) => one.id) });
}
const [LEFT, RIGHT] = [
  [
    [300, 300],
    [150, 310],
  ],
  [
    [100, 300],
    [250, 290],
  ],
];

test('a swipe sideways over a note goes to the view beside this one, and stops at the last', async (t) => {
  const fx = await start(t);
  const { scroll } = fx.ui;
  await fx.press(`view-${fx.views[0]}`);
  await fx.swipe(scroll, ...LEFT);
  assert.equal(fx.view(), fx.views[1]);
  await fx.swipe(scroll, ...LEFT);
  assert.equal(fx.view(), fx.views[1]);
  await fx.swipe(scroll, ...RIGHT);
  assert.equal(fx.view(), fx.views[0]);
  fx.direction = 'rtl';
  await fx.swipe(scroll, ...RIGHT);
  assert.equal(fx.view(), fx.views[1], 'from right to left the next one is at the other side');
});

test('a scroll, a slow drag, two fingers, the edge and a wide table are no swipe', async (t) => {
  const fx = await start(t);
  const { scroll } = fx.ui;
  await fx.press(`view-${fx.views[0]}`);
  await fx.swipe(scroll, [300, 300], [200, 400]);
  await fx.swipe(scroll, ...LEFT, { ms: 900 });
  await fx.swipe(scroll, ...LEFT, { fingers: 2 });
  await fx.swipe(scroll, [385, 300], [200, 300]);
  Object.assign(scroll, { aside: true, scrollWidth: 900, clientWidth: 390 });
  await fx.swipe(scroll, ...LEFT);
  assert.equal(fx.view(), fx.views[0]);
});

test('a held item that is dragged sideways is no swipe', async (t) => {
  const fx = await start(t);
  const { scroll } = fx.ui;
  await fx.press(`view-${fx.views[0]}`);
  const item = fx.all().find((el) => el.dataset.nodeId === 'gate' && !el.classList.contains('is-root'));
  const touch = (clientX) => ({ touches: [{ clientX, clientY: 300 }], target: item });
  const finger = { pointerType: 'touch', clientY: 300 };
  const drag = async () => {
    scroll.dispatch('touchstart', { ...touch(300), timeStamp: 0 });
    await fx.point('pointerdown', item, { ...finger, clientX: 300 });
    await new Promise((resolve) => setTimeout(resolve, 380));
    await fx.point('pointermove', item, { ...finger, clientX: 150 });
    scroll.dispatch('touchmove', { ...touch(150), timeStamp: 450 });
    await fx.point('pointerup', item, { ...finger, clientX: 150 });
    const end = { touches: [], changedTouches: touch(150).touches, target: item, timeStamp: 500 };
    scroll.dispatch('touchend', end);
    await untilQuiet();
  };
  await drag();
  assert.equal(fx.view(), fx.views[0]);
  await fx.swipe(scroll, ...LEFT);
  assert.equal(fx.view(), fx.views[1], 'and the next one is a swipe again');
});

test('what goes by the finger itself, such as a chosen drawing and its eraser, is no swipe', async (t) => {
  const fx = await start(t);
  const { scroll, inkBox } = fx.ui;
  await fx.press(`view-${fx.views[0]}`);
  inkBox.owns = true;
  await fx.swipe(scroll, ...LEFT, { target: inkBox });
  assert.equal(fx.view(), fx.views[0]);
});

test('there is none while the user types or has words selected', async (t) => {
  const fx = await start(t);
  await fx.press(`view-${fx.views[0]}`);
  const { local, doc } = fx.ws.inner();
  const none = async () => {
    await fx.swipe(fx.ui.scroll, ...LEFT);
    assert.equal(fx.view(), fx.views[0]);
    await fx.swipe(fx.ui.phoneBar, [100, 800], [110, 650]);
    assert.equal(fx.screen.panels.current(), null);
  };
  local.cellEdit = {};
  await none();
  local.cellEdit = null;
  doc.defaultView.getSelection = () => 'some words';
  await none();
  doc.defaultView.getSelection = () => '';
  await fx.swipe(fx.ui.phoneBar, [100, 800], [110, 650]);
  assert.equal(fx.screen.panels.current(), 'navigate');
});

for (const layout of ['fold', 'calendar', 'pivot'])
  test(`a swipe goes on from a ${layout}, which is only read`, async (t) => {
    const fx = await start(t, { look: { layout } });
    await fx.press(`view-${fx.views[0]}`);
    await fx.swipe(fx.ui.scroll, ...LEFT);
    assert.equal(fx.view(), fx.views[1]);
  });

for (const layout of ['spatial', 'board', 'overview'])
  test(`there is no swipe to another view on a ${layout}`, async (t) => {
    const fx = await start(t, { look: { layout } });
    await fx.press(`view-${fx.views[0]}`);
    await fx.swipe(fx.ui.scroll, ...LEFT);
    assert.equal(fx.view(), fx.views[0]);
  });

test('on a phone, up on the bar opens Navigate and down on the top of a panel closes it', async (t) => {
  const fx = await start(t);
  await fx.swipe(fx.ui.phoneBar, [100, 800], [110, 650]);
  assert.equal(fx.screen.panels.current(), 'navigate');
  const top = fx.all().find((el) => el.classList.contains('tk-nm-navigate')).children[0];
  const host = fx.ws.inner().hostEl;
  await fx.swipe(host, [100, 400], [110, 600], { target: fx.ui.scroll });
  assert.equal(fx.screen.panels.current(), 'navigate', 'only by its top');
  await fx.swipe(host, [100, 400], [110, 600], { target: top });
  assert.equal(fx.screen.panels.current(), null);
});

test('they can be turned off', async (t) => {
  const fx = await start(t, { prefs: { swipes: false } });
  await fx.press(`view-${fx.views[0]}`);
  await fx.swipe(fx.ui.scroll, ...LEFT);
  assert.equal(fx.view(), fx.views[0]);
  await fx.swipe(fx.ui.phoneBar, [100, 800], [110, 650]);
  assert.equal(fx.screen.panels.current(), null);
});
