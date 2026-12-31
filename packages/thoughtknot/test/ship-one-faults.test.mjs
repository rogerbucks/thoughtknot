// Requirements: container_layouts, storage_contract
// Faults that the reviewers of the first ship found on the note screen (#3447).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderEmbeddedMapElement } from '../web/container-render-views.js';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { buildMaps } from '../web/stage2-scope.js';
import { buildScopedMaps } from '../web/stage2-slash-actions.js';
import { notLoaded } from '../web/note-screen-subline.js';
import { renderUnifiedMultimediaBody } from '../web/multimedia-block-view.js';
import { leaveNew } from '../web/note-options.js';
import { reveal } from '../web/note-screen-used.js';
import { ALL_AREAS } from '../web/research-scope.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const openTitle = (fx) => fx.byKey('title').textContent;
const BY = 'by=device-of-the-mac';
const post = (fx, path, body) => fx.api(`${HERE}${path}?${BY}`, { method: 'POST', body });

/** Whether what holds the search box, or anything around that, is hidden. */
function isShut(fx) {
  let el = fx.all().find((one) => one.className.includes('tk-search-input'));
  while (el && !el.hidden) el = el.parentElement;
  return Boolean(el);
}
async function search(fx, words) {
  await fx.press('search');
  await fx.press('find-all');
  const box = fx.all().find((el) => el.className.includes('tk-search-input'));
  assert.equal(isShut(fx), false);
  assert.equal(box.attrs['data-first'], '1', 'the panel opens with the cursor here');
  box.value = words;
  box.oninput();
  return fx.all().filter((el) => el.className.includes('tk-search-hit-chip'));
}

test('a search result that is not on the screen opens where it is, and closes the panel', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.createNode({ id: 'elsewhere', role: 'container', kind: 'note', title: 'Trip to the coast', topic: 'garden' });
  fx.repo.createNode({ id: 'tent', role: 'element', kind: 'note', title: 'Zebra tent', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'elsewhere', child_id: 'tent', order_idx: 0 });
  await fx.ws.load();
  const [hit] = await search(fx, 'zebra tent');
  hit.onclick();
  await rest();
  assert.equal(openTitle(fx), 'Trip to the coast');
  const found = fx.all().find((el) => el.dataset.nodeId === 'tent');
  assert.ok(found.classList.contains('is-selected'), 'the item that was found is the selected one');
  assert.ok(isShut(fx), 'the panel is closed');
  const [note] = await search(fx, 'garden');
  assert.ok(note);
});

test('an item that no note holds opens by itself from search', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.createNode({ id: 'stray', role: 'element', kind: 'note', title: 'Lone heron', topic: 'pond' });
  await fx.ws.load();
  const [hit] = await search(fx, 'lone heron');
  hit.onclick();
  await rest();
  assert.equal(openTitle(fx), 'Lone heron');
});

test('Add opens with the cursor in its box, but not on a phone, where the keyboard would cover the rest', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add');
  assert.equal(fx.byKey('add-name').dataset.first, '1');
  await fx.press('add');
  fx.doc.defaultView = { ...fx.doc.defaultView, matchMedia: (query) => ({ matches: query === '(pointer: coarse)' }) };
  await fx.press('add');
  assert.equal(fx.byKey('add-name').dataset.first, undefined);
});

test('a map inside a note is an item with a name, and opens without opening the note around it', () => {
  const doc = makeFakeDoc();
  const did = [];
  const box = renderEmbeddedMapElement(doc, {
    mode: 'live_preview',
    childNode: { id: 'beds', title: 'Beds' },
    placement: {},
    count: 2,
    callbacks: { onOpen: (id) => did.push(`open ${id}`), onPick: (id) => did.push(`select ${id}`) },
  });
  assert.deepEqual([box.dataset.nodeId, box.tabIndex, box.attrs['aria-label']], ['beds', 0, 'Beds']);
  let stopped = 0;
  const ev = { target: box, stopPropagation: () => (stopped += 1) };
  box.onclick(ev);
  const open = [...box.querySelectorAll('button')][0];
  assert.equal(open.textContent, 'Open the canvas');
  open.onclick(ev);
  assert.deepEqual([did, stopped], [['select beds', 'open beds'], 2]);
});

