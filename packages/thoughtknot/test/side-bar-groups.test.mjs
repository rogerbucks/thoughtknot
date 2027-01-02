// What the user changes in the side bar (#3851): groups, where notes stand, and pins. Pressed in the real screen with the real
// routes behind it, so each test also reads what was kept.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

/** The tree as it is read, without the counts. */
const tree = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('tk-side-row') && el.dataset.path)
    .map((row) => {
      const box = fx.all(row).find((el) => el.dataset.k === 'side-name');
      const text = box ? `[${box.value}]` : fx.all(row).find((el) => el.classList.contains('tk-nb-text'))._text;
      return '  '.repeat(row.dataset.path.split('/').length - 2) + text;
    });
const pins = (fx) =>
  fx
    .all()
    .filter((el) => /^side-pin-/.test(el.dataset.k ?? ''))
    .map((el) => el.attrs['aria-label']);

async function start(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, ...more });
  const { repo } = fx;
  repo.createNode({ id: 'beds', role: 'container', kind: 'section', title: 'Beds', topic: 'garden' });
  repo.createPlacement({ id: 'garden>beds', parent_id: 'garden', child_id: 'beds', order_idx: 9 });
  await fx.ws.load();
  const press = async (key) => {
    assert.ok(fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await untilQuiet();
  };
  /** Opens the menu of a row and presses the lines after it. */
  const menu = async (path, ...lines) => {
    await press(`side-more-${path}`);
    for (const line of lines) await press(line);
  };
  const name = async (text, key = 'Enter') => {
    const box = fx.byKey('side-name');
    box.value = text;
    box.onkeydown({ key, preventDefault() {}, stopPropagation() {} });
    await untilQuiet();
  };
  const undo = async () => {
    await fx.click(fx.toastButton('Undo'));
    await untilQuiet();
  };
  return Object.assign(fx, { pressKeyed: press, menu, name, undo });
}

const undoKey = async (fx) => {
  await fx.pressKey('z');
  await untilQuiet();
};
const rowAt = (fx, path) => fx.all().find((el) => el.dataset.path === path && el.classList.contains('tk-side-row'));
/** Drags one row to a part of another, from 0 at its top to 1 at its foot. */
async function drag(fx, from, to, part) {
  const [held, over] = [rowAt(fx, from), rowAt(fx, to)];
  const at = { pointerType: 'mouse', button: 0 };
  held.closest('.tk-side-tree').dispatch('pointerdown', { ...at, target: held, clientY: 0 });
  await fx.point('pointermove', over, { clientY: 20 + 50 * part });
  await fx.point('pointerup', over);
  await untilQuiet();
}

test('a new group is made under the topic with its name ready to type, and Undo takes it away', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed('side-new-group');
  assert.deepEqual(tree(fx), ['jobs', 'diary', 'Beds', '[New group]', 'allotment']);
  assert.ok(!fx.all().some((el) => el.classList.contains('tk-undo-toast')), 'pressing Undo would save the name first');
  await fx.name('', 'Escape');
  await undoKey(fx);
  assert.deepEqual(tree(fx), ['jobs', 'diary', 'Beds', 'allotment']);
  // Also when the topic was closed.
  await fx.pressKeyed('side-show-topics');
  await fx.pressKeyed('side-arrow-*/garden');
  await fx.menu('*/garden', 'side-m-group');
  assert.ok(tree(fx).includes('  [New group]'), String(tree(fx)));
  await fx.name('', 'Escape');
  await undoKey(fx);
  await fx.pressKeyed('side-show-topic');
  await fx.pressKeyed('side-new-group');
  await fx.name('Money');
  assert.deepEqual(tree(fx), ['jobs', 'diary', 'Beds', 'Money', 'allotment']);
  const made = fx.db.db.prepare("SELECT kind, role, topic FROM nodes WHERE title = 'Money'").get();
  assert.deepEqual({ ...made }, { kind: 'section', role: 'container', topic: 'garden' });
});

test('a group is named by pressing its name twice, and Escape keeps the old name', async (t) => {
  const fx = await start(t);
  const press = () => fx.click(fx.byKey('side-garden/beds'));
  await press();
  await press();
  await fx.name('Nothing', 'Escape');
  assert.equal(tree(fx)[2], 'Beds');
  await fx.menu('garden/beds', 'side-m-rename');
  await fx.name('Flower beds');
  assert.equal(tree(fx)[2], 'Flower beds');
  assert.equal(fx.repo.getNode('beds').title, 'Flower beds');
});

test('a note goes in a group and out of it from its menu, each as one step of Undo', async (t) => {
  const fx = await start(t);
  await fx.menu('garden/diary', 'side-m-move', 'side-to-beds');
  assert.deepEqual(tree(fx), ['jobs', 'Beds', '  diary', 'allotment']);
  assert.deepEqual(fx.inside('allotment'), ['diary'], 'its other place stays');
  await fx.undo();
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'beds']);
  await fx.menu('garden/diary', 'side-m-move', 'side-to-beds');
  await fx.menu('garden/beds/diary', 'side-m-move', 'side-to-garden');
  assert.deepEqual(fx.inside('beds'), []);
  assert.deepEqual(new Set(fx.inside('garden')), new Set(['jobs', 'beds', 'diary']));
});

