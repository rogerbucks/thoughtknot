// Requirements: container_layouts, storage_contract
// Making, changing, removing and placing highlights, pressed on the real screen (#3377).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const TEXT = 'Turn the soil in the new bed.';
const wait = (ms = 220) => new Promise((resolve) => setTimeout(resolve, ms));

/** The stand-in for the page has no text of its own in an element, so the words get one here. */
async function open(t, at = 'diary', more = {}) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  const newText = (doc, words) => Object.assign(doc.createElement('#text'), { textContent: words });
  const renderMarkdown = (words, { document: doc, onText }) => {
    const el = doc.createElement('div');
    const node = newText(doc, words);
    el.appendChild(node);
    onText(node, 0);
    return el;
  };
  globalThis.window = { __TK_MARKDOWN__: { renderMarkdown } };
  const fx = await openRealScreen(t, 'garden', more);
  fx.doc.createTextNode = (words) => newText(fx.doc, words);
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  await fx.ws.focusContainer(at);
  return fx;
}
const body = (fx) => fx.all().find((el) => el.dataset.words && el.closest('.is-root'));
const drawn = (fx) => fx.all().filter((el) => el.classList.contains('tk-hl'));
const shown = (fx) => drawn(fx).map((el) => `${el.dataset.color} ${el.children[0]._text}`);
const bar = (fx) => fx.all().find((el) => el.classList.contains('tk-mark-bar'));
const buttons = (fx) =>
  bar(fx).hidden
    ? []
    : bar(fx)
        .children.map((el) => el.dataset.k)
        .filter(Boolean);

/** Selects words as the user does, and waits until the bar for them is there. */
async function select(fx, words) {
  const nodes = fx.all().filter((el) => el.tagName === '#TEXT' && body(fx).contains(el));
  const spot = (at) => {
    let left = at;
    for (const node of nodes) {
      if (left <= node._text.length) return [node, left];
      left -= node._text.length;
    }
    return null;
  };
  const [a, b] = [spot(TEXT.indexOf(words)), spot(TEXT.indexOf(words) + words.length)];
  const range = {
    ...{ startContainer: a[0], startOffset: a[1], endContainer: b[0], endOffset: b[1] },
    intersectsNode: (el) =>
      el.tagName !== '#TEXT' || (nodes.indexOf(el) >= nodes.indexOf(a[0]) && nodes.indexOf(el) <= nodes.indexOf(b[0])),
    cloneRange: () => range,
  };
  let isThere = true;
  fx.doc.getSelection = () => ({
    isCollapsed: !isThere,
    rangeCount: isThere ? 1 : 0,
    getRangeAt: () => range,
    removeAllRanges: () => (isThere = false),
    toString: () => (isThere ? words : ''),
  });
  await fx.pressKey('', { type: 'selectionchange' });
  await wait();
}
/** Drags the end of the selected highlight to the end of the words, and gives what lets go. */
async function dragEnd(fx) {
  const nodes = fx.all().filter((el) => el.tagName === '#TEXT' && body(fx).contains(el));
  for (const el of drawn(fx)) el.getClientRects = () => [{ left: 20, right: 60, top: 20, bottom: 40, height: 20 }];
  const selection = fx.doc.getSelection();
  fx.doc.getSelection = () => ({ ...selection, rangeCount: 0, isCollapsed: true, setBaseAndExtent() {} });
  fx.doc.caretPositionFromPoint = () => ({ offsetNode: nodes.at(-1), offset: nodes.at(-1)._text.length });
  const [, end] = fx.all().filter((el) => el.classList.contains('tk-hl-end'));
  const at = { clientX: 60, clientY: 40, button: 0, pointerId: 1, preventDefault() {}, stopPropagation() {} };
  end.dispatch('pointerdown', at);
  end.dispatch('pointermove', { ...at, clientX: 90 });
  return async () => {
    end.dispatch('pointerup', at);
    await wait(50);
  };
}
const pressMark = async (fx, el) => {
  fx.all()
    .find((one) => one.classList.contains('tk-tree-host'))
    .dispatch('click', { target: el });
  await wait(20);
};

