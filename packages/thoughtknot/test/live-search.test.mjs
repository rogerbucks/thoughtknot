// A live search (#3930): a view that shows every record of a kind and fills itself. Pressed in the real screen with the real
// routes behind it, so each test also reads what was kept.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setFieldValues } from '../src/core-repo-field-values.mjs';
import { BUILTIN_TYPES } from '../src/type-registry-defs.mjs';
import { SCREEN_IDS, screenViews } from '../web/app-screens.js';
import { isGivenTitle, newTitle } from '../web/common-words.js';
import { LIVE_KINDS, isLive, liveNodes, liveOf, readLive } from '../web/live-search.js';
import { FACTS_OF, WHEN, canKeep, factFields, factToKeep, factsIn, recordLinks } from '../web/record-facts.js';
import { openView, placesShown } from '../web/note-views.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const rows = (fx, owner) =>
  fx.db.db
    .prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .all(owner)
    .map((row) => ({ ...row, deltas: JSON.parse(row.deltas_json) }));
const text = (fx) =>
  fx
    .all()
    .map((el) => el.textContent ?? '')
    .join('|');

async function start(t, more = {}) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440, ...more });
  const record = (kind, id, content, topic = 'garden') =>
    fx.repo.createNode(
      {
        ...{ id, role: 'element', kind, title: content.title, topic, content_json: { ...content, id } },
        properties_json: { _mission_store: kind, _legacy_collection: kind },
      },
      ME,
    );
  record('risks', 'frost', { title: 'Frost', severity: 'high', likelihood: 'low', status: 'open', owner: 'Ann' });
  record('risks', 'slugs', { title: 'Slugs', severity: 'low', status: 'watching' }, 'shed');
  record('goals', 'harvest', { title: 'Harvest', status: 'active', progress: 40, impact: 'high' });
  record('spend_ongoing', 'water', { title: 'Water', monthly: 20 });
  fx.repo.createNode({ id: 'plan', role: 'container', kind: 'note', title: 'plan', topic: 'garden' }, ME);
  fx.repo.createPlacement({ parent_id: 'plan', child_id: 'diary', order_idx: 0 }, ME);
  await fx.ws.load();
  const press = async (key) => {
    assert.ok(fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await untilQuiet();
  };
  fx.ws.inner().openNote('plan');
  await untilQuiet();
  const choose = async (kind) => {
    await press('view-add');
    await press('view-data-from');
    await press(`from-kind-${kind}`);
  };
  const shown = () =>
    placesShown(fx.ws.inner().local, 'plan')
      .map((p) => p.child_id)
      .sort();
  const content = (id) => JSON.parse(fx.repo.getNode(id).content_json);
  return Object.assign(fx, { pressKeyed: press, choose, shown, content, ctx: fx.ws.inner() });
}

test('the facts of a record are those of the record types, with the same choices, including finance kinds', () => {
  const KINDS = {
    text: ['text', 'textarea'],
    date: ['date'],
    percent: ['number'],
    money: ['number'],
    yesno: ['boolean'],
  };
  for (const [kind, facts] of Object.entries(FACTS_OF)) {
    const type = BUILTIN_TYPES.find((one) => one.id === kind);
    for (const [key, how] of Object.entries(facts)) {
      const field = type.fields.find((one) => one.key === key);
      assert.ok(field, `${kind} has ${key}`);
      if (Array.isArray(how)) assert.deepEqual(how, field.enum, `${kind}.${key}`);
      else assert.ok(KINDS[how].includes(field.type), `${kind}.${key}`);
      if (how === 'percent') assert.equal(field.unit, '%');
    }
  }
  const financeMoneyFacts = {
    spend_ongoing: ['monthly'],
    spend_one_off: ['amount'],
    assets: ['value', 'debt'],
    contracts: ['cost', 'monthly_fixed_min', 'monthly_fixed_max'],
  };
  for (const [kind, keys] of Object.entries(financeMoneyFacts)) {
    assert.ok(kind in FACTS_OF, `${kind} in FACTS_OF`);
    assert.ok(LIVE_KINDS.includes(kind), `${kind} in LIVE_KINDS`);
    const fields = factFields([kind]);
    for (const key of keys) {
      const field = fields.find((one) => one.id === `*fact:${key}`);
      assert.equal(field?.kind, 'money', `${kind}.${key} is money`);
      assert.equal(field?.settings?.currencyFromItem, true, `${kind}.${key} has currencyFromItem`);
    }
  }
});

