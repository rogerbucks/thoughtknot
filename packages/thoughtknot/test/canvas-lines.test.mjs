// Requirements: container_layouts, storage_contract
// The lines between linked items on a canvas (#3609): where they go, leading one another way, and what is not here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isThrough, ledPast, linesBetween, linesQuickly } from '../web/canvas-lines.js';
import { pairsOf, readLinks } from '../web/canvas-links.js';
import { optionsOf, saveOptions } from '../web/note-options.js';
import { MOST_LINES, keepWay, linesAlong } from '../web/note-screen-lines.js';
import { awayFrom } from '../web/note-screen-lines-away.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));
const box = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
const link = (from, to, via) => ({ key: `${from}|${to}`, from, to, via });
const isSquare = (points) => points.slice(1).every((b, i) => points[i][0] === b[0] || points[i][1] === b[1]);
const through = (points, boxes) =>
  points.slice(1).some((b, i) => [...boxes.values()].some((one) => isThrough(points[i], b, one)));

test('no line goes through an item, and every corner is square', () => {
  let seed = 7;
  const any = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const boxes = new Map();
  for (let i = 0; i < 60; i += 1) {
    const [x, y] = [(i % 8) * 300 + any() * 40, Math.floor(i / 8) * 220 + any() * 60].map(Math.round);
    boxes.set(`n${i}`, box(x, y, 230, Math.round(60 + any() * 90)));
  }
  const ids = [...boxes.keys()];
  const links = [];
  for (let i = 0; i < 90; i += 1) links.push(link(ids[i % 60], ids[Math.floor(any() * 60)]));
  const lines = linesBetween(boxes, links);
  assert.ok(lines.size > 80);
  for (const [key, { points, isShut }] of lines) {
    assert.equal(isShut, false, key);
    assert.ok(isSquare(points), `${key} ${JSON.stringify(points)}`);
    assert.ok(!through(points, boxes), `${key} ${JSON.stringify(points)}`);
  }
});

test('a line finds its way in a narrow column, and lines from one side do not lie on each other', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const boxes = new Map(ids.map((id, i) => [id, box(40, 40 + i * 116, 640, 100)]));
  const lines = linesBetween(boxes, [link('a', 'b'), link('a', 'c'), link('a', 'd'), link('b', 'd')]);
  const all = [...lines.values()].map(({ points }) => points);
  assert.ok(all.every((points) => !through(points, boxes)));
  const ends = all.flatMap((points) => [points[0].join(), points.at(-1).join()]);
  assert.equal(new Set(ends).size, ends.length, ends.join(' '));
});

test('an item that others stand on has a straight line, under them', () => {
  const boxes = new Map([
    ['a', box(100, 100, 50, 50)],
    ['over', box(0, 0, 400, 400)],
    ['b', box(900, 100, 50, 50)],
  ]);
  const { isShut, points } = linesBetween(boxes, [link('a', 'b')]).get('a|b');
  assert.equal(isShut, true);
  assert.equal(points.length, 2);
});

test('a line that was led another way stays there, its ends follow, and it goes round what is put on it', () => {
  const boxes = new Map([
    ['a', box(0, 0, 100, 60)],
    ['b', box(400, 200, 100, 60)],
  ]);
  const at = (via, more = []) => linesBetween(new Map([...boxes, ...more]), [link('a', 'b', via)]).get('a|b');
  const first = at([]);
  const via = ledPast({ points: first.points, via: [] }, 1, [300, 300]);
  assert.deepEqual(via, [[300, 115]]);
  const isPast = ({ points }, [x, y]) => points.slice(1).some((b, i) => isThrough(points[i], b, box(x, y, 0, 0), 1));
  assert.ok(isPast(at(via), via[0]));
  assert.ok(isPast(at(via, [['b', box(500, 400, 100, 60)]]), via[0]), 'also when an item moves');
  const round = at(via, [['c', box(280, 60, 60, 90)]]);
  assert.equal(round.isRound, true);
  assert.ok(!through(round.points, new Map([...boxes, ['c', box(280, 60, 60, 90)]])));
  assert.equal(at(via).isRound, false, 'and back');
  // Moved again, the same place goes along and there is no second one.
  const nth = at(via).points.findIndex(([x], i, all) => x === 300 && all[i + 1]?.[0] === 300);
  assert.deepEqual(ledPast({ points: at(via).points, via }, nth, [340, 0]), [[340, 115]]);
});

