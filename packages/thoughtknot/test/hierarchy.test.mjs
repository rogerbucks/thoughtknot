// Requirements: container_layouts
// The hierarchy of a note (#3488).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

/** A made-up company: Ana over Ben and Cy, Cy over Dee, and Eve by herself. */
async function openTree(t, { layout = 'hierarchy' } = {}) {
  const fx = await openRealScreen(t, 'jobs');
  fx.repo.createNode({ id: 'firm', role: 'container', kind: 'note', title: 'Firm', topic: 'garden', default_layout: layout }); // prettier-ignore
  for (const [i, id] of ['ana', 'ben', 'cy', 'dee', 'eve'].entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'firm', child_id: id, order_idx: i });
  }
  const link = (from_id, to_id, kind = 'links_to') => fx.repo.createEdge({ from_id, to_id, kind });
  fx.link = link;
  link('ana', 'ben');
  link('cy', 'ana', 'reports_to');
  link('cy', 'dee');
  await fx.ws.load();
  await fx.ws.focusContainer('firm');
  await rest();
  fx.item = (id) => fx.all().find((el) => el.dataset.nodeId === id && el.classList.contains('tk-mini'));
  const read = (list) =>
    list.children.map((row) => {
      const [line, under] = row.children;
      const { nodeId } = line.children[0].children[0].dataset;
      return under ? [nodeId, read(under)] : nodeId;
    });
  fx.tree = () => read(fx.all().find((el) => el.classList.contains('is-top')));
  fx.order = () =>
    fx.repo.listPlacements?.({ parent_id: 'firm' })?.map((p) => p.child_id) ??
    fx.db.db.prepare("SELECT child_id FROM placements WHERE parent_id = 'firm' ORDER BY order_idx").all().map((p) => p.child_id); // prettier-ignore
  fx.drag = async (id, to, { at = 0.5, hold = 0 } = {}) => {
    if (to.getBoundingClientRect) to.getBoundingClientRect = () => ({ left: 0, right: 200, width: 200, top: 0, bottom: 100, height: 100 }); // prettier-ignore
    const by = { clientX: 50, clientY: at * 100 };
    await fx.point('pointerdown', fx.item(id), { clientX: 0, clientY: 200 });
    await fx.point('pointermove', to, { clientX: 50, clientY: 180 });
    await fx.point('pointermove', to, by);
    if (hold) await rest(hold);
    const label = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
    await fx.point('pointerup', to, by);
    await rest(80);
    return label;
  };
  fx.free = () => fx.all().find((el) => el.classList.contains('tk-tree-scroll'));
  return fx;
}
const FIRST = [['ana', ['ben', ['cy', ['dee']]]], 'eve'];

test('a hierarchy starts from the links, in the direction that each one has, and saves nothing', async (t) => {
  const fx = await openTree(t);
  assert.deepEqual(fx.tree(), FIRST);
  const kept = fx.db.db.prepare("SELECT count(*) AS n FROM view_overrides WHERE owner_id = 'app:options'").get();
  assert.equal(kept.n, 0);
});

test('a drop puts an item with its branch under another, in this note only, and Undo puts it back', async (t) => {
  const fx = await openTree(t);
  const links = () => fx.db.db.prepare('SELECT count(*) AS n FROM edges WHERE deleted_at IS NULL').get().n;
  const was = links();
  assert.equal(await fx.drag('cy', fx.item('eve')), 'Put under eve');
  assert.deepEqual(fx.tree(), [
    ['ana', ['ben']],
    ['eve', [['cy', ['dee']]]],
  ]);
  assert.equal(links(), was);
  assert.equal(await fx.drag('cy', fx.free()), 'Put at the top');
  assert.deepEqual(fx.tree(), [['ana', ['ben']], ['cy', ['dee']], 'eve'], 'its link does not take it back');
  await fx.pressKey('z');
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(fx.tree(), FIRST);
});

test('an item can not go under itself, also not further down', async (t) => {
  const fx = await openTree(t);
  assert.equal(await fx.drag('ana', fx.item('dee')), 'It can not go under itself');
  assert.deepEqual(fx.tree(), FIRST);
});

test('at the edge of an item it goes beside that one, in the order of the note', async (t) => {
  const fx = await openTree(t);
  assert.equal(await fx.drag('eve', fx.item('ben'), { at: 0.1 }), 'Put before ben');
  assert.deepEqual(fx.tree(), [['ana', ['eve', 'ben', ['cy', ['dee']]]]]);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(fx.tree(), FIRST, 'both changes are one step');
});

