// The tabs of a note, one for each of its views (#3851), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';
import { draftIn, openTable, settle } from './note-table-fixture.mjs';

const rows = (fx) =>
  fx
    .all()
    .filter((el) => el.tagName === 'TR' && el.dataset.nodeId)
    .map((el) => el.dataset.nodeId);
const live = (fx, owner, id = 'jobs') =>
  fx.db.db
    .prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND target_container_id = ? AND deleted_at IS NULL')
    .all(owner, id);
const views = (fx, id) => live(fx, 'app:view', id).map((row) => ({ ...row, deltas: JSON.parse(row.deltas_json) }));
/** The tabs as they are read: the open one in brackets, and a dot after one that was changed. */
const tabs = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('tk-view'))
    .map((el) => {
      const has = (cls) => fx.all(el).some((one) => one.classList.contains(cls));
      const name = fx.all(el).find((one) => one.classList.contains('tk-nb-text'))?._text ?? '…';
      const text = `${name}${has('tk-view-dot') ? '•' : ''}`;
      return el.classList.contains('is-open') ? `[${text}]` : text;
    });
/** What a screen reader says of the open tab. */
const said = (fx) => {
  const tab = fx.all().find((el) => el.classList.contains('tk-view') && el.classList.contains('is-open'));
  return fx
    .all(tab)
    .find((el) => el.classList.contains('tk-view-tab'))
    .getAttribute('aria-label');
};
const layout = (fx) => fx.ws.inner().screen.lastView.eff.layout_mode;
const undo = async (fx) => {
  fx.doc.activeElement?.blur?.();
  await fx.pressKey('z');
  await settle();
};

/** The note "jobs" as a table, and what presses in it. */
async function open(t, options) {
  const fx = await openTable(t, options);
  const { press } = fx;
  fx.press = async (key) => {
    await press(key);
    await settle();
  };
  /** Shows only what has this in its name. */
  fx.only = async (text) => {
    await fx.press('options');
    await fx.press('options-filter');
    await fx.press('filter-add');
    fx.byKey('filter-0-field').value = 'name';
    fx.byKey('filter-0-field').onchange();
    await settle();
    const box = fx.byKey('filter-0-value');
    box.focus();
    box.value = text;
    box.oninput();
    box.onkeydown({ key: 'Enter', preventDefault() {} });
    await settle();
  };
  /** Types a name in the tab that waits for one. */
  fx.name = async (text) => {
    const box = fx.byKey('view-name');
    box.value = text;
    box.onkeydown({ key: 'Enter' });
    await settle();
  };
  fx.add = async (mode, name) => {
    await fx.press('view-add');
    const menu = fx.all().find((el) => el.classList.contains('tk-nm-add-view'));
    await fx.click(fx.all(menu).find((el) => el.dataset.k === `layout-${mode}`));
    await settle();
    if (name) await fx.name(name);
  };
  return fx;
}

test('what is tried is kept on its tab and the saved view stays, until Save view', async (t) => {
  const fx = await open(t);
  assert.deepEqual(tabs(fx), ['[Table]']);
  assert.equal(said(fx), 'Table');
  await fx.press('view-menu');
  assert.ok(fx.byKey('view-save').disabled, 'there is nothing to save yet, and the row keeps its place');
  assert.ok(fx.byKey('view-put-back').disabled);
  await fx.press('view-menu');
  await fx.only('gate');
  assert.deepEqual(rows(fx), ['gate']);
  assert.deepEqual(tabs(fx), ['[Table•]']);
  assert.equal(said(fx), 'Table, changed');
  assert.equal(live(fx, 'app:options').length, 0);
  // Opened again, nothing was asked and nothing is lost.
  const again = await openRealScreen(t, 'jobs', { from: fx });
  assert.deepEqual(rows(again), ['gate']);
  assert.deepEqual(tabs(again), ['[Table•]']);
  await fx.press('view-save');
  assert.deepEqual(tabs(fx), ['[Table]']);
  assert.match(fx.said(), /“Table” is saved/);
  assert.equal(JSON.parse(live(fx, 'app:options')[0].deltas_json).filter.rules[0].value, 'gate');
  assert.equal(draftIn(fx), null);
  await undo(fx);
  assert.deepEqual([tabs(fx), rows(fx)], [['[Table•]'], ['gate']], 'one step back to the change');
});

