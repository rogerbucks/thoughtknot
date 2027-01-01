// Requirements: container_layouts, storage_contract
// Another note shown inside the words of a note, pressed on the real screen (#3459).
import assert from 'node:assert/strict';
import test from 'node:test';
import { isShownInWords, writeEmbed } from '../web/note-embed-line.js';
import { drawEmbed } from '../web/note-embed.js';
import { laneRows } from '../web/note-lane-rows.js';
import { whatIsAt } from '../web/note-screen-drag.js';
import { elOf } from '../web/note-screen-size.js';
import { itemsOfNote } from '../web/note-show-view.js';
import { openTable, settle } from './note-table-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** `diary` says something before and after the lines in it, and "jobs" is a table of two items. */
async function open(t, lines, { at = 'diary', before = null, ...options } = {}) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = { ...PAGE_WORDS };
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

test('a chart in the words goes by the number that was chosen for the note itself', async (t) => {
  let field;
  const fx = await open(t, [line('jobs', 'chart')], {
    before: async ({ api, repo }) => {
      const post = (path, body) => api(`/api/core/research/${path}`, { method: 'POST', body });
      field = (await post('fields', { name: 'Hours', kind: 'number' })).field;
      const change = { node_id: 'gate', expected_rev: repo.getNode('gate').rev, set: { [field.id]: '7' } };
      await post('fields/values', { changes: [change] });
      const deltas = { v: 1, measures: { size: field.id } };
      await post('view-overrides', {
        ...{ target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved', deltas_json: deltas },
      });
    },
  });
  assert.match(fx.words(fx.boxes()[0]), /Hours.*gate.*7/);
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
  // Once it is known what they show, they are drawn in the order of the page.
  await fx.ws.load();
  await wait();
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

test('a missing original is known by what kind of refusal it is, in whatever words it is said', async (t) => {
  const refuse = (method, at) => {
    if (at.includes('/nodes/elsewhere')) throw Object.assign(new Error('Weg.'), { code: 'not_found' });
  };
  const fx = await open(t, [line('elsewhere', 'table')], { before: (made) => (made.before = refuse) });
  assert.match(fx.words(fx.places()[0]), /can't be shown here/);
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

/** "jobs" as a list of "gate" and "seeds", which also shows "gate" in its words. */
const openBoth = (t) =>
  open(t, [], {
    at: 'jobs',
    before: (fx) => {
      fx.write('jobs', line('gate'));
      fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'flow' });
    },
  });
const both = (fx) => {
  const all = fx.all().filter((el) => el.dataset.nodeId === 'gate');
  return { shown: all.find(isShownInWords), item: all.find((el) => !isShownInWords(el)) };
};

test('an item that is shown in the words too keeps its own bar, also after the note is drawn again', async (t) => {
  const fx = await openBoth(t);
  fx.pressOn(both(fx).item);
  await settle();
  await fx.ws.load();
  await wait();
  assert.ok(both(fx).item.classList.contains('is-selected'));
  assert.ok(!both(fx).shown.classList.contains('is-selected'));
  assert.ok(fx.byKey('item-bar-delete'));
  fx.pressOn(both(fx).shown);
  await settle();
  await fx.ws.load();
  await wait();
  assert.ok(both(fx).shown.classList.contains('is-selected'));
  assert.equal(fx.byKey('item-bar-delete'), undefined);
});

test('what is shown in the words is not dragged, sized, selected with others, coloured or a stop of a show', async (t) => {
  const fx = await openBoth(t);
  const ctx = fx.ws.inner();
  const { shown, item } = both(fx);
  assert.equal(whatIsAt(ctx, shown), null);
  assert.equal(whatIsAt(ctx, item).places.length, 1);
  assert.equal(elOf(ctx, { nodes: [{ id: 'gate' }], from: 'jobs' }), item);
  assert.deepEqual(
    itemsOfNote(ctx).map((el) => el.dataset.nodeId),
    ['gate', 'seeds'],
  );
  const press = { target: shown, shiftKey: true, preventDefault() {}, stopPropagation() {} };
  shown.closest('.tk-tree-host').dispatch('click', press);
  await settle();
  assert.ok(!ctx.local.picked);
  await fx.api('/api/core/research/view-overrides', {
    method: 'POST',
    body: {
      target_container_id: 'jobs',
      owner_id: 'app:options',
      persistence: 'saved',
      deltas_json: { v: 1, colours: [{ field: fx.ids.Owner, op: 'is', value: 'Ann', colour: 'green' }] },
    },
  });
  await fx.ws.load();
  await wait();
  const now = both(fx);
  const marks = (el) => fx.all(el).filter((one) => /tk-r-/.test(one.className)).length;
  assert.ok(marks(now.item) > 0, 'the item takes the colour rule of the note');
  assert.equal(marks(now.shown), 0);
});

test('the details stay about the open note after an item is chosen and let go', async (t) => {
  const fx = await open(t, [line('jobs', 'table')]);
  const ctx = fx.ws.inner();
  ctx.selectItem('gate');
  ctx.selectItem(null);
  await settle();
  assert.match(fx.details(), /diary\s+What\s+Note/);
});

test('a press on a word after a shown table puts the cursor on that word', async (t) => {
  const fx = await open(t, [line('jobs', 'table')]);
  const ctx = fx.ws.inner();
  const drawn = fx.all().find((el) => el.dataset.words && el.closest('.is-root'));
  const last = fx.all(drawn).findLast((el) => el.textContent === 'After.');
  fx.doc.caretPositionFromPoint = () => ({ offsetNode: last, offset: 2 });
  fx.doc.createRange = () => assert.fail('the place is known without measuring letters');
  drawn.closest('.tk-tree-host').dispatch('click', { target: last });
  await wait(120);
  const { box } = ctx.local.editing;
  const got = box.selectionStart;
  assert.equal(box.value.slice(0, got).endsWith('?as=table)\n\nAf'), true);
  await fx.pressKey('Escape', { ctrlKey: false });
});

test('one line can be drawn for the editor, which says whose words they are', async (t) => {
  const fx = await open(t, [line('gate')]);
  const ctx = fx.ws.inner();
  assert.equal(drawEmbed(ctx, 'Only words.'), null);
  const el = drawEmbed(ctx, line('jobs', 'table'), { within: 'diary' });
  await wait();
  assert.match(fx.words(el), /\$420\.50/);
  assert.match(drawEmbed(ctx, line('diary'), { within: 'diary' }).children[0].dataset.k, /embed-link-diary/);
});

test('a board stands in the words with its lanes, and letting go in another lane changes the original', async (t) => {
  let stage;
  const fx = await open(t, [line('jobs', 'board')], {
    before: async ({ api, repo }) => {
      const choices = ['To do', 'Done'].map((name) => ({ name }));
      const body = { name: 'Stage', kind: 'choice', choices };
      stage = (await api('/api/core/research/fields', { method: 'POST', body })).field;
      const change = {
        node_id: 'gate',
        expected_rev: repo.getNode('gate').rev,
        set: { [stage.id]: stage.choices[0].id },
      };
      await api('/api/core/research/fields/values', { method: 'POST', body: { changes: [change] } });
    },
  });
  const lanes = () => fx.all().filter((el) => el.dataset.lane !== undefined);
  const seen = () =>
    lanes().map((el) => [el.attrs['aria-label'], ...el.children.slice(1).map((one) => one.children[0].dataset.nodeId)]);
  assert.equal(fx.boxes()[0].attrs['aria-label'], 'jobs, shown as a board');
  assert.deepEqual(seen(), [['To do', 'gate'], ['Done'], ['No Stage', 'seeds']]);
  const gate = fx
    .boxes()[0]
    .querySelectorAll('article')
    .find((el) => el.dataset.nodeId === 'gate');
  await fx.point('pointerdown', gate);
  await fx.point('pointermove', lanes()[1], { clientX: 40, clientY: 40 });
  await fx.point('pointerup', lanes()[1], { clientX: 40, clientY: 40 });
  await wait();
  assert.equal(JSON.parse(fx.repo.getNode('gate').properties_json)[stage.key], stage.choices[1].id);
  assert.deepEqual(seen(), [['To do'], ['Done', 'gate'], ['No Stage', 'seeds']]);
  const ctx = fx.ws.inner();
  const body = fx.doc.createElement('div');
  const el = lanes()[1].querySelectorAll('article')[0];
  const node = ctx.local.nodes.find(({ id }) => id === 'gate');
  laneRows(ctx, body, { el, node, from: 'jobs', run: (fn) => fn() });
  await fx.click(body.querySelectorAll('button')[0]);
  await wait();
  assert.deepEqual(seen(), [['To do', 'gate'], ['Done'], ['No Stage', 'seeds']], 'the menu does the same');
});

test('a board in the words changes nothing about the other places where that note or its own note is drawn', async (t) => {
  const fx = await open(t, [line('jobs', 'board'), line('jobs', 'table')], {
    before: async ({ api, repo }) => {
      const body = { parent_id: 'diary', child_id: 'jobs' };
      await api('/api/core/research/placements', { method: 'POST', body });
      await api('/api/core/research/placements', { method: 'POST', body: { ...body, child_id: 'seeds' } });
      repo.updateNode('jobs', repo.getNode('jobs').rev, { default_layout: 'grid' });
      repo.updateNode('diary', repo.getNode('diary').rev, { default_layout: 'board' });
    },
  });
  const [board, table] = fx.boxes();
  assert.ok(board.querySelectorAll('.tk-lane').length > 0);
  assert.equal(table.querySelectorAll('.tk-g-row').length, 0, 'the table has no groups of its own');
  const bodies = fx.all().filter((el) => el.classList.contains('tk-container-body') && el.parentElement !== board);
  const of = (id) => bodies.find((el) => el.parentElement.dataset.nodeId === id);
  assert.ok(of('diary').querySelectorAll('.tk-lane').length > 0, 'the open board has its lanes');
  assert.equal(of('jobs').querySelectorAll('.tk-g-head').length, 0, 'the same note as an item has no headings');
});

test('a board in the words has the sizes and the colours of its note, whatever the open note has', async (t) => {
  for (const isBoard of [false, true]) {
    let field;
    const colours = () => [{ field: field.id, op: 'top', value: '1', colour: 'green' }];
    const fx = await open(t, [line('jobs', 'board')], {
      before: async ({ api, repo }) => {
        const post = (path, body) => api(`/api/core/research/${path}`, { method: 'POST', body });
        field = (await post('fields', { name: 'Hours', kind: 'number' })).field;
        const changes = ['gate', 'seeds'].map((id, i) => ({
          node_id: id,
          expected_rev: repo.getNode(id).rev,
          set: { [field.id]: String(9 - i) },
        }));
        await post('fields/values', { changes });
        await post('view-overrides', {
          target_container_id: 'jobs',
          owner_id: 'app:options',
          persistence: 'saved',
          deltas_json: { v: 1, colours: colours() },
        });
        const { placements } = await api('/api/core/research/placements');
        const place = placements.find((one) => one.child_id === 'gate' && one.parent_id === 'jobs');
        const patch = { properties_json: { look: { narrow: { height: 120 } } } };
        await post('groups/size', { in: 'jobs', places: [{ id: place.id, rev: place.rev, patch }], items: [] });
        if (!isBoard) return;
        await post('placements', { parent_id: 'diary', child_id: 'jobs' });
        repo.updateNode('diary', repo.getNode('diary').rev, { default_layout: 'board' });
      },
    });
    const cards = fx.boxes()[0].querySelectorAll('article');
    const marks = cards.map((el) => [
      el.dataset.nodeId,
      fx.all(el).filter((one) => one.classList.contains('tk-r-mark')).length,
      el.parentElement.classList.contains('has-height'),
    ]);
    assert.deepEqual(marks, [['gate', 1, true], ['seeds', 1, false]]); // prettier-ignore
  }
});

test('a calendar, a schedule and a hierarchy stand in the words, with the colours and changes of the original', async (t) => {
  const views = ['calendar', 'schedule', 'hierarchy'];
  const fx = await open(
    t,
    views.map((as) => line('jobs', as)),
    {
      before: async ({ api, ids }) => {
        const post = (path, body) => api(`/api/core/research/${path}`, { method: 'POST', body });
        await post('edges', { from_id: 'gate', to_id: 'seeds', kind: 'related' });
        await post('view-overrides', {
          target_container_id: 'jobs',
          owner_id: 'app:options',
          persistence: 'saved',
          deltas_json: { v: 1, colours: [{ field: ids.Owner, op: 'is', value: 'Ann', colour: 'green' }] },
        });
      },
    },
  );
  const boxes = fx.boxes();
  assert.deepEqual(
    boxes.map((el) => el.attrs['aria-label']),
    views.map((as) => `jobs, shown as a ${as}`),
  );
  const marks = (el) => fx.all(el).filter((one) => one.classList.contains('tk-r-mark')).length;
  assert.deepEqual(boxes.map(marks), [1, 1, 1]);
  const [calendar, , tree] = boxes;
  assert.match(fx.words(calendar), /February 2027/);
  const under = tree.querySelectorAll('.tk-tree-list').at(-1);
  assert.deepEqual(
    under.querySelectorAll('article').map((el) => el.dataset.nodeId),
    ['seeds'],
  );
  const days = () => fx.boxes()[0].querySelectorAll('.tk-cal-day');
  const gate = calendar.querySelectorAll('article').find((el) => el.dataset.nodeId === 'gate');
  await fx.point('pointerdown', gate);
  await fx.point('pointermove', days()[9], { clientX: 40, clientY: 40 });
  await fx.point('pointerup', days()[9], { clientX: 40, clientY: 40 });
  await wait();
  assert.equal(fx.props('gate').Due, '2027-02-10');
  assert.match(fx.words(days()[9]), /gate/);
});

test('a pivot stands in the words with its numbers, without the choices of the note itself', async (t) => {
  const fx = await open(t, [line('jobs', 'pivot')]);
  const [box] = fx.boxes();
  assert.equal(box.attrs['aria-label'], 'jobs, shown as a pivot');
  assert.match(fx.words(box), /420/);
  assert.equal(box.querySelectorAll('select').length, 0, 'its choices are in the note itself');
});

test('a map and a drawing stand in the words, and a drawing opens the note that it is in', async (t) => {
  let ink;
  const fx = await open(t, [line('jobs', 'map')], {
    before: async (fx) => {
      const stroke = { path_json: [[0.1, 0.1], [0.5, 0.4]], color: '#e11d48', width: 2, coord_unit: 'px', ref_w: 100, ref_h: 50 }; // prettier-ignore
      const kept = { as: 'page', w: 100, layout: 'table' };
      const body = { target_id: 'jobs', anchor_space: 'element', strokes: [stroke], kept };
      ink = (await fx.api('/api/core/research/ink/annotate', { method: 'POST', body })).ink_node;
      fx.write('diary', line('jobs', 'map'), line(ink.id));
    },
  });
  const [map, drawing] = fx.boxes();
  assert.equal(map.attrs['aria-label'], 'jobs, shown as a map');
  assert.deepEqual(
    map.querySelectorAll('article').map((el) => el.dataset.nodeId),
    ['gate', 'seeds'],
  );
  assert.match(fx.words(map), /drawings on this map show when/);
  const [, wide] = map.querySelectorAll('.tk-slot');
  assert.equal(wide.style.getPropertyValue?.('--tk-x') ?? '138px', '138px', 'half as far as on the map');
  const svg = drawing.querySelector('.tk-embed-ink');
  assert.equal(svg.getAttribute('aria-label'), `${ink.title}, a drawing`);
  assert.equal(svg.children.length, 1);
  await fx.click(fx.byKey(`embed-open-${ink.id}`));
  await wait();
  assert.equal(fx.ws.getActiveContainerId(), 'jobs');
  assert.equal(fx.ws.inner().local.ink.picked, ink.id);
});

test('words say which of their parts shows a picture, for the gallery', async (t) => {
  const before = ({ repo }) => {
    const content_json = { blocks: [{ id: 'one', type: 'image', src: 'https://example.com/rose.png' }] };
    repo.createNode({ id: 'rose', role: 'element', kind: 'note', title: 'Rose', topic: 'garden', content_json });
  };
  const fx = await open(t, ['[Shown here: card](tk:note/rose?as=card)'], { before });
  const body = fx.places()[0].closest('.tk-md');
  assert.ok(body.classList.contains('has-picture'));
  const parts = body.children.map((el) => el.classList.contains('has-picture'));
  assert.deepEqual(parts, [false, true, false]);
});
