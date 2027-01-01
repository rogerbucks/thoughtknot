// "Save this" (#3851): a note, a picture or a view, kept at a level above its own under a name. Pressed in the real screen with
// the real routes behind it, so each test also reads what was kept.
import assert from 'node:assert/strict';
import test from 'node:test';
import { copyOf, showPlaces } from '../src/baseline-places.mjs';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const live = (fx, owner) =>
  fx.db.db
    .prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .all(owner)
    .map((row) => ({ ...row, deltas: JSON.parse(row.deltas_json) }));
const pointers = (fx) =>
  live(fx, 'app:pointer').map(({ target_container_id: at, name, deltas }) => [at, name, deltas.to, deltas.of]);
/** What is saved, as the side bar says it. */
const saved = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('is-saved'))
    .map((el) => el.attrs['aria-label']);
const levels = (fx) =>
  fx
    .all()
    .filter((el) => /^save-at-/.test(el.dataset.k ?? ''))
    .map((el) => `${el.dataset.k.slice(8)}${el.attrs['aria-pressed'] === 'true' ? '*' : ''}`);

/** garden > jobs > gate, with a view of jobs. */
async function start(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, ...more });
  const press = async (key) => {
    assert.ok(fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await untilQuiet();
  };
  const open = async (id) => {
    fx.ws.inner().openNote(id);
    await untilQuiet();
  };
  const undo = async () => {
    await fx.click(fx.toastButton('Undo'));
    await untilQuiet();
  };
  const name = (text) => (fx.byKey('save-name').value = text);
  const pressSaved = async (label) => {
    await fx.click(fx.all().find((el) => el.attrs['aria-label'] === label));
    await untilQuiet();
  };
  const addView = async (given, deltas) => {
    const body = { target_container_id: 'jobs', owner_id: 'app:view', persistence: 'saved', name: given };
    const row = fx.repo.createViewOverride({ ...body, deltas_json: { v: 1, at: 1, ...deltas } }, ME);
    await fx.ws.load();
    return row;
  };
  return Object.assign(fx, { pressKeyed: press, open, undo, name, pressSaved, addView });
}

test('a note is saved at the level it is in or above, and the pointer goes to it', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  await fx.pressKeyed('side-arrow-garden/jobs');
  await fx.pressKeyed('side-more-garden/jobs/gate');
  await fx.pressKeyed('save-this');
  assert.deepEqual(levels(fx), ['jobs*', 'garden']);
  assert.equal(fx.byKey('save-name').value, 'gate');
  fx.name('The gate');
  await fx.pressKeyed('save-at-garden');
  assert.deepEqual(levels(fx), ['jobs', 'garden*']);
  assert.equal(fx.byKey('save-name').value, 'The gate', 'choosing a level keeps what was typed');
  await fx.pressKeyed('save-this-go');
  assert.deepEqual(pointers(fx), [['garden', 'The gate', 'gate', null]]);
  assert.deepEqual(saved(fx), ['Saved here: The gate']);
  await fx.open('garden');
  await fx.pressSaved('Saved here: The gate');
  assert.equal(fx.ws.inner().local.activeContainerId, 'gate');
});

test('the same thing saved again at one level gets the new name, and Undo takes it back', async (t) => {
  const fx = await start(t);
  const save = async (text) => {
    await fx.pressKeyed('side-more-garden/diary');
    await fx.pressKeyed('save-this');
    fx.name(text);
    await fx.pressKeyed('save-this-go');
  };
  await save('One');
  await save('Two');
  assert.deepEqual(pointers(fx), [['garden', 'Two', 'diary', null]]);
  await fx.undo();
  assert.deepEqual(pointers(fx), [['garden', 'One', 'diary', null]]);
});

