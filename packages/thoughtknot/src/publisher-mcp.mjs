// Tier 2 MCP tool definitions and handlers for proposing ordered Publisher Pages (#3255).
// Enforces Content != Placement != Layout: validates targets without mutating canonical records.
import crypto from 'node:crypto';
import { isOthersPlace } from './core-repo-several.mjs';
import { wasPlaceRemoved } from './placement-auto.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { readLiveOrLocalGet } from './sqlcipher-adapter.mjs';
import { deriveCollectionLists } from './type-registry.mjs';

const ZONE = 'research';
const VALID_PRESETS = Object.freeze(['tufte-doc', 'magazine-brief', 'dashboard-grid', 'freeform-canvas']);
const TRUST_ONLY_LABELS = new Set(['not checked', 'my link', 'working', 'official']);

export const PUBLISHER_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_propose_page',
    title: 'Propose Publisher Page',
    description:
      'Propose or update a topic-scoped Publisher Page and its ordered placements (at, section, optional preset_id) in Tier 2 research/. Validates referenced targets without mutating canonical records and always stamps trust_status="not checked".',
    inputSchema: {
      type: 'object',
      required: ['title', 'placements'],
      properties: {
        id: { type: 'string', description: 'Optional safe page id (auto-generated when omitted).' },
        topic: { type: 'string', description: 'Workspace topic id (defaults to "workspace-main").' },
        title: { type: 'string', description: 'Display title for the curated Publisher Page.' },
        preset_id: {
          type: 'string',
          enum: VALID_PRESETS,
          description: 'Optional default layout preset for the page.',
        },
        summary: { type: 'string', description: 'Optional brief summary shown under the page title.' },
        placements: {
          type: 'array',
          minItems: 1,
          description: 'Ordered block placements referencing existing Tier 2 records.',
          items: {
            type: 'object',
            required: ['store', 'id'],
            properties: {
              store: { type: 'string', description: 'Source collection name (e.g. items, goals, risks, livelists).' },
              id: { type: 'string', description: 'Target record id within that collection.' },
              section: { type: 'string', description: 'Optional section heading grouping consecutive blocks.' },
              at: { type: 'number', description: 'Optional numeric order position (normalised to 1, 2, ...).' },
            },
          },
        },
      },
    },
  },
]);

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});

function assertNotOfficial(obj, label) {
  if (obj.trust_status === 'official' || obj.status === 'official') {
    throw new Refusal('trust', `${label} cannot set trust_status="official" or status="official".`);
  }
}

function allocatePlacementId(pageId, index, isTaken, makeId) {
  const shortPrefix = String(pageId)
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .slice(0, 40);
  for (let salt = 0; salt < 16; salt += 1) {
    const hash = crypto
      .createHash('sha256')
      .update(`${pageId}:${index + 1}:${salt}`)
      .digest('hex')
      .slice(0, 8);
    const candidate = `pl-${shortPrefix}-${index + 1}-${hash}`;
    if (isSafeId(candidate) && !isTaken(candidate)) return candidate;
  }
  const fallback =
    typeof makeId === 'function' ? makeId('pl') : `pl-${index + 1}-${crypto.randomBytes(4).toString('hex')}`;
  return fallback;
}