test('lines that take too long to find while an item is dragged go straight for now', () => {
  const boxes = new Map([['a', box(0, 0, 100, 60)], ['b', box(400, 200, 100, 60)]]); // prettier-ignore
  let ms = 0;
  const slow = linesQuickly(boxes, [link('a', 'b')], 8, () => (ms += 5));
  assert.deepEqual(slow.get('a|b').points, [[50, 30], [450, 230]]); // prettier-ignore
  const quick = linesQuickly(boxes, [link('a', 'b')], 8, () => 0);
  assert.deepEqual(quick, linesBetween(boxes, [link('a', 'b')]));
});

test('two items have one line, with arrows the ways the links go, and it is checked when all of them are', () => {
  const edge = (from_id, to_id, more = {}) => ({ from_id, to_id, trust_status: 'official', ...more });
  const ids = new Set(['a', 'b', 'c']);
  const [one, two] = pairsOf(
    [
      edge('a', 'b'),
      edge('b', 'a', { trust_status: 'not checked' }),
      edge('b', 'c', { direction_mode: 'undirected' }),
      edge('c', 'elsewhere'),
      edge('c', 'c'),
    ],
    ids,
  );
  assert.deepEqual([one.isFrom, one.isTo, one.isChecked, one.links.length], [true, true, false, 2]);
  assert.deepEqual([two.isFrom, two.isTo, two.isChecked], [false, false, true]);
});

test('a line keeps its first end when the oldest of two links is taken away', () => {
  const links = [
    { from_id: 'b', to_id: 'a' },
    { from_id: 'a', to_id: 'b' },
  ];
  const ends = (list) =>
    pairsOf(list, new Set(['a', 'b'])).map(({ from, to, isFrom, isTo }) => [from, to, isFrom, isTo]);
  assert.deepEqual(ends(links), [['a', 'b', true, true]]);
  assert.deepEqual(ends(links.slice(1)), [['a', 'b', false, true]]);
  assert.deepEqual(ends(links.slice(0, 1)), [['a', 'b', true, false]]);
});

test('what is stored is read without anything that makes no sense', () => {
  const raw = { isOff: 1, past: { a: [[1, 2], ['x', 2], [1]], b: 'no', c: [[NaN, 1]] }, unwanted: ['k', 4] };
  assert.deepEqual(readLinks(raw), { isOff: false, past: { a: [[1, 2]] }, unwanted: ['k'] });
  assert.deepEqual(readLinks(null), { isOff: false, past: {}, unwanted: [] });
});

/** A canvas with two linked items, and a third one that is linked to one of them and is in no note. */
async function openLinked(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', more);
  const put = fx.db.db.prepare("UPDATE placements SET x = ?, y = ?, w = 100, h = 50 WHERE parent_id = 'garden' AND child_id = ?"); // prettier-ignore
  put.run(40, 40, 'diary');
  put.run(400, 300, 'jobs');
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  fx.repo.createNode({ id: 'packet', role: 'element', kind: 'note', title: 'Packet', topic: 'garden' });
  fx.repo.createEdge({ from_id: 'diary', to_id: 'jobs', kind: 'links_to' });
  fx.repo.createEdge({ from_id: 'packet', to_id: 'jobs', kind: 'links_to' });
  await fx.ws.load();
  await rest();
  fx.ways = () => fx.all().filter((el) => /^tk-link( |$)/.test(el.attrs?.class ?? '')).map((g) => g.children[0].attrs.d); // prettier-ignore
  fx.links = () => optionsOf(fx.ws.inner(), 'garden').links;
  return fx;
}
const KEY = 'diary|jobs';