test('selected words are highlighted, recoloured and cleared, each with Undo', async (t) => {
  const fx = await open(t);
  assert.deepEqual(buttons(fx), []);
  await select(fx, 'the soil');
  assert.deepEqual(buttons(fx), ['hl-make', 'comment-words', 'hl-link', 'hl-close']);
  await fx.press('hl-make');
  assert.deepEqual(shown(fx), ['yellow the soil']);
  assert.match(fx.said(), /Highlighted\./);
  assert.ok(buttons(fx).includes('hl-green'), 'it is picked, so its colour can be changed');
  await fx.press('hl-green');
  assert.deepEqual(shown(fx), ['green the soil']);
  assert.match(fx.said(), /highlight: Green/);
  await fx.press('hl-remove');
  assert.deepEqual([shown(fx), buttons(fx)], [[], []]);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(shown(fx), ['green the soil']);
  assert.equal(JSON.parse(fx.repo.getNode('diary').content_json).note, TEXT);
});

test('a highlight under a comment is reached first, and the next press opens the comment', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  await fx.pressKey('Escape', { ctrlKey: false });
  const place = { part: 'note', start: TEXT.indexOf('the soil'), end: TEXT.indexOf('the soil') + 8, words: 'the soil' };
  const body = { node_id: 'diary', body: 'How deep?', place };
  await fx.api('/api/core/research/comments', { method: 'POST', body });
  await fx.ws.load();
  await wait(50);
  const covered = () => fx.all().find((el) => el.dataset.marks?.includes(' '));
  covered()
    .closest('.tk-tree-host')
    .dispatch('click', { target: covered(), preventDefault() {}, stopImmediatePropagation() {} });
  await wait(50);
  assert.ok(buttons(fx).includes('hl-green'), 'its colour can be changed');
  covered()
    .closest('.tk-tree-host')
    .dispatch('click', { target: covered(), preventDefault() {}, stopImmediatePropagation() {} });
  await wait(50);
  await wait(50);
  assert.equal(fx.ws.inner().screen.panels.current(), 'comments');
});

test('the keys highlight too, and Escape lets go', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  assert.ok(await fx.pressKey('H', { shiftKey: true }));
  await wait(50);
  assert.deepEqual(shown(fx), ['yellow soil']);
  assert.ok(await fx.pressKey('Escape', { ctrlKey: false }));
  assert.deepEqual(buttons(fx), []);
  assert.equal(await fx.pressKey('H', { shiftKey: true }), false, 'nothing is selected');
});

test('a highlight gets longer and shorter by a word', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  await fx.press('hl-size');
  assert.ok(fx.byKey('hl-start1').disabled, 'one word is left');
  await fx.press('hl-end1');
  await fx.press('hl-start-1');
  assert.deepEqual(shown(fx), ['yellow the soil in']);
  // Pressed twice before the first one is saved, both count.
  await Promise.all([fx.press('hl-end1'), fx.press('hl-end1')]);
  assert.deepEqual(shown(fx), ['yellow the soil in the new']);
  const [, end] = fx.all().filter((el) => el.classList.contains('tk-hl-end'));
  end.dispatch('keydown', { key: 'ArrowLeft' });
  await wait(50);
  assert.deepEqual(shown(fx), ['yellow the soil in the']);
});

test('the end of a highlight can be dragged, and Escape during it changes nothing', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  const letGo = await dragEnd(fx);
  assert.ok(await fx.pressKey('Escape', { ctrlKey: false }));
  await letGo();
  assert.deepEqual(shown(fx), ['yellow soil']);
  await (
    await dragEnd(fx)
  )();
  assert.ok(shown(fx)[0].length > 'yellow soil in'.length, shown(fx)[0]);
});

