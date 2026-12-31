// How a column is drawn (#3346), picked in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openTable, settle } from './note-table-fixture.mjs';

async function withFields(t) {
  const fx = await openTable(t);
  const make = async (name, kind, more = {}) => {
    const { field } = await fx.api('/api/core/research/fields', { method: 'POST', body: { name, kind, ...more } });
    fx.ids[name] = field.id;
    return field;
  };
  await make('Score', 'number');
  await make('Done', 'percent');
  const size = await make('Size', 'choice', { choices: [{ name: 'Small' }, { name: 'Medium' }, { name: 'Large' }] });
  fx.set = async (node_id, values) => {
    const set = Object.fromEntries(Object.entries(values).map(([name, v]) => [fx.ids[name], v]));
    const changes = [{ node_id, expected_rev: fx.repo.getNode(node_id).rev, set }];
    await fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } });
    await fx.ws.load();
    await settle();
  };
  await fx.set('gate', { Score: 3, Done: 40, Size: size.choices[1].id });
  fx.look = async (name, look) => {
    await fx.click(fx.byKey(`head-jobs|${fx.ids[name] ?? name}`));
    const pick = fx.byKey('col-look');
    pick.value = look;
    pick.onchange();
    await settle();
    await fx.click(fx.byKey(`head-jobs|${fx.ids[name] ?? name}`));
  };
  fx.part = (row, name, cls) => fx.cell(row, name).querySelector(`.${cls}`);
  fx.isUnseen = (row, name) => fx.part(row, name, 'tk-t-text').classList.contains('is-unseen');
  return fx;
}
const fill = (bar) => [bar.children[0].style.insetInlineStart, bar.children[0].style.width];

test('bars of one column share a scale, and one below zero starts at zero and goes the other way', async (t) => {
  const fx = await withFields(t);
  await fx.set('gate', { Cost: 300 });
  await fx.set('seeds', { Cost: -100 });
  assert.equal(fx.part('gate', 'Cost', 'tk-l-bar'), null);
  await fx.look('Cost', 'both');
  assert.deepEqual(fill(fx.part('gate', 'Cost', 'tk-l-bar')), ['25%', '75%']);
  assert.deepEqual(fill(fx.part('seeds', 'Cost', 'tk-l-bar')), ['0%', '25%']);
  assert.equal(fx.text('gate', 'Cost'), '$300');
  assert.ok(!fx.isUnseen('gate', 'Cost'));
  await fx.look('Cost', 'bar');
  assert.ok(fx.isUnseen('gate', 'Cost'), 'the words are still there to be read out');
  await fx.pressKey('z');
  await settle();
  assert.ok(!fx.isUnseen('gate', 'Cost'), 'a look is one step of Undo');
});

test('progress is out of 100, whatever the other items have', async (t) => {
  const fx = await withFields(t);
  await fx.look('Done', 'progress');
  assert.deepEqual(fill(fx.part('gate', 'Done', 'tk-l-bar')), ['0%', '40%']);
  await fx.set('gate', { Done: 140 });
  assert.deepEqual(fill(fx.part('gate', 'Done', 'tk-l-bar')), ['0%', '100%']);
  assert.equal(fx.text('gate', 'Done'), '140%');
});

test('stars and dots show whole steps, and what is off the scale stays a number', async (t) => {
  const fx = await withFields(t);
  await fx.look('Score', 'stars');
  assert.equal(fx.part('gate', 'Score', 'tk-l-signs')._text, '★★★☆☆');
  assert.ok(fx.isUnseen('gate', 'Score'));
  await fx.set('gate', { Score: 3.6 });
  assert.equal(fx.part('gate', 'Score', 'tk-l-signs')._text, '★★★★☆');
  assert.ok(!fx.isUnseen('gate', 'Score'), 'the number says that it is not a whole one');
  await fx.set('gate', { Score: 12 });
  assert.equal(fx.part('gate', 'Score', 'tk-l-signs'), null);
  assert.equal(fx.text('gate', 'Score'), '12');
  await fx.look('Size', 'dots');
  assert.equal(fx.part('gate', 'Size', 'tk-l-signs')._text, '●●○');
  assert.equal(fx.part('seeds', 'Size', 'tk-l-signs'), null, 'nothing is drawn for an empty cell');
});