test('a new group for a note is made with the note in it, and one Undo takes back both', async (t) => {
  const fx = await start(t);
  await fx.menu('garden/jobs', 'side-m-move', 'side-to-new');
  await fx.name('Work');
  assert.deepEqual(tree(fx), ['diary', 'Beds', 'Work', '  jobs', 'allotment']);
  await fx.menu('garden/diary', 'side-m-move', 'side-to-new');
  await fx.name('', 'Escape');
  await undoKey(fx);
  assert.deepEqual(tree(fx), ['diary', 'Beds', 'Work', '  jobs', 'allotment']);
});

test('a group that is removed leaves its notes where it was', async (t) => {
  const fx = await start(t);
  await fx.menu('garden/diary', 'side-m-move', 'side-to-beds');
  await fx.menu('garden/beds', 'side-m-remove');
  assert.deepEqual(new Set(fx.inside('garden')), new Set(['jobs', 'diary']));
  assert.ok(fx.repo.getNode('diary'));
  await fx.undo();
  assert.deepEqual(fx.inside('beds'), ['diary']);
});

test('Move up and Move down change the order, also of what the topic only lists', async (t) => {
  const fx = await start(t);
  await fx.menu('garden/beds', 'side-m-up');
  assert.deepEqual(tree(fx), ['jobs', 'Beds', 'diary', 'allotment']);
  // It has no place in the topic yet, and gets one here.
  await fx.menu('garden/allotment', 'side-m-up');
  assert.deepEqual(tree(fx), ['jobs', 'Beds', 'allotment', 'diary']);
  assert.deepEqual(fx.inside('garden'), ['jobs', 'beds', 'allotment', 'diary']);
  await fx.undo();
  assert.deepEqual(tree(fx), ['jobs', 'Beds', 'diary', 'allotment']);
  await fx.pressKeyed('side-more-garden/jobs');
  assert.equal(fx.byKey('side-m-up').disabled, true);
});

test('in another topic a note shows as well, and stays in its own', async (t) => {
  const fx = await start(t);
  const props = { _legacy_collection: 'topics', _legacy_id: 'house' };
  const house = { id: 'house', role: 'container', kind: 'note', title: 'House', topic: 'house' };
  fx.repo.createNode({ ...house, properties_json: props });
  await fx.ws.load();
  await fx.menu('garden/jobs', 'side-m-move', 'side-to-house');
  assert.deepEqual(fx.inside('house'), ['jobs']);
  assert.ok(fx.inside('garden').includes('jobs'));
  assert.match(fx.said(), /also shows in/);
});

test('a note and a view can be pinned, a pin goes there, and it goes with its view', async (t) => {
  const fx = await start(t);
  const { local } = fx.ws.inner();
  const view = fx.repo.createViewOverride(
    {
      ...{ target_container_id: 'jobs', owner_id: 'app:view', persistence: 'saved', name: 'By date' },
      deltas_json: { v: 1, layout: 'table', at: 1 },
    },
    { actorKind: 'human', actorId: 'human' },
  );
  await fx.ws.load();
  await fx.menu('garden/diary', 'side-m-pin');
  assert.deepEqual(pins(fx), ['diary']);
  fx.ws.inner().openNote('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('view-pin');
  assert.deepEqual(pins(fx), ['diary', 'By date, in jobs']);
  await fx.pressKeyed('view-first');
  const pin = (label) =>
    fx.all().find((el) => /^side-pin-/.test(el.dataset.k ?? '') && el.attrs['aria-label'] === label);
  await fx.click(pin('By date, in jobs'));
  assert.equal(pin('By date, in jobs').attrs['aria-current'], 'true');
  fx.ws.inner().openNote('garden');
  await fx.click(pin('By date, in jobs'));
  assert.equal(local.activeContainerId, 'jobs');
  const last = local.pins.find((row) => row.deltas_json.includes(view.id));
  await fx.pressKeyed(`side-more-pin-${last.id}`);
  await fx.pressKeyed('side-m-up');
  assert.deepEqual(pins(fx), ['By date, in jobs', 'diary']);
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('view-remove');
  assert.deepEqual(pins(fx), ['diary']);
  await fx.undo();
  assert.deepEqual(pins(fx), ['By date, in jobs', 'diary']);
});

test('the window of an assistant shows the tree, and nothing in it that changes anything', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, assistant: true });
  assert.ok(tree(fx).length > 0);
  assert.ok(!fx.all().some((el) => /^side-(more-|new-group)/.test(el.dataset.k ?? '')));
});

test('a row that is dragged goes in a group, before its first note, or beside another row', async (t) => {
  const fx = await start(t);
  await drag(fx, 'garden/diary', 'garden/beds', 0.5);
  assert.deepEqual(tree(fx), ['jobs', 'Beds', '  diary', 'allotment']);
  // The foot of an open group is the place of its first note, and not after all that is in it.
  await drag(fx, 'garden/jobs', 'garden/beds', 0.9);
  assert.deepEqual(tree(fx), ['Beds', '  jobs', '  diary', 'allotment']);
  await drag(fx, 'garden/beds/diary', 'garden/allotment', 0.9);
  assert.deepEqual(tree(fx), ['Beds', '  jobs', 'allotment', 'diary']);
});