test('a saved thing can be renamed and taken off the list, and the thing itself stays', async (t) => {
  const fx = await start(t);
  const row = fx.repo.createViewOverride(
    { target_container_id: 'garden', owner_id: 'app:pointer', persistence: 'saved', name: 'Gate', deltas_json: { v: 1, to: 'gate', of: null, at: 1 } }, // prettier-ignore
    ME,
  );
  await fx.ws.load();
  const key = `side-more-garden/saved:${row.id}`;
  await fx.pressKeyed(key);
  await fx.pressKeyed('side-m-rename');
  const box = fx.byKey('side-name');
  assert.equal(box.value, 'Gate');
  box.value = 'My gate';
  box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await untilQuiet();
  assert.deepEqual(saved(fx), ['Saved here: My gate']);
  await fx.pressKeyed(key);
  await fx.pressKeyed('side-m-off');
  assert.deepEqual(saved(fx), []);
  assert.equal(fx.repo.getNode('gate').deleted_at, null);
  await fx.undo();
  assert.deepEqual(saved(fx), ['Saved here: My gate']);
});

test('a view is saved here as a tab, or higher up as a pointer to it', async (t) => {
  const fx = await start(t);
  const view = await fx.addView('By date', { layout: 'table' });
  await fx.open('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  const open = async () => {
    await fx.pressKeyed('view-menu');
    await fx.pressKeyed('save-this');
  };
  await open();
  assert.deepEqual(levels(fx), ['jobs*', 'garden']);
  await fx.pressKeyed('save-at-garden');
  assert.equal(fx.byKey('save-name').value, 'By date', 'higher up it keeps its name');
  await fx.pressKeyed('save-this-go');
  assert.deepEqual(pointers(fx), [['garden', 'By date', 'jobs', view.id]]);
  assert.equal(live(fx, 'app:view').length, 1, 'nothing was copied');
  await open();
  fx.name('Another');
  await fx.pressKeyed('save-this-go');
  assert.deepEqual(
    live(fx, 'app:view').map((row) => row.name),
    ['By date', 'Another'],
  );
  // From the level it opens in its own note, as that view.
  await fx.open('garden');
  await fx.pressSaved('Saved here: By date, in jobs');
  const { local } = fx.ws.inner();
  assert.equal(local.activeContainerId, 'jobs');
  assert.ok(fx.byKey(`view-${view.id}`).attrs['aria-selected'] ?? fx.byKey(`view-${view.id}`));
});

test('a changed view that is saved higher up becomes a tab first, and the pointer goes to that', async (t) => {
  const fx = await start(t);
  const view = await fx.addView('By date', { layout: 'table' });
  fx.repo.createViewOverride(
    { target_container_id: 'jobs', owner_id: 'app:draft', persistence: 'saved', deltas_json: { v: 1, of: view.id, layout: 'board' } }, // prettier-ignore
    ME,
  );
  await fx.ws.load();
  await fx.open('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('save-this');
  fx.name('As a board');
  await fx.pressKeyed('save-at-garden');
  await fx.pressKeyed('save-this-go');
  const [, made] = live(fx, 'app:view');
  assert.deepEqual([made.name, made.deltas.layout, made.target_container_id], ['As a board', 'board', 'jobs']);
  assert.deepEqual(pointers(fx), [['garden', 'As a board', 'jobs', made.id]]);
  assert.equal(live(fx, 'app:draft').length, 0);
  await fx.undo();
  assert.deepEqual([live(fx, 'app:view').length, pointers(fx).length, live(fx, 'app:draft').length], [1, 0, 1]);
});

test('removing a view says that it is saved elsewhere, and takes those along', async (t) => {
  const fx = await start(t);
  const view = await fx.addView('By date', { layout: 'table' });
  fx.repo.createViewOverride(
    { target_container_id: 'garden', owner_id: 'app:pointer', persistence: 'saved', name: 'Dates', deltas_json: { v: 1, to: 'jobs', of: view.id, at: 1 } }, // prettier-ignore
    ME,
  );
  await fx.ws.load();
  await fx.open('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  await fx.pressKeyed('view-menu');
  assert.match(fx.words(fx.byKey('view-remove')), /it is saved in 1 other place too/);
  await fx.pressKeyed('view-remove');
  assert.deepEqual([pointers(fx), saved(fx)], [[], []]);
  await fx.undo();
  assert.deepEqual(saved(fx), ['Saved here: Dates, in jobs']);
});

test('the menu of an item saves it, and a phone lists what is saved under Navigate', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  await fx.select('gate');
  await fx.pressKeyed('item-more');
  await fx.pressKeyed('save-this');
  await fx.pressKeyed('save-at-garden');
  await fx.pressKeyed('save-this-go');
  assert.deepEqual(pointers(fx), [['garden', 'gate', 'gate', null]]);
  const phone = await start(t, { width: 390 });
  const row = phone.repo.createViewOverride(
    { target_container_id: 'garden', owner_id: 'app:pointer', persistence: 'saved', name: 'Gate', deltas_json: { v: 1, to: 'gate', of: null, at: 1 } }, // prettier-ignore
    ME,
  );
  await phone.ws.load();
  await phone.pressKeyed('p-navigate');
  await phone.pressKeyed(`nav-saved:${row.id}`);
  assert.equal(phone.ws.inner().local.activeContainerId, 'gate');
});

test('the first tab is saved higher up under the name of its note', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('save-this');
  await fx.pressKeyed('save-at-garden');
  assert.equal(fx.byKey('save-name').value, 'jobs');
  await fx.pressKeyed('save-this-go');
  assert.deepEqual(pointers(fx), [['garden', 'jobs', 'jobs', 'first']]);
});