test('a press picks a highlight, and a second one opens its words', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  await fx.press('hl-close');
  fx.doc.getSelection = () => null;
  await pressMark(fx, drawn(fx)[0]);
  assert.ok(buttons(fx).includes('hl-remove'));
  assert.ok(!fx.all().some((el) => el.classList.contains('tk-edit-box')));
  await pressMark(fx, drawn(fx)[0]);
  assert.deepEqual(buttons(fx), []);
  assert.ok(fx.all().some((el) => el.classList.contains('tk-edit-box')));
});

test('one that lost its words is never drawn in a wrong place, and is put back by hand', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  const { rev } = fx.repo.getNode('diary');
  fx.repo.updateNode('diary', rev, { content_json: { note: TEXT.replace('soil', 'sand') } });
  await fx.ws.load();
  assert.deepEqual([shown(fx), buttons(fx)], [[], []]);
  await fx.press('marks-lost');
  const row = fx.all().find((el) => el.dataset.k?.startsWith('mark-') && el.classList.contains('tk-nm-row'));
  await fx.click(row);
  assert.deepEqual(buttons(fx), ['hl-place', 'hl-remove', 'hl-close']);
  assert.ok(fx.byKey('hl-place').disabled);
  await select(fx, 'the new');
  await fx.press('hl-place');
  assert.deepEqual(shown(fx), ['yellow the new']);
  assert.equal(fx.byKey('marks-lost'), undefined);
});

test('one on words that are not drawn as such, as in a table, can still be removed', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  await fx.press('hl-close');
  const { renderMarkdown } = globalThis.window.__TK_MARKDOWN__;
  globalThis.window.__TK_MARKDOWN__ = {
    renderMarkdown: (words, how) => renderMarkdown(words, { ...how, onText: () => {} }),
  };
  await fx.ws.load();
  assert.deepEqual(shown(fx), []);
  await fx.press('note-marks');
  await fx.click(fx.all().find((el) => el.dataset.k?.startsWith('mark-') && el.classList.contains('tk-nm-row')));
  assert.ok(buttons(fx).includes('hl-remove') && !buttons(fx).includes('hl-size'));
  await fx.press('hl-remove');
  const { marks } = await fx.api('/api/core/research/marks');
  assert.deepEqual([marks, buttons(fx)], [[], []]);
});

test('opening another note lets go of the highlight', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  await fx.press('hl-make');
  assert.ok(buttons(fx).includes('hl-remove'));
  await fx.ws.focusContainer('jobs');
  assert.deepEqual(buttons(fx), []);
  await fx.ws.focusContainer('diary');
  assert.deepEqual([shown(fx), buttons(fx)], [['yellow soil'], []]);
});

test('when saving fails nothing is drawn, and the reason is shown', async (t) => {
  const fx = await open(t);
  await select(fx, 'soil');
  fx.before = (method) => {
    if (method === 'POST') throw new Error('No connection.');
  };
  await fx.press('hl-make');
  assert.deepEqual([shown(fx), buttons(fx)], [[], []]);
  assert.match(fx.said(), /No connection/);
});

test('an assistant sees highlights, and has no way to change them', async (t) => {
  const fx = await open(t, 'diary', { assistant: true });
  const { rev } = fx.repo.getNode('diary');
  const one = { id: 'mark-00001', part: 'note', start: 9, end: 13, words: 'soil', color: 'blue' };
  await fx.api('/api/core/research/marks', {
    method: 'POST',
    body: { node_id: 'diary', expected_rev: rev, add: [one] },
  });
  await fx.ws.load();
  assert.deepEqual(shown(fx), ['blue soil']);
  await select(fx, 'new bed');
  await pressMark(fx, drawn(fx)[0]);
  assert.deepEqual([buttons(fx), fx.byKey('note-marks')], [['comment-words', 'hl-close'], undefined]);
});
