// Requirements: container_layouts, storage_contract
// Links to an exact spot in the words of a note: kept, found again after edits, and private things kept private (#3506).
import assert from 'node:assert/strict';
import test from 'node:test';

import { isPress } from '../web/app-actions.js';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { followLinks } from '../web/note-link.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const FIRST = 'Order the timber before the end of the month, from the yard in town.';
const SECOND = 'Paint the shed twice, with a dry day in between both coats.';
const THIRD = 'Ask Ann whether the slab can be poured on a Saturday morning.';
const TEXT = [FIRST, SECOND, THIRD].join('\n\n');

async function start(t, content = { note: TEXT }) {
  const fx = await open(t);
  const write = (next) => fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: next });
  write(content);
  const link = (words, { part = 'note', text = TEXT, node_id = 'diary' } = {}) => {
    const at = text.indexOf(words);
    const body = { node_id, part, start: at, end: at + words.length, words };
    return fx.api(`${HERE}/spots?${by}`, { method: 'POST', body });
  };
  const read = async (id) => {
    const spot = await fx.api(`${HERE}/spots/${id}`);
    const now = JSON.parse(fx.repo.getNode(spot.node_id).content_json);
    const { part, start, end } = spot.place ?? {};
    return { ...spot, words: spot.place && String(now[part] ?? now.blocks?.[part.slice(1)]?.text).slice(start, end) };
  };
  return { fx, write, link, read };
}

test('a link keeps a code and leaves the note, its check and Undo as they were', async (t) => {
  const { fx, link, read } = await start(t);
  const before = [fx.repo.getNode('diary'), await fx.api(`${HERE}/steps?${by}`)];
  const { id } = await link(SECOND);
  assert.match(id, /^spot-[\w-]+$/);
  assert.deepEqual([fx.repo.getNode('diary'), await fx.api(`${HERE}/steps?${by}`)], before);
  assert.deepEqual((await fx.api(`${HERE}/marks`)).marks, [], 'it is not a highlight');
  assert.deepEqual((await link(SECOND)).id, id, 'the same words have the same link');
  assert.notEqual((await link(THIRD)).id, id);
  const spot = await read(id);
  assert.deepEqual([spot.state, spot.words, spot.was], ['same', SECOND, undefined]);
});

test('the spot is found again after edits before it, in it, and after it moved', async (t) => {
  const { write, link, read } = await start(t);
  const { id } = await link(SECOND);
  const find = async (note) => {
    write({ note });
    const { state, words, was } = await read(id);
    return [state, words, was];
  };
  assert.deepEqual(await find(`A new first line.\n\n${TEXT}`), ['same', SECOND, undefined]);
  const edited = SECOND.replace('twice', 'three times');
  assert.deepEqual(await find([FIRST, edited, THIRD].join('\n\n')), ['changed', edited, SECOND]);
  assert.deepEqual(await find([THIRD, 'Something else.', FIRST, edited].join('\n\n')), ['changed', edited, SECOND]);
  assert.deepEqual(await find([FIRST, 'Leave the wood bare.', THIRD].join('\n\n')), [
    'changed',
    'Leave the wood bare.',
    SECOND,
  ]);
});

test('when the words were taken out, it says so and shows where they were', async (t) => {
  const { fx, write, link, read } = await start(t);
  const { id } = await link(SECOND);
  write({ note: [FIRST, THIRD].join('\n\n') });
  const spot = await read(id);
  assert.deepEqual([spot.state, spot.words, spot.was], ['gone', FIRST, SECOND]);
  write({ note: 'All of it is new.' });
  assert.deepEqual((await read(id)).state, 'gone');
  write({ note: TEXT });
  assert.equal((await read(id)).state, 'same', 'it is right again when they are back');
  fx.repo.softDeleteNode('diary', { actorKind: 'human' });
  const refusal = (at) => read(at).then(assert.fail, ({ message }) => message);
  assert.deepEqual(await refusal(id), await refusal('spot-of-nothing'));
  assert.match(await refusal(id), /something that is not there/);
});