test('Put it back is one step of Undo, and takes no change of an item with it', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  await fx.type('gate', 'Owner', 'Ben');
  await fx.press('view-put-back');
  assert.deepEqual([tabs(fx), rows(fx)], [['[Table]'], ['gate', 'seeds']]);
  assert.equal(fx.text('gate', 'Owner'), 'Ben');
  await undo(fx);
  assert.deepEqual([tabs(fx), rows(fx)], [['[Table•]'], ['gate']]);
});

test('a layout that is changed and saved goes in the note, and an older app opens it that way', async (t) => {
  const fx = await open(t);
  await fx.press('layout');
  await fx.press('layout-grid');
  assert.equal(fx.repo.getNode('jobs').default_layout, 'table');
  assert.equal(layout(fx), 'grid');
  await fx.press('view-save');
  assert.equal(fx.repo.getNode('jobs').default_layout, 'grid');
  assert.deepEqual(tabs(fx), ['[Grid]'], 'the first tab goes by its layout until it has a name');
  await undo(fx);
  assert.equal(fx.repo.getNode('jobs').default_layout, 'table');
  assert.deepEqual([tabs(fx), layout(fx)], [['[Table•]'], 'grid']);
});

test('Save as new view keeps both: the new one with the change, and the old one as it was', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  await fx.press('view-save-new');
  assert.equal(fx.byKey('view-name').value, 'Name contains gate', 'a name by what it shows, to type over');
  await fx.name('Only the gate');
  assert.deepEqual([tabs(fx), rows(fx)], [['Table', '[Only the gate]'], ['gate']]);
  await fx.press('view-first');
  assert.deepEqual(
    [tabs(fx), rows(fx)],
    [
      ['[Table]', 'Only the gate'],
      ['gate', 'seeds'],
    ],
  );
  await fx.press(`view-${views(fx)[0].id}`);
  assert.deepEqual(rows(fx), ['gate']);
});

test('two views keep their own settings, and share the items, their order and the theme', async (t) => {
  const fx = await open(t);
  await fx.add('board', 'By owner');
  assert.deepEqual([tabs(fx), layout(fx)], [['Table', '[By owner]'], 'board']);
  await fx.press('options');
  await fx.press('options-group');
  await fx.press(`group-by-${fx.ids.Owner}`);
  await fx.press('view-save');
  const { setOptions } = await import('../web/note-options.js');
  await setOptions(fx.ws.inner(), 'jobs', () => ({ way: 'rtl' }));
  await settle();
  assert.deepEqual(tabs(fx), ['Table', '[By owner]'], 'what goes for the note makes no draft');
  await fx.press('view-first');
  const { optionsOf } = await import('../web/note-options.js');
  const now = optionsOf(fx.ws.inner(), 'jobs');
  assert.deepEqual([layout(fx), now.group, now.way], ['table', null, 'rtl']);
  assert.equal(views(fx)[0].deltas.group.field, fx.ids.Owner);
  const [{ deltas_json: kept }] = live(fx, 'app:options');
  assert.doesNotMatch(kept, /group/);
});