test('a live search is read strictly, and the same search is the same words', () => {
  assert.equal(liveOf(['risks', 'goals']), '*live:goals,risks');
  assert.deepEqual(readLive('*live:risks@garden'), { kinds: ['risks'], topic: 'garden' });
  assert.deepEqual(readLive('*live:assets'), { kinds: ['assets'], topic: null });
  for (const bad of ['*live:', '*live:nope', '*live:risks,risks', '*live:risks@', '*live:risks@a b', 'risks', null])
    assert.equal(readLive(bad), null, String(bad));
  assert.equal(isLive('jobs'), false);
});

test('a topic that can not be read shows nothing, and never all topics', () => {
  const node = (id, topic) => ({
    ...{ id, topic, role: 'element', kind: 'risks' },
    properties_json: { _legacy_collection: 'risks' },
  });
  const local = { nodes: [node('a', 'x'), node('b', 'y')] };
  assert.deepEqual(liveNodes(local, '*live:risks@gone'), []);
  assert.equal(liveNodes(local, '*live:risks').length, 2);
});

test('a word that is no usual choice is one too, so it can be filtered by and is not lost', () => {
  const node = {
    ...{ id: 'a', role: 'element', kind: 'risks', content_json: '{"status":"Parked","impact":"Much"}' },
    properties_json: '{"_legacy_collection":"risks"}',
  };
  const fields = factFields(['risks', 'goals'], [node]);
  const status = fields.find((one) => one.id === '*fact:status');
  assert.ok(status.choices.some((one) => one.id === 'Parked'));
  assert.deepEqual(factsIn(node), {
    '*fact:kind': 'risks',
    '*fact:status': 'Parked',
    '*fact:impact.text': 'Much',
  });
  assert.equal(new Set(fields.map((one) => one.id)).size, fields.length);
});

test('choosing a kind of records makes a view with all of them, including finance kinds for Roger', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed('view-add');
  await fx.pressKeyed('view-data-from');
  assert.ok(fx.byKey('from-kind-spend_ongoing'));
  await fx.pressKeyed('from-kind-risks');
  const [view] = rows(fx, 'app:view');
  assert.deepEqual([view.target_container_id, view.deltas.from, view.name], ['plan', '*live:risks', 'Risks']);
  assert.deepEqual(fx.shown(), ['frost', 'slugs']);
  assert.match(text(fx), /Data from: Risks/);
  assert.match(text(fx), /Severity/);
  assert.equal(fx.db.db.prepare("SELECT COUNT(*) FROM placements WHERE parent_id = 'plan'").pluck().get(), 1);
  await fx.pressKeyed('view-first');
  assert.ok(!fx.ctx.local.fields.some((one) => one.id.startsWith('*fact:')), 'facts are only there in such a view');
});

test('it can look in one topic only', async (t) => {
  const fx = await start(t);
  await fx.choose('risks');
  await fx.pressKeyed('data-from');
  await fx.pressKeyed('data-from-topic');
  assert.deepEqual(fx.shown(), ['frost']);
  assert.equal(rows(fx, 'app:draft')[0].deltas.from, '*live:risks@garden');
});

test('a change in such a view is made in the record itself, and one Undo takes it back', async (t) => {
  const fx = await start(t);
  await fx.choose('risks');
  const { noteOf, saveField } = await import('../web/note-fields-data.js');
  const field = (id) => fx.ctx.local.fields.find((one) => one.id === id);
  await saveField(fx.ctx, 'frost', field('*fact:severity'), 'critical');
  await untilQuiet();
  assert.equal(fx.content('frost').severity, 'critical');
  assert.equal(fx.content('frost').likelihood, 'low', 'the rest of it stays');
  assert.equal(JSON.parse(fx.repo.getNode('frost').properties_json)['*fact:severity'], undefined);
  const { undoThis } = await import('../web/note-screen-undo.js');
  await undoThis(fx.ctx)();
  await untilQuiet();
  assert.equal(fx.content('frost').severity, 'high');
  assert.ok(noteOf(fx.ctx, 'frost'));
  await saveField(fx.ctx, 'frost', field('*fact:owner'), '');
  assert.equal('owner' in fx.content('frost'), false);
});

