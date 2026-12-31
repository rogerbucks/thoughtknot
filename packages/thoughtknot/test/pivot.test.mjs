// Requirements: container_layouts
// The pivot of a note (#3488).
import assert from 'node:assert/strict';
import test from 'node:test';
import { pivotRows } from '../web/note-pivot.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const CORE = '/api/core/research';
const rest = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
const post = (fx, path, body) => fx.api(`${CORE}${path}`, { method: 'POST', body });

const ITEMS = [
  ['oak', { Stage: 'Doing', Owner: 'Ana', Cost: 100 }, ['wood', 'big']],
  ['elm', { Stage: 'Doing', Owner: 'Ben', Cost: 50 }, ['wood']],
  ['fir', { Stage: 'Done', Owner: 'Ana', Cost: 7 }, []],
  ['ash', { Stage: 'Done', Owner: 'Ana' }, []],
];

async function openPivot(t, { items = ITEMS, layout = 'pivot', assistant = false } = {}) {
  const fx = await openRealScreen(t, 'jobs', { assistant });
  fx.repo.createNode({ id: 'trees', role: 'container', kind: 'note', title: 'Trees', topic: 'garden', default_layout: layout }); // prettier-ignore
  const fields = {};
  const make = async (name, kind, more) => {
    const { field } = await post(fx, '/fields', { name, kind, ...more });
    fields[name] = field;
  };
  const choices = (...names) => ({ choices: names.map((name) => ({ name })) });
  if (!assistant) {
    await make('Stage', 'choice', choices('To do', 'Doing', 'Done'));
    await make('Owner', 'choice', choices('Ana', 'Ben'));
    await make('Cost', 'money', { settings: { currency: 'AUD' } });
  }
  const valueFor = (name, value) => fields[name].choices?.find((one) => one.name === value)?.id ?? value;
  for (const [i, [id, values, tags]] of items.entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', properties_json: { tags } }); // prettier-ignore
    fx.repo.createPlacement({ parent_id: 'trees', child_id: id, order_idx: i });
    if (assistant) continue;
    const set = Object.fromEntries(Object.entries(values).map(([name, value]) => [fields[name].id, valueFor(name, value)])); // prettier-ignore
    await post(fx, '/fields/values', { changes: [{ node_id: id, expected_rev: fx.repo.getNode(id).rev, set }] });
  }
  await fx.ws.load();
  await fx.ws.focusContainer('trees');
  await rest();
  fx.fields = fields;
  const pivot = () => fx.all().find((el) => el.classList.contains('tk-pivot'));
  const inside = (tag) => fx.all(pivot()).filter((el) => el.tagName?.toLowerCase() === tag);
  fx.table = () => inside('tr').map((tr) => tr.children.map((one) => one.children[0]?._text ?? one._text));
  fx.number = (name) => inside('button').find((b) => b.title?.startsWith(`${name}: `));
  fx.press = async (name) => {
    fx.number(name).onclick();
    await rest();
  };
  fx.listed = () => fx.all(pivot()).map((el) => el.dataset.nodeId).filter(Boolean); // prettier-ignore
  fx.pick = (key) => inside('select').find((one) => one.dataset.k === `pivot-${key}`);
  fx.choose = async (key, value) => {
    Object.assign(fx.pick(key), { value }).onchange();
    await rest(80);
  };
  fx.words = () => fx.all(pivot()).map((el) => el._text).filter(Boolean); // prettier-ignore
  return fx;
}

test('a pivot adds up the money by the two fields with set choices, with totals at the edges', async (t) => {
  const fx = await openPivot(t);
  assert.deepEqual(fx.table(), [
    ['Owner', 'Doing', 'Done', 'Total'],
    ['Ana', '$100', '$7', '$107'],
    ['Ben', '$50', '·', '$50'],
    ['Total', '$150', '$7', '$157'],
  ]);
  const kept = fx.db.db.prepare("SELECT count(*) AS n FROM view_overrides WHERE owner_id = 'app:options'").get();
  assert.equal(kept.n, 0, 'looking at it saves nothing');
});

test('pressing a number lists the items behind it, and pressing it again closes the list', async (t) => {
  const fx = await openPivot(t);
  assert.deepEqual(fx.listed(), []);
  await fx.press('Ana, Done');
  assert.deepEqual(fx.listed(), ['fir', 'ash'], 'also the one without a cost');
  await fx.press('Ben');
  assert.deepEqual(fx.listed(), ['elm']);
  await fx.press('Ben');
  assert.deepEqual(fx.listed(), []);
});