function syncPagePlacements(pageId, topic, ordered, ctx) {
  const existingPlacements = ctx.store.list(ZONE, 'placements').filter((p) => p && p.page === pageId);
  const existingById = new Map(existingPlacements.map((p) => [p.id, p]));
  const availableByTarget = new Map();
  for (const prev of existingPlacements) {
    const key = `${prev.el?.c || ''}:${prev.el?.id || ''}`;
    if (!availableByTarget.has(key)) availableByTarget.set(key, []);
    availableByTarget.get(key).push(prev);
  }

  const reusedSlots = ordered.map((item) => {
    const pool = availableByTarget.get(`${item.store}:${item.id}`);
    return pool && pool.length > 0 ? pool.shift() : null;
  });
  const reservedIds = new Set(existingById.keys());
  const isTaken = (id) => reservedIds.has(id) || wasPlaceRemoved(ctx.store, ZONE, id);
  const keptIds = new Set();
  const savedPlacements = [];

  for (let i = 0; i < ordered.length; i += 1) {
    const item = ordered[i];
    const reused = reusedSlots[i];
    const plId = reused ? reused.id : allocatePlacementId(pageId, i, isTaken, ctx.makeId);
    reservedIds.add(plId);
    keptIds.add(plId);
    const prev = reused || existingById.get(plId) || null;
    const plRecord = {
      ...(prev || {}),
      id: plId,
      topic,
      page: pageId,
      at: item.at,
      section: item.section,
      el: { c: item.store, id: item.id },
      trust_status: 'not checked',
      source: 'ai',
      rev: prev && typeof prev.rev === 'number' ? prev.rev + 1 : 1,
    };
    const savedPl = ctx.store.save({
      zone: ZONE,
      collection: 'placements',
      id: plId,
      record: plRecord,
      source: 'ai',
    });
    savedPlacements.push(savedPl.record);
  }

  const removedPlacementIds = [];
  const leftPlacementIds = [];
  const db = ctx.coordinator?.researchDb?.db;
  const isOthers = (id) => Boolean(db) && isOthersPlace(db, id);
  for (const oldPl of existingPlacements) {
    if (keptIds.has(oldPl.id)) continue;
    if (isOthers(oldPl.id)) leftPlacementIds.push(oldPl.id);
    else {
      ctx.store.delete(ZONE, 'placements', oldPl.id, { actorKind: 'ai' });
      removedPlacementIds.push(oldPl.id);
    }
  }
  return { savedPlacements, removedPlacementIds, leftPlacementIds };
}

function normalizePlacementRequests(rawPlacements, allowedRead) {
  if (!Array.isArray(rawPlacements) || rawPlacements.length === 0) {
    throw new Refusal('schema', 'placements must be a non-empty array of { store, id, section?, at? } objects.');
  }
  const indexed = rawPlacements.map((entry, idx) => {
    if (!isPlainObject(entry)) throw new Refusal('schema', `placements[${idx}] must be a plain object.`);
    if (entry.zone !== undefined && entry.zone !== ZONE) {
      throw new Refusal('forbidden', 'MCP access is strictly limited to Tier 2 research/; private/ is forbidden.');
    }
    assertNotOfficial(entry, `placements[${idx}]`);
    const targetStore = String(entry.store || '').trim();
    const targetId = String(entry.id || '').trim();
    if (!targetStore || targetStore === 'private' || targetStore.startsWith('private/')) {
      throw new Refusal('forbidden', `Invalid or forbidden placement store: ${targetStore || '(empty)'}`);
    }
    if (!allowedRead.has(targetStore)) {
      throw new Refusal('schema', `Placement target store is not readable via MCP: ${targetStore}`);
    }
    if (!isSafeId(targetId)) {
      throw new Refusal('schema', `Invalid placement target id: ${targetId || '(empty)'}`);
    }
    const section = entry.section !== undefined && entry.section !== null ? String(entry.section).trim() || null : null;
    const rawAt = entry.at !== undefined && entry.at !== null ? Number(entry.at) : null;
    const hasAt = rawAt !== null && Number.isFinite(rawAt);
    if (entry.at !== undefined && entry.at !== null && !hasAt) {
      throw new Refusal('schema', `placements[${idx}].at must be a finite number.`);
    }
    return { targetStore, targetId, section, sortAt: hasAt ? rawAt : Number.MAX_SAFE_INTEGER, origIdx: idx };
  });

  indexed.sort((a, b) => (a.sortAt !== b.sortAt ? a.sortAt - b.sortAt : a.origIdx - b.origIdx));
  return indexed.map((item, i) => ({
    store: item.targetStore,
    id: item.targetId,
    section: item.section,
    at: i + 1,
  }));
}

async function validateTargetsExist(ordered, liveMissionSet, ctx) {
  const checked = new Set();
  const missing = [];
  for (const item of ordered) {
    const key = `${item.store}/${item.id}`;
    if (checked.has(key)) continue;
    checked.add(key);
    const rec = liveMissionSet.has(item.store)
      ? await readLiveOrLocalGet(ctx, ZONE, item.store, item.id)
      : ctx.store.get(ZONE, item.store, item.id);
    if (!rec) missing.push(key);
  }
  if (missing.length > 0) {
    throw new Refusal('not_found', `Missing placement target record(s): ${missing.join(', ')}.`);
  }
}