test('a branch folds and says how many it holds', async (t) => {
  const fx = await openTree(t);
  await fx.press('tree-fold-ana');
  assert.deepEqual(fx.tree(), ['ana', 'eve']);
  const fold = fx.byKey('tree-fold-ana');
  assert.deepEqual([fold._text, fold.attrs['aria-label']], ['3', 'Show the 3 under ana']);
  await fx.press('tree-fold-ana');
  assert.deepEqual(fx.tree(), FIRST);
});

test('another link shows as words, and links that go round end somewhere', async (t) => {
  const fx = await openTree(t);
  fx.link('eve', 'ben');
  fx.link('dee', 'ana');
  await fx.ws.load();
  await rest();
  assert.deepEqual(fx.tree(), FIRST);
  assert.match(fx.words(fx.item('ben')), /Also under eve/);
});

test('the menu does what a drag does, and adds a note under or beside an item', async (t) => {
  const fx = await openTree(t);
  await fx.click(fx.item('ben'));
  await fx.press('item-more');
  await fx.press('item-tree-under');
  await fx.press('under-eve');
  await rest(80);
  assert.deepEqual(fx.tree(), [
    ['ana', [['cy', ['dee']]]],
    ['eve', ['ben']],
  ]);
  await fx.click(fx.item('ben'));
  await fx.press('item-more');
  await fx.press('item-tree-top');
  await rest(80);
  assert.deepEqual(fx.tree().slice(1), ['ben', 'eve']);
  await fx.click(fx.item('eve'));
  await fx.press('item-more');
  await fx.press('item-tree-add');
  await rest(150);
  const [eve, under] = fx.tree().at(-1);
  assert.deepEqual([eve, under.length], ['eve', 1]);
});

test('it can go another way, and be arranged from the links again', async (t) => {
  const fx = await openTree(t);
  await fx.drag('cy', fx.item('eve'));
  await fx.press('layout');
  await fx.press('tree-outline');
  await rest();
  assert.ok(fx.all().some((el) => el.className === 'tk-tree is-outline'));
  await fx.press('tree-links');
  await rest();
  assert.deepEqual(fx.tree(), FIRST);
  assert.ok(fx.all().some((el) => el.className === 'tk-tree is-outline'));
});

test('an item that is selected with one under it keeps that under it', async (t) => {
  const fx = await openTree(t);
  const host = fx.item('ana').closest('.tk-tree-host');
  for (const id of ['cy', 'dee']) host.dispatch('click', { target: fx.item(id), shiftKey: true });
  assert.equal(await fx.drag('cy', fx.item('eve')), 'Put under eve');
  assert.deepEqual(fx.tree(), [
    ['ana', ['ben']],
    ['eve', [['cy', ['dee']]]],
  ]);
});

test('the menu puts an item before or after the one beside it, as a drag does', async (t) => {
  const fx = await openTree(t);
  await fx.select('cy');
  await fx.press('item-more');
  assert.equal(fx.byKey('item-tree-later'), undefined, 'it is the last there');
  await fx.press('item-tree-earlier');
  await rest(80);
  assert.deepEqual(fx.tree(), [['ana', [['cy', ['dee']], 'ben']], 'eve']);
});

test('what an area lists without a place has its links, and can be moved and ordered', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true });
  for (const id of ['oak', 'ash', 'elm'])
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', properties_json: { _legacy_collection: 'items', _legacy_id: id } }); // prettier-ignore
  fx.repo.createEdge({ from_id: 'oak', to_id: 'ash', kind: 'links_to' });
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'hierarchy' });
  await fx.ws.load();
  await rest();
  const lines = () => fx.all().filter((el) => el.classList.contains('tk-tree-line')).map((el) => fx.all(el).find((one) => one.dataset.nodeId).dataset.nodeId); // prettier-ignore
  const tree = () => fx.ws.inner().local.noteOptions.map((row) => JSON.parse(row.deltas_json).tree?.under);
  assert.ok(lines().indexOf('ash') === lines().indexOf('oak') + 1, `the link counts: ${lines()}`);
  await fx.select('elm');
  await fx.press('item-more');
  await fx.press('item-tree-under');
  await fx.press('under-ash');
  await rest(80);
  assert.equal(tree()[0].elm, 'ash');
  assert.ok(lines().indexOf('elm') === lines().indexOf('ash') + 1);
  await fx.select('elm');
  await fx.press('item-more');
  await fx.press('item-tree-top');
  await rest(80);
  await fx.select('elm');
  await fx.press('item-more');
  const was = lines();
  await fx.press('item-tree-earlier');
  await rest(80);
  assert.ok(lines().indexOf('elm') < was.indexOf('elm'), `${was} became ${lines()}`);
});

