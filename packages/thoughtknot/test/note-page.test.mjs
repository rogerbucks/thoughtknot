// Requirements: storage_contract
// One screen for every note: opening, going back, and what shows when there is little or nothing (#3357).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderContainerTree } from '../web/container-renderer.js';
import { renderLeafElement, showsOwnInk } from '../web/container-render-views.js';
import { renderNotePage } from '../web/note-page.js';
import { renderWorkspaceInk } from '../web/ink-anywhere.js';
import { renderUnifiedMultimediaBody } from '../web/multimedia-block-view.js';
import { createStage2Workspace } from '../web/stage2-workspace.js';
import { makeFakeDoc } from './fake-dom.mjs';

const holder = (id, extra = {}) => ({
  id,
  role: 'container',
  kind: 'note',
  title: id,
  default_layout: 'flow',
  rev: 1,
  ...extra,
});
const plain = (id, extra = {}) => ({ id, role: 'element', kind: 'note', title: id, rev: 1, ...extra });
const NODES = [
  holder('garden', { content_json: { text: 'All of the beds.' }, properties_json: { tags: ['spring'], owner: 'Sam' } }),
  plain('diary', {
    content_json: { text: 'Week one.' },
    properties_json: { tags: ['weekly'], start: 'March', _legacy_id: 'x9' },
  }),
  plain('blank'),
  holder('empty'),
];
const PLACEMENTS = ['diary', 'blank', 'empty'].map((id, i) => ({
  id: `p-${id}`,
  parent_id: 'garden',
  child_id: id,
  order_idx: i,
  rev: 1,
}));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An address without the device and the action that the app adds to it. */
const bare = (url) => url.replace(/\?(?:by|step)=[^?]*$/, '');

async function open(id, { host = {}, fail = {}, zone = { now: 'research' }, ink = [], edges = [], ...given } = {}) {
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const nodes = structuredClone(given.nodes || NODES);
  const calls = [];
  const api = async (address, opts = {}) => {
    const url = bare(address);
    if (url.includes('/nodes?')) return { nodes };
    if (url.includes('/placements?')) return { placements: given.placements || PLACEMENTS };
    if (url.includes('/ink-strokes?')) return { ink_strokes: ink };
    if (url.includes('/edges?')) return { edges };
    if (opts.method) calls.push([opts.method, url.replace('/api/core/research', ''), opts.body]);
    if (opts.method === 'POST' && url.includes('/files?')) return { node: { id: 'made', title: opts.file.name } };
    if (opts.method === 'POST' && url.endsWith('/nodes')) return { node: { id: 'made', ...opts.body } };
    if (opts.method === 'PATCH') {
      if (fail.on) throw new Error('disk is full');
      Object.assign(
        nodes.find((n) => url.endsWith(`/${n.id}`)),
        opts.body.patch,
      );
    }
    return {};
  };
  const ws = createStage2Workspace({
    doc,
    hostEl,
    inspectorEl: doc.createElement('div'),
    getZone: () => zone.now,
    api,
    host,
  });
  await ws.load();
  await ws.focusContainer(id);
  const all = (el = hostEl) => el.children.flatMap((c) => [c, ...all(c)]);
  const byKey = (key) => all().find((el) => el.dataset.k === key);
  const byClass = (name) => all().filter((el) => el.classList.contains(name));
  const item = (nodeId) => all().find((el) => el.dataset.nodeId === nodeId && !el.classList.contains('is-root'));
  const press = async (el, ev = {}) => {
    await el.onclick({ stopPropagation() {}, target: el, ...ev });
    await settle();
  };
  return {
    ws,
    all,
    byKey,
    byClass,
    item,
    press,
    calls,
    words: () =>
      all()
        .map((el) => el._text)
        .join(' '),
  };
}

test('a plain note opens from its bar, on the same screen, with its tags, fields and words', async () => {
  const fx = await open('garden');
  await fx.press(fx.item('diary'));
  await fx.press(fx.byKey('item-open'));
  assert.equal(fx.ws.getActiveContainerId(), 'diary');
  for (const key of ['back', 'title', 'check', 'more', 'pen', 'search', 'p-more']) assert.ok(fx.byKey(key), key);
  const [page] = fx.byClass('tk-note-page');
  const text = fx.all(page).map((el) => el._text);
  assert.ok(text.indexOf('#weekly') < text.indexOf('start'), 'tags come before fields');
  assert.ok(text.indexOf('March') < text.findIndex((t) => t.includes('Week one.')), 'fields come before the words');
  assert.ok(!text.includes('_legacy_id'), "the app's own keys are not fields");
});