test('a tab is renamed, gets an emoji, moves and goes, each as one step of Undo', async (t) => {
  const fx = await open(t);
  await fx.add('board', 'B');
  await fx.add('grid', 'C');
  assert.deepEqual(tabs(fx), ['Table', 'B', '[C]']);
  await fx.press('view-menu');
  await fx.press('view-left');
  assert.deepEqual(tabs(fx), ['Table', '[C]', 'B']);
  await fx.press('view-menu');
  await fx.press('view-left');
  assert.deepEqual(tabs(fx), ['[C]', 'Table', 'B'], 'the first tab can be anywhere');
  await fx.press('view-menu');
  await fx.press('view-icon');
  await fx.press('sign-🔨');
  const sign = () => fx.all().find((el) => el.classList.contains('tk-view-emoji'));
  assert.equal(sign()._text, '🔨');
  assert.equal(sign().getAttribute('aria-hidden'), 'true');
  await fx.press('view-menu');
  await fx.press('view-rename');
  await fx.name('Crew');
  assert.deepEqual(tabs(fx), ['[Crew]', 'Table', 'B']);
  await fx.press('view-menu');
  await fx.press('view-remove');
  assert.deepEqual(tabs(fx), ['[Table]', 'B']);
  assert.match(fx.said(), /“Crew” was removed/);
  const steps = [];
  for (let i = 0; i < 5; i += 1) {
    await undo(fx);
    steps.push(tabs(fx).join(' '));
  }
  assert.deepEqual(steps, ['[Crew] Table B', '[C] Table B', '[C] Table B', 'Table [C] B', 'Table B [C]']);
});

test('the first tab has a name and a place of its own, and can not be removed', async (t) => {
  const fx = await open(t);
  await fx.add('board', 'B');
  await fx.press('view-first');
  await fx.press('view-menu');
  assert.equal(fx.byKey('view-remove'), undefined);
  assert.equal(fx.byKey('view-left').disabled, true);
  await fx.press('view-right');
  await fx.press('view-menu');
  await fx.press('view-rename');
  await fx.name('All invoices');
  assert.deepEqual(tabs(fx), ['B', '[All invoices]']);
  assert.equal(live(fx, 'app:first').length, 1);
  assert.equal(fx.repo.getNode('jobs').title, 'jobs');
});

test('Escape keeps the name that was typed, and an empty one is not saved', async (t) => {
  const fx = await open(t);
  await fx.add('board', 'B');
  for (const [text, key, then] of [
    ['Other', 'Escape', 'Other'],
    ['  ', 'Enter', 'Other'],
    ['', 'Escape', 'Other'],
  ]) {
    await fx.press('view-menu');
    await fx.press('view-rename');
    const box = fx.byKey('view-name');
    box.value = text;
    box.onkeydown({ key });
    await settle();
    assert.deepEqual(tabs(fx), ['Table', `[${then}]`]);
  }
});

test('a change stays on its tab while another one is open, and the note opens with the view used last', async (t) => {
  const fx = await open(t);
  await fx.add('table', 'Mine');
  await fx.only('seeds');
  await fx.press('view-first');
  assert.deepEqual(
    [tabs(fx), rows(fx)],
    [
      ['[Table]', 'Mine•'],
      ['gate', 'seeds'],
    ],
  );
  await fx.press(`view-${views(fx)[0].id}`);
  assert.deepEqual([tabs(fx), rows(fx)], [['Table', '[Mine•]'], ['seeds']]);
  const other = await openRealScreen(t, 'jobs', { from: fx });
  assert.deepEqual([tabs(other), rows(other)], [['Table', '[Mine•]'], ['seeds']]);
});

test('a card that is moved to another lane is saved, and the view stays as it was', async (t) => {
  const fx = await open(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'Stage', kind: 'choice', choices: ['Waiting', 'Paid'] },
  });
  await fx.ws.load();
  await fx.add('board', 'Board');
  const { saveOptions } = await import('../web/note-options.js');
  await saveOptions(fx.ws.inner(), 'jobs', () => ({ lanes: field.id }), { isFound: true });
  await settle();
  assert.deepEqual(tabs(fx), ['Table', '[Board]'], 'what the board chose by itself is no change');
  assert.equal(views(fx)[0].deltas.lanes, field.id);
});