test('a new note starts empty', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add');
  await fx.press('add-holder');
  await rest();
  const made = fx.repo.listNodes?.({ limit: 100 }) ?? fx.db.db.prepare('SELECT * FROM nodes').all();
  const row = made.find((n) => n.title === 'New Note');
  assert.equal(row.content_json, '{}');
});

test('taking a group apart keeps the size and the place of its items on a map', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.createNode({
    id: 'map',
    role: 'container',
    kind: 'note',
    title: 'Map',
    topic: 'garden',
    default_layout: 'spatial',
  });
  const at = { a: { x: 300, y: 80, w: 340, h: 200 }, b: { x: 60, y: 400, w: 160, h: null } };
  for (const [id, box] of Object.entries(at)) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ id: `map>${id}`, parent_id: 'map', child_id: id, order_idx: 0, ...box });
  }
  // One that has no place yet comes first, and does not take the place of the others away.
  fx.repo.createNode({ id: 'c', role: 'element', kind: 'note', title: 'c', topic: 'garden' });
  fx.repo.createPlacement({ id: 'map>c', parent_id: 'map', child_id: 'c', order_idx: -1 });
  const places = listPlacements(fx.db, { parentId: 'map' }).map(({ id, rev }) => ({ id, rev }));
  const { group, placement } = await post(fx, '/groups', { parent_id: 'map', places });
  assert.deepEqual([placement.x, placement.y], [60, 80]);
  await fx.api(`${HERE}/nodes/${group.id}?${BY}`, { method: 'DELETE', body: { expected_rev: group.rev } });
  const now = listPlacements(fx.db, { parentId: 'map' });
  assert.deepEqual(Object.fromEntries(now.map(({ child_id: id, x, y, w, h }) => [id, { x, y, w, h }])), {
    ...at,
    c: { x: null, y: null, w: null, h: null },
  });
});

test('two windows that each make the first setting of a note keep both', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const row = (deltas_json) => ({
    ...{ target_container_id: 'garden', owner_id: 'app:options', persistence: 'saved', deltas_json },
  });
  const one = await post(fx, '/view-overrides', row({ v: 1, zoom: { desktop: 1.5 } }));
  const two = await post(
    fx,
    '/view-overrides',
    row({ v: 1, zoom: { phone: 2 }, sort: [{ field: 'name', isDown: true }] }),
  );
  assert.equal(two.view_override.id, one.view_override.id);
  const all = fx.db.db.prepare("SELECT * FROM view_overrides WHERE owner_id = 'app:options'").all();
  assert.equal(all.length, 1);
  assert.deepEqual(JSON.parse(all[0].deltas_json), {
    ...{ v: 1, zoom: { desktop: 1.5, phone: 2 } },
    sort: [{ field: 'name', isDown: true }],
  });
  await assert.rejects(post(fx, '/view-overrides', row('{')), /not valid/);
  await assert.rejects(post(fx, '/view-overrides', row([1])), /not valid/);
  // Another reader's own view is a row of its own.
  const other = { ...row({ calmMode: true }), owner_id: 'reader' };
  assert.notEqual((await post(fx, '/view-overrides', other)).view_override.id, one.view_override.id);
});

test('an item whose note could not be loaded is still listed', () => {
  const local = {
    rootNodeId: ALL_AREAS,
    activeContainerId: ALL_AREAS,
    nodes: [
      { id: 'here', role: 'container', kind: 'note', title: 'Here' },
      { id: 'inside', role: 'container', kind: 'note', title: 'Inside' },
      { id: 'lost', role: 'container', kind: 'note', title: 'Lost' },
    ],
    placements: [
      { id: 'p1', parent_id: 'here', child_id: 'inside' },
      { id: 'p2', parent_id: 'not-loaded', child_id: 'lost' },
    ],
  };
  const maps = buildMaps(local);
  const { placementsByParent } = buildScopedMaps(local, maps.nodesById, maps.placementsByParent);
  const listed = placementsByParent.get(ALL_AREAS).map((p) => p.child_id);
  assert.deepEqual(listed, ['here', 'lost']);
});

