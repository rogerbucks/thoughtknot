// Strategy Map & Banded Hierarchy tests (#4037): pure classifiers, DOM/SVG tracing, pan/zoom/fit, and MCP parity.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { STRATEGY, screenViews } from '../web/app-screens.js';
import { readLive } from '../web/live-search.js';
import { renderBandedTree } from '../web/layout-tree-bands.js';
import { buildGenericBands, buildStrategyBands, classifyOutcomeGraph } from '../web/layout-tree-bands-data.js';
import { optionsOf } from '../web/note-options.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const rec = (kind, id, title, content = {}, extra = {}) => ({
  id,
  role: 'element',
  kind,
  title,
  topic: extra.topic ?? 't1',
  content_json: JSON.stringify({ id, title, ...content }),
  properties_json: JSON.stringify({ _mission_store: kind, _legacy_collection: kind }),
  ...extra,
});

const all = (root) => [root, ...(root.children ?? []).flatMap((c) => all(c))];
const byCls = (root, cls) => all(root).filter((el) => el.classList?.contains(cls));
const byData = (root, key, val) => all(root).filter((el) => el.dataset?.[key] === val);

test('classifyOutcomeGraph orders primary outcomes non-crossing and never truncates >5 primary outcomes', () => {
  const outcomes = [
    rec('outcomes', 'o-hub', 'Hub Outcome', { level: 'primary', code: 'O-HUB' }),
    rec('outcomes', 'o-f1', 'Feeder 1', { level: 'primary', feeds_into: ['o-hub'] }),
    rec('outcomes', 'o-f2', 'Feeder 2', { level: 'primary', feeds_into: ['o-hub'], linked_pillars: ['p1'] }),
    rec('outcomes', 'o-s1', 'Standalone 1', { level: 'primary' }),
    rec('outcomes', 'o-s2', 'Standalone 2', { level: 'primary' }),
    rec('outcomes', 'o-s3', 'Standalone 3', { level: 'primary' }),
    rec('outcomes', 'o-s4', 'Standalone 4', { level: 'primary' }),
    rec('outcomes', 'sub-1', 'Sub 1', { level: 'sub', feeds_into: ['o-f2'] }),
  ];
  const pillars = [rec('strategic_goals', 'p1', 'Pillar 1')];
  const out = classifyOutcomeGraph(outcomes, pillars);
  assert.equal(out.primary.length, 7);
  assert.deepEqual(
    out.sub.map((s) => s.id),
    ['sub-1'],
  );
  assert.equal(out.resolvePrimary('sub-1'), 'o-f2');
  const ids = out.primary.map((o) => o.id);
  assert.ok(ids.indexOf('o-f1') < ids.indexOf('o-hub'));
  assert.ok(ids.indexOf('o-hub') < ids.indexOf('o-f2'));
  assert.equal(out.primaryEdges.length, 2);
  assert.equal(out.subEdges.length, 1);
});

