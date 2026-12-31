// Requirements: container_layouts, storage_contract
// Mind map and Network (#3649).
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTAINER_MCP_TOOLS } from '../src/mcp-container-tools-schema.mjs';
import { hasLayout } from '../web/layout-registry.js';
import { MOST_LOOPS, mindOf, readLinked, ringOf } from '../web/link-graph.js';
import { optionsOf } from '../web/note-options.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
/** `ab bc` as arrows from a to b and from b to c. */
const arrows = (text) => text.split(' ').map(([from, to]) => ({ from, to }));
/** Branches as text, such as `a(b c)`. */
const text = (all) => all.map(({ id, under }) => (under.length > 0 ? `${id}(${text(under)})` : id)).join(' ');
const alsoOf = (all) =>
  all.flatMap(({ id, also, under }) => [
    ...also.map((one) => `${id}${one.isLoop ? '~' : '-'}${one.id}`),
    ...alsoOf(under),
  ]);

test('with the note in the middle every item is on a branch, once', () => {
  const mind = mindOf({ ids: [...'abcdefg'], arrows: arrows('ab ac bd cd ef fe') });
  assert.deepEqual([text(mind.end), text(mind.start)], ['a(b(d) c)', 'e(f) g']);
  assert.deepEqual(alsoOf([...mind.end, ...mind.start]), ['d-c', 'f~e']);
  assert.deepEqual(mind.loops, [['e', 'f']]);
  assert.deepEqual([mind.apart, mind.farther], [[], []]);
});

test('what follows a loop is on its branch, and the note in the middle shows every step', () => {
  const after = mindOf({ ids: [...'cabd'], arrows: arrows('ab ba ac de ed'), far: 1 });
  assert.deepEqual([text(after.end), text(after.start)], ['a(c b)', 'd']);
  const two = mindOf({ ids: [...'cdab'], arrows: arrows('ab ba ac cd dc') });
  assert.equal(text([...two.end, ...two.start]), 'a(c(d) b)');
  const all = mindOf({ ids: [...'abcd'], arrows: arrows('ab bc bd'), far: 1 });
  assert.equal(text([...all.end, ...all.start]), 'a(b(c d))');
});

test('with an item in the middle, what links to it is on one side and what it links to on the other', () => {
  const ids = [...'abcdefgh'];
  const links = arrows('ab bc cd xa ea fe gb'.replace('xa ', ''));
  const all = mindOf({ ids, arrows: links, centre: 'a' });
  // g links to b and to nothing nearer the middle, so it hangs from b.
  assert.deepEqual([text(all.end), text(all.start)], ['b(c(d) g)', 'e(f)']);
  assert.deepEqual([all.apart, all.farther], [['h'], []]);
  const near = mindOf({ ids, arrows: links, centre: 'a', far: 1 });
  assert.deepEqual([text(near.end), text(near.start)], ['b', 'e']);
  assert.deepEqual([near.apart, near.farther], [['h'], ['c', 'd', 'f', 'g']]);
});

test('loops are named once each, from the middle on, and not more than a few of them', () => {
  const { loops, end } = mindOf({ ids: [...'abc'], arrows: arrows('ab bc ca'), centre: 'b' });
  assert.deepEqual(loops, [['b', 'c', 'a']]);
  assert.deepEqual(alsoOf(end), ['a~b']);
  const ids = Array.from({ length: 12 }, (_, i) => `n${i}`);
  const each = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => ({ from, to })));
  const full = mindOf({ ids, arrows: each });
  assert.equal(full.loops.length, MOST_LOOPS);
  assert.equal(full.hasMore, true);
});

test('500 items that all follow each other are quick to put on branches and in a ring', () => {
  const ids = Array.from({ length: 500 }, (_, i) => `n${i}`);
  const links = ids.map((from, i) => ({ from, to: ids[(i + 1) % 500] }));
  const start = Date.now();
  assert.equal(mindOf({ ids, arrows: links, centre: 'n7' }).loops[0].length, 500);
  assert.equal(ringOf(ids, links).ring.length, 500);
  assert.ok(Date.now() - start < 1500);
});