test('a pill and a tick, and a look that no longer goes with the kind is left out', async (t) => {
  const fx = await withFields(t);
  await fx.look('Owner', 'pill');
  assert.ok(fx.part('gate', 'Owner', 'tk-t-text').classList.contains('tk-l-pill'));
  await fx.look('checked', 'tick');
  assert.equal(fx.part('gate', 'checked', 'tk-l-signs')._text, '✕');
  assert.equal(fx.text('gate', 'checked'), 'No', 'a screen reader reads that it is not checked');
  await fx.look('Score', 'dots');
  const { fields } = await fx.api('/api/core/research/fields');
  const { rev } = fields.find((f) => f.id === fx.ids.Score);
  const body = { expected_rev: rev, patch: { kind: 'text' } };
  await fx.api(`/api/core/research/fields/${encodeURIComponent(fx.ids.Score)}`, { method: 'PATCH', body });
  await fx.ws.load();
  await settle();
  assert.equal(fx.part('gate', 'Score', 'tk-l-signs'), null);
  assert.equal(fx.text('gate', 'Score'), '3');
});

test('a drawn cell is changed as before, and one that does not fit shows why', async (t) => {
  const fx = await withFields(t);
  await fx.look('Cost', 'bar');
  await fx.type('gate', 'Cost', 'lots');
  assert.equal(fx.part('gate', 'Cost', 'tk-l-bar'), null);
  assert.ok(fx.part('gate', 'Cost', 'tk-t-why'));
  await fx.type('gate', 'Cost', '7');
  assert.ok(fx.part('gate', 'Cost', 'tk-l-bar'));
});

test('a colour rule and a filter leave the bars of a column as long as they were', async (t) => {
  const fx = await withFields(t);
  await fx.set('gate', { Cost: 300 });
  await fx.set('seeds', { Cost: 290 });
  const bar = (row) => fx.part(row, 'Cost', 'tk-l-bar');
  const save = async (deltas) => {
    const url = '/api/core/research/view-overrides';
    const [old] = (await fx.api(`${url}?owner_id=app:options`)).view_overrides;
    if (old) {
      const body = { expected_rev: old.rev, patch: { deltas_json: deltas } };
      await fx.api(`${url}/${old.id}`, { method: 'PATCH', body });
    } else {
      const body = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved', deltas_json: deltas };
      await fx.api(url, { method: 'POST', body });
    }
    await fx.ws.load();
    await settle();
  };
  const id = fx.ids.Cost;
  // Another item with the most is hidden, and the bar that is left is still as long as it was.
  await fx.set('gate', { Cost: 580 });
  const filter = { any: false, rules: [{ field: id, op: 'under', value: '300' }] };
  await save({ v: 1, looks: { [id]: 'bar' }, filter });
  assert.ok(!fx.cell('gate', 'Cost'));
  assert.deepEqual(fill(bar('seeds')), ['0%', '50%']);
  await fx.set('gate', { Cost: 300 });
  const colours = [{ field: id, op: 'over', value: '295', on: 'field', colour: 'red' }];
  for (const look of ['bar', 'both']) {
    for (const [widths, long] of [
      [{}, look === 'bar' ? '104px' : '72px'],
      [{ [id]: 64 }, '16px'],
      [{ [id]: 400 }, look === 'bar' ? '352px' : '72px'],
    ]) {
      await save({ v: 1, looks: { [id]: look }, colours, widths });
      assert.deepEqual([bar('gate').style.width, bar('seeds').style.width], [long, long], look);
      const kinds = fx.cell('gate', 'Cost').children.map((el) => el.className.split(' ')[0]);
      assert.deepEqual(kinds, ['tk-r-mark', 'tk-l-bar', 'tk-t-text']);
    }
  }
});

test('dots are not offered for more choices than can be told apart', async (t) => {
  const fx = await withFields(t);
  const choices = Array.from({ length: 11 }, (_, i) => ({ name: `Step ${i}` }));
  const body = { name: 'Step', kind: 'choice', choices };
  const { field } = await fx.api('/api/core/research/fields', { method: 'POST', body });
  fx.ids.Step = field.id;
  await fx.set('gate', { Step: field.choices[3].id });
  await fx.click(fx.byKey(`head-jobs|${field.id}`));
  assert.deepEqual(
    fx.byKey('col-look').children.map((one) => one.value),
    ['', 'pill'],
  );
});
