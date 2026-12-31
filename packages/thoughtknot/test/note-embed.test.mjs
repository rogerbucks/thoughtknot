// Requirements: container_layouts, storage_contract
// Another note shown inside the words of a note, pressed on the real screen (#3459).
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeEmbed } from '../web/note-embed-line.js';
import { openTable, settle } from './note-table-fixture.mjs';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** `diary` says something before and after the lines in it, and "jobs" is a table of two items. */
async function open(t, lines, { at = 'diary', before = null, ...options } = {}) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = {};
  await import(`../web/mm-markdown.js?embed=${Math.random()}`);
  const fx = await openTable(t, options);
  fx.doc.createTextNode = (words) => Object.assign(fx.doc.createElement('#text'), { textContent: words });
  fx.write = (id, ...own) =>
    fx.repo.updateNode(id, fx.repo.getNode(id).rev, {
      content_json: { note: ['Before.', ...own, 'After.'].join('\n\n') },
    });
  fx.write('diary', ...lines);
  await before?.(fx);
  await fx.ws.load();
  await fx.ws.focusContainer(at);
  await wait();
  fx.places = () => fx.all().filter((el) => el.classList.contains('tk-embed'));
  fx.boxes = () => fx.all().filter((el) => el.classList.contains('tk-embed-box'));
  fx.keys = () => fx.all().map((el) => el.dataset.k);
  return fx;
}
const line = (id, as = 'card') => writeEmbed({ id, as });

test('a line shows the original as a table, between the words around it', async (t) => {
  const fx = await open(t, [line('jobs', 'table')]);
  const [box] = fx.boxes();
  assert.equal(box.attrs['aria-label'], 'jobs, shown as a table');
  assert.match(fx.words(box), /gate.*seeds/);
  assert.match(fx.words(box), /\$420\.50/);
  const all = fx.words(fx.hostEl);
  assert.ok(all.indexOf('Before.') < all.indexOf('gate') && all.indexOf('gate') < all.indexOf('After.'));
  assert.doesNotMatch(all, /tk:note|Shown here/);
});

test('a value changed in it changes the original, and every other place that shows it', async (t) => {
  const fx = await open(t, [line('jobs', 'table'), line('jobs', 'table')]);
  const cells = () => fx.keys().filter((k) => k?.startsWith(`cell-gate|${fx.ids.Owner}`));
  assert.equal(new Set(cells()).size, 2, 'the same item in two tables has two cells of its own');
  const td = fx.byKey(cells()[1]);
  td.focus();
  await fx.key(td, 'B');
  assert.equal(fx.keys().filter((k) => k?.startsWith('box-')).length, 1);
  const box = fx.byKey(`box-${cells()[1]}`);
  box.value = 'Bo';
  box.oninput();
  await fx.key(box, 'Enter');
  await wait();
  assert.equal(fx.props('gate').Owner, 'Bo');
  assert.equal(cells().filter((k) => fx.words(fx.byKey(k)).includes('Bo')).length, 2);
  assert.equal(JSON.parse(fx.repo.getNode('diary').content_json).note.includes('?as=table'), true);
});

test("the view belongs to the place, and the original's own filter goes for it too", async (t) => {
  const fx = await open(t, [line('jobs', 'chart'), line('jobs', 'table')], {
    before: (fx) =>
      fx.api('/api/core/research/view-overrides', {
        method: 'POST',
        body: {
          target_container_id: 'jobs',
          owner_id: 'app:options',
          persistence: 'saved',
          deltas_json: { v: 1, filter: { any: false, rules: [{ field: fx.ids.Owner, op: 'is', value: 'Ann' }] } },
        },
      }),
  });
  const [chart, table] = fx.boxes().map(fx.words);
  assert.match(chart, /Cost.*gate.*\$420\.50/);
  assert.doesNotMatch(chart, /seeds/, 'an item with no number has no bar');
  assert.match(table, /1 of 2 shown/);
  assert.doesNotMatch(table, /seeds/);
});

test('a note that would show itself is one line that opens it', async (t) => {
  const fx = await open(t, [line('diary'), line('gate')], { before: (fx) => fx.write('gate', line('diary')) });
  assert.deepEqual(
    fx.boxes().map((el) => el.dataset.nodeId),
    ['gate'],
  );
  const links = fx.keys().filter((k) => k === 'embed-link-diary');
  assert.equal(links.length, 2, 'once in its own words, and once inside the note that it shows');
});

test('a long chain and a great many places end in lines too', async (t) => {
  const fx = await open(t, [line('gate'), ...Array.from({ length: 45 }, () => line('allotment'))], {
    before: (fx) => (fx.write('gate', line('seeds')), fx.write('seeds', line('jobs'))),
  });
  const shown = fx.boxes().map((el) => el.dataset.nodeId);
  assert.deepEqual(shown.slice(0, 2), ['gate', 'seeds']);
  assert.ok(!shown.includes('jobs'));
  assert.equal(shown.length, 40);
  assert.ok(fx.byKey('embed-link-jobs') && fx.byKey('embed-link-allotment'));
});

test('a deleted original says so, and comes back', async (t) => {
  const fx = await open(t, [line('gate')]);
  await fx.api('/api/core/research/nodes/gate', { method: 'DELETE' });
  await fx.ws.load();
  await wait();
  assert.match(fx.words(fx.places()[0]), /"gate" was deleted\./);
  await fx.click(fx.byKey('embed-back-gate'));
  await wait();
  assert.equal(fx.boxes()[0].dataset.nodeId, 'gate');
});

test('an original that is not here says so without naming anything', async (t) => {
  const fx = await open(t, [line('no-such-note', 'table')]);
  const words = fx.words(fx.places()[0]);
  assert.match(words, /can't be shown here/);
  assert.doesNotMatch(words, /no-such-note/);
});

test('the bar of what is shown has no Delete, because that would delete the original', async (t) => {
  const fx = await open(t, [line('gate')]);
  const [box] = fx.boxes();
  box.onclick({ stopPropagation() {}, target: box });
  await settle();
  assert.ok(box.classList.contains('is-selected'));
  assert.ok(fx.byKey('item-open'));
  assert.equal(fx.byKey('item-bar-delete'), undefined);
  await fx.click(fx.byKey('item-more'));
  assert.ok(fx.byKey('item-used'));
  for (const key of ['item-delete', 'item-take-out', 'item-order-earlier']) assert.equal(fx.byKey(key), undefined, key);
});

test('what is shown in the words is no item of the note, also when it is one as well', async (t) => {
  const fx = await open(t, [], {
    at: 'jobs',
    before: (fx) => {
      fx.write('jobs', line('diary'), line('gate'));
      fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'flow' });
    },
  });
  const held = () =>
    fx.db.db
      .prepare("SELECT child_id FROM placements WHERE parent_id = 'jobs' AND deleted_at IS NULL ORDER BY order_idx")
      .all()
      .map((p) => p.child_id);
  assert.deepEqual(held(), ['gate', 'seeds']);
  const seeds = fx.all().find((el) => el.dataset.nodeId === 'seeds');
  fx.pressOn(seeds);
  await settle();
  await fx.click(fx.byKey('item-more'));
  await fx.click(fx.byKey('item-order-earlier'));
  await wait();
  assert.deepEqual(held(), ['seeds', 'gate']);
});