test('two lines that are alike are not taken for each other', async (t) => {
  const day = (name) => `Water the beds in the garden on ${name} before nine.`;
  const text = [day('Monday'), day('Tuesday'), day('Friday')].join('\n');
  const { write, link, read } = await start(t, { note: text });
  const { id } = await link(day('Tuesday'), { text });
  write({ note: [day('Friday'), day('Monday')].join('\n') });
  assert.equal((await read(id)).state, 'gone');
});

test('an assistant can make and open a link, and is told no words that are not in the note', async (t) => {
  const { fx, write } = await start(t);
  const coordinator = { researchDb: fx.db, researchRepo: fx.repo };
  const ask = async (path, method = 'GET', body = undefined) =>
    (await dispatchMcpCoreRequest(1, { path, method, body }, { coordinator })).result.structuredContent;
  const at = TEXT.indexOf(SECOND);
  const body = { node_id: 'diary', part: 'note', start: at, end: at + SECOND.length, words: SECOND };
  const made = await ask('/spots', 'POST', body);
  assert.deepEqual(Object.keys(made.data).sort(), ['id', 'node_id']);
  write({ note: [FIRST, THIRD].join('\n\n') });
  const { data } = await ask(`/spots/${made.data.id}`);
  assert.equal(data.state, 'gone');
  assert.equal(data.was, undefined);
  assert.doesNotMatch(JSON.stringify(data), /Paint/);
});

test('words behind a lock have no link, and those that went behind one are not told', async (t) => {
  const block = (text, more = {}) => ({ id: 'b', type: 'rich_text', text, ...more });
  const { fx, link, read } = await start(t, { blocks: [block(SECOND)] });
  const { id } = await link(SECOND, { part: 'b0', text: SECOND });
  // Written past the rules, which refuse this in a research note.
  const locked = JSON.stringify({ blocks: [block(SECOND, { privacy_tier: 'tier1_private' })] });
  fx.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(locked, 'diary');
  const spot = await read(id);
  assert.deepEqual([spot.state, spot.place, spot.was], ['gone', null, undefined]);
  await assert.rejects(link(SECOND, { part: 'b0', text: SECOND }), /no longer in the note/);
});

/** The real screen, with a clipboard and with words that have a place. */
async function onScreen(t, at = 'jobs', more = {}) {
  const was = [globalThis.window, Object.getOwnPropertyDescriptor(globalThis, 'navigator')];
  t.after(() => {
    globalThis.window = was[0];
    Object.defineProperty(globalThis, 'navigator', was[1]);
  });
  const newText = (doc, words) => Object.assign(doc.createElement('#text'), { textContent: words });
  const renderMarkdown = (words, { document: doc, onText }) => {
    const el = doc.createElement('div');
    const node = el.appendChild(newText(doc, words)) ?? el.children[0];
    onText(node, 0);
    return el;
  };
  globalThis.window = { __TK_MARKDOWN__: { renderMarkdown } };
  const copied = [];
  const clipboard = { writeText: async (text) => void copied.push(text) };
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard }, configurable: true });
  const fx = await open(t, 'garden', more);
  fx.doc.createTextNode = (words) => newText(fx.doc, words);
  const lit = [];
  fx.doc.createRange = () => {
    const range = { setStart: (node, n) => (range.start = [node, n]), setEnd: (node, n) => (range.end = [node, n]) };
    lit.push(range);
    return range;
  };
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  await fx.ws.focusContainer(at);
  const follow = async (url) => {
    const { searchParams: q } = new URL(url);
    await fx.ws.focusContainer('garden');
    await fx.ws.focusContainer(q.get('note'), q.get('at'));
    await wait();
  };
  const chosen = () => fx.ws.inner().local.selectedNodeId;
  const litWords = () => lit.map(({ start: [node, a], end: [, b] }) => node.textContent.slice(a, b));
  return { fx, copied, clipboard, follow, chosen, litWords };
}
const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

