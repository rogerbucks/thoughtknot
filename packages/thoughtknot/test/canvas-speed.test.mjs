// Requirements: container_layouts
// What picking up, dragging and letting go of an item may cost (#3538). It counts work and not time, so that a busy
// machine does not fail it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { placeFor } from '../web/item-size.js';
import { boxAt, isSettled, pullTo } from '../web/item-map.js';
import { showAt, showBack, spotOf } from '../web/item-place.js';
import { edgeAndSize, startOf, whileStill } from '../web/ink-on-items.js';
import { onItems } from '../web/ink-under.js';
import { ringsOn } from '../web/note-screen-map-ink.js';
import { dropOnMap } from '../web/note-screen-map-drag.js';
import { mapFor, moveOnMap } from '../web/note-screen-map.js';
import { frameOf } from '../web/note-screen-pictures.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const WEB = new URL('../web/', import.meta.url);
const sheets = readdirSync(WEB)
  .filter((name) => name.endsWith('.css'))
  .map((name) => [name, readFileSync(new URL(name, WEB), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);

test('a drawing looks along its line only for the items that are near it', () => {
  const at = (left, top) => ({ at: { left, top, right: left + 200, bottom: top + 100 } });
  const readsFor = (items) => {
    let reads = 0;
    const line = Array.from({ length: 200 }, (_, i) => [i * 2, 50]);
    const counted = new Proxy(line, {
      get: (all, key) => {
        if (/^\d+$/.test(String(key))) reads += 1;
        return Reflect.get(all, key);
      },
    });
    return { on: onItems([counted], items), reads };
  };
  const near = [at(0, 0), at(250, 0)];
  const far = Array.from({ length: 1000 }, (_, i) => at((i % 20) * 300, 400 + Math.floor(i / 20) * 200));
  const [few, many] = [readsFor(near), readsFor([...near, ...far])];
  assert.deepEqual(few.on, near);
  assert.deepEqual(many.on, near);
  assert.equal(many.reads, few.reads, '1,000 items far away cost nothing more');
});

test('a drawing of more lines gives its items in their own order', () => {
  const [a, b, c] = [0, 300, 600].map((left) => ({ at: { left, top: 0, right: left + 200, bottom: 100 } }));
  const over = (left) => [[left + 20, 50], [left + 90, 50], [left + 180, 50]]; // prettier-ignore
  assert.deepEqual(onItems([over(600), over(0)], [a, b, c]), [a, c]);
  assert.deepEqual(onItems([over(300)], [a, b, c]), [b]);
  assert.deepEqual(onItems([over(900)], [a, b, c]), []);
});

test('where a canvas starts is measured once while only its items get other places', () => {
  let reads = 0;
  const body = {
    ...{ classList: { contains: (name) => name === 'layout-body-spatial' }, offsetTop: 30 },
    get offsetLeft() {
      reads += 1;
      return 12;
    },
  };
  const root = { children: [body], clientLeft: 1, clientTop: 1, offsetWidth: 900, offsetHeight: 700 };
  const inside = whileStill(root, () => [startOf(root), startOf(root), edgeAndSize(root, false).size.width]);
  assert.deepEqual(inside, [[12, 30], [12, 30], 900]); // prettier-ignore
  assert.equal(reads, 1);
  assert.deepEqual([startOf(root), reads], [[12, 30], 2], 'and after that it is measured again');
});

test('no style is about a tag that comes after another tag', () => {
  // Whatever is then put into a page, such as a menu, makes the browser look at every one of those again (#3962).
  for (const [name, css] of sheets)
    for (const [, selector] of css.matchAll(/([^{};]+)\{/g))
      assert.doesNotMatch(selector, /(^|[\s>,(])[a-z]+\s*[+~]\s*[a-z]+(?![\w-])/, `${name}: name them with a class`);
});

test('no style makes the browser look at every item again when one is picked up', () => {
  for (const [name, css] of sheets) {
    assert.doesNotMatch(css, /\.is-dragging \*/, `${name}: name the element instead of *`);
    for (const [, body] of css.matchAll(/\.tk-note-screen\.is-dragging\s*\{([^}]*)\}/g)) {
      assert.doesNotMatch(body, /user-select/, `${name}: every item takes it over from the screen`);
    }
    assert.doesNotMatch(css, /\.is-dragging [^{},]*\.tk-slot[^{},]*:hover/, `${name}: use stays-shut`);
  }
});

test('what is under a dragged item stays shut until it is let go, and no words are selected', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  await fx.ws.load();
  const slots = [...mapFor(fx.ws.inner(), 'garden').children];
  const itemOf = (id) => slots.find((slot) => placeFor(slot)?.child_id === id).children.find((el) => el.dataset.nodeId);
  const [jobs, diary] = ['jobs', 'diary'].map(itemOf);
  const isShut = (el) => el.closest('.tk-slot').classList.contains('stays-shut');
  const selects = async () => {
    let isStopped = false;
    await fx.point('selectstart', diary, { preventDefault: () => (isStopped = true), stopImmediatePropagation() {} });
    return !isStopped;
  };
  assert.equal(await selects(), true);
  await fx.point('pointerdown', jobs);
  await fx.point('pointermove', diary, { clientX: 300, clientY: 300 });
  assert.deepEqual([jobs, diary].map(isShut), [true, true]);
  assert.equal(await selects(), false);
  await fx.point('pointercancel', diary);
  assert.deepEqual([jobs, diary].map(isShut), [false, false]);
  assert.equal(await selects(), true);
});

test('the magnets look only at what is beside an item, and not at all pairs on the canvas', () => {
  const readsFor = (count) => {
    let reads = 0;
    const counted = (box) =>
      new Proxy(box, {
        get: (one, key) => {
          reads += 1;
          return one[key];
        },
      });
    const others = Array.from({ length: count }, (_, i) =>
      counted(boxAt((i % 12) * 300, Math.floor(i / 12) * 220, 240, 140)),
    );
    const first = pullTo(boxAt(303, 1000, 240, 140), others);
    assert.equal(first.box.l, 300);
    const atStart = reads;
    reads = 0;
    pullTo(boxAt(304, 1000, 240, 140), others);
    return { atStart, step: reads };
  };
  const [few, many] = [readsFor(240), readsFor(960)];
  // Four times as many items may cost a little more than four times as much. All pairs would be sixteen times.
  assert.ok(many.atStart < few.atStart * 6, `${few.atStart} and ${many.atStart}`);
  assert.ok(many.step < few.step * 5, `${few.step} and ${many.step}`);
});

test('what lies on what is worked out once, and again after something moved', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const rings = () => ringsOn(ctx, frameOf(ctx.ui), 'spatial');
  const was = rings();
  // Without a drawing there is nothing to look for.
  assert.deepEqual(was, { items: [], rings: [] });
  assert.ok(rings() === was);
  const by = (moving) => moving.map(() => boxAt(700, 900, 200, 100));
  const jobs = ctx.local.nodes.find(({ id }) => id === 'jobs');
  await ctx.screen.run(() => moveOnMap(ctx, { nodes: [jobs], from: 'garden' }, by));
  assert.ok(rings() !== was);
});

/** Lets go of an item `down` pixels further down, as the user does, and gives what was ready to be done. */
async function letGo(t, down = 300) {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const body = mapFor(ctx, 'garden');
  const slot = [...body.children].find((one) => placeFor(one)?.child_id === 'jobs');
  const el = slot.children.find((one) => one.dataset.nodeId);
  const { l, t: top } = spotOf(slot);
  Object.assign(body, {
    offsetWidth: 1000,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
  });
  ctx.ui.scroll.contains = ctx.ui.treeHost.contains = () => true;
  const nodes = ctx.local.nodes.filter(({ id }) => id === 'jobs');
  const drag = { el, maps: new Map(), isFree: true, x: 0, y: 0, copy: { place: () => [l, top + down] } };
  const { choice } = dropOnMap(ctx, { nodes, places: [], from: 'garden' }, drag, el);
  return { fx, ctx, slot, top, choice };
}

test('an item shows where it was let go before it is saved, and has no second shift after that', async (t) => {
  const { ctx, slot, top, choice } = await letGo(t);
  const moved = choice.show();
  assert.equal(slot.style.translate, '0px 300px');
  assert.equal(moved.get('jobs').t, top + 300);
  assert.equal(ctx.ui.itemBar.style.visibility, 'hidden');
  await ctx.screen.run(choice.run);
  assert.equal(slot.style.translate, '');
  assert.equal(ctx.ui.itemBar.style.visibility, '');
  const now = [...mapFor(ctx, 'garden').children].find((one) => placeFor(one)?.child_id === 'jobs');
  assert.equal(spotOf(now).t, top + 300);
});

test('an item on its way stays where it was let go when the note is drawn again meanwhile', async (t) => {
  const { ctx, top, choice } = await letGo(t);
  choice.show();
  ctx.renderStage();
  const now = () => [...mapFor(ctx, 'garden').children].find((one) => placeFor(one)?.child_id === 'jobs');
  assert.equal(now().style.translate, '0px 300px');
  await ctx.screen.run(choice.run);
  assert.equal(now().style.translate || '', '');
  assert.equal(spotOf(now()).t, top + 300);
});

test('an item that could not be saved goes back to where it was', async (t) => {
  const { ctx, slot, top, choice } = await letGo(t);
  choice.show();
  const api = ctx.userApi;
  ctx.userApi = () => async () => {
    throw new Error('No connection');
  };
  await ctx.screen.run(choice.run);
  ctx.userApi = api;
  assert.equal(slot.style.translate, '');
  assert.equal(spotOf(slot).t, top);
  // One that is not shown elsewhere is left alone, such as one that a key moves.
  slot.style.translate = '5px 0px';
  showBack([slot]);
  assert.equal(slot.style.translate, '5px 0px');
  showAt(slot, { l: 0, t: 0 });
  showBack([slot]);
  assert.equal(slot.style.translate, '');
});

test('after a move the closed More menu is filled when a row of it is asked for', async (t) => {
  const { ctx, choice } = await letGo(t);
  // The first one gives all items a place, so all of it is drawn.
  await ctx.screen.run(choice.run);
  assert.equal(ctx.screen.isMoreOld, false);
  const nodes = ctx.local.nodes.filter(({ id }) => id === 'jobs');
  await ctx.screen.run(() => moveOnMap(ctx, { nodes, from: 'garden' }, () => [boxAt(700, 900, 200, 100)]));
  assert.equal(ctx.screen.isMoreOld, true);
  ctx.screen.fill.more();
  assert.equal(ctx.screen.isMoreOld, false);
});

test('an item that is let go in its own place shows nothing as on its way', async (t) => {
  const { choice } = await letGo(t, 0);
  assert.equal(choice.show, undefined);
  assert.equal(choice.run(), undefined);
});

test('letting go through the real handlers shows it at once, and putting it back before the save is saved too', async (t) => {
  const { fx, ctx, slot, top } = await letGo(t);
  await ctx.screen.run(() =>
    moveOnMap(ctx, { nodes: ctx.local.nodes.filter(({ id }) => id === 'jobs'), from: 'garden' }, (moving) =>
      moving.map(spotOf),
    ),
  );
  const body = mapFor(ctx, 'garden');
  const now = [...body.children].find((one) => placeFor(one)?.child_id === 'jobs');
  const el = now.children.find((one) => one.dataset.nodeId);
  Object.assign(body, {
    offsetWidth: 1000,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
  });
  assert.ok(slot);
  ctx.ui.treeHost.animate = () => {};
  const at = { clientX: 20, clientY: 20, ctrlKey: false };
  await fx.point('pointerdown', el, at);
  await fx.point('pointermove', el, { ...at, clientY: 320 });
  const going = fx.point('pointerup', el, { ...at, clientY: 320 });
  assert.match(now.style.translate, /^-?\d+px -?\d+px$/);
  assert.equal(ctx.local.glide ?? null, null, 'it is there, so it does not glide there');
  await going;
  // While it is on its way, its old place is another place.
  showAt(now, { l: spotOf(now).l, t: spotOf(now).t + 300 });
  const nodes = ctx.local.nodes.filter(({ id }) => id === 'jobs');
  const { l, t: y } = spotOf(now);
  const drag = { el, maps: new Map(), isFree: true, x: 0, y: 0, copy: { place: () => [l, y] } };
  const { choice } = dropOnMap(ctx, { nodes, places: [], from: 'garden' }, drag, el);
  assert.equal(typeof choice.show, 'function');
  assert.ok(top >= 0);
});

test('boxes that had room still have it after a few moved, and that is known without looking at every pair', () => {
  const was = Array.from({ length: 1000 }, (_, i) => boxAt((i % 20) * 300, Math.floor(i / 20) * 200, 200, 100));
  const with5 = (box) => was.map((one, i) => (i === 5 ? box : one));
  assert.equal(isSettled(was, was), true);
  assert.equal(isSettled(with5(boxAt(0, 20_000, 200, 100)), was), true);
  assert.equal(isSettled(with5(boxAt(650, 50, 200, 100)), was), false, 'it is over another one now');
  assert.equal(isSettled(was.slice(1), was), false);
  assert.equal(isSettled(was, null), false);
});

test('after a move the bars, the side bar and the other items stay as they are', async (t) => {
  const { ctx, choice } = await letGo(t);
  await ctx.screen.run(choice.run);
  const body = mapFor(ctx, 'garden');
  const slots = [...body.children].filter(placeFor);
  const jobs = slots.find((one) => placeFor(one).child_id === 'jobs');
  const wrote = new Set();
  for (const slot of slots)
    slot.style = new Proxy(slot.style, {
      set: (style, key, value) => (wrote.add(slot), Reflect.set(style, key, value)),
    });
  const parts = () => [ctx.ui.toolbar, ctx.side.list, ctx.ui.phoneBar].flatMap(({ children }) => [...children]);
  const before = parts();
  const nodes = ctx.local.nodes.filter(({ id }) => id === 'jobs');
  await ctx.screen.run(() => moveOnMap(ctx, { nodes, from: 'garden' }, () => [boxAt(700, 900, 200, 100)]));
  assert.deepEqual([spotOf(jobs).l, spotOf(jobs).t], [700, 900]);
  assert.ok(slots.length > 1 && wrote.size === 1 && wrote.has(jobs), 'only the one that moved');
  assert.ok(before.length > 0 && parts().every((one, i) => one === before[i]));
});

test('the bar of the item follows once the move shows, unless all of it was drawn meanwhile', async (t) => {
  const { ctx, choice } = await letGo(t);
  await ctx.screen.run(choice.run);
  const frames = [];
  globalThis.requestAnimationFrame = (run) => frames.push(run);
  t.after(() => delete globalThis.requestAnimationFrame);
  const nodes = ctx.local.nodes.filter(({ id }) => id === 'jobs');
  const move = (x) => ctx.screen.run(() => moveOnMap(ctx, { nodes, from: 'garden' }, () => [boxAt(x, 900, 200, 100)]));
  const settle = () => new Promise((done) => setTimeout(done, 30));
  let times = 0;
  const { drawMarks } = ctx;
  ctx.drawMarks = (...all) => ((times += 1), drawMarks(...all));
  await move(700);
  assert.equal(times, 0);
  for (const run of frames.splice(0)) run();
  await settle();
  assert.equal(times, 1);
  await move(900);
  ctx.renderStage();
  times = 0;
  for (const run of frames.splice(0)) run();
  await settle();
  assert.equal(times, 0, 'that has drawn it already');
});