test('holding over an item does what letting go at once does, and never takes it out of the note', async (t) => {
  const fx = await openTree(t);
  assert.equal(await fx.drag('eve', fx.item('dee'), { hold: 450 }), 'Put under dee');
  assert.deepEqual(fx.tree(), [['ana', ['ben', ['cy', [['dee', ['eve']]]]]]]);
  assert.match(await fx.drag('cy', fx.item('dee'), { hold: 450 }), /under itself/);
  assert.equal(fx.order().length, 5);
});

test('Earlier goes past the one that shows before it, not one that a filter leaves out', async (t) => {
  const fx = await openTree(t);
  for (const id of ['ben', 'cy', 'dee', 'eve']) {
    await fx.select(id);
    await fx.press('item-more');
    if (fx.byKey('item-tree-top')) await fx.press('item-tree-top');
    await rest(80);
  }
  const rules = [{ field: 'name', part: null, op: 'hasnot', value: 'dee' }];
  await fx.api(`/api/core/research/view-overrides/${fx.ws.inner().local.noteOptions[0].id}`, {
    method: 'PATCH',
    body: { expected_rev: fx.ws.inner().local.noteOptions[0].rev, patch: { deltas_json: { ...JSON.parse(fx.ws.inner().local.noteOptions[0].deltas_json), filter: { any: false, rules } } } }, // prettier-ignore
  });
  await fx.ws.load();
  assert.deepEqual(fx.tree(), ['ana', 'ben', 'cy', 'eve']);
  await fx.select('eve');
  await fx.press('item-more');
  await fx.press('item-tree-earlier');
  await rest(80);
  assert.deepEqual(fx.tree(), ['ana', 'ben', 'eve', 'cy']);
});

test('side by side, an item goes before or after by left and right, turned round from right to left', async (t) => {
  const fx = await openTree(t);
  const was = globalThis.getComputedStyle;
  t.after(() => (globalThis.getComputedStyle = was));
  let direction = 'ltr';
  globalThis.getComputedStyle = () => ({ direction, getPropertyValue: (name) => (name === '--tk-beside' ? '1' : '') });
  const aim = async (x) => {
    const to = fx.item('ben');
    to.getBoundingClientRect = () => ({ left: 0, right: 200, width: 200, top: 0, bottom: 100, height: 100 });
    await fx.point('pointerdown', fx.item('eve'), { clientX: 0, clientY: 200 });
    await fx.point('pointermove', to, { clientX: x, clientY: 80 });
    await fx.point('pointermove', to, { clientX: x, clientY: 50 });
    const label = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
    await fx.point('pointercancel', to, { clientX: x, clientY: 50 });
    return label;
  };
  assert.deepEqual(
    [await aim(10), await aim(100), await aim(190)],
    ['Put before ben', 'Put under ben', 'Put after ben'],
  );
  direction = 'rtl';
  assert.deepEqual([await aim(10), await aim(190)], ['Put after ben', 'Put before ben']);
});

test('an item keeps its place under one that is in the Bin, and a kind of link can have spaces', async (t) => {
  const fx = await openTree(t);
  await fx.drag('eve', fx.item('cy'));
  fx.db.db.prepare("UPDATE nodes SET deleted_at = '2027-01-01T00:00:00Z' WHERE id = 'cy'").run();
  await fx.ws.load();
  await fx.drag('dee', fx.item('ana'));
  fx.db.db.prepare("UPDATE nodes SET deleted_at = NULL WHERE id = 'cy'").run();
  await fx.ws.load();
  assert.match(JSON.stringify(fx.tree()), /\["cy",\["eve"\]\]/);
  const other = await openTree(t);
  other.link('eve', 'dee', 'Part of');
  await other.ws.load();
  assert.match(JSON.stringify(other.tree()), /\["dee",\["eve"\]\]/);
});