test('buildStrategyBands builds all 4 bands, >3 pillars, Topics with open counts, scores, and unlinked tray', () => {
  const allNodes = [
    rec('topics', 't-live', 'Growth', {}, { role: 'container', kind: 'topics' }),
    rec('topics', 't-gone', 'Deleted Topic', {}, { role: 'container', kind: 'topics', deleted_at: '2027-01-01' }),
    rec('topics', 't-virt', 'Virtual Topic', {}, { role: 'container', kind: 'topics', _virtual: true }),
    rec('topics', 't-priv', 'Secret Topic', {}, { role: 'container', kind: 'topics', zone: 'private' }),
    rec('outcomes', 'o1', 'Revenue', {
      level: 'primary',
      mission_type: 'ongoing',
      status: 'on_track',
      linked_pillars: ['p1'],
    }),
    rec('outcomes', 'o2', 'Retention', { level: 'primary', status: 'at_risk', target_date: '2027-06-01' }),
    rec('outcomes', 'sub1', 'Onboarding', { feeds_into: ['o1'], status: 'in_progress' }),
    rec('strategic_goals', 'p1', 'Pillar 1'),
    rec('strategic_goals', 'p2', 'Pillar 2'),
    rec('strategic_goals', 'p3', 'Pillar 3'),
    rec('strategic_goals', 'p4', 'Pillar 4'),
    rec('strategic_goals', 'p5', 'Pillar 5'),
    rec('goals', 'g1', 'Direct Pillar Goal', { pillar_id: 'p2', status: 'open' }, { topic: 't-live' }),
    rec('goals', 'g2', 'Outcome->Pillar Goal', { outcome_id: 'o1', status: 'done' }, { topic: 't-live' }),
    rec('goals', 'g3', 'Outcome-Anchored Goal', { outcome_id: 'o2', status: 'open' }, { topic: 't-live' }),
    rec('goals', 'g4', 'Orphan Goal', { status: 'open' }),
  ];
  const scores = new Map([
    ['o1', { value: 78 }],
    ['g1', { value: 40 }],
  ]);
  const model = buildStrategyBands({ rootId: STRATEGY, rootTitle: 'Strategy', allNodes, scores });
  assert.equal(model.root.isRoot, true);
  assert.equal(model.primary.length, 2);
  assert.equal(model.primary.find((o) => o.id === 'o1').isOngoing, true);
  assert.equal(model.primary.find((o) => o.id === 'o1').score, 78);
  assert.equal(model.primary.find((o) => o.id === 'o2').isOngoing, false);
  assert.deepEqual(
    model.topics.map((t) => [t.id, t.title, t.openCount]),
    [['t-live', 'Growth', 2]],
  );
  assert.deepEqual(
    model.sub.map((s) => s.id),
    ['sub1'],
  );
  const realPillars = model.columns.filter((c) => !c.isGroup);
  assert.equal(realPillars.length, 5);
  assert.deepEqual(
    model.columns.find((c) => c.id === 'p1').items.map((i) => i.id),
    ['g2'],
  );
  assert.deepEqual(
    model.columns.find((c) => c.id === 'p2').items.map((i) => i.id),
    ['g1'],
  );
  const groupCol = model.columns.find((c) => c.isGroup);
  assert.equal(groupCol.anchorId, 'o2');
  assert.deepEqual(
    groupCol.items.map((i) => i.id),
    ['g3'],
  );
  assert.deepEqual(
    model.unlinked.map((u) => u.id),
    ['g4'],
  );
  assert.ok(model.edges.some((e) => e.from === STRATEGY && e.to === 'o1' && e.kind === 'root'));
  assert.ok(model.edges.some((e) => e.from === 'sub1' && e.to === 'o1' && e.kind === 'feeds'));
  assert.ok(model.edges.some((e) => e.from === 'o1' && e.to === 'p1' && e.kind === 'supports'));
  assert.ok(model.edges.some((e) => e.from === 'p2' && e.to === 'g1' && e.kind === 'contains'));
});

test('buildGenericBands keeps standalone items visible when unlinked and moves leaves to tray once links exist', () => {
  const n = (id) => ({ id, title: id, kind: 'note' });
  const unlinkedModel = buildGenericBands({
    rootId: 'note-1',
    rootTitle: 'Note',
    branches: [
      { node: n('a'), also: [], under: [] },
      { node: n('b'), also: [], under: [] },
    ],
  });
  assert.deepEqual(
    unlinkedModel.primary.map((x) => x.id),
    ['a', 'b'],
  );
  assert.equal(unlinkedModel.unlinked.length, 0);

  const linkedModel = buildGenericBands({
    rootId: 'note-1',
    rootTitle: 'Note',
    branches: [
      {
        node: n('a'),
        also: [],
        under: [
          { node: n('a1'), also: [], under: [] },
          { node: n('a2'), also: [], under: [{ node: n('a2i'), also: [], under: [] }] },
        ],
      },
      { node: n('b'), also: [], under: [] },
    ],
  });
  assert.deepEqual(
    linkedModel.primary.map((x) => x.id),
    ['a'],
  );
  assert.deepEqual(
    linkedModel.sub.map((x) => x.id),
    ['a1'],
  );
  assert.deepEqual(
    linkedModel.columns.map((c) => [c.id, c.items.map((i) => i.id)]),
    [['a2', ['a2i']]],
  );
  assert.deepEqual(
    linkedModel.unlinked.map((x) => x.id),
    ['b'],
  );
});