test('a group never goes in another group', async (t) => {
  const fx = await start(t);
  const group = { role: 'container', kind: 'section', topic: 'garden' };
  fx.repo.createNode({ ...group, id: 'tools', title: 'Tools' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'tools', order_idx: 10 });
  await fx.ws.load();
  await fx.menu('garden/tools', 'side-m-move');
  assert.ok(!fx.byKey('side-to-beds'));
  await drag(fx, 'garden/tools', 'garden/beds', 0.5);
  assert.deepEqual(fx.inside('beds'), []);
});

test('what is in no topic has no order, and goes to the place in a topic where it is let go', async (t) => {
  const fx = await start(t);
  fx.repo.createNode({ id: 'stray', role: 'container', kind: 'note', title: 'Stray', topic: 'nowhere' });
  await fx.ws.load();
  await fx.pressKeyed('side-show-all');
  const path = rowAt(fx, '*/*no-topic/stray').dataset.path;
  await fx.pressKeyed(`side-more-${path}`);
  assert.ok(fx.byKey('side-m-up').disabled && fx.byKey('side-m-down').disabled);
  await drag(fx, path, '*/garden/diary', 0.1);
  assert.deepEqual(fx.inside('garden').slice(0, 3), ['jobs', 'stray', 'diary']);
  await fx.undo();
  assert.ok(!fx.inside('garden').includes('stray'), 'one step');
});

test('a group in two places says so before it is removed', async (t) => {
  const fx = await start(t);
  const hint = async () => {
    await fx.pressKeyed('side-more-garden/beds');
    return fx.words(fx.byKey('side-m-remove'));
  };
  assert.doesNotMatch(await hint(), /places/);
  fx.repo.createPlacement({ parent_id: 'jobs', child_id: 'beds', order_idx: 1 });
  await fx.ws.load();
  await fx.pressKeyed('side-more-garden/beds');
  assert.match(await hint(), /it goes from all 2 places/);
});

test('the keyboard stays on a row that moves, and on the one in its place when it goes', async (t) => {
  const fx = await start(t);
  const at = () => fx.doc.activeElement?.closest?.('.tk-side-row')?.dataset.side;
  await fx.menu('garden/diary', 'side-m-down');
  assert.equal(at(), 'diary');
  await fx.menu('garden/beds', 'side-m-remove');
  assert.ok(at(), 'it is still on a row');
});

test('another vault leaves no name in the menu of the side bar, and saves the name that is being typed', async (t) => {
  const fx = await start(t);
  const { side } = fx.ws.inner();
  await fx.pressKeyed('side-more-garden/diary');
  await fx.pressKeyed('side-m-move');
  assert.match(fx.words(side.menu), /diary/);
  await fx.ws.leaveVault();
  assert.equal(fx.words(side.menu), '');
  assert.equal(side.panels.current(), null);
  await fx.menu('garden/beds', 'side-m-rename');
  fx.byKey('side-name').value = 'Borders';
  await fx.ws.leaveVault();
  assert.equal(fx.repo.getNode('beds').title, 'Borders');
  assert.equal(side.naming, null);
});

test('a view from before there were tabs can be pinned', async (t) => {
  const fx = await start(t);
  const old = { target_container_id: 'jobs', owner_id: 'reader', name: 'Focus', persistence: 'saved' };
  const me = { actorKind: 'human', actorId: 'human' };
  const view = fx.repo.createViewOverride({ ...old, deltas_json: { layout: 'table' } }, me);
  await fx.ws.load();
  fx.ws.inner().openNote('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('view-pin');
  assert.deepEqual(pins(fx), ['Focus, in jobs']);
});

const keyOn = (fx, el, name) =>
  fx
    .all()
    .find((one) => one.classList.contains('tk-side-tree'))
    .dispatch('keydown', { key: name, target: el });

test('F2 names what the menu can rename, in the row it was pressed in, and never a topic', async (t) => {
  const fx = await start(t);
  const { side } = fx.ws.inner();
  await fx.pressKeyed('side-show-all');
  keyOn(fx, fx.byKey('side-*/garden'), 'F2');
  assert.equal(side.naming, null);
  const rows = tree(fx).filter((line) => line.trim() === 'diary').length;
  assert.ok(rows > 1, 'the diary shows in two places');
  const path = '*/garden/allotment/diary';
  keyOn(fx, fx.byKey(`side-${path}`), 'F2');
  assert.equal(fx.byKey('side-name').closest('.tk-side-row').dataset.path, path);
});

test('leaving a name as it was does not undo a name that another window gave it meanwhile', async (t) => {
  const fx = await start(t);
  await fx.menu('garden/beds', 'side-m-rename');
  fx.repo.updateNode('beds', fx.repo.getNode('beds').rev, { title: 'Borders' });
  await fx.ws.load();
  await fx.name('Beds');
  assert.equal(fx.repo.getNode('beds').title, 'Borders');
});