test('the panel of a line says what it is, leads it another way, and gives it back, each with Undo', async (t) => {
  const fx = await openLinked(t);
  const { lines } = fx.ws.inner();
  const [first] = fx.ways();
  assert.equal(fx.ways().length, 1);
  lines.open(KEY, null);
  assert.match(fx.panel('line'), /links to: .* to /);
  assert.match(fx.panel('line'), /Not checked/);
  await fx.press('line-down');
  await rest();
  assert.equal(fx.links().past[KEY].length, 1);
  assert.notEqual(fx.ways()[0], first);
  assert.equal(fx.isOpen('line'), true, 'the panel stays, for another step');
  await fx.press('line-automatic');
  await rest();
  assert.deepEqual(fx.links().past, {});
  assert.equal(fx.ways()[0], first);
  await fx.press('line-close');
  await fx.pressKey('z', { metaKey: true });
  await rest();
  assert.equal(fx.links().past[KEY].length, 1, 'Undo leads it that way again');
});

test('a line goes along while an item is dragged, and all lines can be hidden', async (t) => {
  const fx = await openLinked(t);
  const ctx = fx.ws.inner();
  const [first] = fx.ways();
  linesAlong(ctx, new Map([['jobs', box(700, 40, 100, 50)]]));
  assert.notEqual(fx.ways()[0], first);
  linesAlong(ctx, null);
  assert.equal(fx.ways()[0], first);
  await fx.press('layout');
  await fx.press('lines-show');
  await rest();
  assert.deepEqual(fx.ways(), []);
  assert.deepEqual(awayFrom(ctx, 'garden'), []);
});

test('a linked item that is not here is offered, and is added or left out only by a press', async (t) => {
  const fx = await openLinked(t);
  const names = () => awayFrom(fx.ws.inner(), 'garden').map(({ node }) => node.title);
  assert.deepEqual(names(), ['Packet']);
  assert.match(fx.byKey('lines-away').attrs['aria-label'], /1 linked item is not here/);
  assert.deepEqual(fx.inside('garden').includes('packet'), false);
  await fx.press('lines-away');
  await fx.press('line-leave-packet');
  await rest();
  assert.deepEqual([names(), fx.links().unwanted], [[], ['packet']]);
  await fx.press('line-close');
  await fx.pressKey('z', { metaKey: true });
  await rest();
  assert.deepEqual(names(), ['Packet']);
  await fx.press('lines-away');
  await fx.press('line-add-packet');
  await rest();
  assert.equal(fx.inside('garden').includes('packet'), true);
  assert.equal(fx.ways().length, 2);
  assert.equal(fx.byKey('lines-away'), undefined);
});

test('the name of a linked item opens it, from the line above the canvas and from the list of links', async (t) => {
  const fx = await openLinked(t);
  const ctx = fx.ws.inner();
  await fx.press('lines-away');
  await fx.press('line-open-packet');
  await rest();
  assert.equal(ctx.local.activeContainerId, 'packet');
  await fx.press('linked');
  const line = fx.all().find((el) => /^used-(to|from)-0$/.test(el.dataset.k ?? ''));
  const name = fx.words(line);
  await fx.click(line);
  await rest();
  assert.match(name, new RegExp(ctx.local.nodes.find((n) => n.id === ctx.local.activeContainerId).title));
});

test('beside an assistant the lines show, and nothing can be led, added or counted there', async (t) => {
  const fx = await openLinked(t, { assistant: true });
  assert.equal(fx.ways().length, 1);
  assert.equal(fx.byKey('lines-away'), undefined);
  fx.ws.inner().lines.open(KEY, null);
  assert.match(fx.panel('line'), /links to/);
  assert.equal(fx.byKey('line-down'), undefined);
  assert.equal(fx.byKey('line-automatic'), undefined);
});

test('tidying up gives back the lines that were led another way, in the same step of Undo', async (t) => {
  const fx = await openLinked(t);
  fx.ws.inner().lines.open(KEY, null);
  await fx.press('line-down');
  await rest();
  await fx.press('line-close');
  await fx.press('layout');
  await fx.press('tidy-tidy_grid');
  await rest();
  assert.deepEqual(fx.links().past, {});
  await fx.pressKey('z', { metaKey: true });
  await rest();
  assert.equal(fx.links().past[KEY].length, 1);
  assert.deepEqual([400, 300], ['x', 'y'].map((way) => fx.db.db.prepare("SELECT x, y FROM placements WHERE parent_id = 'garden' AND child_id = 'jobs'").get()[way])); // prettier-ignore
});