test('renderBandedTree supports hover/focus edge tracing without picking, click select, Enter/dblclick open, pan/zoom/fit, and tray', () => {
  const doc = makeFakeDoc();
  const picks = [];
  const opens = [];
  const model = buildStrategyBands({
    rootId: STRATEGY,
    rootTitle: 'Strategy',
    allNodes: [
      rec('topics', 't1', 'Ops', {}, { role: 'container', kind: 'topics' }),
      rec('outcomes', 'o1', 'Primary A', { level: 'primary', status: 'on_track', linked_pillars: ['p1'] }),
      rec('outcomes', 'o2', 'Primary B', { level: 'primary', status: 'blocked', mission_type: 'ongoing' }),
      rec('strategic_goals', 'p1', 'Pillar A'),
      rec('goals', 'g1', 'Goal 1', { pillar_id: 'p1', status: 'open' }),
      rec('goals', 'g2', 'Unlinked Goal', { status: 'open' }),
    ],
    scores: new Map([['o1', { value: 65 }]]),
  });
  const wrap = renderBandedTree(doc, model, {
    callbacks: { onPick: (id) => picks.push(id), onOpen: (id) => opens.push(id) },
  });
  doc.createElement('div').appendChild(wrap);
  const card = (id) => byData(wrap, 'bandNode', id)[0];
  const edge = (from, to) => all(wrap).find((el) => el.dataset?.edgeFrom === from && el.dataset?.edgeTo === to);

  // Hover traces connected edges & neighbors without calling onPick.
  card('o1').dispatch('pointerenter');
  assert.equal(wrap.dataset.traceNode, 'o1');
  assert.equal(picks.length, 0);
  assert.equal(edge(STRATEGY, 'o1').getAttribute('stroke-width'), '3');
  assert.ok(edge(STRATEGY, 'o1').classList.contains('is-traced'));
  assert.ok(edge(STRATEGY, 'o2').classList.contains('is-dimmed'));
  assert.ok(card('p1').classList.contains('is-trace-neighbor'));
  card('o1').dispatch('pointerleave');
  assert.equal(wrap.dataset.traceNode, undefined);

  // Focus + hover keep tracing active across independent exits, and non-interactive cards are focusable.
  assert.equal(card(STRATEGY).tabIndex, 0);
  assert.ok(card('p1').classList.contains('is-pillar'));
  assert.equal(card('o1').getAttribute('aria-label'), null);
  assert.equal(card('o1').querySelector('.tk-band-status-text').textContent, 'on track');
  card('o2').dispatch('focusin');
  card('o1').dispatch('pointerenter');
  card('o1').dispatch('pointerleave');
  assert.equal(wrap.dataset.traceNode, 'o2');
  card('o2').dispatch('focusout');
  assert.equal(wrap.dataset.traceNode, undefined);

  card('o1').onclick({ stopPropagation() {} });
  assert.deepEqual(picks, ['o1']);
  card('o1').dispatch('dblclick');
  card('o2').dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(opens, ['o1', 'o2']);

  // Zoom / Fit / Reset toolbar controls + Ctrl+wheel + dblclick canvas Fit + roving tabindex + aria-label.
  const btn = (k) => byData(wrap, 'k', k)[0];
  const pctText = () => btn('band-zoom-pct').querySelector('.tk-nb-text').textContent;
  assert.equal(btn('band-zoom-pct').getAttribute('aria-label'), 'Reset zoom to 100% (100%)');
  assert.equal(btn('band-zoom-out').tabIndex, 0);
  assert.equal(btn('band-zoom-pct').tabIndex, -1);
  btn('band-zoom-in').onclick({ stopPropagation() {} });
  assert.equal(pctText(), '115%');
  assert.equal(btn('band-zoom-pct').getAttribute('aria-label'), 'Reset zoom to 100% (115%)');
  btn('band-zoom-out').onclick({ stopPropagation() {} });
  assert.equal(pctText(), '100%');
  const vp = byCls(wrap, 'tk-band-viewport')[0];
  vp.dispatch('wheel', { ctrlKey: true, deltaY: -100, clientX: 20, clientY: 20 });
  assert.equal(pctText(), '115%');
  btn('band-zoom-pct').onclick({ stopPropagation() {} });
  assert.equal(pctText(), '100%');
  vp.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 250 });
  byCls(wrap, 'tk-band-layers')[0].getBoundingClientRect = () => ({ width: 800, height: 500 });
  vp.dispatch('dblclick', { target: vp });
  assert.notEqual(pctText(), '100%');
  btn('band-fit').onclick({ stopPropagation() {} });

  // Pointer capture/release and right-button drag contextmenu suppression once.
  const captured = [];
  const released = [];
  vp.setPointerCapture = (id) => captured.push(id);
  vp.releasePointerCapture = (id) => released.push(id);
  vp.dispatch('pointerdown', { target: vp, button: 2, pointerId: 7, clientX: 10, clientY: 10 });
  vp.dispatch('pointermove', { target: vp, clientX: 30, clientY: 10 });
  vp.dispatch('pointerup', { target: vp, button: 2, pointerId: 7 });
  assert.deepEqual(captured, [7]);
  assert.deepEqual(released, [7]);
  let ctxPrevented = 0;
  vp.dispatch('contextmenu', { preventDefault: () => (ctxPrevented += 1) });
  vp.dispatch('contextmenu', { preventDefault: () => (ctxPrevented += 1) });
  assert.equal(ctxPrevented, 1);

  // Collapsible "Not linked yet" tray closed by default, opens on toggle with aria-controls & icon swap.
  const trayToggle = btn('band-unlinked-toggle');
  const trayBody = byCls(wrap, 'tk-band-tray-body')[0];
  assert.equal(trayToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(trayToggle.getAttribute('aria-controls'), trayBody.id);
  assert.equal(trayBody.hidden, true);
  trayToggle.onclick({ stopPropagation() {} });
  assert.equal(trayToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(trayBody.hidden, false);
});