test('a fact that is kept as a list is shown, and stays a list when it is changed', async (t) => {
  const fx = await start(t);
  fx.repo.createNode(
    {
      ...{ id: 'pair', role: 'element', kind: 'strategic_goals', title: 'Pair', topic: 'garden' },
      content_json: { title: 'Pair', owner: ['Ann', 'Bo'], horizon: { from: 1 } },
      properties_json: { _mission_store: 'strategic_goals', _legacy_collection: 'strategic_goals' },
    },
    ME,
  );
  const node = () => fx.repo.getNode('pair');
  const set = (values) => setFieldValues(fx.repo, { changes: [{ node_id: 'pair', expected_rev: node().rev, set: values }] }, ME); // prettier-ignore
  assert.equal(factsIn(node())['*fact:owner'], 'Ann, Bo');
  set({ '*fact:owner': 'Ann, Bo, Cy' });
  assert.deepEqual(fx.content('pair').owner, ['Ann', 'Bo', 'Cy']);
  // What a cell can't show is not written over.
  assert.throws(() => set({ '*fact:horizon': 'Later' }), /horizon|not/i);
  assert.deepEqual(fx.content('pair').horizon, { from: 1 });
  set({ '*fact:owner': null });
  assert.equal(Object.hasOwn(fx.content('pair'), 'owner'), false);
});

test('the filter, the order and the groups go by what records say', async (t) => {
  const fx = await start(t);
  await fx.choose('risks');
  const { setOptions, groupsIn } = await import('../web/note-options.js');
  await setOptions(fx.ctx, 'plan', () => ({ group: { field: '*fact:severity', part: null } }));
  await untilQuiet();
  assert.deepEqual(
    groupsIn(fx.ctx, 'plan').map((one) => [one.key, one.nodes.map((n) => n.id)]),
    [
      ['low', ['slugs']],
      ['high', ['frost']],
    ],
  );
  const rules = [{ id: 'r', field: '*fact:status', op: 'is', value: ['open'] }];
  await setOptions(fx.ctx, 'plan', () => ({ filter: { any: false, rules } }));
  await untilQuiet();
  assert.equal(rows(fx, 'app:draft')[0].deltas.filter.rules[0].field, '*fact:status');
});

test('a new row in such a view is a record of that kind, and it has no place in the note', async (t) => {
  const fx = await start(t);
  await fx.choose('risks');
  await fx.pressKeyed('new-row');
  const box = fx.byKey('box-new-row');
  box.value = 'Hail';
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await untilQuiet();
  await new Promise((go) => setTimeout(go, 100));
  await untilQuiet();
  assert.deepEqual(
    [...fx.ctx.local.unsaved.values()].map((one) => one.why),
    [],
  );
  const made = fx.db.db.prepare("SELECT * FROM nodes WHERE title = 'Hail'").get();
  assert.deepEqual([made.kind, made.topic, JSON.parse(made.content_json).title], ['risks', 'garden', 'Hail']);
  assert.equal(JSON.parse(made.properties_json)._mission_store, 'risks');
  assert.ok(fx.shown().includes(made.id));
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) FROM placements WHERE child_id = ?').pluck().get(made.id), 0);
});

test('a record that had to wait goes in the topic that it was typed in', async (t) => {
  const fx = await start(t);
  const other = { role: 'container', topic: 'money', kind: 'note' };
  const isTopic = { properties_json: { _legacy_collection: 'topics', _legacy_id: 'money' } };
  fx.repo.createNode({ ...other, id: 'money', title: 'money', ...isTopic }, ME);
  fx.repo.createNode({ ...other, id: 'bills', title: 'bills' }, ME);
  await fx.ws.load();
  await fx.choose('risks');
  await fx.pressKeyed('new-row');
  const box = fx.byKey('box-new-row');
  box.value = 'Hail';
  box.oninput();
  fx.before = () => {
    throw new Error('Failed to fetch');
  };
  box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await untilQuiet();
  const waits = () => [...fx.ctx.local.unsaved.values()];
  assert.equal(waits().length, 1);
  fx.before = null;
  fx.ctx.openNote('bills');
  await untilQuiet();
  for (const one of waits()) await one.again();
  await untilQuiet();
  assert.equal(waits().length, 0);
  const topic = fx.db.db.prepare("SELECT topic FROM nodes WHERE title = 'Hail'").pluck().all();
  assert.deepEqual(topic, ['garden']);
});

