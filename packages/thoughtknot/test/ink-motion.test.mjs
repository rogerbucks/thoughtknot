// Requirements: container_layouts
// Lines that move by themselves (#3402): what is drawn for each, that they never change the line, and the one pause button.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { drawMoving, moversIn, redrawn, roundOf } from '../web/ink-motion.js';
import { ProgressiveRenderer } from '../web/container-renderer.js';
import { bindMotion } from '../web/note-motion.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { isPen, lengthOf, readPen } from '../web/ink-style.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));
const STRAIGHT = Array.from({ length: 21 }, (_, i) => [i * 10, 50]);

test('nothing comes by more than three times in a second, however short or fast', () => {
  for (const pace of ['slow', 'medium', 'fast', undefined]) {
    for (const far of [1, 5, 20, 400]) {
      for (const move of ['flow', 'arrows']) assert.ok(roundOf(move, pace, far) >= 334, `${move} ${pace} ${far}`);
    }
    // One round of a wobble shows three takes.
    assert.ok(roundOf('wobble', pace) / 3 >= 334 && roundOf('pulse', pace) >= 334);
  }
  assert.ok(roundOf('flow', 'fast', 100) < roundOf('flow', 'medium', 100));
});

test('a wobble stays near the line, is the same each time, and is not the line itself', () => {
  for (const width of [1, 4, 60]) {
    const [one, two] = [1, 2].map((take) => redrawn(STRAIGHT, width, take));
    assert.deepEqual(one, redrawn(STRAIGHT, width, 1));
    assert.notDeepEqual(one, two);
    for (const [x, y] of [...one, ...two]) assert.ok(x > -4 && x < 204 && Math.abs(y - 50) <= 3.1, `${x} ${y}`);
    assert.ok(lengthOf(one) < 230);
  }
});

test('a pen can move, and what is not known is refused', () => {
  assert.ok(isPen({ move: 'flow', pace: 'slow', course: 'back' }));
  assert.ok(!isPen({ move: 'jump' }));
  assert.deepEqual(readPen({ move: 'still', pace: 'medium', course: 'on' }), {});
});

async function open(t, pen) {
  const fx = await openRealScreen(t, 'jobs');
  const stroke = { path_json: STRAIGHT.map(([x, y]) => [x / 200, y / 100]), color: '#111111', width: 4, ref_w: 100, ref_h: 50, pen }; // prettier-ignore
  const body = { target_id: 'gate', anchor_space: 'element', strokes: [stroke], kept: { as: 'card', w: 100 } };
  await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  await rest();
  const by = (name) => fx.all().filter((el) => el.classList.contains(name));
  const isGoing = () => by('tk-note-middle')[0].classList.contains('is-in-motion');
  return Object.assign(fx, { by, isGoing, line: () => fx.all().find((el) => el.dataset.drawing) });
}

test('each way to move draws its own, and the line in the page stays as it is', async (t) => {
  const plain = (await open(t, {})).line().getAttribute('points');
  const seen = {};
  for (const [move, name] of Object.entries({
    flow: 'is-ink-flow',
    arrows: 'is-ink-arrow',
    wobble: 'is-ink-wobble',
    pulse: 'is-ink-pulse',
  })) {
    // prettier-ignore
    const fx = await open(t, { move, course: 'back' });
    assert.equal(fx.line().getAttribute('points'), plain);
    seen[move] = fx.by(name).length;
    assert.equal(fx.byKey('motion').getAttribute('aria-label'), 'Pause what moves');
    assert.equal(fx.by('is-ink-moving').length, 1);
  }
  assert.deepEqual(seen, { flow: 1, arrows: 1, wobble: 3, pulse: 1 });
});

test('one button pauses all of it, and is only there when something moves', async (t) => {
  const still = await open(t, {});
  assert.ok(still.by('tk-note-still')[0].hidden);
  assert.equal(still.byKey('motion'), undefined, 'and then the command palette has none either');
  const fx = await open(t, { move: 'flow' });
  assert.deepEqual([fx.by('tk-note-still')[0].hidden, fx.isGoing()], [false, true]);
  await fx.press('motion');
  assert.deepEqual([fx.isGoing(), fx.byKey('motion').getAttribute('aria-label')], [false, 'Play what moves']);
  await fx.ws.load();
  await rest();
  assert.equal(fx.isGoing(), false, 'also after the page is drawn again');
  await fx.press('motion');
  assert.equal(fx.isGoing(), true);
});

test('the button comes also when the items of a long note come late', async (t) => {
  const fx = await open(t, { move: 'flow' });
  const { run } = ProgressiveRenderer.prototype;
  t.mock.method(ProgressiveRenderer.prototype, 'run', function late(onDone, onChunk) {
    return run.call(this, (stats) => setTimeout(() => onDone(stats), 300), onChunk);
  });
  const isHidden = () => fx.by('tk-note-still')[0].hidden;
  await fx.ws.load();
  await rest(110);
  assert.equal(isHidden(), true, 'nothing is there yet');
  await rest(400);
  assert.equal(isHidden(), false);
});

test('it starts paused when the device asks for less movement', async () => {
  for (const matches of [true, false]) {
    const doc = makeFakeDoc();
    doc.defaultView = { matchMedia: (query) => ({ matches: matches && query.includes('reduce') }) };
    const [middle, stageBody] = [doc.createElement('div'), doc.createElement('div')];
    const line = doc.createElement('div');
    line.className = 'is-ink-moving';
    stageBody.append(line);
    const ctx = { doc, local: {}, ui: { middle, stageBody } };
    bindMotion(ctx);
    ctx.lookForMotion();
    await rest();
    assert.deepEqual([middle.classList.contains('is-in-motion'), ctx.ui.motionHost.hidden], [!matches, false]);
  }
});

