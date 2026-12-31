// Requirements: container_layouts
// The frames of a flip-book in the full view of a drawing (#3402), and from there to the timeline.
import assert from 'node:assert/strict';
import test from 'node:test';
import { framesIn, readFrame } from '../web/ink-frames.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const line = (y) => ({ path_json: [0, 0.5, 1].map((x) => [x, y]), color: '#111111', width: 2, ref_w: 100, ref_h: 50 });
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const at = (x, y, more = {}) => ({
  ...{ clientX: x + 170, clientY: y + 180, pointerId: 1, pointerType: 'mouse', button: 0, ...more },
});

/** A drawing of two lines, at 10 and 40 from the top of an item of 100 by 50, open in the full view. */
async function open(t) {
  const fx = await openRealScreen(t, 'jobs');
  const body = { target_id: 'gate', anchor_space: 'element', strokes: [line(0.2), line(0.8)], kept: { as: 'card', w: 100 } }; // prettier-ignore
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const find = (name) => fx.all().find((el) => el.classList.contains(name));
  find('tk-stage2-body').dispatch('click', { clientX: 40, clientY: 30, pointerType: 'mouse', pointerId: 1, button: 0 });
  await rest(20);
  const views = async (more) => (await fx.api(`${HERE}/view-overrides?${more}`)).view_overrides;
  const part = async () => JSON.parse((await views('owner_id=app:timeline'))[0]?.deltas_json ?? '{}').parts?.[0];
  /** How far down each point of each line is, frame by frame. */
  const frames = async () => {
    const rows = (await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`)).ink_strokes;
    const own = rows.map((one) => JSON.parse(one.path_json).map(([, y]) => Math.round(y * one.ref_h)));
    const all = (await views(`owner_id=app:drawing&target_container_id=${ink.id}`)).map(readFrame).filter(Boolean);
    const later = framesIn(await part()).map((id) => all.find((one) => one.id === id));
    return [own, ...later.map(({ lines }) => lines.map(({ points }) => points.map(([, y]) => Math.round(y))))];
  };
  const pull = async (from, to, more) => {
    const paper = find('tk-ink-paper');
    for (const el of fx.all().filter((one) => one.dataset.nodeId || one === find('tk-ink-sheet'))) {
      Object.assign(el, { offsetWidth: 100, offsetHeight: 50 });
      el.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 70, width: 100, height: 50 });
    }
    paper.dispatch('pointerdown', { ...at(...from, more), target: paper });
    paper.dispatch('pointermove', at(...to, more));
    paper.dispatch('pointerup', at(...to, more));
    await rest();
  };
  const { press: pressFor } = fx;
  const press = async (name) => (await pressFor(name), rest());
  const key = (name, more = {}) => fx.pressKey(name, { ctrlKey: false, ...more });
  const now = () => fx.all().filter((el) => /^frame-\d+$/.test(el.dataset.k ?? '')).map((el) => el.getAttribute('aria-pressed') === 'true'); // prettier-ignore
  await press('ink-full');
  return Object.assign(fx, { ink, find, views, part, frames, pull, press, key, now });
}
const FLAT = [
  [10, 10, 10],
  [40, 40, 40],
];

test('a flip-book is made in the full view, and each pose is changed by itself', async (t) => {
  const fx = await open(t);
  assert.ok(fx.byKey('full-tidy') && fx.byKey('full-split'));
  await fx.press('full-frames');
  assert.deepEqual(
    [await fx.frames(), fx.now()],
    [
      [FLAT, FLAT],
      [false, true],
    ],
  );
  // What is for the whole drawing is not for one pose.
  assert.deepEqual([fx.byKey('full-tidy'), fx.byKey('full-split')], [undefined, undefined]);

  // The end of a line goes, and its start stays.
  await fx.pull([95, 10], [95, 20]);
  assert.deepEqual(await fx.frames(), [FLAT, [[10, 15, 20], FLAT[1]]]);
  // Its middle takes all of it along, once it is picked.
  await fx.pull([50, 40], [50, 40]);
  await fx.pull([50, 40], [50, 30]);
  assert.deepEqual((await fx.frames())[1], [[10, 15, 20], [30, 30, 30]]); // prettier-ignore

  await fx.press('frame-add');
  assert.deepEqual([fx.now(), (await fx.frames())[2]], [[false, false, true], [[10, 15, 20], [30, 30, 30]]]); // prettier-ignore
  await fx.press('frame-1');
  await fx.pull([95, 10], [95, 0]);
  assert.deepEqual((await fx.frames()).map(([first]) => first), [[10, 5, 0], [10, 15, 20], [10, 15, 20]]); // prettier-ignore
  await fx.click(fx.toastButton('Undo'));
  await rest();
  assert.deepEqual((await fx.frames())[0], FLAT);
});

test('without a drag: the arrow keys move a line or one end of it', async (t) => {
  const fx = await open(t);
  await fx.press('full-frames');
  assert.equal(fx.byKey('frame-grip-end'), undefined);
  await fx.pull([50, 10], [50, 10]);
  await fx.press('frame-grip-end');
  fx.find('tk-ink-paper').focus();
  await fx.key('ArrowDown', { shiftKey: true });
  // What is not saved yet is saved before another frame shows.
  await fx.press('frame-1');
  assert.deepEqual(await fx.frames(), [FLAT, [[10, 15, 20], FLAT[1]]]);
});

test('drawing, rubbing out, looks and Delete are for the frame on the paper', async (t) => {
  const fx = await open(t);
  await fx.press('full-frames');
  await fx.press('full-pen');
  await fx.pull([10, 25], [90, 25]);
  assert.deepEqual(
    (await fx.frames()).map((one) => one.length),
    [2, 3],
  );
  await fx.press('full-select');
  await fx.press('full-wide-10');
  const [row] = await fx.views(`owner_id=app:drawing&target_container_id=${fx.ink.id}`);
  assert.deepEqual(readFrame(row).lines.map(({ width }) => width), [10, 10, 10]); // prettier-ignore

  // A line in frame 1 is one of the flip-book from then on.
  await fx.press('frame-1');
  await fx.press('full-pen');
  await fx.pull([10, 30], [90, 30]);
  assert.deepEqual([(await fx.frames()).map((one) => one.length), (await fx.part()).lines.length], [[3, 3], 3]);
  await fx.press('full-select');

  // Its first frame can't become empty, and that would not be a flip-book.
  for (const [n, y] of [10, 40, 30].entries()) {
    await fx.pull([50, y], [50, y], { ctrlKey: n > 0 });
  }
  await fx.press('full-delete');
  assert.equal((await fx.frames())[0].length, 3);
  await fx.key('Escape');
  await fx.press('full-delete');
  assert.equal((await fx.part()).frames.length, 0);
  assert.deepEqual([(await fx.frames()).length, fx.find('tk-frame-strip').hidden], [1, true]);
});

test('preview plays the frames, and the timeline gets them as an effect', async (t) => {
  const fx = await open(t);
  await fx.press('full-frames');
  await fx.press('frame-preview');
  assert.equal(fx.find('tk-ink-full').querySelector('.tk-ink-box').hidden, true);
  await fx.press('frame-preview');
  assert.equal(fx.find('tk-ink-full').querySelector('.tk-ink-box').hidden, false);
  await fx.press('frame-play');
  await rest(100);
  assert.equal(fx.find('tk-ink-full'), undefined);
  const { cues } = await fx.api(`${HERE}/timeline-cues?limit=100`);
  const { ink } = JSON.parse(cues[0].props_json);
  assert.deepEqual([cues.length, cues[0].duration_ms, ink.kind, ink.part], [1, 200, 'flip', (await fx.part()).id]);
  // From the timeline back to the frames, and again. They are on it already.
  await fx.press('tl-frames');
  assert.deepEqual(fx.now(), [true, false]);
  await fx.press('frame-play');
  await rest(100);
  assert.equal((await fx.api(`${HERE}/timeline-cues?limit=100`)).cues.length, 1);
});

test('a flip shows one frame at a time, with other effects on it, and its settings are saved', async (t) => {
  const fx = await open(t);
  await fx.press('full-frames');
  await fx.pull([95, 10], [95, 20]);
  await fx.press('frame-play');
  await rest(100);
  const tl = fx.ws.inner().timeline;
  tl.halt();
  const lines = (name) => fx.all().filter((el) => el.dataset[name] && el.getAttribute('points'));
  // The first frame is the drawing as it is, and stays there faintly while it is selected. Each later one is a copy.
  const isOwn = (el) => !['is-tl-undrawn', 'is-tl-faint'].some((name) => el.classList.contains(name));
  const isCopied = (el) => Boolean(el.nextElementSibling?.classList.contains('is-ink-effect'));
  const seen = () => [lines('drawing').filter(isOwn).length, lines('frameLine').filter(isCopied).length];
  tl.jump(50);
  assert.deepEqual(seen(), [2, 0]);
  tl.jump(150);
  assert.deepEqual(seen(), [0, 2]);
  tl.jump(250);
  assert.deepEqual(seen(), [2, 0], 'the second round');

  const saved = async () => {
    const [cue] = (await fx.api(`${HERE}/timeline-cues?limit=100`)).cues;
    const { ink } = JSON.parse(cue.props_json);
    return [cue.duration_ms, ink.repeat, ink.speed, ink.way, ink.back];
  };
  const pick = async (key, value) => {
    const el = fx.byKey(`tl-flip-${key}`);
    el.value = String(value);
    await el.onchange();
    await rest(80);
  };
  // What it plays is chosen again, because the playhead went somewhere else.
  if (!fx.byKey('tl-flip-speed')) await fx.press(fx.all().find((el) => el.dataset.k?.startsWith('tl-chip-')).dataset.k);
  await pick('rounds', 6);
  assert.deepEqual((await saved()).slice(0, 2), [100, 6], 'the bar stays as long as it was');
  await fx.press('tl-flip-slower');
  assert.deepEqual((await saved()).slice(0, 2), [200, 3]);
  await pick('speed', 'steady');
  await pick('rounds', 5);
  assert.deepEqual((await saved()).slice(0, 3), [200, 5, 'steady'], 'more rounds take longer');
  await pick('pose', 200);
  assert.equal((await saved())[0], 400);
  await pick('way', 'back');
  assert.equal((await saved())[3], 'back');
  await pick('way', 'both');
  assert.deepEqual((await saved()).slice(4), [true]);
});