test('the server takes no search that it does not know, and no fact that a record does not have', async (t) => {
  const fx = await start(t);
  const view = (from) =>
    fx.api('/api/core/research/view-overrides', {
      method: 'POST',
      body: {
        ...{ target_container_id: 'plan', owner_id: 'app:view', name: 'x', persistence: 'saved' },
        deltas_json: { v: 1, layout: 'table', from },
      },
    });
  for (const from of ['*live:nope', '*live:risks@gone', '*live:risks@plan', '*live:'])
    await assert.rejects(view(from), /not there any more/, from);
  await view('*live:assets');
  await view('*live:risks@garden');
  const set = (id, values) =>
    fx.api('/api/core/research/fields/values', {
      method: 'POST',
      body: { changes: [{ node_id: id, expected_rev: fx.repo.getNode(id).rev, set: values }] },
    });
  await set('water', { '*fact:monthly': 5 });
  assert.equal(fx.content('water').monthly, 5);
  await assert.rejects(set('frost', { '*fact:monthly': 5 }), /nothing like that/);
  await assert.rejects(set('frost', { '*fact:id': 'x' }), /nothing like that/);
  await assert.rejects(set('gate', { '*fact:status': 'open' }), /nothing like that/);
  await assert.rejects(set('frost', { '*fact:severity': 'dreadful' }), /not one of the choices/);
  await set('harvest', { '*fact:progress': '55%' });
  assert.equal(fx.content('harvest').progress, 55);
});

test('a view that looked in a topic goes for good when the topic does', async (t) => {
  const fx = await start(t);
  const { dropSourced } = await import('../src/core-view-source.mjs');
  await fx.choose('risks');
  await fx.pressKeyed('data-from');
  await fx.pressKeyed('data-from-topic');
  const { saveView } = await import('../web/note-view-jobs.js');
  await saveView(fx.ctx);
  assert.equal(rows(fx, 'app:view')[0].deltas.from, '*live:risks@garden');
  dropSourced(fx.db.db, ['garden']);
  assert.equal(rows(fx, 'app:view').length, 0);
});

test('an owner links to the person of that name, and to nobody when two have it', () => {
  const one = (kind, id, content) => ({
    ...{ id, role: 'element', kind, title: content.title, topic: 'garden', content_json: content },
    properties_json: { _legacy_collection: kind },
  });
  const nodes = [
    one('people', 'ann', { title: 'Ann' }),
    one('people', 'bo1', { title: 'Bo' }),
    one('people', 'bo2', { title: 'bo' }),
    one('goals', 'dig', { title: 'Dig', owner: 'ann' }),
    one('goals', 'sow', { title: 'Sow', owner: 'Bo' }),
  ];
  assert.deepEqual(
    recordLinks({ nodes }).map((link) => [link.from_id, link.kind, link.to_id]),
    [['dig', 'owned_by', 'ann']],
  );
});

test('beside a list of records, a record and a blank note can both be added, and each is what it says', async (t) => {
  const fx = await start(t);
  const placed = () =>
    fx.db.db
      .prepare("SELECT n.kind FROM placements p JOIN nodes n ON n.id = p.child_id WHERE p.parent_id = 'plan'")
      .pluck()
      .all();
  const at = placed().length;
  await fx.choose('risks');
  await fx.pressKeyed('add');
  await fx.pressKeyed('add-blank');
  assert.equal(placed().length, at + 1, 'the note is in the open one');
  const risks = () => fx.db.db.prepare("SELECT COUNT(*) FROM nodes WHERE kind = 'risks'").pluck().get();
  assert.equal(risks(), 2);
  fx.ctx.openNote('plan');
  await untilQuiet();
  const before = placed().length;
  await fx.pressKeyed('add');
  await fx.pressKeyed('add-record-risks');
  assert.equal(risks(), 3);
  assert.equal(placed().length, before);
});