test('in a note with nothing in it a layout is kept at once', async (t) => {
  const fx = await openRealScreen(t, 'allotment');
  fx.repo.createNode({ id: 'blank', role: 'container', kind: 'note', title: 'Blank', topic: 'garden' });
  await fx.ws.focusContainer('blank');
  await fx.press('layout');
  await fx.press('layout-table');
  await settle();
  assert.equal(fx.repo.getNode('blank').default_layout, 'table');
  assert.equal(draftIn(fx, 'blank'), null);
  assert.match(fx.said(), /Blank: Table/);
});

test('a note inside another one shows as it is saved, never a draft or another view', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  await fx.ws.focusContainer('garden');
  await settle();
  assert.ok(fx.all().some((el) => el.dataset.nodeId === 'seeds'));
});

test('what the filter hides is counted, and listed under the view by one press', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  const list = () => fx.all().find((el) => el.classList.contains('tk-hidden-items'));
  assert.match(fx.words(list()), /1 hidden/);
  assert.doesNotMatch(fx.words(list()), /seeds/);
  assert.equal(fx.byKey('left-out').getAttribute('aria-expanded'), 'false');
  await fx.press('left-out');
  assert.match(fx.words(list()), /Hidden by the filter of this view.*seeds/s);
  await fx.press('hidden-seeds');
  assert.equal(fx.ws.getActiveContainerId(), 'seeds');
});

test('going to an item that the view leaves out shows it, and says so', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  const { goToItem } = await import('../web/note-screen-used.js');
  goToItem(fx.ws.inner(), 'seeds');
  await settle();
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  assert.match(fx.said(), /This view leaves that item out/);
});

test('a change in another window waits for Show, and both changes are kept', async (t) => {
  const fx = await open(t);
  const other = await openRealScreen(t, 'jobs', { from: fx });
  other.fx = true;
  await fx.only('gate');
  other.isOther = true;
  await other.ws.load();
  await settle();
  assert.deepEqual(rows(other), ['gate', 'seeds'], 'nothing changes under the hands of the user');
  assert.match(said(other), /changed in another window/);
  await other.press('view-show');
  await settle();
  assert.deepEqual([rows(other), tabs(other)], [['gate'], ['[Table•]']]);
  // Each sets something else, and the second one had not seen the first.
  await fx.press('options');
  await fx.press('options-sort');
  await fx.press('sort-by-name');
  const { setOptions } = await import('../web/note-options.js');
  await setOptions(other.ws.inner(), 'jobs', () => ({ space: 2 }));
  await settle();
  const { filter, sort, space } = draftIn(fx);
  assert.deepEqual([filter.rules.length, sort.length, space], [1, 1, 2]);
});

test('Save view keeps what another window tried on the same view since, and says so', async (t) => {
  for (const [key, told] of [
    ['view-save', /is saved as you saw it\. Another window changed it too/],
    ['view-save-new', /is a new view\. Another window changed the first one too/],
    ['view-put-back', /Another window changed “Table” too\. This is how it is now/],
  ]) {
    const fx = await open(t);
    await fx.only('gate');
    const other = await openRealScreen(t, 'jobs', { from: fx });
    const { setOptions } = await import('../web/note-options.js');
    await setOptions(other.ws.inner(), 'jobs', () => ({ space: 2 }));
    await settle();
    await fx.press(key);
    assert.match(fx.said(), told, key);
    assert.equal(draftIn(fx).space, 2, `${key} leaves what was not seen here`);
  }
});

test('a view that names a field that was removed says so, and goes on without it or puts it back', async (t) => {
  const fx = await open(t);
  await fx.press('options');
  await fx.press('options-sort');
  await fx.press(`sort-by-${fx.ids.Cost}`);
  await fx.press('view-save');
  await fx.api(`/api/core/research/fields/${fx.ids.Cost}`, { method: 'DELETE' });
  await fx.ws.load();
  await settle();
  const line = () => fx.words(fx.all().find((el) => el.classList.contains('tk-note-sub')));
  assert.match(line(), /“Cost” was removed, so this view does without it/);
  await fx.press('gone-putBack');
  assert.doesNotMatch(line(), /was removed/);
  await fx.api(`/api/core/research/fields/${fx.ids.Cost}`, { method: 'DELETE' });
  await fx.ws.load();
  await settle();
  await fx.press('gone-goOn');
  assert.doesNotMatch(line(), /was removed/);
  assert.deepEqual(JSON.parse(live(fx, 'app:options')[0].deltas_json).sort, []);
});