test('what is typed in the menu of an item stays when the notes are read again', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  await fx.select('gate');
  await fx.pressKeyed('item-more');
  await fx.pressKeyed('save-this');
  fx.name('Half a na');
  await fx.pressKeyed('save-at-garden');
  await fx.ws.load();
  assert.equal(fx.byKey('save-name').value, 'Half a na');
  assert.deepEqual(levels(fx), ['jobs', 'garden*']);
  await fx.pressKeyed('item-close');
  await fx.pressKeyed('item-more');
  assert.ok(fx.byKey('save-this'), 'it opens with the menu again');
});

test('when the level is gone by then, the new tab is there and the message says so', async (t) => {
  const fx = await start(t);
  const view = await fx.addView('By date', { layout: 'table' });
  fx.repo.createViewOverride(
    { target_container_id: 'jobs', owner_id: 'app:draft', persistence: 'saved', deltas_json: { v: 1, of: view.id, layout: 'board' } }, // prettier-ignore
    ME,
  );
  await fx.ws.load();
  await fx.open('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('save-this');
  await fx.pressKeyed('save-at-garden');
  fx.name('As a board');
  fx.repo.softDeleteNode('garden', fx.repo.getNode('garden').rev, ME);
  await fx.pressKeyed('save-this-go');
  assert.ok(fx.toastButton('Undo'));
  assert.equal(live(fx, 'app:view').length, 2);
  await fx.undo();
  assert.deepEqual([live(fx, 'app:view').length, live(fx, 'app:draft').length], [1, 1]);
});

test('a view that is kept as it is now has its date, and does not change with the note', async (t) => {
  const fx = await start(t);
  const view = await fx.addView('By date', { layout: 'table' });
  await fx.open('jobs');
  await fx.pressKeyed(`view-${view.id}`);
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('save-this');
  await fx.pressKeyed('save-at-garden');
  fx.name('Before the change');
  await fx.pressKeyed('save-copy');
  assert.deepEqual(levels(fx), ['jobs', 'garden*']);
  await fx.pressKeyed('save-this-go');
  const [{ target_container_id: at, name, deltas }] = live(fx, 'app:pointer');
  assert.deepEqual([at, name, deltas.to, deltas.of, deltas.as], ['garden', 'Before the change', 'jobs', null, 'table']);
  assert.ok(deltas.kept && deltas.on && deltas.look);
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, { title: 'Quite another name' }, ME);
  await fx.ws.load();
  const [label] = saved(fx);
  assert.match(label, /^Saved here: Before the change\. Frozen, /);
  await fx.pressSaved(label);
  await untilQuiet();
  const text = fx.panel('kept');
  assert.match(text, /gate/);
  assert.doesNotMatch(text, /Quite another name/);
  await fx.pressKeyed('kept-now');
  assert.equal(fx.ws.inner().local.activeContainerId, 'jobs');
  // Nothing of it stays behind in the closed panel.
  assert.equal(fx.ws.inner().screen.body.kept.children.length, 0);
});

