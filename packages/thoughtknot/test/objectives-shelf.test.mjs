// Dependency-gated Horizon Objectives (#4000): dedicated `objectives` store, non-cluttering readiness rollup,
// Strategy Horizon shelf UI, and 1-click promotion into an active `outcomes` Mission.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { jobOfType, kindOfWork } from '../src/ai-tool-jobs.mjs';
import { dispatchToolCall } from '../src/mcp-tool-dispatch.mjs';
import { parseMcpCliArgs } from '../src/mcp-scope.mjs';
import { computeMissionDerived } from '../src/mission-derived.mjs';
import { buildObjectivePromotion, computeObjectivesRollup } from '../src/objectives-derived.mjs';
import { normalizeMissionRecord } from '../src/sqlcipher-adapter.mjs';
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
  const ctx = {
    store,
    sqlcipherAdapter: coord.missionAdapter,
    sqlcipherConfigured: true,
    actorKind: 'human',
    isAppWindow: true,
    ensureStarterTopic,
    recordJournal: () => {},
    collectSnapshot: async () => ({
      objectives: (await coord.missionAdapter.list({ zone: 'research', store: 'objectives' })).map((r) =>
        normalizeMissionRecord(r, 'objectives'),
      ),
      outcomes: (await coord.missionAdapter.list({ zone: 'research', store: 'outcomes' })).map((r) =>
        normalizeMissionRecord(r, 'outcomes'),
      ),
      derived: await coord.missionAdapter.derived(),
    }),
  };
  const cleanup = () => {
    coord.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { ctx, coord, store, cleanup };
}

test('objectives type definition defaults to waiting, supports AI research job gating, and stays blocked in external-research', () => {
  const def = getTypeDef('objectives');
  assert.ok(def, 'objectives must be registered');
  assert.equal(def.group, 'mission');
  assert.equal(def.liveMission, true);
  assert.equal(def.readable, true);
  assert.equal(def.writable, true);
  assert.equal(def.trusted, true);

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

  // Fail-closed external-research scope blocks all LIVE_MISSION_STORES including objectives.
  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 't1', '--collections', 'items,objectives']),
    /objectives/i,
  );
});

test('computeObjectivesRollup tracks time-bound prerequisites without cluttering active outcomes or workback', () => {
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
      depends_on: ['m-1', 'm-2', 'm-3'],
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
  // Non-clutter invariant: strategic_outcomes contains only the 4 missions, never objectives.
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

  // Missing prerequisite fails closed (never unlocks by accident).
  const miss = roll1.items.find((o) => o.id === 'obj-missing-dep');
  assert.equal(miss.stage, 'waiting');
  assert.equal(miss.unlocked, false);

  // Mark M1 and M3 done while ongoing M4 stays active -> obj-break unlocks!
  const completedOutcomes = outcomes.map((o) => (o.id === 'm-1' || o.id === 'm-3' ? { ...o, status: 'done' } : o));
  const roll2 = computeObjectivesRollup({ objectives, outcomes: completedOutcomes });
  assert.equal(roll2.summary.ready_count, 1);
  const brk2 = roll2.ready[0];
  assert.equal(brk2.id, 'obj-break');
  assert.equal(brk2.stage, 'ready');
  assert.equal(brk2.unlocked, true);
  assert.equal(brk2.met_prereqs, 3);
  assert.equal(brk2.total_prereqs, 3);
});

test('renderObjectivesShelf renders waiting vs unlocked states and promotes to an active mission in one click', async () => {
  const { ctx, cleanup } = makeLiveCtx();
  try {
    // AI proposal stamps trust_status = 'not checked' and refuses 'official'.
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
          depends_on: ['m-alpha', 'm-beta'],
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

    // 1. While M2 is still active: renders waiting badge (1 of 2 done) and NO Promote button.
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

    // 2. Complete M2 -> objective unlocks and offers 1-click Promote to Mission!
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

    let promotedCalled = null;
    const cardReady = renderObjectivesShelf({
      doc,
      objectives: snap.objectives,
      outcomes: snap.outcomes,
      onSelect: () => {},
      onPromoteObjective: async (item) => {
        promotedCalled = item;
        const { outcomeRecord, updatedObjective } = buildPromotedOutcome(item, {
          outcomeId: 'outcome-retreat',
          activeTopic: 'workspace-main',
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

    // 3. Verify promoted Mission exists in outcomes and objective moved into tucked Promoted section.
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
    assert.equal(shelfAfter.tucked[0].stage, 'promoted');
    assert.equal(shelfAfter.tucked[0].promotedTarget?.id, 'outcome-retreat');

    // Pure Node promotion helper matches browser helper shape.
    const purePromo = buildObjectivePromotion({ id: 'obj-x', title: 'Next step', depends_on: ['m-alpha'] });
    assert.equal(purePromo.outcomeRecord.id, 'outcome-x');
    assert.equal(purePromo.updatedObjective.status, 'promoted');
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