test('a ring has only what is linked, with linked ones beside each other', () => {
  const { ring, apart } = ringOf([...'abcdef'], arrows('ad db ef'));
  assert.deepEqual(apart, ['c']);
  assert.deepEqual(ring.slice(0, 3).toSorted(), ['a', 'b', 'd']);
  assert.equal(ring[0], 'd');
});

test('what is stored is read without anything strange', () => {
  assert.deepEqual(readLinked(null), { centre: null, far: 0, isHidden: false });
  assert.deepEqual(readLinked({ centre: 4, far: 9, isHidden: 'yes' }), { centre: null, far: 0, isHidden: false });
  assert.deepEqual(readLinked({ centre: 'a', far: 2, isHidden: true }), { centre: 'a', far: 2, isHidden: true });
});

/** The garden with jobs, diary, peas, beans, corn, and links from peas to beans to corn. */
async function openIn(t, layout, { links = ['peas beans', 'beans corn'], ...given } = {}) {
  const fx = await openRealScreen(t, 'garden', given);
  for (const [i, id] of ['peas', 'beans', 'corn'].entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, order_idx: 10 + i });
  }
  for (const [from_id, to_id] of links.map((one) => one.split(' ')))
    fx.repo.createEdge({ id: `${from_id}>${to_id}`, from_id, to_id, kind: 'relates_to' });
  const reload = async () => {
    await fx.ws.load();
    await rest();
  };
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
  await reload();
  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const has = (cls) => fx.all(root()).filter((el) => el.classList.contains(cls));
  const minis = (el = root()) => fx.all(el).filter((one) => one.classList.contains('tk-mini'));
  const mini = (id) => minis().find((el) => el.dataset.nodeId === id);
  return Object.assign(fx, {
    ...{ root, has, reload, mini },
    ids: (cls) => has(cls).flatMap((el) => minis(el).map((one) => one.dataset.nodeId)),
    options: () => optionsOf(fx.ws.inner(), 'garden').linked,
    links: () =>
      fx.db.db
        .prepare("SELECT from_id || ' ' || to_id AS pair FROM edges WHERE deleted_at IS NULL AND kind = 'relates_to'")
        .all()
        .map(({ pair }) => pair)
        .toSorted(),
    drag: async (id, onto) => {
      await fx.point('pointerdown', mini(id));
      await fx.point('pointermove', mini(onto), { clientX: 40, clientY: 40 });
      const label = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
      await fx.point('pointerup', mini(onto), { clientX: 40, clientY: 40 });
      await rest();
      return label;
    },
    menu: async (id, ...keys) => {
      await fx.select(id);
      await fx.press('item-more');
      for (const key of keys) await fx.press(key);
      await rest();
    },
    undo: async () => {
      fx.doc.activeElement = null;
      await fx.pressKey('z');
      await rest();
    },
  });
}

test('the two are known to the picker and to an assistant, and show all items', async (t) => {
  const schema = JSON.stringify(CONTAINER_MCP_TOOLS);
  for (const mode of ['mind', 'network']) {
    assert.ok(hasLayout(mode) && schema.includes(`"${mode}"`), mode);
    const fx = await openIn(t, mode);
    assert.deepEqual(fx.ids('tk-linked').toSorted(), ['beans', 'corn', 'diary', 'jobs', 'peas'], mode);
    fx.db.db.prepare('UPDATE placements SET deleted_at = 1').run();
    await fx.reload();
    assert.deepEqual(fx.ids('tk-linked'), [], `${mode} without items`);
  }
});

test('a drop links the two, is not checked, and is one step of Undo', async (t) => {
  const fx = await openIn(t, 'network');
  const was = fx.links();
  assert.equal(await fx.drag('jobs', 'peas'), 'Link to peas');
  assert.deepEqual(fx.links(), [...was, 'jobs peas'].toSorted());
  assert.match(fx.said(), /jobs now links to peas\. It is not checked yet\./);
  const made = fx.db.db.prepare("SELECT trust_status, created_by_kind FROM edges WHERE from_id = 'jobs'").get();
  assert.deepEqual({ ...made }, { trust_status: 'not checked', created_by_kind: 'human' });
  await fx.undo();
  assert.deepEqual(fx.links(), was);
  assert.equal(await fx.drag('beans', 'peas'), 'They are linked already');
  assert.deepEqual(fx.links(), was);
});

