// Dependency-gated Horizon Objectives (#4000): dedicated `objectives` store, non-cluttering readiness rollup,
// Strategy Horizon shelf UI, and 1-click promotion into an active `outcomes` Mission.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { jobOfType, kindOfWork } from '../src/ai-tool-jobs.mjs';
import { collectStudioSnapshot } from '../src/mcp-snapshot.mjs';
import { dispatchToolCall } from '../src/mcp-tool-dispatch.mjs';
import { parseMcpCliArgs } from '../src/mcp-scope.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { OBJ_COMPUTED_KEYS, buildObjectivePromotion, computeObjectivesRollup } from '../src/objectives-derived.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { buildDefaultRecord, getTypeDef } from '../src/type-registry.mjs';
import { buildWorkbackGraph } from '../src/workback-graph.mjs';
import { buildPromotedOutcome, evaluateObjectivesShelf, renderObjectivesShelf } from '../web/objectives-shelf.js';
import { addOthers } from '../web/other-records.js';
import { makeFakeDoc } from './fake-dom.mjs';

function makeLiveCtx() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-obj-test-'));
  const keyHex = crypto.randomBytes(32).toString('hex');
  const coord = new StudioSqliteCoordinator({ vaultRoot: dir, keyHex });
  const store = new SqliteVaultStore(dir, { coordinator: coord, autoLockMs: 0 });
  const ensureStarterTopic = (id = 'workspace-main') => {
    const existing = store.get('research', 'topics', id);
    if (existing) return existing;
    return store.save({
      zone: 'research',
      collection: 'topics',
      id,
      record: { id, name: 'Main Workspace', status: 'active', rev: 1 },
      source: 'test',
    }).record;
  };
  ensureStarterTopic('workspace-main');
  const collectSnapshot = (requestedTopic = null) =>
    collectStudioSnapshot(store, coord.missionAdapter, null, ensureStarterTopic, requestedTopic, null, null, true);
  const ctx = {
    store,
    sqlcipherAdapter: coord.missionAdapter,
    sqlcipherConfigured: true,
    actorKind: 'human',
    isAppWindow: true,
    ensureStarterTopic,
    recordJournal: () => {},
    collectSnapshot,
  };
  const cleanup = () => {
    coord.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { ctx, coord, store, cleanup };
}

test('objectives type definition defaults to waiting, shares one logic module, and stays blocked in external-research', () => {
  const def = getTypeDef('objectives');
  assert.ok(def, 'objectives must be registered');
  assert.equal(def.group, 'mission');
  assert.equal(def.liveMission, true);
  assert.equal(def.readable, true);
  assert.equal(def.writable, true);
  assert.equal(def.trusted, true);

  // Shared implementation parity: Node/MCP and UI shelf reference the exact same pure functions.
  assert.equal(computeObjectivesRollup, evaluateObjectivesShelf);
  assert.equal(buildObjectivePromotion, buildPromotedOutcome);

  const blank = buildDefaultRecord('objectives', { id: 'obj-1', topic: 'workspace-main' });
  assert.equal(blank.status, 'waiting');
  assert.deepEqual(blank.depends_on, []);
  assert.equal(blank.trust_status, 'not checked');

  assert.equal(jobOfType('objectives'), 'research');
  assert.deepEqual(kindOfWork('thoughtknot_propose_record', { collection: 'objectives' }), {
    action: 'change',
    jobs: ['write'],
    mayMeet: ['finance'],
  });
  assert.deepEqual(kindOfWork('thoughtknot_get_derived', { section: 'objectives_rollup' }), {
    action: 'read',
    jobs: ['research'],
    mayMeet: ['finance'],
  });

  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 't1', '--collections', 'items,objectives']),
    /objectives/i,
  );
});