test('a double-click opens a plain note, also on its title, but not while drawing', async () => {
  const fx = await open('garden');
  const el = fx.item('diary');
  const title = fx.all(el).find((x) => x.classList.contains('tk-element-title'));
  fx.ws.toggleInkDrawMode(true);
  fx.item('diary').ondblclick({ target: el, stopPropagation() {} });
  assert.equal(fx.ws.getActiveContainerId(), 'garden');
  fx.ws.toggleInkDrawMode(false);
  fx.item('diary').ondblclick({ target: title, stopPropagation() {} });
  assert.equal(fx.ws.getActiveContainerId(), 'diary');
});

test('a note that holds others shows its own tags, fields and words above them', async () => {
  const fx = await open('garden');
  assert.match(fx.words(), /#spring.*owner.*Sam.*All of the beds\..*diary/s);
});

test('Back returns to the same place, with the item that was opened still selected', async () => {
  const fx = await open('garden');
  const [scroll] = fx.byClass('tk-note-scroll');
  scroll.scrollTop = 340;
  await fx.press(fx.item('diary'));
  await fx.press(fx.byKey('item-open'));
  assert.equal(scroll.scrollTop, 0);
  await fx.press(fx.byKey('back'));
  assert.equal(scroll.scrollTop, 340);
  assert.ok(fx.item('diary').classList.contains('is-selected'));
  assert.ok(fx.item('diary').focused, 'the keyboard carries on from the same item');
});

test('Back goes to the note this one was opened from, even when another note holds it', async () => {
  const nodes = [...NODES, holder('shed'), plain('tools')];
  const placements = [
    ...PLACEMENTS,
    { id: 'p-shed', parent_id: 'garden', child_id: 'shed', order_idx: 4, rev: 1 },
    { id: 'p-tools-1', parent_id: 'empty', child_id: 'tools', order_idx: 0, rev: 1 },
    { id: 'p-tools-2', parent_id: 'shed', child_id: 'tools', order_idx: 0, rev: 1 },
  ];
  const fx = await open('garden', { nodes, placements });
  const seen = [];
  await fx.press(fx.item('shed'));
  await fx.press(fx.byKey('item-open'));
  await fx.press(fx.item('tools'));
  await fx.press(fx.byKey('item-open'));
  for (let i = 0; i < 2; i += 1) {
    await fx.press(fx.byKey('back'));
    seen.push(fx.ws.getActiveContainerId());
  }
  assert.deepEqual(seen, ['shed', 'garden']);
});

test('a drawing on a plain note belongs to the note itself, so it always shows', async () => {
  const fx = await open('diary');
  fx.ws.toggleInkDrawMode(true);
  const [surface] = fx.byClass('tk-stage2-body');
  const at = (x) => ({ target: surface, clientX: x, clientY: x });
  surface.dispatch('pointerdown', at(10));
  surface.dispatch('pointermove', at(40));
  surface.dispatch('pointermove', at(90));
  surface.dispatch('pointerup', at(90));
  await settle();
  assert.match(JSON.stringify(fx.calls), /"anchor_space":"element"/);
});

test('a canvas inside a note does not offer to stay as it is, until its copy can be opened and changed back', async () => {
  const nodes = [...NODES, holder('beds', { kind: 'map', default_layout: 'spatial' })];
  const placements = [...PLACEMENTS, { id: 'p-beds', parent_id: 'garden', child_id: 'beds', order_idx: 5, rev: 1 }];
  const page = await open('garden', { nodes, placements });
  assert.ok(page.words().includes('Open the canvas'));
  assert.ok(!page.words().includes('Keep it as it is now'));
});

test('an assistant can put nothing in a plain note by button, command, paste or drop', async () => {
  const fx = await open('diary', { host: { userApi: () => null } });
  for (const key of ['add', 'p-add', 'layout', 'options', 'p-layout', 'more-timeline']) {
    assert.ok(!fx.byKey(key), key);
  }
  const [page] = fx.byClass('tk-note-scroll');
  for (const files of [[{ name: 'rose.png', type: 'image/png', size: 9 }], []]) {
    const transfer = { files, getData: (type) => (type === 'text/plain' ? 'Some words' : '') };
    for (const type of ['dragover', 'drop', 'paste']) {
      let kept = false;
      const ev = {
        dataTransfer: transfer,
        clipboardData: transfer,
        stopPropagation() {},
        preventDefault: () => (kept = true),
      };
      page.dispatch(type, ev);
      await settle();
      assert.ok(kept, `${type} never reaches the browser, which could open the file in place of the app`);
    }
  }
  assert.match(fx.words(), /This can't hold other items\./);
  const [input] = fx.byClass('tk-slash-input');
  for (const command of ['/text', '/grid']) {
    await fx.press(fx.byKey('more-commands'));
    input.value = command;
    input.oninput();
    await fx.byClass('tk-slash-item')[0].onclick();
    await settle();
  }
  assert.deepEqual(fx.calls, []);
  assert.match(fx.words(), /so there is nothing to arrange/);
});

test('the user can add to a plain note by button, command and paste, and arranging comes once it holds something', async () => {
  const fx = await open('diary');
  assert.ok(fx.byKey('add') && fx.byKey('p-add'));
  for (const key of ['layout', 'options', 'p-layout', 'more-timeline']) assert.ok(!fx.byKey(key), key);
  const placed = () => fx.calls.filter(([, url]) => url === '/placements').map(([, , body]) => body.parent_id);
  const [page] = fx.byClass('tk-note-scroll');
  const clipboardData = { files: [], getData: () => 'Some words' };
  page.dispatch('paste', { clipboardData, preventDefault() {}, stopPropagation() {} });
  await settle();
  await settle();
  assert.deepEqual(placed(), ['diary']);
  const [input] = fx.byClass('tk-slash-input');
  await fx.press(fx.byKey('more-commands'));
  input.value = '/text';
  input.oninput();
  await fx.byClass('tk-slash-item')[0].onclick();
  await settle();
  assert.deepEqual(placed(), ['diary', 'diary']);
});

test('a photo dropped anywhere on the page of an empty note, or of a research grouping, goes into it', async () => {
  const nodes = [...NODES, holder('theme', { kind: 'grouping' })];
  for (const id of ['empty', 'theme']) {
    const fx = await open(id, { nodes });
    const [page] = fx.byClass('tk-note-scroll');
    const dataTransfer = { files: [{ name: 'rose.png', type: 'image/png', size: 9 }], getData: () => '' };
    page.dispatch('drop', { dataTransfer, preventDefault() {}, stopPropagation() {} });
    await settle();
    await settle();
    const placed = fx.calls.find(([, url]) => url === '/placements');
    assert.equal(placed?.[2].parent_id, id);
  }
});

test('a tag pressed on a plain note says that the filter is on', async () => {
  const fx = await open('diary');
  await fx.press(fx.all().find((el) => el._text === '#weekly' && el.onclick));
  await settle();
  assert.match(fx.words(), /Filter on · #weekly/);
  assert.ok(fx.byKey('clear-filter'));
});

test('an empty note is ready to type in, and offers Add only if it can hold items', async () => {
  const fx = await open('blank');
  assert.equal(fx.byClass('tk-write-here').length, 1);
  assert.equal(fx.byKey('none-add'), undefined);
  await fx.ws.focusContainer('empty');
  assert.match(fx.words(), /There are no items in this note yet\./);
  assert.equal(fx.byClass('tk-write-here').length, 1);
  await fx.press(fx.byKey('none-add'));
  assert.equal(fx.byClass('tk-nm-add')[0].hidden, false);
  await fx.ws.focusContainer('garden');
  assert.equal(fx.byClass('tk-note-none').length, 0);
});

test('a filter that matches nothing says so, and can be cleared from there', async () => {
  const fx = await open('garden');
  fx.ws.setFocusFilter({ tags: ['no-such-tag'] });
  fx.ws.render();
  assert.match(fx.words(), /Nothing here matches\./);
  await fx.press(fx.byKey('none-clear'));
  assert.equal(fx.byClass('tk-note-none').length, 0);
  assert.ok(fx.item('diary'));
});

test('a title that could not be saved stays on screen until it is saved or let go', async () => {
  const zone = { now: 'research' };
  const fail = { on: true };
  const fx = await open('diary', { fail, zone });
  const rename = async (to) => {
    fx.byKey('title').textContent = to;
    fx.byKey('title').onblur();
    await settle();
  };
  await rename('Planting diary');
  assert.match(fx.words(), /Not saved: "Planting diary"/);
  await fx.ws.focusContainer('blank');
  await rename('Winter');
  assert.match(fx.words(), /Not saved: "Planting diary".*Not saved: "Winter"/s, 'one failure never replaces another');
  await fx.press(fx.byKey('unsaved-drop-blank'));
  await fx.ws.focusContainer('diary');
  assert.ok(fx.byKey('unsaved-copy-diary'));
  fail.on = false;
  await fx.press(fx.byKey('unsaved-again-diary'));
  await settle();
  assert.equal(fx.byKey('title').textContent, 'Planting diary');
  assert.equal(fx.byKey('unsaved-again-diary'), undefined);

  fail.on = true;
  await rename('Third');
  await fx.press(fx.byKey('unsaved-drop-diary'));
  assert.equal(fx.byKey('unsaved-again-diary'), undefined);

  await rename('Fourth');
  zone.now = 'private';
  fx.ws.render();
  assert.doesNotMatch(fx.words(), /Fourth/, 'words from one side never show in the other');
  zone.now = 'research';
  fx.ws.render();
  assert.match(fx.words(), /Fourth/);
});

test('a photo that cannot be found is named', () => {
  const doc = makeFakeDoc();
  const block = { type: 'image', src: '/files/gone.png', alt: 'lemon-tree.png' };
  const body = renderUnifiedMultimediaBody({ doc, node: plain('tree', { content_json: { blocks: [block] } }) });
  const fig = body.querySelector('.tk-mm-figure');
  const img = body.querySelector('.tk-mm-image');
  fig.insertBefore = (el) => fig.children.unshift(el);
  img.onerror();
  assert.equal(body.querySelector('.tk-mm-missing').textContent, "This photo can't be found: lemon-tree.png");
  assert.equal(img.hidden, true);
});

test('a drawing shows on the note it was made on, and is not stretched over the note around it', () => {
  const doc = makeFakeDoc();
  const svg = doc.createElement('svg');
  const local = {
    inkStrokes: [
      {
        ink_node_id: 'ink-1',
        path_json: [
          [0, 0],
          [1, 1],
        ],
      },
    ],
    edges: [{ from_id: 'ink-1', to_id: 'diary', kind: 'annotates', anchor_space: 'element' }],
    inkVisibility: {},
  };
  let ownInk = true;
  const draw = (id) => {
    renderWorkspaceInk({
      doc,
      ui: { inkSvg: svg },
      local,
      activeNode: { id },
      eff: { layout_mode: 'flow' },
      childPlacements: [{ child_id: 'diary' }],
      hasOwnInk: () => ownInk,
    });
    return svg.children.length;
  };
  assert.deepEqual([draw('diary'), draw('garden')], [1, 0]);
  ownInk = false;
  assert.equal(draw('garden'), 1, 'an item that can not show its drawings keeps them on the page');
  assert.equal(showsOwnInk(plain('a'), 'flow'), true);
  assert.equal(showsOwnInk(plain('a'), 'table'), false);
  assert.equal(showsOwnInk(plain('a', { kind: 'external_ref' }), 'flow'), false);
  assert.equal(showsOwnInk(holder('box'), 'flow'), false);
});

test('a drawing on a box inside the open note stays in sight', async () => {
  const ink = {
    ink_node_id: 'ink-1',
    path_json: [
      [0, 0],
      [1, 1],
    ],
  };
  const edge = { from_id: 'ink-1', kind: 'annotates', anchor_space: 'element' };
  const drawnOn = async (id) => {
    const fx = await open('garden', { ink: [ink], edges: [{ ...edge, to_id: id }] });
    return fx.byClass('tk-ink-overlay')[0].children.length;
  };
  assert.deepEqual([await drawnOn('empty'), await drawnOn('diary')], [1, 0]);
});

test('a note with both a summary and blocks shows both, and never the same words twice', () => {
  const wordsOf = (content_json) => {
    const doc = makeFakeDoc();
    const targetEl = doc.createElement('div');
    const nodesById = new Map([['jobs', holder('jobs', { content_json })]]);
    renderContainerTree({ doc, targetEl, rootNodeId: 'jobs', nodesById, placementsByParent: new Map() });
    const all = (el) => el.children.flatMap((c) => [c, ...all(c)]);
    return all(targetEl).map((el) => el._text);
  };
  const both = wordsOf({ summary: 'Short.', blocks: [{ type: 'rich_text', text: 'Long.' }] });
  assert.ok(both.includes('Short.') && both.includes('Long.'));
  const same = wordsOf({ note: 'Short.', blocks: [{ type: 'rich_text', text: 'Short.' }] });
  assert.equal(same.filter((t) => t === 'Short.').length, 1);
});

test('a note with words but no items does not say that nothing is in it', async () => {
  const nodes = [holder('empty', { content_json: { note: 'Ideas.' } })];
  const fx = await open('empty', { nodes });
  assert.match(fx.words(), /There are no items in this note yet\./);
  assert.ok(fx.byKey('none-add'));
});

test('keeping a copy goes in as the user, and never as an assistant', async () => {
  const asUser = [];
  const host = {
    userApi: () => async (url) =>
      /\/(steps|marks|research\?|view-overrides|last-views)/.test(url) ? {} : void asUser.push(bare(url)),
  };
  const fx = await open('diary', { host });
  await fx.press(fx.byKey('more-freeze'));
  assert.deepEqual(asUser, ['/api/core/research/snapshots']);
  assert.deepEqual(fx.calls, []);
});

test('beside an assistant, keeping a copy is not offered, because only the user can', async () => {
  const own = await open('diary');
  assert.ok(own.byKey('more-freeze'));
  const other = await open('diary', { host: { userApi: () => null } });
  assert.equal(other.byKey('more-freeze'), undefined);
});

test('open real note shows updated timestamp line, while virtual and undated notes omit it', async () => {
  const recentIso = new Date(Date.now() - 5_000).toISOString();
  const olderIso = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
  const nodes = [
    holder('garden', {
      updated_at: olderIso,
      content_json: { text: 'All beds.' },
      properties_json: { tags: ['spring'] },
    }),
    plain('diary', { updated_at: recentIso }),
    plain('undated'),
  ];
  const placements = [
    { id: 'p-1', parent_id: 'garden', child_id: 'diary', order_idx: 0, rev: 1 },
    { id: 'p-2', parent_id: 'garden', child_id: 'undated', order_idx: 1, rev: 1 },
  ];
  const fx = await open('garden', { nodes, placements });
  const [page] = fx.byClass('tk-note-page');
  const [updatedEl] = fx.all(page).filter((el) => el.classList.contains('tk-note-updated'));
  assert.equal(updatedEl.tagName, 'TIME');
  assert.equal(updatedEl.getAttribute('datetime'), olderIso);
  assert.ok(updatedEl.title.length > 0);
  assert.match(updatedEl.textContent, /^Updated .+ · /);
  assert.equal(page.children[0], updatedEl);

  await fx.ws.focusContainer('diary');
  const [recentEl] = fx.byClass('tk-note-updated');
  assert.match(recentEl.textContent, /^Updated just now · /);
  assert.equal(fx.byClass('tk-write-here').length, 1, 'empty note with updated_at still offers writing');

  await fx.ws.focusContainer('undated');
  assert.equal(fx.byClass('tk-note-updated').length, 0);

  const doc = makeFakeDoc();
  const virtualFrame = doc.createElement('div');
  virtualFrame.classList.add('is-root');
  renderNotePage(doc, { id: 'v-1', _virtual: true, updated_at: recentIso }, virtualFrame, { callbacks: {} });
  assert.equal(virtualFrame.querySelectorAll('.tk-note-updated').length, 0);
});

test('renderLeafElement shows compact updated age with full timestamp tooltip when updated_at is set', () => {
  const doc = makeFakeDoc();
  const recentIso = new Date(Date.now() - 5_000).toISOString();
  const olderIso = new Date(Date.now() - 2 * 86400 * 1000).toISOString();

  const card = renderLeafElement(doc, plain('c1', { title: 'Card 1', updated_at: olderIso }), {
    readOnly: true,
    altitude: { band: 'strategy', explicit: true },
    callbacks: {},
  });
  const head = card.querySelector('.tk-element-head');
  const time = head.querySelector('.tk-element-updated');
  assert.equal(time.tagName, 'TIME');
  assert.equal(time.getAttribute('datetime'), olderIso);
  assert.match(time.title, /^Updated /);
  assert.ok(time.textContent.length > 0);
  assert.equal(head.children.at(-1), time);

  const recentCard = renderLeafElement(doc, plain('c2', { updated_at: recentIso }), {
    readOnly: true,
    callbacks: {},
  });
  assert.equal(recentCard.querySelector('.tk-element-updated').textContent, 'Just now');

  const undated = renderLeafElement(doc, plain('c3'), { readOnly: true, callbacks: {} });
  assert.equal(undated.querySelector('.tk-element-updated'), null);

  const virtual = renderLeafElement(doc, plain('c4', { _virtual: true, updated_at: recentIso }), {
    readOnly: true,
    callbacks: {},
  });
  assert.equal(virtual.querySelector('.tk-element-updated'), null);
});