test('a linked item that is inside a group on the canvas is there already', async (t) => {
  const fx = await openLinked(t);
  fx.repo.createEdge({ from_id: 'diary', to_id: 'gate', kind: 'links_to' });
  await fx.ws.load();
  assert.deepEqual(
    awayFrom(fx.ws.inner(), 'garden').map(({ node }) => node.id),
    ['packet'],
  );
});

/** Presses and moves on the lines, as a mouse or a finger does. */
function pointOn(fx) {
  const all = fx.all();
  const svg = all.find((el) => el.attrs?.class === 'tk-links');
  const g = all.find((el) => el.attrs?.['data-line'] === KEY);
  const target = { closest: () => g };
  return (type, clientX, clientY, pointerType = 'mouse') =>
    svg.dispatch(type, { target, button: 0, pointerId: 1, pointerType, clientX, clientY, stopPropagation() {} });
}

test('a line is dragged another way, Escape lets it go, and a press opens its panel', async (t) => {
  const fx = await openLinked(t);
  const [first] = fx.ways();
  let send = pointOn(fx);
  const at = () => [260, 170];
  const drag = (...more) => {
    send('pointerdown', ...at(), ...more);
    send('pointermove', at()[0] + 60, at()[1] + 60, ...more);
  };
  drag();
  assert.notEqual(fx.ways()[0], first, 'it goes along');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(fx.ways()[0], first);
  assert.deepEqual(fx.links().past, {});
  drag();
  send('pointercancel', 0, 0);
  assert.equal(fx.ways()[0], first);
  drag('touch');
  assert.equal(fx.ways()[0], first, 'a finger scrolls, until the line is chosen');
  send('pointerup', 0, 0);
  send('pointerdown', ...at());
  send('pointerup', ...at());
  send('click', ...at());
  assert.equal(fx.isOpen('line'), true);
  send = pointOn(fx);
  drag('touch');
  send('pointerup', 0, 0);
  await rest();
  assert.equal(fx.links().past[KEY].length, 1);
  assert.notEqual(fx.ways()[0], first);
});

test('the menu of an item lists its lines, and one of them opens', async (t) => {
  const fx = await openLinked(t);
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-lines');
  assert.match(fx.panel('line'), /diary/);
  await fx.press('line-of-jobs');
  assert.match(fx.panel('line'), /links to/);
});

test('a line that is pressed while the panel of another is open is the chosen one, and its panel is where it was pressed', async (t) => {
  const fx = await openLinked(t);
  const { local, screen } = fx.ws.inner();
  await fx.press('lines-away');
  let anchor = null;
  const { open } = screen.panels;
  screen.panels.open = (key, at) => {
    anchor = at.getBoundingClientRect();
    open(key, at);
  };
  const send = pointOn(fx);
  for (const type of ['pointerdown', 'pointerup', 'click']) send(type, 260, 170);
  assert.equal(local.lineOn, KEY);
  assert.match(fx.panel('line'), /links to/);
  assert.deepEqual([anchor.left, anchor.top, anchor.height], [260, 170, 0]);
});

test('a note that this canvas is in is not offered, however far up it is', async (t) => {
  const fx = await openLinked(t);
  for (const id of ['year', 'house']) fx.repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' }); // prettier-ignore
  fx.repo.createPlacement({ parent_id: 'year', child_id: 'house', order_idx: 0 });
  fx.repo.createPlacement({ parent_id: 'house', child_id: 'garden', order_idx: 0 });
  fx.repo.createEdge({ from_id: 'diary', to_id: 'year', kind: 'links_to' });
  await fx.ws.load();
  await rest();
  assert.deepEqual(
    awayFrom(fx.ws.inner(), 'garden').map(({ node }) => node.title),
    ['Packet'],
  );
});

test('a panel that is open closes when the last link of its line is taken away elsewhere', async (t) => {
  const fx = await openLinked(t);
  fx.ws.inner().lines.open(KEY, null);
  assert.equal(fx.isOpen('line'), true);
  fx.db.db.prepare("UPDATE edges SET deleted_at = '2027-01-01'").run();
  await fx.ws.load();
  await rest();
  assert.deepEqual(fx.ways(), []);
  assert.equal(fx.isOpen('line'), false);
});