test('in a mind map a drop makes a branch of what it is dropped on', async (t) => {
  const fx = await openIn(t, 'mind');
  assert.equal(await fx.drag('jobs', 'peas'), 'Link from peas');
  assert.ok(fx.links().includes('peas jobs'));
  assert.match(fx.said(), /peas now links to jobs/);
});

test('the menu of an item links it, takes a link away and puts it in the middle', async (t) => {
  const fx = await openIn(t, 'mind');
  await fx.menu('corn', 'item-links-to', 'link-to-jobs');
  assert.deepEqual(fx.links(), ['beans corn', 'corn jobs', 'peas beans']);
  await fx.menu('corn', 'item-links-off-beans>corn');
  assert.deepEqual(fx.links(), ['corn jobs', 'peas beans']);
  await fx.undo();
  assert.deepEqual(fx.links(), ['beans corn', 'corn jobs', 'peas beans']);
  fx.repo.createEdge({ id: 'again', from_id: 'beans', to_id: 'corn', kind: 'supports' });
  await fx.reload();
  await fx.menu('corn');
  assert.equal(fx.all().filter((el) => /^Take away the link from beans/.test(el._text ?? '')).length, 1);
  await fx.press('item-links-off-beans>corn');
  await rest();
  const kept = "SELECT id FROM edges WHERE deleted_at IS NULL AND from_id = 'beans' AND to_id = 'corn'";
  assert.equal(fx.db.db.prepare(kept).all().length, 0, 'both kinds go');
  await fx.undo();
  assert.equal(fx.db.db.prepare(kept).all().length, 2, 'and one Undo brings both back');
  await fx.menu('beans', 'item-links-middle');
  assert.equal(fx.options().centre, 'beans');
  assert.deepEqual(fx.ids('tk-mind-middle'), ['beans']);
  assert.deepEqual([fx.ids('tk-loose')], [['diary']]);
  await fx.press('mind-far-1-garden');
  await rest();
  assert.equal(fx.ids('tk-tree-one').includes('jobs'), false);
  assert.match(fx.has('tk-linked-say')[0]._text, /^1 more is further out/);
  await fx.press('mind-loose-garden');
  await rest();
  assert.deepEqual(fx.ids('tk-loose'), []);
  await fx.undo();
  assert.deepEqual(fx.ids('tk-loose'), ['diary']);
  await fx.press('mind-note-garden');
  await rest();
  assert.equal(fx.options().centre, null);
  assert.equal(fx.has('tk-mind-note')[0]._text, fx.repo.getNode('garden').title);
  assert.equal(fx.options().far, 1);
  assert.deepEqual(fx.has('tk-tree-also'), [], 'every step shows, so no link is told in words');
});

test('the panel of the layout chooses the middle too', async (t) => {
  const fx = await openIn(t, 'mind');
  await fx.press('layout');
  await fx.press('mind-middle-choose');
  await fx.press('mind-middle-corn');
  await rest();
  assert.deepEqual(fx.ids('tk-mind-middle'), ['corn']);
  await fx.press('mind-far-2');
  await rest();
  assert.equal(fx.options().far, 2);
  await fx.press('links-loose');
  await rest();
  assert.equal(fx.options().isHidden, true);
});

test('a loop is told in words, and a middle that is gone gives way to the note', async (t) => {
  const fx = await openIn(t, 'mind', { links: ['peas beans', 'beans corn', 'corn peas'] });
  assert.equal(fx.has('tk-loop')[0]._text, 'Goes round: peas, beans and corn, and back to peas');
  assert.deepEqual(fx.has('is-loop').map((el) => el._text), ['Goes round to peas']); // prettier-ignore
  await fx.menu('peas', 'item-links-middle');
  assert.deepEqual(fx.ids('tk-mind-middle'), ['peas']);
  fx.db.db.prepare("UPDATE placements SET deleted_at = 1 WHERE child_id = 'peas'").run();
  await fx.reload();
  assert.equal(fx.has('tk-mind-note').length, 1);
});