test('what has nothing to move is not counted', () => {
  const box = (names, move, fill) => ({ classList: { contains: (name) => names.split(' ').includes(name) }, dataset: { lookBoxMove: move, lookBoxFill: fill } }); // prettier-ignore
  const count = (...all) => moversIn({ querySelectorAll: () => all.map((one) => box(...one)) }).length;
  assert.equal(count(['tk-element', 'pulse'], ['tk-container', 'border'], ['tk-element', 'drift', 'dots']), 3);
  assert.equal(count(['tk-row', 'pulse'], ['tk-container is-root', 'border'], ['tk-element', 'still']), 0);
  assert.equal(count(['tk-element', 'drift', 'none'], ['tk-element look-ground', 'drift', 'dots']), 0);
  // An outline that is hidden has no arrows along it.
  const round = Array.from({ length: 21 }, (_, i) => [50 + 40 * Math.cos(i / 3.18), 50 + 40 * Math.sin(i / 3.18)]);
  const draw = (pen) => drawMoving(makeFakeDoc(), round, { pen, width: 4, paint: '#111111' });
  const pen = { fill: 'sky', rim: 'hidden' };
  assert.deepEqual(['arrows', 'flow', 'wobble', 'pulse'].map((move) => draw({ ...pen, move }).classList.contains('is-ink-moving')), [false, false, false, true]); // prettier-ignore
  assert.ok(draw({ fill: 'sky', move: 'arrows' }).classList.contains('is-ink-moving'));
});

test('it moves only in the note that is open, and never in print', () => {
  const css = fs.readFileSync(new URL('../web/note-motion.css', import.meta.url), 'utf8');
  const starts = [...css.matchAll(/([^{}]*)\{[^{}]*animation(?:-name)?: tk-/g)].map(([, by]) => by.trim());
  assert.equal(starts.length, 8);
  for (const by of starts) assert.match(by, /\.tk-note-middle\.is-in-motion\s/);
  assert.match(css, /@media print \{[\s\S]*animation-name: none !important/);
  // What stops all movement for a device that asks for that leaves it to the button here.
  const names = [...css.matchAll(/is-in-motion\s+(\.is-ink-\w+|\[data-look-box-move='\w+'\])/g)].map(
    ([, name]) => name,
  );
  assert.equal(new Set(names).size, 7);
  for (const file of ['ui-access.css', 'styles.css']) {
    const all = fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
    const rules = [...all.matchAll(/([^{}]*)\{[^{}]*animation: none !important/g)].map(([, by]) => by);
    assert.ok(rules.length > 0, file);
    for (const by of rules.flatMap((one) => one.split(/,\s*(?=:not|\*)/)))
      for (const name of names) assert.ok(by.includes(name), `${file} ${name} ${by}`);
  }
});

test('an item moves with its style, a role or the note can set that, and the pause button is there for it', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const style = { 'box.move': 'pulse', 'box.pace': 'slow' };
  const place = fx.db.db.prepare("SELECT * FROM placements WHERE child_id = 'gate'").get();
  const { style: _style, ...props } = JSON.parse(place.properties_json || '{}');
  await fx.api(`${HERE}/placements/${place.id}`, { method: 'PATCH', body: { expected_rev: place.rev, patch: { properties_json: { ...props, style } } } }); // prettier-ignore
  await fx.ws.load();
  await rest();
  const its = fx.all().filter((el) => el.dataset.lookBoxMove);
  assert.deepEqual(its.map((el) => [el.dataset.nodeId, el.dataset.lookBoxMove, el.dataset.lookBoxPace]), [['gate', 'pulse', 'slow']]); // prettier-ignore
  assert.equal(fx.all().find((el) => el.classList.contains('tk-note-still')).hidden, false);
  // The choices that say nothing by themselves are not there.
  await fx.select('gate');
  await fx.press('item-style');
  await fx.press('style-box');
  assert.ok(fx.byKey('style-box.pace-fast'));
  assert.equal(fx.byKey('style-box.move-drift'), undefined, 'without a pattern there is nothing to drift');
  await fx.press('style-box.fill-stripes');
  await rest();
  assert.ok(fx.byKey('style-box.move-drift'));
  await fx.press('style-box.move-still');
  await rest();
  assert.equal(fx.byKey('style-box.pace-fast'), undefined);
});

test('a timeline can start and stop what moves, and offers it only for that', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const place = fx.db.db.prepare("SELECT * FROM placements WHERE child_id = 'gate'").get();
  const props = JSON.parse(place.properties_json || '{}');
  await fx.api(`${HERE}/placements/${place.id}`, { method: 'PATCH', body: { expected_rev: place.rev, patch: { properties_json: { ...props, style: { 'box.move': 'pulse' } } } } }); // prettier-ignore
  await fx.ws.load();
  await fx.press('add');
  await fx.press('add-timeline');
  await rest();
  const other = fx.all().find((el) => el.dataset.nodeId && !['gate', 'jobs'].includes(el.dataset.nodeId))
    .dataset.nodeId;
  await fx.select(other);
  assert.deepEqual([Boolean(fx.byKey('tl-fx-appear')), Boolean(fx.byKey('tl-fx-starts'))], [true, false]);
  await fx.select('gate');
  await fx.press('tl-fx-starts');
  await rest();
  const [row] = fx.db.db.prepare('SELECT * FROM timeline_cues').all();
  assert.equal(row.target_node_id, 'gate');
  assert.deepEqual(JSON.parse(row.props_json).ink, { v: 1, kind: 'motion', does: 'start', item: true });
});