test('a saved view from before there were tabs is a tab, and becomes one like the others when it is used', async (t) => {
  const fx = await open(t);
  const old = { target_container_id: 'jobs', owner_id: 'reader', name: 'Focus', persistence: 'saved' };
  const input = { ...old, layout_mode: 'grid', deltas_json: {} };
  const { view_override: row } = await fx.api('/api/core/research/view-overrides', { method: 'POST', body: input });
  await fx.ws.load();
  await settle();
  assert.deepEqual(tabs(fx), ['[Table]', 'Focus']);
  await fx.press(`view-${row.id}`);
  assert.equal(layout(fx), 'grid');
  assert.equal(views(fx).length, 0, 'to look at it changes nothing');
  await fx.press('layout');
  await fx.press('layout-gallery');
  assert.deepEqual(tabs(fx), ['Table', '[Focus•]']);
  assert.deepEqual([views(fx)[0].name, views(fx)[0].deltas.layout], ['Focus', 'grid']);
  assert.equal(live(fx, 'reader').length, 0);
});

test("an assistant's window shows the saved views and can only try one", async (t) => {
  const fx = await open(t);
  await fx.add('board', 'B');
  const window = await openRealScreen(t, 'jobs', { from: fx, assistant: true });
  assert.equal(window.byKey('view-add'), undefined);
  assert.equal(window.byKey('view-menu'), undefined);
  await window.press('layout');
  await window.press('layout-grid');
  assert.equal(layout(window), 'grid');
  assert.equal(draftIn(fx), null);
  assert.doesNotMatch(said(window), /changed/);
});

/** Makes the next reading or saving wait, and returns what lets it go on. */
function hold(fx) {
  let go;
  const waits = new Promise((done) => (go = done));
  fx.ws.inner().local.optionsSaved = waits;
  return go;
}

test('what is pressed or changed goes to the view it was done in, also when another tab is opened before it is saved', async (t) => {
  const fx = await open(t);
  await fx.add('table', 'B');
  const { id: b } = views(fx)[0];
  await fx.only('seeds');
  const { setOptions } = await import('../web/note-options.js');
  const { putBack, showView } = await import('../web/note-view-jobs.js');
  const ctx = fx.ws.inner();
  await fx.press('view-first');
  let go = hold(fx);
  void setOptions(ctx, 'jobs', () => ({ sort: [{ field: 'name', part: null, isDown: true }] }));
  showView(ctx, b);
  go();
  await settle();
  const drafts = () => live(fx, 'app:draft').map((row) => JSON.parse(row.deltas_json));
  const of = (id) => drafts().find((one) => one.of === id);
  assert.deepEqual([of('first').sort.length, of(b).sort], [1, undefined]);
  await fx.press('view-first');
  go = hold(fx);
  void putBack(ctx);
  showView(ctx, b);
  go();
  await settle();
  assert.deepEqual([of('first'), of(b).filter.rules.length], [undefined, 1]);
});

test('a filter, an order and columns that are changed just before another tab opens stay those of their own view', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  await fx.press('view-save');
  await fx.add('table', 'B');
  const { id: b } = views(fx)[0];
  await fx.only('seeds');
  await fx.press('view-save');
  const { changeFilter, changeSort, sortBy } = await import('../web/note-options.js');
  const { showView } = await import('../web/note-view-jobs.js');
  const ctx = fx.ws.inner();
  await sortBy(ctx, 'jobs', { id: 'name' }, true);
  const go = hold(fx);
  void changeFilter(ctx, 'jobs', (now) => ({ ...now, any: true }));
  void changeSort(ctx, 'jobs', (rules) => rules.map((rule) => ({ ...rule, down: false })));
  showView(ctx, 'first');
  go();
  await settle();
  const drafts = live(fx, 'app:draft').map((row) => JSON.parse(row.deltas_json));
  assert.deepEqual(
    drafts.map((one) => [
      one.of,
      one.filter.any,
      one.filter.rules.map((rule) => rule.value),
      one.sort.map((s) => s.down),
    ]),
    [[b, true, ['seeds'], [false]]],
  );
});

