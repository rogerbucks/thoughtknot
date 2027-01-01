// Totals and groups of a note (#3346): the sums themselves, and pressed in the real screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareNumbers, over, plus } from '../web/exact-decimals.js';
import { TAGS, groupsOf } from '../web/note-groups.js';
import { CHECKED } from '../web/note-rules.js';
import { region, useRegion } from '../web/region.js';
import { totalInWords, totalKind, totalName, totalOf, totalsFor } from '../web/note-totals.js';
import { addRow, openTable, settle } from './note-table-fixture.mjs';

test('sums are exact, and halves are rounded away from zero', () => {
  assert.equal(plus('0.1', '0.2'), '0.3');
  assert.equal(plus('9007199254740993', '0.01'), '9007199254740993.01');
  assert.equal(plus('-1.5', '1.5'), '0');
  assert.equal(plus('-0.05', '0.01'), '-0.04');
  assert.equal(over('1.005', '1', 2), '1.01');
  assert.equal(over('-1.005', '1', 2), '-1.01');
  assert.equal(over('100.5', '1', 0), '101');
  assert.equal(over('10', '3', 2), '3.33');
  assert.equal(over('1', '0', 2), null);
  assert.equal(over('-1', '300', 2), '0', 'no minus before nothing');
  assert.deepEqual(['10', '9', '-2.5', '9.01'].sort(compareNumbers), ['-2.5', '9', '9.01', '10']);
});

const field = (id, kind, more = {}) => ({ id, key: id, name: id, kind, choices: [], settings: {}, ...more });
const cost = field('cost', 'money', { settings: { currency: 'AUD' } });
const day = field('day', 'date');
const days = field('days', 'duration');
const owner = field('owner', 'text');
const make = (key, values) =>
  values.map((value, i) => ({ id: `n${i}`, title: `n${i}`, properties_json: value === null ? {} : { [key]: value } }));
const total = (of, kind, values) => totalOf(of, kind, make(of.key, values)).text;

test('each total is worked out over the values there are', () => {
  const costs = [0.335, 0.335, 0.335, null];
  assert.equal(total(cost, 'sum', costs), '$1.005');
  assert.equal(total(cost, 'average', costs), '$0.34');
  assert.equal(total(cost, 'middle', [1, 9, 2, 4]), '$3.00'.replace('.00', ''));
  assert.equal(total(cost, 'middle', [1, 9, 2]), '$2');
  assert.equal(total(cost, 'lowest', [5, -3, 9]), '-$3');
  assert.equal(total(cost, 'highest', [5, 10, 9]), '$10');
  assert.equal(total(cost, 'count', costs), '3');
  assert.equal(total(owner, 'different', ['Ann', 'ann ', 'Bo', null]), '2');
  assert.equal(
    total(day, 'lowest', ['2027-02-01', '2026-03-05']),
    totalOf(day, 'highest', make('day', ['2026-03-05'])).text,
  );
  assert.equal(total(days, 'average', [1, 2]), '1.5 days');
  assert.equal(total(cost, 'sum', [null]), '', 'nothing is not zero');
  const checked = make('x', [1, 2, 3]).map((n, i) => ({ ...n, trust_status: i === 0 ? 'official' : 'draft' }));
  assert.equal(totalOf(CHECKED, 'ticked', checked).text, '33%');
});

test('what does not fit is left out and counted, and an item is only counted once', () => {
  const nodes = make('cost', [5, 'lots', null]);
  assert.deepEqual(totalOf(cost, 'sum', [...nodes, nodes[0]]), { text: '$5', leftOut: 1, size: 5 });
  assert.equal(totalKind({}, cost), 'sum', 'money adds up by itself');
  assert.equal(totalKind({ cost: 'none' }, cost), null);
  assert.equal(totalKind({ owner: 'sum' }, owner), null, 'a kind it had before');
  assert.ok(!Object.hasOwn(totalsFor(owner), 'sum'));
});