test('computeObjectivesRollup matches IDs, mission codes, and titles without cluttering outcomes or workback', () => {
  const outcomes = [
    { id: 'm-1', code: 'M1', title: 'Complete relocation', status: 'active', mission_type: 'mission' },
    { id: 'm-2', code: 'M2', title: 'Finish renovation', status: 'done', mission_type: 'mission' },
    { id: 'm-3', code: 'M3', title: 'Start leadership role', status: 'active', mission_type: 'mission' },
    { id: 'm-4', code: 'M4', title: 'Long-term savings', status: 'active', mission_type: 'ongoing' },
  ];
  const objectives = [
    {
      id: 'obj-break',
      title: 'Plan extended break after missions finish',
      status: 'waiting',
      // Mix of mission code, human title, and internal ID — all three resolve without forcing internal IDs!
      depends_on: ['M1', 'Finish renovation', 'm-3'],
      horizon: 'Post-missions',
    },
    {
      id: 'obj-missing-dep',
      title: 'Blocked on unknown ID',
      status: 'waiting',
      depends_on: ['does-not-exist'],
    },
  ];

  const derived = computeMissionDerived({ outcomes, objectives });
  assert.equal(derived.strategic_outcomes.length, 4);
  const wbGraph = buildWorkbackGraph({ stores: { outcomes, objectives } });
  assert.equal(wbGraph.nodesById.has('obj-break'), false, 'workback graph ignores waiting objectives by default');

  const roll1 = derived.objectives_rollup;
  assert.equal(roll1.summary.waiting_count, 2);
  assert.equal(roll1.summary.ready_count, 0);
  const brk1 = roll1.items.find((o) => o.id === 'obj-break');
  assert.equal(brk1.stage, 'waiting');
  assert.equal(brk1.unlocked, false);
  assert.equal(brk1.met_prereqs, 1);
  assert.equal(brk1.total_prereqs, 3);
  assert.deepEqual(brk1.unmet_ids, ['m-1', 'm-3']);

  const miss = roll1.items.find((o) => o.id === 'obj-missing-dep');
  assert.equal(miss.stage, 'waiting');
  assert.equal(miss.unlocked, false);

  const completedOutcomes = outcomes.map((o) => (o.id === 'm-1' || o.id === 'm-3' ? { ...o, status: 'done' } : o));
  const roll2 = computeObjectivesRollup({ objectives, outcomes: completedOutcomes });
  assert.equal(roll2.summary.ready_count, 1);
  const brk2 = roll2.ready[0];
  assert.equal(brk2.id, 'obj-break');
  assert.equal(brk2.stage, 'ready');
  assert.equal(brk2.unlocked, true);
  assert.equal(brk2.met_prereqs, 3);
  assert.equal(brk2.total_prereqs, 3);

  // Chained objectives & collision safety:
  // 1) Promoted objective A sharing a title with its new `outcomes` mission is NOT ambiguous, and objective B waits until A's mission is done.
  const promotedA = {
    id: 'obj-phase-1',
    title: 'Shared Launch Title',
    status: 'promoted',
    promoted_outcome_id: 'outcome-phase-1',
  };
  const activeMissionA = { id: 'outcome-phase-1', title: 'Shared Launch Title', status: 'active' };
  const chainedB = {
    id: 'obj-phase-2',
    title: 'Follow-up Retreat',
    status: 'waiting',
    depends_on: ['Shared Launch Title'],
  };
  const chainWaiting = computeObjectivesRollup({
    objectives: [promotedA, chainedB],
    outcomes: [activeMissionA],
  });
  assert.equal(chainWaiting.items.find((o) => o.id === 'obj-phase-2').stage, 'waiting');
  const chainReady = computeObjectivesRollup({
    objectives: [promotedA, chainedB],
    outcomes: [{ ...activeMissionA, status: 'done' }],
  });
  assert.equal(chainReady.items.find((o) => o.id === 'obj-phase-2').stage, 'ready');

  // 2) Promotion resolves code/title tokens to canonical IDs and avoids colliding with an unrelated outcome of the same slug.
  const unrelated = [{ id: 'outcome-break', title: 'Unrelated Existing Outcome', status: 'active' }];
  const promo = buildObjectivePromotion(objectives[0], {
    existingOutcomes: unrelated,
    stores: { outcomes: [...completedOutcomes, ...unrelated] },
  });
  assert.equal(promo.alreadyExists, false);
  assert.notEqual(promo.outcomeRecord.id, 'outcome-break', 'Must not hijack an unrelated existing outcome');
  assert.deepEqual(promo.outcomeRecord.depends_on, ['m-1', 'm-2', 'm-3']);
});