test('looking in another topic keeps the order, the filter and the columns, and other kinds do not', async (t) => {
  const fx = await start(t);
  const { setOptions, optionsOf } = await import('../web/note-options.js');
  await fx.choose('risks');
  await setOptions(fx.ctx, 'plan', () => ({
    ...{ columns: ['*fact:severity'], sort: [{ field: '*fact:severity', part: null, down: true }] },
    ...{ filter: { any: false, rules: [{ field: '*fact:status', op: 'is', value: ['open'] }] } },
  }));
  const now = () => {
    const { columns, sort, filter } = optionsOf(fx.ctx, 'plan');
    return [columns, sort.length, filter.rules.length];
  };
  for (const key of ['data-from-topic', 'data-from-all']) {
    await fx.pressKeyed('data-from');
    await fx.pressKeyed(key);
    assert.deepEqual(now(), [['*fact:severity'], 1, 1], key);
  }
  await fx.pressKeyed('data-from');
  await fx.pressKeyed('from-kind-goals');
  assert.deepEqual(now(), [null, 0, 0]);
});

test('what had to wait is saved in the record, also when another note is open by then', async (t) => {
  const fx = await start(t);
  fx.repo.createNode({ id: 'bills', role: 'container', kind: 'note', title: 'bills', topic: 'garden' }, ME);
  await fx.ws.load();
  await fx.choose('risks');
  const { saveField } = await import('../web/note-fields-data.js');
  const { catchUp } = await import('../web/note-screen-keep.js');
  const status = fx.ctx.local.fields.find((one) => one.id === '*fact:status');
  const fail = () => {
    throw new TypeError('Failed to fetch');
  };
  fx.before = fail;
  await saveField(fx.ctx, 'frost', status, 'closed');
  fx.ctx.local.newRowCol = '*fact:owner';
  await fx.pressKeyed('new-row');
  const box = fx.byKey('box-new-row');
  box.value = 'Bea';
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await untilQuiet();
  fx.before = null;
  fx.ctx.openNote('bills');
  await untilQuiet();
  assert.ok(!fx.ctx.local.fields.some((one) => one.id === '*fact:status'));
  await catchUp(fx.ctx);
  for (const one of [...fx.ctx.local.unsaved.values()]) await one.again();
  await untilQuiet();
  assert.equal(fx.content('frost').status, 'closed');
  const made = fx.db.db.prepare("SELECT * FROM nodes WHERE kind = 'risks' AND id NOT IN ('frost', 'slugs')").get();
  assert.deepEqual([made.title, JSON.parse(made.content_json).owner], ['New risk', 'Bea']);
});

test('a copy in words has the records, and a dated copy is refused with a reason', async (t) => {
  const fx = await start(t);
  const { noteAsMarkdown } = await import('../web/note-markdown.js');
  const { copyNow } = await import('../web/kept-copy.js');
  const plan = () => fx.ctx.local.nodes.find((one) => one.id === 'plan');
  await fx.choose('risks');
  assert.match(noteAsMarkdown(fx.ctx, plan(), 'flow').text, /Frost/);
  await assert.rejects(copyNow(fx.ctx, 'plan', openView(fx.ctx, 'plan')), /fills itself/);
  await fx.pressKeyed('view-first');
  assert.doesNotMatch(noteAsMarkdown(fx.ctx, plan(), 'flow').text, /Frost/);
});

test('each kind has a name for a new one, which gives way to the first words', () => {
  for (const kind of LIVE_KINDS) {
    assert.ok(isGivenTitle(newTitle(kind)), kind);
  }
});

test('each tab of a screen of the app shows kinds and facts that there are', () => {
  for (const id of SCREEN_IDS)
    for (const { look, name } of screenViews(id, 'first')) {
      const live = readLive(look.from);
      assert.ok(live, `${id} ${name}`);
      const facts = new Set(factFields(live.kinds).map((field) => field.id));
      const named = [...(look.columns ?? []), ...(look.sort ?? []).map((one) => one.field)];
      named.push(...[look.group?.field, look.measures?.hill].filter(Boolean));
      for (const one of named) assert.ok(facts.has(one), `${id} ${name} has ${one}`);
    }
});