test('a total is named and written in the language of the user, and its kind stays the same', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  assert.deepEqual([totalName(day, 'lowest'), totalInWords(cost, 'sum', '$5')], ['Earliest', 'sum $5']);
  assert.equal(totalOf(cost, 'count', make('cost', Array(1200).fill(1))).text, '1,200');
  const kinds = Object.keys(totalsFor(cost));
  useRegion({}, { languages: ['en-XA'] });
  assert.deepEqual(Object.keys(totalsFor(cost)), kinds);
  assert.match(totalsFor(cost).sum, /^\[Šúm/);
  useRegion({}, { languages: ['de-DE'] });
  assert.equal(totalOf(cost, 'count', make('cost', Array(1200).fill(1))).text, '1.200');
  assert.equal(totalOf(CHECKED, 'ticked', make('x', [1])).text.replace(/\s/g, ' '), '0 %');
});

const names = (groups) => groups.map((g) => [g.name, g.nodes.map((n) => n.id).join()]);

test('groups come in their own order, with nothing last', () => {
  const by = (of, values, part = null, how) => names(groupsOf({ field: of, part }, make(of.key, values), how));
  assert.deepEqual(by(owner, ['Bo', 'ann', null, 'Ann ']), [
    ['ann', 'n1,n3'],
    ['Bo', 'n0'],
    ['No owner', 'n2'],
  ]);
  assert.deepEqual(by(day, ['2027-01-05', '2026-12-01', 'soon', '2027-01-20']), [
    [`${region().months()[11]} 2026`, 'n1'],
    [`${region().months()[0]} 2027`, 'n0,n3'],
    ['Does not fit day', 'n2'],
  ]);
  assert.deepEqual(by(day, ['2027-01-05', '2026-01-01'], 'month'), [[region().months()[0], 'n0,n1']]);
  const size = field('size', 'choice', {
    choices: [
      { id: 'l', name: 'Low' },
      { id: 'h', name: 'High' },
    ],
  });
  assert.deepEqual(by(size, ['h', 'l', null], null, { isDown: true }), [
    ['High', 'n0'],
    ['Low', 'n1'],
    ['No size', 'n2'],
  ]);
});

test('few numbers stand under their own value, and many under bands', () => {
  const few = groupsOf({ field: cost, part: null }, make('cost', [5, 20, 5]));
  const texts = groupsOf({ field: owner, part: 'number' }, make('owner', ['1.5 kg', '1.50 kg', '007', '7']));
  assert.deepEqual(names(texts), [
    ['1.5', 'n0,n1'],
    ['7', 'n2,n3'],
  ]);
  assert.deepEqual(names(few), [
    ['$5', 'n0,n2'],
    ['$20', 'n1'],
  ]);
  const many = groupsOf({ field: cost, part: null }, make('cost', [-5, 0, 10, 20, 30, 40, 55, 70, 99, 100]));
  assert.deepEqual(many[0].name, '-$50 to under $0');
  assert.deepEqual(
    many.map((g) => g.nodes.length).reduce((a, b) => a + b),
    10,
  );
  const same = groupsOf({ field: cost, part: null }, make('cost', [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]));
  assert.equal(same.length, 1);
});

test('an item with two tags is in both groups', () => {
  const nodes = [
    { id: 'a', properties_json: { tags: ['x', 'y'] } },
    { id: 'b', properties_json: {} },
  ];
  assert.deepEqual(names(groupsOf({ field: TAGS, part: null }, nodes)), [
    ['#x', 'a'],
    ['#y', 'a'],
    ['No tags', 'b'],
  ]);
});

const press = async (fx, key) => {
  await fx.press(key);
  await settle();
};
const rows = (fx) =>
  fx
    .all()
    .filter((el) => el.tagName === 'TR' && el.dataset.nodeId)
    .map((el) => el.dataset.nodeId);