test('the link of an item opens its note with the item selected, also after it was moved', async (t) => {
  const { fx, copied, follow, chosen } = await onScreen(t);
  await fx.select('gate');
  await fx.press('item-more');
  await fx.press('item-link');
  const [url] = copied;
  assert.equal(url, 'http://127.0.0.1:1/app?note=jobs&at=gate');
  assert.match(fx.said(), /Link copied/);
  await follow(url);
  assert.deepEqual([fx.ws.getActiveContainerId(), chosen()], ['jobs', 'gate']);
  fx.db.db.prepare("UPDATE placements SET parent_id = 'diary' WHERE child_id = 'gate'").run();
  await follow(url);
  assert.deepEqual([fx.ws.getActiveContainerId(), chosen()], ['diary', 'gate']);
});

test('a link stays in the note it names when the item is deeper in it, or in other notes too', async (t) => {
  const { fx, follow, chosen } = await onScreen(t);
  const start = 'http://127.0.0.1:1/app?note=';
  fx.repo.createNode({ id: 'other', role: 'container', kind: 'note', title: 'Other', topic: 'garden' });
  fx.repo.createPlacement({ id: 'also', parent_id: 'other', child_id: 'gate', order_idx: 0 });
  await follow(`${start}other&at=gate`);
  assert.deepEqual([fx.ws.getActiveContainerId(), chosen()], ['other', 'gate']);
  await follow(`${start}garden&at=gate`);
  assert.deepEqual([fx.ws.getActiveContainerId(), chosen()], ['garden', 'gate']);
});

test('a note that was added can be undone after a link to it was copied, without a question about it', async (t) => {
  const { fx } = await start(t);
  const words = 'Only these words.';
  const note = {
    id: 'fresh',
    role: 'element',
    kind: 'note',
    title: 'Fresh',
    topic: 'garden',
    content_json: { note: words },
  };
  const step = 'step/00000001';
  await fx.api(`${HERE}/nodes?${by}&step=${step}`, { method: 'POST', body: note });
  const body = { node_id: 'fresh', part: 'note', start: 0, end: words.length, words };
  await fx.api(`${HERE}/spots?${by}`, { method: 'POST', body });
  const { undo } = await fx.api(`${HERE}/steps?${by}`);
  const out = await fx.api(`${HERE}/steps/undo?${by}`, { method: 'POST', body: { step: undo.step } });
  assert.doesNotMatch(JSON.stringify(out), /highlight/);
  assert.ok(fx.repo.getNode('fresh')?.deleted_at ?? true);
  assert.equal(
    (await fx.api(`${HERE}/nodes`)).nodes.some((n) => n.id === 'fresh'),
    false,
  );
});

test('the link of a note opens it, and an unknown spot says so and changes nothing', async (t) => {
  const { fx, copied, follow, chosen } = await onScreen(t);
  await fx.press('note-link');
  assert.deepEqual(copied, ['http://127.0.0.1:1/app?note=jobs']);
  const before = fx.db.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;
  await follow(`${copied[0]}&at=nothing-here`);
  assert.deepEqual([fx.ws.getActiveContainerId(), chosen()], ['jobs', null]);
  assert.match(fx.said(), /something that is not there/);
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n, before);
});

test('the button for the link is always in the bar, and its key does the same', async (t) => {
  const { fx, copied } = await onScreen(t);
  const { appActions } = await import('../web/app-actions.js');
  const key = { key: 'Ç', code: 'KeyC', altKey: true, shiftKey: true };
  assert.equal(appActions.find('note.link').keys.join(), 'alt+shift+c');
  assert.ok(appActions.every().some(({ id, keys }) => id === 'note.link' && keys.some((one) => isPress(key, one))));
  await appActions.run('note.link');
  await new Promise((go) => setTimeout(go));
  assert.deepEqual(copied, ['http://127.0.0.1:1/app?note=jobs']);
  await fx.ws.load();
  assert.ok(fx.byKey('note-link'), 'without a menu open');
});