test('a title that is changed twice quickly is not reported as changed elsewhere', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const title = fx.byKey('title');
  for (const name of ['First', 'Second']) {
    title.textContent = name;
    title.oninput();
    title.onblur();
  }
  await rest(120);
  assert.equal(fx.repo.getNode('garden').title, 'Second');
  assert.doesNotMatch(fx.words(fx.hostEl), /Not saved/);
});

test('a note inside a note has a name, and its fold button says whether it is open', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const frame = () => fx.all().find((el) => el.dataset.nodeId === 'jobs' && el.className.includes('tk-container '));
  const fold = () => fx.all(frame()).find((el) => el.className === 'tk-expander');
  const title = fx.repo.getNode('jobs').title;
  assert.equal(frame().attrs['aria-label'], title);
  assert.deepEqual([fold().attrs['aria-label'], fold().attrs['aria-expanded']], [`What is in ${title}`, 'true']);
  await fx.click(fold());
  assert.equal(fold().attrs['aria-expanded'], 'false');
});

test('the note says when some of its items could not be loaded', () => {
  const note = { id: 'garden', kind: 'note' };
  const place = (child_id) => ({ id: `p-${child_id}`, parent_id: 'garden', child_id });
  const local = { nodes: [note, { id: 'jobs' }], placements: [place('jobs'), place('lost')], isCut: { nodes: true } };
  const say = (more, open = note) =>
    notLoaded({ doc: makeFakeDoc(), local: { ...local, ...more } }, open)[0]?.textContent;
  assert.match(say(), /^1 item of this note can’t be shown: there are more notes than this screen can load\.$/);
  assert.equal(say({ placements: [place('jobs')] }), undefined);
  assert.equal(say({ isCut: { nodes: false } }), undefined);
  assert.match(say({ placements: [] }, { ...note, _virtual: true }), /^Some items can’t be shown/);
});

test('one press on a map inside a note selects it, and Enter opens it', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const beds = { id: 'beds', role: 'container', kind: 'note', title: 'Beds', topic: 'garden' };
  fx.repo.createNode({ ...beds, default_layout: 'spatial' });
  fx.repo.createPlacement({ id: 'garden>beds', parent_id: 'garden', child_id: 'beds', order_idx: 90 });
  await fx.ws.load();
  const box = () => fx.all().find((el) => el.dataset.nodeId === 'beds' && el.className.includes('tk-map-preview'));
  box().onclick({ target: box(), stopPropagation() {} });
  await rest();
  assert.equal(openTitle(fx), 'garden', 'the note around it stays open');
  assert.ok(fx.byKey('item-open'));
  assert.equal(fx.byKey('item-edit'), undefined, 'its words would not show here');
  const ev = { key: 'Enter', target: box(), preventDefault() {}, stopPropagation() {} };
  box().closest('.tk-tree-host').dispatch('keydown', ev);
  await rest();
  assert.equal(openTitle(fx), 'Beds');
  assert.ok(!fx.all().some((el) => el.className.startsWith('tk-edit')));
});

/** Keeps a filter on a note that leaves only what has `value` in its name. */
const keepFilter = (fx, id, value) =>
  post(fx, '/view-overrides', {
    target_container_id: id,
    owner_id: 'app:options',
    deltas_json: { v: 1, filter: { any: false, rules: [{ field: 'name', op: 'has', value }] } },
  });

test('a map inside a note counts what its own filter hides', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.createNode({
    id: 'plot',
    role: 'container',
    kind: 'map',
    title: 'Plot',
    topic: 'garden',
    default_layout: 'spatial',
  });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'plot', order_idx: 90 });
  for (const child_id of ['gate', 'seeds', 'diary']) fx.repo.createPlacement({ parent_id: 'plot', child_id });
  await keepFilter(fx, 'plot', 'gate');
  await fx.ws.load();
  await rest();
  const map = fx.all().find((el) => el.dataset.nodeId === 'plot');
  assert.match(fx.words(map), /A canvas with 3 items\./);
});