test('what goes down, across and is added up is chosen above it', async (t) => {
  const fx = await openPivot(t);
  await fx.choose('of', 'items');
  assert.deepEqual(fx.table()[1], ['Ana', '1', '2', '3']);
  assert.equal(fx.pick('how'), undefined, 'items can only be counted');
  await fx.choose('across', 'none');
  assert.deepEqual(fx.table(), [
    ['Owner', 'Total'],
    ['Ana', '3'],
    ['Ben', '1'],
    ['Total', '4'],
  ]);
  await fx.choose('of', fx.fields.Cost.id);
  await fx.choose('how', 'highest');
  assert.deepEqual(fx.table().at(-1), ['Total', '$100']);
});

test('the larger number has the darker tint, also where values are counted', () => {
  const field = (id, kind, names = []) => ({
    id,
    key: id,
    name: id,
    kind,
    choices: names.map((name) => ({ id: name, name })),
    settings: {},
  });
  const owner = { field: field('owner', 'choice', ['Ana', 'Ben']), part: null };
  const nodes = ['Ana', 'Ana', 'Ben'].map((name, i) => ({
    id: `n${i}`,
    role: 'element',
    properties_json: { owner: name, plot: i },
  }));
  const { lines } = pivotRows({ down: owner, across: null, of: field('plot', 'number'), how: 'count' }, nodes);
  assert.deepEqual(
    lines.map(({ name, cells: [{ text, shade }] }) => [name, text, shade]),
    [
      ['Ana', '2', 1],
      ['Ben', '1', 0.5],
      ['Total', '3', undefined],
    ],
  );
});

test('down and across change places', async (t) => {
  const fx = await openPivot(t);
  const swap = fx.all().find((el) => el.dataset.k === 'pivot-swap');
  swap.onclick();
  await rest(80);
  assert.deepEqual(fx.table()[0], ['Stage', 'Ana', 'Ben', 'Total']);
});

test('an item with two tags is in both numbers and counts once in the total, and that is said', async (t) => {
  const fx = await openPivot(t);
  await fx.choose('down', 'tags');
  await fx.choose('across', 'none');
  assert.deepEqual(fx.table(), [
    ['Tags', 'Total'],
    ['#big', '$100'],
    ['#wood', '$150'],
    ['No tags', '$7'],
    ['Total', '$157'],
  ]);
  assert.ok(fx.words().some((text) => /more than one tag/.test(text)));
});

test('the arrows go from number to number and over the empty places', async (t) => {
  const fx = await openPivot(t);
  const table = fx.all().find((el) => el.classList.contains('tk-pv'));
  let at = fx.number('Ben, Doing');
  const press = (key) => {
    table.onkeydown({ target: at, key, preventDefault() {}, stopPropagation() {} });
    at = fx.all(table).find((el) => el.tabIndex === 0 && el.tagName.toLowerCase() === 'button' && el !== at) ?? at;
    return at.title.split(':')[0];
  };
  at.tabIndex = 0;
  fx.number('Ana, Doing').tabIndex = -1;
  assert.equal(press('ArrowRight'), 'Ben');
  assert.equal(press('ArrowUp'), 'Ana');
});

test('no number is kept, only what to work out', async (t) => {
  const fx = await openPivot(t);
  await fx.choose('how', 'average');
  await fx.press('Ana');
  const rows = fx.db.db.prepare("SELECT * FROM view_overrides WHERE owner_id = 'app:options'").all();
  assert.equal(rows.length, 1);
  const kept = rows[0].deltas_json;
  assert.match(kept, /average/);
  for (const secret of ['157', '107', 'oak', 'Ana', '$']) assert.ok(!kept.includes(secret), secret);
});

test('a pivot with everything filtered out does not say that the note is empty', async (t) => {
  const fx = await openPivot(t);
  const rules = [{ field: 'name', part: null, op: 'has', value: 'nothing like it' }];
  await fx.api('/api/core/research/view-overrides', {
    method: 'POST',
    body: { target_container_id: 'trees', owner_id: 'app:options', persistence: 'saved', deltas_json: { v: 1, filter: { any: false, rules } } }, // prettier-ignore
  });
  await fx.ws.load();
  await rest();
  const words = fx.all().map((el) => el._text);
  assert.match(String(words), /Nothing here matches the filter/);
  assert.doesNotMatch(String(words), /Nothing is in this note yet/);
});
