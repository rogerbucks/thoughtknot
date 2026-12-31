// Requirements: container_layouts
// What comes in, and Escape, never take away what the user is doing on the note screen (#3398).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const titleOf = (fx) => fx.byKey('title');
const rename = (fx, id, title) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, { title });

test('a title that is being typed stays, and is saved, when a change comes in', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const title = titleOf(fx);
  fx.doc.activeElement = title;
  title.textContent = 'The front gar';
  title.oninput();
  rename(fx, 'diary', 'Garden diary');
  await fx.ws.load();
  assert.ok(titleOf(fx) === title && title.textContent === 'The front gar');
  title.textContent = 'The front garden';
  fx.doc.activeElement = null;
  title.onblur();
  title.dispatch('blur', {});
  await rest();
  assert.equal(fx.repo.getNode('garden').title, 'The front garden');
  assert.ok(titleOf(fx) !== title && titleOf(fx).textContent === 'The front garden');
});

test('a title that was changed elsewhere meanwhile is not replaced without a word', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const title = titleOf(fx);
  fx.doc.activeElement = title;
  title.textContent = 'Mine';
  title.oninput();
  rename(fx, 'garden', 'Theirs');
  await fx.ws.load();
  fx.doc.activeElement = null;
  title.onblur();
  await rest();
  assert.equal(fx.repo.getNode('garden').title, 'Theirs');
  assert.match(fx.words(fx.hostEl), /Not saved: "Mine"/);
  await fx.press('unsaved-again-garden');
  await rest();
  assert.equal(fx.repo.getNode('garden').title, 'Mine');
});

test('what waited for a title shows when the title is left as it was', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const title = titleOf(fx);
  const was = title.textContent;
  fx.doc.activeElement = title;
  title.oninput();
  rename(fx, 'garden', 'Changed elsewhere');
  await fx.ws.load();
  assert.equal(titleOf(fx).textContent, was);
  fx.doc.activeElement = null;
  title.onblur();
  title.dispatch('blur', {});
  assert.equal(titleOf(fx).textContent, 'Changed elsewhere');
});

test('a change that comes in during a drag waits, and the drag goes on', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const el = itemOf(fx, 'diary');
  const at = { clientX: 60, clientY: 60 };
  await fx.point('pointerdown', el);
  await fx.point('pointermove', itemOf(fx, 'jobs'), at);
  rename(fx, 'gate', 'New gate');
  await fx.ws.load();
  assert.ok(itemOf(fx, 'diary') === el, 'the item is still the one in the hand');
  await rest(380);
  await fx.point('pointerup', itemOf(fx, 'jobs'), at);
  await rest();
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds', 'diary']);
  await fx.point('pointerdown', itemOf(fx, 'seeds'));
  await fx.point('pointermove', itemOf(fx, 'gate'), at);
  rename(fx, 'jobs', 'Many jobs');
  await fx.ws.load();
  await fx.pressKey('Escape', { ctrlKey: false });
  await rest();
  assert.ok(fx.words(itemOf(fx, 'jobs')).includes('Many jobs'), 'it shows once the item is let go');
});

test('Undo right after a move waits for it', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.select('diary');
  const down = fx.pressKey('ArrowUp', { ctrlKey: false, altKey: true });
  const back = fx.pressKey('z');
  await Promise.all([down, back]);
  await rest(150);
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
  assert.match(fx.said(), /^.*Undone/);
});

test('a line that could not be saved stays, and is saved by Try again', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const count = async () => (await fx.api(`${HERE}/ink-strokes?limit=50`)).ink_strokes.length;
  let isOff = true;
  fx.before = (method, path) => {
    if (isOff && method === 'POST' && path.includes('/ink/annotate')) throw new Error('No connection.');
  };
  await fx.press('pen');
  const stage = fx.all().find((el) => el.classList.contains('tk-stage2-body'));
  const draw = (y) => {
    const at = { target: stage, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0 };
    stage.dispatch('pointerdown', { ...at, clientX: 20 });
    for (const type of ['pointermove', 'pointerup']) stage.dispatch(type, { ...at, clientX: 60 });
    return rest();
  };
  await draw(40);
  const line = fx.all().find((el) => el.classList.contains('is-unsaved'));
  assert.equal(await count(), 0);
  assert.ok(line.isConnected && line.classList.contains('is-unsaved'));
  assert.match(fx.words(fx.hostEl), /Not saved: the line you drew/);
  await fx.press('unsaved-again-lines');
  await rest();
  assert.ok(line.isConnected && fx.byKey('unsaved-again-lines'), 'it can fail again');
  await draw(60);
  assert.match(fx.words(fx.hostEl), /Not saved: 2 lines you drew/);
  // On another note there is no place for them.
  await fx.ws.focusContainer('allotment');
  await fx.press('unsaved-again-lines');
  await rest();
  const failed = () => fx.all().filter((el) => el.classList.contains('is-unsaved'));
  assert.deepEqual(
    failed().map((el) => el.style.display),
    ['none', 'none'],
  );
  await fx.ws.focusContainer('garden');
  assert.deepEqual(
    failed().map((el) => el.style.display),
    ['', ''],
  );
  isOff = false;
  const again = fx.byKey('unsaved-again-lines');
  await Promise.all([fx.click(again), fx.click(again)]);
  await rest();
  assert.equal(await count(), 2, 'a second press saves nothing twice');
  const { ink_strokes: rows } = await fx.api(`${HERE}/ink-strokes?limit=50`);
  assert.equal(new Set(rows.map((one) => one.ink_node_id)).size, 1, 'what was one drawing is one again');
  assert.ok(!line.isConnected && !fx.byKey('unsaved-again-lines'));
});

/** Types a title where it stands in the note, and gives the box with the way to press a key in it. */
function typeIn(fx, id, words) {
  const title = itemOf(fx, id)
    .querySelectorAll('div, span')
    .find((el) => /tk-(element|container)-title/.test(el.className));
  fx.doc.activeElement = title;
  title.blur = () => {
    fx.doc.activeElement = null;
    title.onblur();
    title.dispatch('blur', {});
  };
  title.textContent = words;
  title.oninput();
  const press = (key, more = {}) => {
    const ev = { key, isStopped: false, isPrevented: false, ...more };
    title.onkeydown({
      ...ev,
      preventDefault: () => (ev.isPrevented = true),
      stopPropagation: () => (ev.isStopped = true),
    });
    return ev;
  };
  return { title, press };
}

for (const [id, what] of [
  ['diary', 'an item'],
  ['jobs', 'a note inside a note'],
])
  test(`Enter and Escape save the title of ${what}, and Escape does not leave the note`, async (t) => {
    const fx = await openRealScreen(t, 'garden');
    const enter = typeIn(fx, id, 'Tulips red').press('Enter');
    assert.ok(enter.isPrevented, 'Enter adds no line');
    await rest();
    assert.equal(fx.repo.getNode(id).title, 'Tulips red');

    const { title, press } = typeIn(fx, id, 'Tulips white');
    assert.ok(!press('Enter', { isComposing: true }).isPrevented, 'Enter that chooses a letter is left alone');
    assert.equal(title.dataset.typed, 'yes');
    assert.ok(press('Escape').isStopped);
    await rest();
    assert.equal(fx.repo.getNode(id).title, 'Tulips white');
  });