const words = (fx, key) => fx.byKey(key).children.map((el) => el._text);
const groupBy = async (fx, id) => {
  await press(fx, 'options');
  await press(fx, 'options-group');
  await press(fx, `group-by-${id}`);
};

test('a table adds up its money, and another total is chosen under the column', async (t) => {
  const fx = await openTable(t);
  const key = `total-jobs|${fx.ids.Cost}`;
  assert.deepEqual(words(fx, key), ['Sum', '$420.50']);
  await fx.type('seeds', 'Cost', '100', 'Escape');
  assert.deepEqual(words(fx, key), ['Sum', '$520.50']);
  const { rev } = fx.repo.getNode('jobs');
  await press(fx, key);
  await press(fx, 'total-average');
  assert.deepEqual(words(fx, key), ['Average', '$260.25']);
  await press(fx, 'total-none');
  assert.deepEqual(words(fx, key), ['Total']);
  assert.equal(fx.repo.getNode('jobs').rev, rev, 'the note itself is not changed');
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(words(fx, key), ['Average', '$260.25']);
});

test('the totals cover the rows that show, and say so', async (t) => {
  const fx = await openTable(t);
  await fx.type('seeds', 'Cost', '100');
  await press(fx, 'options');
  await press(fx, 'options-filter');
  await press(fx, 'filter-add');
  const box = fx.byKey('filter-0-value');
  box.value = '200';
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {} });
  await settle();
  assert.deepEqual(words(fx, `total-jobs|${fx.ids.Cost}`), ['Sum', '$420.50']);
  assert.ok(fx.all().some((el) => el._text === '1 of 2 rows'));
});

test('there is no total while some of the rows are not loaded, and that is said', async (t) => {
  const fx = await openTable(t);
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  // As in a vault with more notes than the screen can read.
  const { local } = fx.ws.inner();
  Object.assign(local, { nodes: local.nodes.filter((n) => n.id !== 'seeds'), isCut: { nodes: true } });
  fx.ws.render();
  await settle();
  assert.deepEqual(rows(fx), ['gate']);
  assert.deepEqual(words(fx, `total-jobs|${fx.ids.Cost}`), ['Sum', '–']);
  assert.ok(fx.all().some((el) => /^No total, because not all rows/.test(el._text)));
  assert.ok(fx.all().some((el) => el._text === '1 row, not all loaded'));
});