test('a layout that is picked just before another note opens is kept as a change', async (t) => {
  const fx = await open(t);
  const go = hold(fx);
  const { pickLayout } = await import('../web/note-layout-keep.js');
  pickLayout(fx.ws.inner(), 'grid');
  const left = fx.ws.focusContainer('garden');
  go();
  await left;
  await settle();
  assert.equal(draftIn(fx).layout, 'grid');
  assert.equal(live(fx, 'app:options').length, 0);
});

test('a change is kept when another window saved the same change first', async (t) => {
  const fx = await open(t);
  await fx.only('gate');
  const other = await openRealScreen(t, 'jobs', { from: fx });
  await fx.press('view-save');
  const { setOptions } = await import('../web/note-options.js');
  await setOptions(other.ws.inner(), 'jobs', () => ({ space: 2 }));
  await settle();
  assert.equal(draftIn(fx).space, 2);
  assert.deepEqual([rows(other), tabs(other)], [['gate'], ['[Table•]']]);
});

test('the name of a first tab is kept when another window gave it an icon first', async (t) => {
  const fx = await open(t);
  const other = await openRealScreen(t, 'jobs', { from: fx });
  const { renameView, setIcon } = await import('../web/note-view-jobs.js');
  await setIcon(fx.ws.inner(), '🔨');
  await renameView(other.ws.inner(), 'first', 'Invoices');
  await settle();
  const [row] = live(fx, 'app:first');
  assert.deepEqual([row.name, JSON.parse(row.deltas_json).icon], ['Invoices', '🔨']);
});

test('a second view of a tree can go down when the first one goes another way', async (t) => {
  const fx = await open(t);
  const { optionsOf, setOptions } = await import('../web/note-options.js');
  const ctx = fx.ws.inner();
  const way = (to) => setOptions(ctx, 'jobs', ({ tree }) => ({ tree: { ...tree, way: to } }));
  await way('across');
  await fx.press('view-save');
  await fx.add('hierarchy', 'Down');
  assert.equal(optionsOf(ctx, 'jobs').tree.way, 'down');
  await way('across');
  assert.equal(optionsOf(ctx, 'jobs').tree.way, 'across');
  await way('down');
  assert.deepEqual([optionsOf(ctx, 'jobs').tree.way, draftIn(fx)], ['down', null]);
});

test('every view is read, also with more of them than fit in one answer', async () => {
  const { readViews } = await import('../web/note-views.js');
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: `v${i}`, owner_id: 'app:view' }));
  const user = async (url) => {
    const at = new URL(url, 'http://x').searchParams;
    return { view_overrides: all.slice(Number(at.get('offset')), Number(at.get('offset')) + Number(at.get('limit'))) };
  };
  const ctx = { userApi: () => user, api: user, coreBase: () => '', local: { lastViews: {} } };
  assert.equal((await readViews(ctx)).views.length, 2300);
});

test('a tab that is dragged past tabs out of sight comes right after the one it was dropped behind', async (t) => {
  const fx = await open(t);
  for (const name of ['B', 'C', 'D']) await fx.add('grid', name);
  const { moveAfter } = await import('../web/note-view-jobs.js');
  const ids = Object.fromEntries(views(fx).map((row) => [row.name, row.id]));
  await moveAfter(fx.ws.inner(), 'first', ids.D);
  assert.deepEqual(tabs(fx), ['B', 'C', '[D]', 'Table']);
  await moveAfter(fx.ws.inner(), ids.C, null);
  assert.deepEqual(tabs(fx), ['C', 'B', '[D]', 'Table']);
});