test('the link of some words lights them up, and says what they were when they changed', async (t) => {
  const { fx, copied, follow, litWords } = await onScreen(t, 'diary');
  const { local } = fx.ws.inner();
  const at = TEXT.indexOf(SECOND);
  local.hl.chosen = { id: 'diary', parts: [{ part: 'note', start: at, end: at + SECOND.length, words: SECOND }] };
  fx.ws.inner().drawMarks();
  await fx.press('hl-link');
  assert.match(copied[0], /\?note=diary&at=spot-[\w-]+$/);
  assert.doesNotMatch(copied[0], /paint|shed/i);
  await follow(copied[0]);
  assert.deepEqual(litWords(), [SECOND]);
  await fx.ws.load();
  assert.deepEqual(litWords(), [SECOND, SECOND], 'also after the note is drawn again');
  await fx.pressKey('Shift');
  await fx.ws.load();
  assert.equal(litWords().length, 2, 'until the next key');
  const now = SECOND.replace('twice', 'once');
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: TEXT.replace(SECOND, now) } });
  await follow(copied[0]);
  assert.equal(litWords().at(-1), now);
  assert.match(fx.said(), /changed since the link was made.*Paint the shed twice/);
});

test('words that the view does not show are said to be there, and are not gone to later', async (t) => {
  const { fx, copied, follow, litWords } = await onScreen(t, 'diary');
  const { id } = await fx.api(`${HERE}/spots?${by}`, {
    method: 'POST',
    body: { node_id: 'diary', part: 'note', start: 0, end: FIRST.length, words: FIRST },
  });
  assert.deepEqual(copied, []);
  const { ui } = fx.ws.inner();
  const find = ui.treeHost.querySelectorAll;
  ui.treeHost.querySelectorAll = (what) => (what === '[data-words]' ? [] : find.call(ui.treeHost, what));
  await follow(`http://127.0.0.1:1/app?note=diary&at=${id}`);
  assert.match(fx.said(), /this view does not show them/);
  ui.treeHost.querySelectorAll = find;
  await fx.ws.load();
  assert.deepEqual(litWords(), []);
});

test('where the browser does not copy, the address is shown', async (t) => {
  const { fx, clipboard } = await onScreen(t);
  clipboard.writeText = async () => {
    throw new Error('not allowed');
  };
  await fx.press('note-link');
  assert.match(fx.said(), /Copy this link: http:\/\/127\.0\.0\.1:1\/app\?note=jobs/);
});

test('a private note has no link, because a link opens the research notes, and its button says so', async (t) => {
  const { fx, copied } = await onScreen(t);
  fx.zone = 'private';
  fx.ws.inner().renderStage();
  assert.equal(fx.byKey('note-link').getAttribute('aria-disabled'), 'true');
  await fx.press('note-link');
  assert.match(fx.said(), /A private note has no link/);
  assert.deepEqual(copied, []);
});