test('renderObjectivesShelf + collectStudioSnapshot persists clean stored records without display fields on promotion', async () => {
  const { ctx, coord, cleanup } = makeLiveCtx();
  try {
    const aiCtx = { ...ctx, actorKind: 'ai', isAppWindow: false };
    const propRes = await dispatchToolCall(
      1,
      'thoughtknot_propose_record',
      {
        collection: 'objectives',
        record: {
          id: 'obj-retreat',
          topic: 'workspace-main',
          title: 'Take post-launch break',
          summary: 'Research and book a restorative trip once prior missions finish.',
          depends_on: ['M1', 'm-beta'],
          status: 'waiting',
        },
      },
      aiCtx,
    );
    assert.equal(propRes.result.isError, undefined);
    assert.equal(propRes.result.structuredContent.saved.trust_status, 'not checked');

    await dispatchToolCall(
      2,
      'thoughtknot_app_save',
      { collection: 'outcomes', record: { id: 'm-alpha', title: 'Alpha Mission', code: 'M1', status: 'done', rev: 1 } },
      ctx,
    );
    await dispatchToolCall(
      3,
      'thoughtknot_app_save',
      {
        collection: 'outcomes',
        record: { id: 'm-beta', title: 'Beta Mission', code: 'M2', status: 'active', rev: 1 },
      },
      ctx,
    );

    const doc = makeFakeDoc();
    let snap = await ctx.collectSnapshot();
    assert.equal(snap.objectives.length, 1);
    assert.equal(snap.derived.objectives_rollup.summary.waiting_count, 1);

    const cardWaiting = renderObjectivesShelf({
      doc,
      objectives: snap.objectives,
      outcomes: snap.outcomes,
      onSelect: () => {},
      onPromoteObjective: () => {
        throw new Error('Must not offer promotion while prerequisites are unmet');
      },
    });
    const waitingButtons = cardWaiting.querySelectorAll('button').map((b) => b.textContent);
    assert.equal(
      waitingButtons.some((t) => t.includes('Promote to Mission')),
      false,
    );

    await dispatchToolCall(
      4,
      'thoughtknot_app_save',
      {
        collection: 'outcomes',
        record: { id: 'm-beta', title: 'Beta Mission', code: 'M2', status: 'done', etag: 'rev:1' },
      },
      ctx,
    );
    snap = await ctx.collectSnapshot();
    assert.equal(snap.derived.objectives_rollup.summary.ready_count, 1);

    // Even if an enriched rollup item is passed into buildObjectivePromotion, all computed display keys are stripped.
    const enrichedItem = snap.derived.objectives_rollup.ready[0];
    let promotedCalled = null;
    const cardReady = renderObjectivesShelf({
      doc,
      objectives: [enrichedItem],
      outcomes: snap.outcomes,
      onSelect: () => {},
      onPromoteObjective: async (item) => {
        promotedCalled = item;
        const { outcomeRecord, updatedObjective } = buildPromotedOutcome(enrichedItem, {
          activeTopic: 'workspace-main',
          existingOutcomes: snap.outcomes,
        });
        const r1 = await dispatchToolCall(
          5,
          'thoughtknot_app_save',
          { collection: 'outcomes', record: outcomeRecord },
          ctx,
        );
        const r2 = await dispatchToolCall(
          6,
          'thoughtknot_app_save',
          { collection: 'objectives', record: updatedObjective },
          ctx,
        );
        assert.equal(r1.result.isError, undefined);
        assert.equal(r2.result.isError, undefined);
      },
    });
    const promoteBtn = cardReady.querySelectorAll('button').find((b) => b.textContent.includes('Promote to Mission'));
    assert.ok(promoteBtn, 'Unlocked objective must render Promote to Mission button');
    await promoteBtn.onclick();
    assert.equal(promotedCalled?.id, 'obj-retreat');

    // Read back raw stored objective directly from SQLCipher and verify ZERO temporary display keys were persisted.
    const rawSaved = await coord.missionAdapter.get({ zone: 'research', store: 'objectives', id: 'obj-retreat' });
    assert.ok(rawSaved, 'Saved objective must exist in SQLCipher');
    for (const badKey of OBJ_COMPUTED_KEYS) {
      assert.equal(badKey in rawSaved.payload, false, `Stored objective must not persist display key "${badKey}"`);
    }
    assert.equal(rawSaved.payload.status, 'promoted');
    assert.equal(rawSaved.payload.promoted_outcome_id, 'outcome-retreat');

    snap = await ctx.collectSnapshot();
    const newMission = snap.outcomes.find((o) => o.id === 'outcome-retreat');
    assert.ok(newMission, 'Promoted mission must exist in outcomes');
    assert.equal(newMission.status, 'active');
    assert.equal(newMission.level, 'primary');
    assert.equal(newMission.mission_type, 'mission');
    assert.equal(newMission.derived_from_objective, 'obj-retreat');

    const shelfAfter = evaluateObjectivesShelf({ objectives: snap.objectives, outcomes: snap.outcomes });
    assert.equal(shelfAfter.ready.length, 0);
    assert.equal(shelfAfter.waiting.length, 0);
    assert.equal(shelfAfter.tucked.length, 1);
  } finally {
    cleanup();
  }
});

test('Notes Other records lists objectives under Objectives', () => {
  const maps = { nodes: new Map(), placements: new Map() };
  const top = addOthers(maps, 'workspace-main', [
    {
      id: 'obj-1',
      role: 'element',
      kind: 'objectives',
      title: 'Future objective',
      properties_json: JSON.stringify({ _legacy_collection: 'objectives', _mission_store: 'objectives' }),
    },
  ]);
  assert.ok(top, 'Objectives must appear under Other records in Notes');
});