test('a line that is led past the start gives the canvas room there, so that it can be reached', async (t) => {
  const fx = await openLinked(t);
  const body = () => fx.all().find((el) => el.classList.contains('layout-body-spatial'));
  assert.equal(body().style.left || '', '');
  await keepWay(fx.ws.inner(), 'garden', KEY, [[-300, -200]]);
  await rest();
  assert.equal(body().style.left, '340px');
  assert.equal(body().style.top, '240px');
  await keepWay(fx.ws.inner(), 'garden', KEY, []);
  await rest();
  assert.equal(body().style.left || '', '');
});

test('with more lines than can be read, only those of the chosen item show, and the layout says so', async (t) => {
  const fx = await openLinked(t);
  for (let i = 0; i < 34; i += 1) {
    fx.repo.createNode({ id: `m${i}`, role: 'element', kind: 'note', title: `m${i}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: `m${i}`, order_idx: 9 + i, x: (i % 6) * 200, y: 500 + Math.floor(i / 6) * 100, w: 100, h: 50 }); // prettier-ignore
  }
  let count = 0;
  for (let i = 0; i < 34 && count < MOST_LINES; i += 1)
    for (let j = i + 1; j < 34 && count < MOST_LINES; j += 1, count += 1)
      fx.repo.createEdge({ from_id: `m${i}`, to_id: `m${j}`, kind: 'links_to' });
  await fx.ws.load();
  await rest(200);
  fx.ws.inner().selectItem('garden');
  await rest(100);
  assert.deepEqual(fx.ways(), []);
  await fx.press('layout');
  assert.match(fx.panel('layout'), /more than 500 lines/);
  fx.ws.inner().selectItem('diary');
  await rest(100);
  assert.equal(fx.ways().length, 1);
});

test('what an area only lists is on its canvas too', async (t) => {
  const fx = await openLinked(t, { area: true });
  const properties_json = { _legacy_collection: 'items', _legacy_id: 'listed' };
  fx.repo.createNode({
    id: 'listed',
    role: 'element',
    kind: 'note',
    title: 'Listed',
    topic: 'garden',
    properties_json,
  });
  fx.repo.createNode({ id: 'far', role: 'element', kind: 'note', title: 'Far', topic: 'elsewhere' });
  fx.repo.createEdge({ from_id: 'diary', to_id: 'listed', kind: 'links_to' });
  fx.repo.createEdge({ from_id: 'listed', to_id: 'far', kind: 'links_to' });
  await fx.ws.load();
  await rest();
  const names = awayFrom(fx.ws.inner(), 'garden').map(({ node }) => node.title);
  assert.equal(names.includes('Listed'), false);
  assert.equal(names.includes('Far'), true);
});

test('tidying a canvas that is tidy already leaves the lines as they were led', async (t) => {
  const fx = await openLinked(t);
  await fx.press('layout');
  await fx.press('tidy-tidy_grid');
  await rest();
  await keepWay(fx.ws.inner(), 'garden', KEY, [[300, 300]]);
  await rest();
  if (!fx.byKey('tidy-tidy_grid')) await fx.press('layout');
  await fx.press('tidy-tidy_grid');
  await rest();
  assert.deepEqual(fx.links().past[KEY], [[300, 300]]);
});

test('the lines of a network that shows on a canvas stay when the canvas has none, or draws its own', async (t) => {
  const fx = await openLinked(t);
  for (const id of ['oil', 'rag']) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'jobs', child_id: id, order_idx: 30 });
  }
  fx.repo.createEdge({ from_id: 'oil', to_id: 'rag', kind: 'relates_to' });
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'network' });
  await fx.ws.load();
  await rest();
  const inNetwork = () => fx.all().filter((el) => el.classList.contains('tk-net-list')).flatMap((el) => el.children.filter((one) => one.attrs?.class === 'tk-links')).length; // prettier-ignore
  assert.equal(inNetwork(), 1);
  assert.equal(fx.ways().length, 2, 'one line on the canvas and one in the network');
  await saveOptions(fx.ws.inner(), 'garden', ({ links }) => ({ links: { ...links, isOff: true } }));
  await rest();
  assert.equal(inNetwork(), 1);
});