test('Strategy Map defaults to bands without outcome_specs in real screen and MCP HTML bundle', async (t) => {
  const mapView = screenViews(STRATEGY, 'first')[0];
  assert.equal(mapView.look.treeWay, 'bands');
  assert.ok(!readLive(mapView.look.from).kinds.includes('outcome_specs'));

  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  fx.repo.createNode(
    {
      id: 'sg1',
      role: 'element',
      kind: 'strategic_goals',
      title: 'Pillar One',
      topic: 'garden',
      properties_json: { _mission_store: 'strategic_goals', _legacy_collection: 'strategic_goals' },
    },
    { actorKind: 'human', actorId: 'human' },
  );
  fx.repo.createNode(
    {
      id: 'out1',
      role: 'element',
      kind: 'outcomes',
      title: 'Outcome One',
      topic: 'garden',
      content_json: { id: 'out1', title: 'Outcome One', linked_pillars: ['sg1'] },
      properties_json: { _mission_store: 'outcomes', _legacy_collection: 'outcomes' },
    },
    { actorKind: 'human', actorId: 'human' },
  );
  await fx.ws.load();
  await fx.press(`side-${STRATEGY}`);
  await untilQuiet();
  assert.equal(optionsOf(fx.ws.inner(), STRATEGY).tree.way, 'bands');
  assert.ok(fx.all().some((el) => el.classList.contains('is-bands')));
  assert.ok(fx.all().some((el) => el.dataset.bandNode === 'out1'));

  const mcpHtml = buildMcpAppHtml({ mcpBridgeJs: '' });
  assert.ok(mcpHtml.includes('layout-tree-bands.js'));
  assert.ok(mcpHtml.includes('layout-tree-bands-data.js'));
  assert.ok(mcpHtml.includes('.tk-band-card'));
});