function formatProposalText(page, placements, action, removedCount, leftCount) {
  const verb = action === 'update' ? 'Updated' : 'Proposed';
  const lines = [
    `${verb} page pages/${page.id} ("${page.title}", preset=${page.preset_id}, topic=${page.topic}, trust_status="not checked") with ${placements.length} ordered placement(s)${removedCount ? ` (removed ${removedCount} stale)` : ''}.`,
  ];
  for (const p of placements) {
    const sec = p.section ? ` [${p.section}]` : '';
    lines.push(`- ${p.at}.${sec} ${p.el.c}/${p.el.id}`);
  }
  if (leftCount > 0)
    lines.push(
      `Left in place: ${leftCount} block(s) that another assistant, or another job in the last day, put there.`,
    );
  return lines.join('\n');
}

async function handleProposePage(id, args, ctx) {
  if (args.zone !== undefined && args.zone !== ZONE) {
    throw new Refusal('forbidden', 'MCP access is strictly limited to Tier 2 research/; private/ is forbidden.');
  }
  assertNotOfficial(args, 'AI page proposals');

  const title = typeof args.title === 'string' ? args.title.trim() : '';
  if (!title) throw new Refusal('schema', 'title must be a non-empty string.');

  const topic = String(args.topic || 'workspace-main').trim() || 'workspace-main';
  const { ALLOWED_READ_COLLECTIONS, LIVE_MISSION_STORES } = deriveCollectionLists();
  const liveMissionSet = new Set(LIVE_MISSION_STORES);
  const pageId =
    args.id !== undefined && args.id !== null && String(args.id).trim() !== ''
      ? String(args.id).trim()
      : typeof ctx.makeId === 'function'
        ? ctx.makeId('page')
        : `page-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  if (!isSafeId(pageId)) throw new Refusal('schema', `Invalid page id: ${pageId}`);

  const presetOverride = args.preset_id !== undefined && args.preset_id !== null ? String(args.preset_id).trim() : '';
  if (presetOverride && !VALID_PRESETS.includes(presetOverride)) {
    throw new Refusal('schema', `Invalid preset_id "${presetOverride}". Allowed: ${VALID_PRESETS.join(', ')}.`);
  }

  const ordered = normalizePlacementRequests(args.placements, ALLOWED_READ_COLLECTIONS);
  await validateTargetsExist(ordered, liveMissionSet, ctx);

  if (typeof ctx.ensureStarterTopic === 'function') ctx.ensureStarterTopic(topic);
  const existingPage = ctx.store.get(ZONE, 'pages', pageId);
  const keptStatus =
    existingPage?.status && !TRUST_ONLY_LABELS.has(existingPage.status) ? existingPage.status : 'active';
  const presetId = presetOverride || existingPage?.preset_id || 'tufte-doc';
  const pageRecord = {
    ...(existingPage || {}),
    id: pageId,
    topic,
    title,
    preset_id: presetId,
    summary: args.summary !== undefined ? String(args.summary) : existingPage?.summary || '',
    status: keptStatus,
    trust_status: 'not checked',
    source: 'ai',
    rev: existingPage && typeof existingPage.rev === 'number' ? existingPage.rev + 1 : 1,
  };
  const savedPage = ctx.store.save({ zone: ZONE, collection: 'pages', id: pageId, record: pageRecord, source: 'ai' });

  const { savedPlacements, removedPlacementIds, leftPlacementIds } = syncPagePlacements(pageId, topic, ordered, ctx);

  const action = existingPage ? 'update' : 'create';
  if (typeof ctx.recordJournal === 'function') {
    ctx.recordJournal({
      collection: 'pages',
      recordId: pageId,
      action,
      before: existingPage || null,
      after: savedPage.record,
      summary: `${action === 'update' ? 'Updated' : 'Proposed'} page "${title}" (${savedPlacements.length} blocks)`,
    });
  }

  const counts = [removedPlacementIds.length, leftPlacementIds.length];
  return okRes(id, formatProposalText(savedPage.record, savedPlacements, action, ...counts), {
    zone: ZONE,
    action,
    topic,
    preset_id: presetId,
    trust_status: 'not checked',
    source: 'ai',
    count: savedPlacements.length,
    page: savedPage.record,
    placements: savedPlacements,
    removedPlacementIds,
    leftPlacementIds,
  });
}

export async function handlePublisherToolCall(id, toolName, args, ctx) {
  if (toolName === 'thoughtknot_propose_page') {
    return handleProposePage(id, args, ctx);
  }
  return null;
}