test('the lines of the selected item stand out, and each item says what it links to', async (t) => {
  const fx = await openIn(t, 'network');
  const lines = () => fx.has('tk-links').flatMap((svg) => svg.children);
  assert.equal(lines().length, 2);
  const words = (id) => fx.has('tk-net-one').find((el) => fx.all(el).includes(fx.mini(id))).children[1]._text;
  assert.equal(words('beans'), 'Links to corn. Linked from peas.');
  await fx.select('peas');
  assert.deepEqual(lines().map((el) => el.classList.contains('is-on')).toSorted(), [false, true]); // prettier-ignore
  for (let i = 0; i < 61; i++) {
    fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: `n${i}`, order_idx: 20 + i });
    fx.repo.createEdge({ from_id: 'peas', to_id: `n${i}`, kind: 'relates_to' });
  }
  await fx.reload();
  assert.equal(fx.has('tk-links').length, 0, 'too many for lines');
  assert.equal(fx.has('tk-net-one').length, 64);
  assert.match(words('peas'), /and 57 others\.$/);
});

test('a two-way link and one that goes no way are told in words, and several make one line with all arrows', async (t) => {
  const fx = await openIn(t, 'network', { links: [] });
  const link = (from_id, to_id, direction_mode, kind) => fx.repo.createEdge({ from_id, to_id, kind, direction_mode });
  link('peas', 'beans', 'bidirectional', 'relates_to');
  link('peas', 'beans', 'directed', 'supports');
  link('corn', 'jobs', 'undirected', 'relates_to');
  await fx.reload();
  const words = (id) => fx.has('tk-net-one').find((el) => fx.all(el).includes(fx.mini(id))).children[1]._text;
  assert.equal(words('peas'), 'Links to beans. Linked from beans.');
  assert.equal(words('beans'), 'Links to peas. Linked from peas.');
  assert.deepEqual([words('corn'), words('jobs')], ['Linked with jobs.', 'Linked with corn.']);
  const lines = fx.has('tk-links').flatMap((svg) => svg.children);
  const heads = lines.map(({ children }) => (children[1]?.getAttribute('d').match(/M/g) ?? []).length);
  assert.deepEqual(heads.toSorted(), [0, 2]);
});

test('a part branches off its whole, and linked items that are not linked to the middle are named so', async (t) => {
  const fx = await openIn(t, 'mind', { links: ['beans corn'] });
  fx.repo.createEdge({ from_id: 'jobs', to_id: 'peas', kind: 'part_of' });
  await fx.reload();
  const under = fx.has('tk-tree-line').find((el) => fx.all(el).includes(fx.mini('peas'))).parentNode;
  assert.ok(fx.all(under).includes(fx.mini('jobs')), 'jobs is under peas');
  await fx.menu('peas', 'item-links-middle');
  assert.equal(
    fx.byKey('mind-loose-garden')._text || fx.byKey('mind-loose-garden').getAttribute('aria-label'),
    'Hide 3 that are not linked to it',
  );
});

test('an item that was added or gone to shows, whatever is hidden, folded or further out', async (t) => {
  const fx = await openIn(t, 'mind');
  const { local } = fx.ws.inner();
  const goTo = async (id) => {
    local.newItems.clear();
    local.lookFor.set('garden', id);
    await fx.reload();
  };
  await fx.menu('peas', 'item-links-middle');
  await fx.press('mind-loose-garden');
  await fx.press('mind-far-1-garden');
  await rest();
  assert.deepEqual([fx.ids('tk-loose'), fx.mini('corn')], [[], undefined]);
  await goTo('jobs');
  assert.deepEqual(fx.ids('tk-loose'), ['jobs']);
  await goTo('corn');
  assert.ok(fx.mini('corn'));
  assert.deepEqual(fx.ids('tk-loose'), []);
  assert.equal(fx.options().far, 1, 'what the note keeps is as it was');
  await fx.press('mind-far-1-garden');
  await rest();
  assert.equal(fx.mini('corn'), undefined, 'a press on 1 step is followed');
  await goTo('corn');
  const [fold] = fx.has('tk-tree-fold');
  await fx.click(fold);
  await rest();
  assert.equal(fx.mini('corn'), undefined);
  await goTo('corn');
  assert.ok(fx.mini('corn'), 'its branch is open again');
});