test('a note that was shown because of what is in it stays while that is chosen', async () => {
  const place = (parent_id, child_id) => ({ parent_id, child_id });
  const local = {
    placements: [place('garden', 'bed'), place('bed', 'row'), place('row', 'pea'), place('garden', 'kale')],
    newItems: new Set(['bed', 'row', 'pea', 'mint']),
    changedRow: null,
    activeContainerId: 'garden',
    triedOptions: new Map(),
    noteOptions: [],
  };
  const ctx = { local, coreBase: () => '' };
  await leaveNew(ctx, 'pea');
  assert.deepEqual([...local.newItems], ['bed', 'row', 'pea']);
  await leaveNew(ctx, 'kale');
  assert.deepEqual([...local.newItems], []);
});

test('a title that is changed again after a failed save is saved, and not called changed elsewhere', async (t) => {
  let isDown = true;
  const fx = await openRealScreen(t, 'garden');
  fx.before = (method) => {
    if (method !== 'PATCH' || !isDown) return;
    isDown = false;
    throw new Error('No connection.');
  };
  const title = fx.byKey('title');
  for (const name of ['First', 'Second']) {
    title.textContent = name;
    title.oninput();
    title.onblur();
  }
  await rest(120);
  assert.equal(fx.repo.getNode('garden').title, 'Second');
  assert.doesNotMatch(fx.words(fx.hostEl), /Not saved/);
});

test('an item that a filter, a tab or a folded group hides shows when it is looked for', () => {
  const place = (parent_id, child_id) => ({ parent_id, child_id });
  const groups = [{ isFolded: true, nodes: [{ id: 'leek' }] }];
  const local = {
    placements: [
      ...['kale', 'mint', 'bed'].map((id) => place('garden', id)),
      ...['leek', 'row'].map((id) => place('bed', id)),
      ...[place('row', 'pea'), place('pea', 'row'), { ...place('garden', 'pea'), deleted_at: '2026-12-31' }],
    ],
    activeTabByContainer: new Map(),
    newItems: new Set(),
    itemsIn: new Map([
      ['garden', { fits: new Set(['kale']) }],
      ['bed', { fits: new Set(['leek']), groups }],
    ]),
  };
  const look = (id, holder = 'garden') => {
    local.newItems.clear();
    local.activeTabByContainer.clear();
    reveal({ local }, holder, id);
    return [[...local.newItems], [...local.activeTabByContainer]];
  };
  assert.deepEqual(look('kale'), [[], [['garden', 'kale']]], 'it shows already');
  assert.deepEqual(look('mint'), [['mint'], [['garden', 'mint']]]);
  // The tab that opens is the one that the item is in, however deep.
  assert.deepEqual(look('leek'), [['bed', 'leek'], [['garden', 'bed'], ['bed', 'leek']]]); // prettier-ignore
  assert.deepEqual(look('pea')[1], [['garden', 'bed'], ['bed', 'row'], ['row', 'pea']]); // prettier-ignore
  assert.deepEqual(look('elsewhere'), [[], []], 'and nothing changes for one that is not in it');
});

test('a search result on another tab, or in a group there, opens that tab', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'tabs' });
  await fx.ws.load();
  const isShown = (id) => fx.all().some((el) => el.dataset.nodeId === id);
  assert.deepEqual([isShown('gate'), isShown('diary')], [true, false]);
  const [found] = await search(fx, 'diary');
  await fx.click(found);
  await rest();
  assert.deepEqual([openTitle(fx), isShown('diary')], ['garden', true]);
  fx.repo.createNode({ id: 'herbs', role: 'container', kind: 'section', title: 'Herbs', topic: 'garden' });
  fx.repo.createNode({ id: 'mint', role: 'element', kind: 'note', title: 'Spare mint', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'herbs', order_idx: 9 });
  fx.repo.createPlacement({ parent_id: 'herbs', child_id: 'mint', order_idx: 0 });
  await fx.ws.load();
  assert.equal(isShown('mint'), false);
  const [inGroup] = await search(fx, 'spare mint');
  await fx.click(inGroup);
  await rest();
  assert.deepEqual([openTitle(fx), isShown('mint')], ['garden', true], 'the tab opens, and not the group by itself');
});