test('rows stand under headings that fold, and the totals still count what is folded', async (t) => {
  const fx = await openTable(t);
  await groupBy(fx, fx.ids.Owner);
  assert.deepEqual(words(fx, 'group-jobs|ann').slice(1), ['Ann', '1']);
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  await press(fx, 'group-jobs|ann');
  assert.deepEqual(rows(fx), ['seeds']);
  assert.equal(fx.byKey('group-jobs|ann').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(words(fx, `total-jobs|${fx.ids.Cost}`), ['Sum', '$420.50']);
  await press(fx, 'group-jobs|');
  assert.deepEqual(rows(fx), []);
  assert.ok(!fx.all().some((el) => /Nothing is in this note/.test(el._text)));
  await addRow(fx, 'Paint');
  assert.equal(rows(fx).length, 2, 'a new row opens its group');
  assert.deepEqual(fx.inside('jobs').slice(0, 2), ['gate', 'seeds']);
  await press(fx, 'group-jobs|');
  assert.equal(rows(fx).length, 0, 'and it can still be folded');
  await press(fx, 'chip-group-off');
  assert.equal(rows(fx).length, 3);
});

test('the group of a row that was just changed can be folded', async (t) => {
  const fx = await openTable(t);
  await groupBy(fx, fx.ids.Owner);
  await fx.type('gate', 'Cost', '5', 'Escape');
  await press(fx, 'group-jobs|ann');
  assert.deepEqual(rows(fx), ['seeds']);
});

test('an item with two tags has two rows, each its own place, and is counted once', async (t) => {
  const fx = await openTable(t);
  const props = { ...fx.props('gate'), tags: ['x', 'y'] };
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, { properties_json: props });
  await fx.ws.load();
  await groupBy(fx, 'tags');
  assert.deepEqual(rows(fx), ['gate', 'gate', 'seeds']);
  assert.deepEqual(words(fx, `total-jobs|${fx.ids.Cost}`), ['Sum', '$420.50']);
  assert.ok(fx.all().some((el) => el._text === '2 rows, each counted once'));
  const second = `cell-gate|${fx.ids.Owner}|1`;
  fx.byKey(second).focus();
  await fx.key(fx.byKey(second), 'Enter');
  assert.ok(fx.byKey(`box-${second}`));
  assert.ok(!fx.box('gate', 'Owner'), 'only the one that was pressed');
  await fx.key(fx.byKey(`box-${second}`), 'Escape');

  // What is typed in one of them stays kept while the other one is still being saved.
  const pause = () => new Promise((resolve) => setTimeout(resolve, 10));
  const go = [];
  fx.before = (method) => (method === 'POST' ? new Promise((resolve) => go.push(resolve)) : null);
  await fx.type('gate', 'Owner', 'Ben', 'Escape');
  fx.byKey(second).focus();
  await fx.key(fx.byKey(second), 'C');
  const box = fx.byKey(`box-${second}`);
  box.value = 'Cleo';
  box.oninput();
  await settle();
  const { saving } = fx.ws.inner();
  assert.equal(go.length, 1);
  go[0]();
  for (let i = 0; i < 100 && fx.props('gate').Owner !== 'Ben'; i += 1) await pause();
  await settle();
  assert.deepEqual([fx.storage.kept.size, saving.state()], [1, 'saving']);
});

test('cards stand under headings too, with the total of each group', async (t) => {
  const fx = await openTable(t);
  await groupBy(fx, fx.ids.Owner);
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'flow' });
  await fx.ws.load();
  await settle();
  const body = fx.all().find((el) => el.classList.contains('layout-body-flow'));
  const kinds = body.children.map((el) =>
    el.classList.contains('tk-g-head') ? 'head' : el.children[0].dataset.nodeId,
  );
  assert.deepEqual(kinds, ['head', 'gate', 'head', 'seeds']);
  assert.match(body.children[0].querySelector('.tk-g-totals')._text, /Cost: sum \$420\.50/);
  await press(fx, 'group-jobs|ann');
  assert.ok(!fx.all().some((el) => el.dataset.nodeId === 'gate'));
});

test('the arrows reach the totals', async (t) => {
  const fx = await openTable(t);
  fx.cell('seeds', 'Due').focus();
  await fx.key(fx.cell('seeds', 'Due'), 'ArrowDown');
  const at = fx.byKey(`total-jobs|${fx.ids.Due}`);
  assert.ok(fx.doc.activeElement === at);
  await fx.key(at, 'ArrowLeft');
  assert.ok(fx.doc.activeElement === fx.byKey(`total-jobs|${fx.ids.Cost}`));
  await fx.key(at, 'ArrowUp');
  assert.ok(fx.isAt('seeds', 'Due'));
});

test('pasting over both rows of one item keeps the first, and says so', async (t) => {
  const fx = await openTable(t);
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, {
    properties_json: { ...fx.props('gate'), tags: ['x', 'y'] },
  });
  await fx.ws.load();
  await groupBy(fx, 'tags');
  await fx.paste(fx.cell('gate', 'Owner'), 'Bo\nCy\nDee');
  assert.deepEqual([fx.props('gate').Owner, fx.props('seeds').Owner], ['Bo', 'Dee']);
  assert.ok(fx.all().some((el) => /Pasted 2 cells\. 1 cell skipped/.test(el._text)));
  await fx.paste(fx.cell('gate', 'name'), 'One\nTwo\nThree');
  assert.deepEqual([fx.repo.getNode('gate').title, fx.repo.getNode('seeds').title], ['One', 'Three']);
});
