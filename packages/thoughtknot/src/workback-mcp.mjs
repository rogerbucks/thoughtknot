// Tier 2 MCP tool definitions and handlers for ThoughtKnot Work-Back Planning (#3105).
import { Refusal, isPlainObject } from './schema.mjs';
import { assertLiveMissionWrite } from './sqlcipher-adapter.mjs';
import { computeWorkbackPlan, formatWorkbackSummary } from './workback-planner.mjs';

const ZONE = 'research';
const MISSION_KEYS = ['goals', 'strategic_goals', 'outcomes', 'outcome_specs', 'now', 'schedule', 'risks', 'issues'];

export const WORKBACK_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_workback_plan',
    title: 'Compute Work-Back Plan',
    description:
      'Plan backwards from one or more Tier 2 goals/outcomes to current state. Returns readiness, critical path, shared prerequisites, conflicts, next steps, and reviewable proposals (read-only).',
    inputSchema: {
      type: 'object',
      properties: {
        goalIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target goal/outcome ids (omit for all active).',
        },
        targetDates: { type: 'object', description: 'Optional map of goalId -> YYYY-MM-DD target deadline override.' },
        today: { type: 'string', description: 'Optional YYYY-MM-DD reference date (defaults to today).' },
        includeProposals: { type: 'boolean', description: 'Include reviewable proposal records (default true).' },
      },
    },
  },
  {
    name: 'thoughtknot_workback_propose_steps',
    title: 'Save Reviewed Work-Back Proposals',
    description:
      'Save user-reviewed work-back step proposals into the Tier 2 now store. Always stamps trust_status="not checked" and refuses official status.',
    inputSchema: {
      type: 'object',
      required: ['steps'],
      properties: {
        steps: {
          type: 'array',
          description: 'Array of reviewed proposal records to add to now.',
          items: { type: 'object' },
        },
        topic: { type: 'string', description: 'Optional workspace topic id.' },
      },
    },
  },
]);

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});

async function loadWorkbackInputs(ctx) {
  const snap = await ctx.collectSnapshot();
  if (ctx.sqlcipherConfigured && !snap.sqlcipherConnected) {
    throw new Refusal(
      'unavailable',
      'SQLCipher is configured but unavailable; refusing local JSON fallback read for work-back planning.',
    );
  }
  const ms = isPlainObject(snap.missionStores) ? snap.missionStores : {};
  const stores = {};
  for (const k of MISSION_KEYS) {
    const liveList = Array.isArray(ms[k]) ? ms[k] : [];
    const fallbackList = Array.isArray(snap[k]) ? snap[k] : [];
    stores[k] = ctx.sqlcipherConfigured ? liveList : liveList.length > 0 ? liveList : fallbackList;
  }
  stores.items = Array.isArray(snap.items) ? snap.items : [];
  stores.decisions = Array.isArray(snap.decisions) ? snap.decisions : [];
  return {
    stores,
    relations: Array.isArray(snap.relations) ? snap.relations : [],
    derived: isPlainObject(snap.derived) ? snap.derived : null,
  };
}

async function handleProposeSteps(id, args, ctx) {
  const { store, sqlcipherAdapter, sqlcipherConfigured, ensureStarterTopic, makeId, recordJournal, collectSnapshot } =
    ctx;
  const rawSteps = Array.isArray(args.steps) ? args.steps : [];
  if (rawSteps.length === 0) throw new Refusal('schema', 'steps must be a non-empty array of proposed actions.');
  for (const step of rawSteps) {
    if (!isPlainObject(step)) throw new Refusal('schema', 'Each proposed step must be an object.');
    if (step.trust_status === 'official' || step.status === 'official') {
      throw new Refusal('trust', 'Work-back proposals cannot set trust_status="official" or status="official".');
    }
  }
  assertLiveMissionWrite('now', sqlcipherAdapter, sqlcipherConfigured);
  const topic = String(args.topic || 'workspace-main');
  const saved = [];
  for (const step of rawSteps) {
    const recId = step.id ? String(step.id) : makeId ? makeId('wb') : `wb-${Date.now().toString(36)}`;
    const record = {
      ...step,
      id: recId,
      topic: String(step.topic || topic),
      title: String(step.title || step.name || recId),
      summary: String(step.summary || step.why || ''),
      status: step.status ? String(step.status) : 'open',
      trust_status: 'not checked',
      source: 'workback_proposal',
      rev: 1,
    };
    if (sqlcipherAdapter) {
      const { id: _rid, store: _st, etag: _et, rev: _rv, ...payload } = record;
      await sqlcipherAdapter.create({
        zone: ZONE,
        store: 'now',
        payload,
        reason: `Accepted work-back proposal: ${record.title}`,
        actorKind: 'ai',
      });
    } else {
      if (ensureStarterTopic) ensureStarterTopic(record.topic);
      store.save({ zone: ZONE, collection: 'now', id: recId, record, source: 'workback_proposal' });
      if (recordJournal) {
        recordJournal({
          collection: 'now',
          recordId: recId,
          action: 'create',
          before: null,
          after: record,
          summary: `Accepted work-back proposal: ${record.title}`,
        });
      }
    }
    saved.push(record);
  }
  const snapshot = collectSnapshot ? await collectSnapshot(topic) : null;
  return okRes(id, `Saved ${saved.length} reviewed work-back step(s) to now (trust_status="not checked").`, {
    savedCount: saved.length,
    saved,
    snapshot,
  });
}

export async function handleWorkbackToolCall(id, toolName, args, ctx) {
  if (toolName === 'thoughtknot_workback_plan') {
    const { stores, relations, derived } = await loadWorkbackInputs(ctx);
    const plan = computeWorkbackPlan({
      goalIds: Array.isArray(args.goalIds) ? args.goalIds.map(String) : [],
      stores,
      relations,
      targetDates: isPlainObject(args.targetDates) ? args.targetDates : {},
      today: args.today ? String(args.today) : undefined,
      derived,
    });
    if (args.includeProposals === false) plan.proposals = [];
    return okRes(id, formatWorkbackSummary(plan), plan);
  }
  if (toolName === 'thoughtknot_workback_propose_steps') {
    return handleProposeSteps(id, args, ctx);
  }
  return null;
}