test('a file from before files were kept says that only its name is there', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const old = [
    { filename: 'bed.jpg', mime: 'image/jpeg', size: 3_000_000 },
    { filename: 'quote.pdf', mime: 'application/pdf' },
  ];
  for (const content_json of old) {
    const { filename: id } = content_json;
    fx.repo.createNode({ id, role: 'element', kind: 'media', title: id, topic: 'garden', content_json });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, order_idx: 9 });
  }
  await fx.ws.load();
  const cards = fx.all().filter((el) => el.className === 'tk-mm-name-only');
  assert.deepEqual(
    cards.map(fx.words).map((words) => words.trim().replace(/\s+/g, ' ')),
    [
      '📎 bed.jpg · image/jpeg · 2,930 KB Only the name was kept, not the file. Keep your original.',
      '📎 quote.pdf · application/pdf Only the name was kept, not the file. Keep your original.',
    ],
  );
  assert.doesNotMatch(fx.words(fx.hostEl), /Pending|OCR/);
});

test('beside an assistant a file that is kept says where it opens, and not that it is gone', () => {
  const content_json = { ending: '.png', mime: 'image/png', size: 4096 };
  const node = { id: 'n', role: 'element', kind: 'media', title: 'Bed', content_json };
  node.representations = JSON.stringify({ original: 'media/a.sealed.json' });
  const doc = makeFakeDoc();
  const body = renderUnifiedMultimediaBody({ doc, node, callbacks: { fileUrl: () => null } });
  const [card] = body.querySelectorAll('.tk-mm-name-only');
  assert.match(card.children[0].textContent, /Bed · image\/png · 4 KB/);
  assert.match(card.children[1].textContent, /opens in ThoughtKnot itself/);
  assert.equal(body.querySelectorAll('img').length + body.querySelectorAll('a').length, 0);
});

test('a picture or a sound that is there is shown as before', () => {
  const shown = (content_json) => {
    const node = { id: 'n', role: 'element', kind: 'media', title: 'Bed', content_json };
    return renderUnifiedMultimediaBody({ doc: makeFakeDoc(), node });
  };
  const src = 'data:image/png;base64,AAAA';
  for (const held of [
    { filename: 'bed.png', mime: 'image/png', src },
    { blocks: [{ type: 'image', filename: 'bed.png', src }] },
    { blocks: [{ type: 'file', filename: 'quote.pdf', path: 'sources/quote.pdf' }] },
    { filename: 'old.png', mime: 'image/png', path: 'sources/old.png' },
    { blocks: [{ type: 'audio', title: 'Bird', src: 'https://example.com/bird.mp3' }] },
  ])
    assert.equal([...shown(held).querySelectorAll('.tk-mm-name-only')].length, 0, JSON.stringify(held));
  const lost = shown({ blocks: [{ type: 'audio', filename: 'bird.mp3', mime: 'audio/mpeg', src: '' }] });
  assert.equal([...lost.querySelectorAll('.tk-mm-name-only')].length, 1);
});

test('the text that an older drop said it would read is not promised any more, and real text shows', () => {
  const file = { id: 'n', role: 'element', kind: 'media', title: 'Bed', content_json: { filename: 'bed.jpg', mime: 'image/jpeg' } }; // prettier-ignore
  const drawn = (text) => {
    const read = { id: 'd', role: 'element', kind: 'note', title: 'Words in it', content_json: { text } };
    const nodesById = new Map([file, read].map((node) => [node.id, node]));
    const edges = [{ id: 'e', from_id: 'd', to_id: 'n', kind: 'derived_from' }];
    const body = renderUnifiedMultimediaBody({ doc: makeFakeDoc(), node: file, nodesById, edges });
    return [...body.querySelectorAll('.tk-derived-drawer')].length;
  };
  assert.equal(drawn('Pending local OCR of bed.jpg'), 0);
  assert.equal(drawn('Six rows of kale'), 1);
  const { filename, mime } = file.content_json;
  file.content_json = {
    blocks: [
      { type: 'image', filename, mime },
      { type: 'rich_text', text: 'By the shed' },
    ],
  };
  assert.equal(drawn('Pending local OCR of bed.jpg'), 0, 'nor after words were typed on the card');
});