test('a highlight and a drawing have links of their own, and each is selected when it is opened', async (t) => {
  const { fx, copied, follow } = await onScreen(t, 'diary');
  const at = TEXT.indexOf('dry day');
  const add = [{ id: 'mark-00001', part: 'note', start: at, end: at + 7, words: 'dry day', color: 'yellow' }];
  const body = { node_id: 'diary', expected_rev: fx.repo.getNode('diary').rev, add };
  await fx.api(`${HERE}/marks?${by}`, { method: 'POST', body });
  const stroke = { path_json: [[1, 1], [40, 4]], color: '#e11d48', width: 2, coord_unit: 'px', ref_w: 100, ref_h: 50 }; // prettier-ignore
  const drawn = { target_id: 'diary', anchor_space: 'element', strokes: [stroke] };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?${by}`, { method: 'POST', body: drawn });
  const { local } = fx.ws.inner();
  const start = 'http://127.0.0.1:1/app?note=diary';
  await follow(`${start}&at=mark-00001`);
  assert.equal(local.hl.picked, 'mark-00001');
  await fx.press('hl-link');
  await follow(`${start}&at=${ink.id}`);
  assert.equal(local.ink.picked, ink.id);
  assert.deepEqual(copied, [`${start}&at=mark-00001`]);
});

test('the link of a comment opens it beside its note, also when it is resolved or an answer to one', async (t) => {
  const { fx, copied, follow, chosen } = await onScreen(t);
  const add = (more) =>
    fx.api(`${HERE}/comments`, { method: 'POST', body: { node_id: 'gate', body: 'Why?', ...more } });
  const { comment } = await add();
  const { comment: answer } = await add({ body: 'Because.', reply_to: comment.id });
  await fx.ws.load();
  fx.ws.inner().openComments('gate');
  await fx.press(`link-${comment.id}`);
  const [url] = copied;
  assert.equal(url, `http://127.0.0.1:1/app?note=jobs&at=${comment.id}`);
  const { screen } = fx.ws.inner();
  const seen = () => fx.all().find((el) => el.classList.contains('tk-remark') && el.getAttribute('aria-current'));
  const follows = async (at) => {
    screen.panels.close();
    await follow(at);
    assert.deepEqual([fx.ws.getActiveContainerId(), chosen(), screen.panels.current()], ['jobs', 'gate', 'comments']);
    return fx.words(seen());
  };
  assert.match(await follows(url), /Why\?/);
  await fx.api(`${HERE}/comments/${comment.id}`, { method: 'PATCH', body: { is_open: false } });
  assert.match(await follows(url), /Why\?/);
  assert.match(await follows(url.replace(comment.id, answer.id)), /Because/);
  await fx.api(`${HERE}/comments/${comment.id}?${by}`, { method: 'DELETE' });
  screen.panels.close();
  await follow(url);
  assert.equal(screen.panels.current(), null);
  assert.match(fx.said(), /something that is not there/);
});

test('a comment in the private notes offers no link', async (t) => {
  const { fx } = await onScreen(t);
  const body = { node_id: 'gate', body: 'Why?' };
  const { comment } = await fx.api(`${HERE}/comments`, { method: 'POST', body });
  await fx.ws.load();
  const ctx = fx.ws.inner();
  ctx.openComments('gate');
  assert.ok(fx.byKey(`link-${comment.id}`));
  ctx.screen.panels.close();
  fx.zone = 'private';
  ctx.openComments('gate');
  assert.equal(fx.byKey(`link-${comment.id}`), undefined);
});

test('a link in the words opens its note here, and says so when that note is gone', () => {
  const [opened, said, stopped] = [[], [], []];
  let press;
  const ctx = {
    local: { nodes: [{ id: 'diary', title: 'Diary' }] },
    hostEl: { contains: () => true },
    doc: { defaultView: { addEventListener: (name, run) => void (press = run) } },
    openNote: (...given) => opened.push(given),
    setStatus: (words) => said.push(words),
  };
  followLinks(ctx);
  const pressOn = (dataset, button = 0) =>
    press({
      button,
      target: { closest: () => (dataset ? { dataset } : null) },
      preventDefault: () => stopped.push('browser'),
      stopPropagation: () => stopped.push('page'),
    });
  pressOn({ note: 'diary', at: 'spot-1' });
  pressOn({ note: 'diary' });
  assert.deepEqual(opened, [['diary', { at: 'spot-1' }], ['diary', { at: null }]]); // prettier-ignore
  assert.equal(stopped.length, 4);
  pressOn({ note: 'gone' });
  assert.match(said.join(), /is not here/);
  pressOn(null);
  pressOn({ note: 'diary' }, 1);
  assert.equal(opened.length, 2, 'the other buttons are for the browser');
});