test('a dated copy can stand in the note itself, and two of them are two', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  for (const text of ['One', 'Two']) {
    await fx.pressKeyed('view-menu');
    await fx.pressKeyed('save-this');
    await fx.pressKeyed('save-copy');
    fx.name(text);
    await fx.pressKeyed('save-this-go');
  }
  assert.deepEqual(
    pointers(fx).map(([at, name]) => [at, name]),
    [
      ['jobs', 'One'],
      ['jobs', 'Two'],
    ],
  );
  await fx.undo();
  assert.equal(pointers(fx).length, 1);
});

test('the window beside an assistant lists no dated copies', async (t) => {
  const fx = await start(t, { assistant: true });
  const { ws, repo } = fx;
  const { kept } = copyOf(fx.db.db, { note: 'gate' }, { source: 'host', actorId: 'human', txId: 'copy-1' });
  const body = { target_container_id: 'garden', owner_id: 'app:pointer', persistence: 'saved' };
  const at = (name, more) =>
    repo.createViewOverride({ ...body, name, deltas_json: { v: 1, to: 'gate', of: null, at: 1, ...more } }, ME);
  at('Live');
  at('Then', { kept, on: '2027-01-01T00:00:00.000Z', as: 'card' });
  await ws.load();
  assert.deepEqual(saved(fx), ['Saved here: Live']);
});

/** What a copy of this note holds, as its place gets it. */
const copied = (fx, at = 0) => {
  const { to, kept } = live(fx, 'app:pointer')[at].deltas;
  return showPlaces(fx.db, { places: [{ note: to, kept }] }).places[0].items.map((one) => one.node.title);
};
const keepIt = async (fx, name) => {
  await fx.pressKeyed('view-menu');
  await fx.pressKeyed('save-this');
  await fx.pressKeyed('save-copy');
  fx.name(name);
  await fx.pressKeyed('save-this-go');
};

test('a dated copy is of what is on the screen: what waits for a check, groups, and notes without a place', async (t) => {
  const fx = await start(t);
  const { repo } = fx;
  const at = { topic: repo.getNode('gate').topic, domain_id: repo.getNode('gate').domain_id };
  repo.createNode({ id: 'grp', title: 'Group', kind: 'section', role: 'container', ...at }, ME);
  repo.createNode({ id: 'deep', title: 'Deep one', kind: 'note', role: 'element', ...at }, ME);
  repo.createNode({ id: 'loose', title: 'Loose one', kind: 'note', role: 'container', ...at }, ME);
  repo.createPlacement({ id: 'p-grp', parent_id: 'garden', child_id: 'grp', order_idx: 50 }, ME);
  repo.createPlacement({ id: 'p-deep', parent_id: 'grp', child_id: 'deep', order_idx: 0 }, ME);
  const confirmDigest = computeConfirmDigest(repo.getNode('deep'));
  repo.updateNode('deep', repo.getNode('deep').rev, { trust_status: 'official' }, { ...ME, confirmDigest });
  const AI = { ...ME, source: 'mcp', actorKind: 'ai', actorId: 'helper', txId: 'ai-1' };
  repo.updateNode('deep', repo.getNode('deep').rev, { title: 'Deep, by the assistant' }, AI);
  await fx.ws.load();
  await fx.open('garden');
  await keepIt(fx, 'All');
  const titles = copied(fx);
  for (const one of ['Group', 'Deep, by the assistant', 'Loose one']) assert.ok(titles.includes(one), one);
  assert.equal(titles.indexOf('Deep, by the assistant'), titles.indexOf('Group') + 1, 'after its group');
});