test('a question and a glossary word that are renamed say the same in the record, unless they said something else', async (t) => {
  const fx = await start(t);
  const make = (id, kind, title, content) =>
    fx.repo.createNode(
      {
        id,
        role: 'element',
        kind,
        title,
        topic: 'garden',
        content_json: content,
        properties_json: { _mission_store: kind },
      },
      ME,
    );
  const rename = (id, title) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, { title }, ME);
  make('q', 'questions', 'New question', { question: 'New question' });
  make('w', 'glossary', 'New word', { term: 'New word', definition: 'x' });
  make('old', 'questions', 'old-7', { question: 'When does it rain?' });
  rename('q', 'Who waters it?');
  rename('w', 'Loam');
  rename('old', 'Rain');
  assert.equal(fx.content('q').question, 'Who waters it?');
  assert.deepEqual(fx.content('w'), { term: 'Loam', definition: 'x' });
  assert.equal(fx.content('old').question, 'When does it rain?');
});

test('records that are linked in themselves are not linked twice, and the menu says where that link is', async (t) => {
  const fx = await start(t);
  const { dropInLinks, linkRows } = await import('../web/note-links.js');
  const { setOptions } = await import('../web/note-options.js');
  const record = { role: 'element', topic: 'garden' };
  const of = (kind) => ({ properties_json: { _mission_store: kind, _legacy_collection: kind } });
  fx.repo.createNode(
    { ...record, id: 'full', kind: 'outcomes', title: 'Full', content_json: {}, ...of('outcomes') },
    ME,
  );
  const content_json = { title: 'Dig', outcome_id: 'full' };
  fx.repo.createNode({ ...record, id: 'dig', kind: 'goals', title: 'Dig', content_json, ...of('goals') }, ME);
  await fx.ws.load();
  await fx.choose('goals');
  await setOptions(fx.ctx, 'plan', () => ({ from: liveOf(['goals', 'outcomes']) }));
  await fx.ctx.changeLook({ layout: 'network' });
  await untilQuiet();
  const node = (id) => fx.ctx.local.nodes.find((one) => one.id === id);
  const drop = dropInLinks(fx.ctx, { nodes: [node('dig')] }, { links: { node: node('full'), isMind: false } });
  assert.equal(drop.run, null);
  const body = fx.ctx.doc.createElement('div');
  const el = { closest: (what) => (what === '.tk-linked' ? {} : null) };
  linkRows(fx.ctx, body, { el, node: node('dig'), from: 'plan', run: (go) => go() });
  assert.match(fx.words(body), /The link with Full is in the record/);
});

test('a list of work and goals has one day for both, kept as the date that each has', () => {
  const of = (kind, content) => ({
    ...{ id: kind, role: 'element', kind, content_json: JSON.stringify(content) },
    properties_json: JSON.stringify({ _legacy_collection: kind }),
  });
  const [goal, work, issue] = [
    of('goals', { target_date: '2027-01-05' }),
    of('now', { due: '2026-12-31' }),
    of('issues', {}),
  ];
  assert.equal(factsIn(goal)[WHEN], '2027-01-05');
  assert.equal(factsIn(work)[WHEN], '2026-12-31');
  assert.deepEqual(
    [goal, work, issue].map((one) => canKeep(one, WHEN)),
    [true, true, false],
  );
  assert.deepEqual(
    [goal, work].map((one) => canKeep(one, '*fact:due')),
    [false, true],
  );
  assert.equal(factToKeep(goal, WHEN, '2027-02-01').key, 'target_date');
  assert.equal(factToKeep(work, WHEN, '2027-02-01').key, 'due');
  assert.equal(factToKeep(issue, WHEN, '2027-02-01'), null);
  const has = (...kinds) => factFields(kinds).some((one) => one.id === WHEN);
  assert.deepEqual([has('goals', 'now'), has('goals'), has('now', 'issues')], [true, false, false]);
});