test('a second copy opens over the first, and going on to a note leaves it', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  await fx.pressKeyed('side-arrow-garden/jobs');
  await keepIt(fx, 'One');
  await keepIt(fx, 'Two');
  const [one, two] = saved(fx);
  await fx.pressSaved(one);
  await untilQuiet();
  await fx.pressSaved(two);
  await untilQuiet();
  assert.match(fx.panel('kept'), /Two[\s\S]*gate/);
  await fx.pressKeyed('embed-open-jobs');
  assert.equal(fx.ws.inner().screen.panels.current(), null);
  await fx.pressSaved(one);
  await fx.open('gate');
  assert.equal(fx.ws.inner().screen.panels.current(), null, 'by any other way too');
  assert.equal(fx.ws.inner().screen.body.kept.children.length, 0, 'and nothing of it is kept in the closed panel');
});

test('a dated copy has the words of the note above its items, as they were', async (t) => {
  const fx = await start(t);
  const words = (note) => fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { content_json: { note } }, ME);
  words('Do these first');
  await fx.ws.load();
  await fx.open('jobs');
  await fx.pressKeyed('side-arrow-garden/jobs');
  await keepIt(fx, 'With words');
  words('Quite other words');
  await fx.ws.load();
  await fx.pressSaved(saved(fx)[0]);
  await untilQuiet();
  assert.match(fx.panel('kept'), /Do these first[\s\S]*gate/);
  assert.doesNotMatch(fx.panel('kept'), /Quite other words/);
});

test('a dated copy keeps the filter and the order that it was made with', async (t) => {
  const fx = await start(t);
  const at = { topic: 'garden', kind: 'note', role: 'element' };
  for (const [i, id] of ['apple', 'pear', 'apricot'].entries()) {
    fx.repo.createNode({ id, title: id, ...at }, ME);
    fx.repo.createPlacement({ parent_id: 'jobs', child_id: id, order_idx: 20 + i }, ME);
  }
  await fx.ws.load();
  await fx.open('jobs');
  await fx.pressKeyed('side-arrow-garden/jobs');
  const { setOptions } = await import('../web/note-options.js');
  const rule = { id: 'rule-0', field: 'name', part: null, op: 'has', value: 'ap', to: null };
  const how = { filter: { any: false, rules: [rule] }, sort: [{ field: 'name', part: null, down: true }] };
  await setOptions(fx.ws.inner(), 'jobs', () => how);
  await untilQuiet();
  await keepIt(fx, 'Only ap');
  const { putBack } = await import('../web/note-view-jobs.js');
  await putBack(fx.ws.inner());
  await untilQuiet();
  await fx.pressSaved(saved(fx)[0]);
  await untilQuiet();
  assert.match(fx.panel('kept'), /apricot[\s\S]*apple/);
  assert.doesNotMatch(fx.panel('kept'), /pear|gate/);
});

test('saving a thing where a dated copy of it is kept makes a live one, and leaves the copy its name', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  const { saveAt } = await import('../web/saved-here.js');
  const save = async (name, isCopy = false) => {
    await saveAt(fx.ws.inner(), 'garden', { to: 'jobs', of: null, name, isCopy });
    await untilQuiet();
  };
  await save('As it was', true);
  await save('Live');
  await save('Live again');
  const all = live(fx, 'app:pointer').map((row) => [row.name, Boolean(row.deltas.kept)]);
  assert.deepEqual(all.sort(), [
    ['As it was', true],
    ['Live again', false],
  ]);
});

test('opening a dated copy leaves the looks of the open note alone', async (t) => {
  const fx = await start(t);
  await fx.open('jobs');
  await fx.pressKeyed('side-arrow-garden/jobs');
  await keepIt(fx, 'One');
  const { setOptions } = await import('../web/note-options.js');
  await setOptions(fx.ws.inner(), 'jobs', () => ({ theme: 'chalk' }));
  await untilQuiet();
  const look = () => fx.ws.inner().ui.scroll.className;
  const before = look();
  assert.match(before, /has-theme/);
  await fx.pressSaved(saved(fx)[0]);
  await untilQuiet();
  assert.equal(look(), before);
});
