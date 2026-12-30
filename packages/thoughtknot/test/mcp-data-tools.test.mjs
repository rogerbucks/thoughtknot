// proves: mcp_data_tools_tier2_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dispatchToolCall } from '../src/mcp-tool-dispatch.mjs';
import { APP_WRITABLE_COLLECTIONS, LIVE_MISSION_STORES, THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { getTypeDef } from '../src/type-registry.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(THIS_DIR, '..', 'src');

function makeCtx({ sqlcipherAdapter = null, sqlcipherConfigured = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-data-'));
  const store = new VaultStore(dir, { autoLockMs: 0 });
  const journal = [];
  let seq = 0;
  const ensureStarterTopic = (topicId = 'workspace-main') => {
    const existing = store.get('research', 'topics', topicId);
    if (existing) return existing;
    const rec = { id: topicId, name: topicId, rev: 1 };
    store.save({ zone: 'research', collection: 'topics', id: topicId, record: rec, source: 'mcp' });
    return rec;
  };
  const recordJournal = (entry) => {
    seq += 1;
    const rec = { id: `j-${seq}`, ...entry };
    journal.push(rec);
    store.save({ zone: 'research', collection: 'journal', id: rec.id, record: rec, source: 'mcp_app' });
    return rec;
  };
  const ctx = {
    store,
    sqlcipherAdapter,
    sqlcipherConfigured,
    makeId: (prefix) => `${prefix}-${++seq}`,
    ensureStarterTopic,
    recordJournal,
    collectSnapshot: async () => ({}),
  };
  const cleanup = () => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { dir, store, journal, ctx, cleanup };
}

function makeMockSqlCipher(initial = {}) {
  const data = new Map();
  for (const st of LIVE_MISSION_STORES) data.set(st, new Map());
  for (const [st, rows] of Object.entries(initial)) {
    const m = data.get(st) || new Map();
    for (const r of rows) m.set(r.id, { itemId: r.id, id: r.id, etag: r.etag || 'rev:1', payload: { ...r } });
    data.set(st, m);
  }
  const calls = [];
  return {
    calls,
    data,
    adapter: {
      async list({ zone, store }) {
        calls.push({ op: 'list', zone, store });
        return [...(data.get(store)?.values() || [])];
      },
      async get({ zone, store, id }) {
        calls.push({ op: 'get', zone, store, id });
        return data.get(store)?.get(id) || null;
      },
      async create({ zone, store, payload, reason, actorKind }) {
        calls.push({ op: 'create', zone, store, payload, reason, actorKind });
        const id = payload.id || `${store}-auto`;
        const item = { itemId: id, id, etag: 'rev:1', payload: { ...payload, id } };
        data.get(store).set(id, item);
        return { item, itemId: id, etag: 'rev:1' };
      },
      async patch({ zone, store, id, patch, expectedEtag, reason, actorKind }) {
        calls.push({ op: 'patch', zone, store, id, patch, expectedEtag, reason, actorKind });
        const cur = data.get(store)?.get(id);
        const nextPayload = { ...(cur?.payload || {}), ...patch, id };
        const nextEtag = 'rev:2';
        const item = { itemId: id, id, etag: nextEtag, payload: nextPayload };
        data.get(store).set(id, item);
        return { item, itemId: id, etag: nextEtag };
      },
    },
  };
}

test('DATA_MCP_TOOLS registers all 3 Tier 2 tools and obeys line caps', () => {
  const names = THOUGHTKNOT_TOOLS.map((t) => t.name);
  assert.ok(names.includes('thoughtknot_propose_record'));
  assert.ok(names.includes('thoughtknot_get_derived'));
  assert.ok(names.includes('thoughtknot_list_types'));

  const dataLines = fs.readFileSync(path.join(SRC_DIR, 'mcp-data-tools.mjs'), 'utf8').trimEnd().split('\n').length;
  assert.ok(dataLines <= 280, `mcp-data-tools.mjs has ${dataLines} lines (> 280)`);
  for (const name of ['mcp-tools-schema.mjs', 'mcp-tool-dispatch.mjs', 'type-registry-defs.mjs']) {
    const lines = fs.readFileSync(path.join(SRC_DIR, name), 'utf8').trimEnd().split('\n').length;
    assert.ok(lines <= 385, `${name} has ${lines} lines (> 385)`);
  }
});

test('thoughtknot_propose_record handles single & batch local writes, rev bumps, and official demotion', async () => {
  const { store, journal, ctx, cleanup } = makeCtx();
  try {
    // Single create with caller id
    const createRes = await dispatchToolCall(
      1,
      'thoughtknot_propose_record',
      { collection: 'items', id: 'note-alpha', record: { name: 'Alpha', note: 'First draft' } },
      ctx,
    );
    assert.equal(createRes.result.isError, undefined);
    const created = createRes.result.structuredContent;
    assert.equal(created.mode, 'single');
    assert.equal(created.saved.id, 'note-alpha');
    assert.equal(created.saved.action, 'create');
    assert.equal(created.saved.storage, 'local');
    assert.equal(created.saved.record.trust_status, 'not checked');
    assert.equal(created.saved.record.source, 'ai');
    assert.equal(journal.length, 1);

    // Seed official record and verify AI update demotes it back to not checked
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-off',
      record: {
        id: 'note-off',
        topic: 'workspace-main',
        name: 'Verified',
        trust_status: 'official',
        status: 'official',
        verifiedAt: '2026-12-01T00:00:00.000Z',
        rev: 2,
      },
      source: 'page',
      confirmedByHost: true,
    });
    const updRes = await dispatchToolCall(
      2,
      'thoughtknot_propose_record',
      { collection: 'items', id: 'note-off', record: { note: 'AI addendum' } },
      ctx,
    );
    assert.equal(updRes.result.isError, undefined);
    const updated = updRes.result.structuredContent.saved.record;
    assert.equal(updated.trust_status, 'not checked');
    assert.equal(updated.status, 'not checked');
    assert.equal(updated.verifiedAt, undefined);
    assert.equal(updated.rev, 3);
    assert.equal(updated.source, 'ai');

    // Batch create
    const batchRes = await dispatchToolCall(
      3,
      'thoughtknot_propose_record',
      {
        collection: 'items',
        records: [
          { id: 'b-1', name: 'Batch 1' },
          { id: 'b-2', name: 'Batch 2' },
        ],
      },
      ctx,
    );
    assert.equal(batchRes.result.isError, undefined);
    assert.equal(batchRes.result.structuredContent.mode, 'batch');
    assert.equal(batchRes.result.structuredContent.count, 2);
    assert.ok(store.get('research', 'items', 'b-1'));
    assert.ok(store.get('research', 'items', 'b-2'));
  } finally {
    cleanup();
  }
});

test('thoughtknot_propose_record enforces trust, zone, writable, batch, and media-block refusals atomically', async () => {
  const { store, ctx, cleanup } = makeCtx();
  try {
    // Official refusal
    const offRes = await dispatchToolCall(
      1,
      'thoughtknot_propose_record',
      { collection: 'items', record: { name: 'Bad', trust_status: 'official' } },
      ctx,
    );
    assert.equal(offRes.result.isError, true);
    assert.match(offRes.result.content[0].text, /official/i);

    // zone: private refusal (top-level and per-record)
    const privTop = await dispatchToolCall(
      2,
      'thoughtknot_propose_record',
      { zone: 'private', collection: 'items', record: { name: 'Secret' } },
      ctx,
    );
    assert.equal(privTop.error.code, -32602);
    const privRec = await dispatchToolCall(
      3,
      'thoughtknot_propose_record',
      {
        collection: 'items',
        records: [
          { id: 'ok-1', name: 'OK' },
          { id: 'bad-1', name: 'No', zone: 'private' },
        ],
      },
      ctx,
    );
    assert.equal(privRec.result.isError, true);
    assert.equal(store.get('research', 'items', 'ok-1'), null, 'batch must abort before any writes');

    // Non-writable collection refusal
    const roRes = await dispatchToolCall(
      4,
      'thoughtknot_propose_record',
      { collection: 'journal', record: { summary: 'No' } },
      ctx,
    );
    assert.equal(roRes.result.isError, true);
    assert.match(roRes.result.content[0].text, /not writable/i);

    // Batch > 50 refusal
    const tooMany = Array.from({ length: 51 }, (_, i) => ({ name: `Item ${i}` }));
    const batchRes = await dispatchToolCall(
      5,
      'thoughtknot_propose_record',
      { collection: 'items', records: tooMany },
      ctx,
    );
    assert.equal(batchRes.result.isError, true);
    assert.match(batchRes.result.content[0].text, /50/);

    // Media block validation (blocks private path and unsafe URL, allows https)
    const badBlock = await dispatchToolCall(
      6,
      'thoughtknot_propose_record',
      {
        collection: 'items',
        record: { name: 'Leaky', blocks: [{ type: 'image', src: '/private/passport.png' }] },
      },
      ctx,
    );
    assert.equal(badBlock.result.isError, true);
    assert.match(badBlock.result.content[0].text, /private/i);

    const badUrl = await dispatchToolCall(
      7,
      'thoughtknot_propose_record',
      { collection: 'items', record: { name: 'Bad URL', blocks: [{ type: 'image', src: 'javascript:alert(1)' }] } },
      ctx,
    );
    assert.equal(badUrl.result.isError, true);

    const okBlock = await dispatchToolCall(
      8,
      'thoughtknot_propose_record',
      {
        collection: 'items',
        id: 'media-ok',
        record: { name: 'Safe Media', blocks: [{ type: 'image', src: 'https://example.com/diagram.png' }] },
      },
      ctx,
    );
    assert.equal(okBlock.result.isError, undefined);
    assert.equal(okBlock.result.structuredContent.saved.record.blocks[0].privacy_tier, 'tier2_research');
  } finally {
    cleanup();
  }
});

test('thoughtknot_propose_record routes live Mission stores through SQLCipher with actorKind=ai and fails closed', async () => {
  const offline = makeCtx({ sqlcipherAdapter: null, sqlcipherConfigured: true });
  try {
    const res = await dispatchToolCall(
      1,
      'thoughtknot_propose_record',
      { collection: 'risks', record: { title: 'Offline risk' } },
      offline.ctx,
    );
    assert.equal(res.result.isError, true);
    assert.match(res.result.content[0].text, /SQLCipher is configured but unavailable/i);
  } finally {
    offline.cleanup();
  }

  const mock = makeMockSqlCipher({
    risks: [{ id: 'r-existing', title: 'Old title', severity: 'low', etag: 'rev:1' }],
  });
  const live = makeCtx({ sqlcipherAdapter: mock.adapter, sqlcipherConfigured: true });
  try {
    const createRes = await dispatchToolCall(
      2,
      'thoughtknot_propose_record',
      { collection: 'risks', id: 'r-new', record: { title: 'New risk', severity: 'high' } },
      live.ctx,
    );
    assert.equal(createRes.result.isError, undefined);
    assert.equal(createRes.result.structuredContent.saved.storage, 'sqlcipher');
    assert.equal(createRes.result.structuredContent.saved.id, 'r-new');
    const createCall = mock.calls.find((c) => c.op === 'create');
    assert.equal(createCall.actorKind, 'ai');
    assert.equal(createCall.payload.id, 'r-new');
    assert.equal(createCall.payload.trust_status, 'not checked');
    assert.equal(createCall.payload.source, 'ai');

    const patchRes = await dispatchToolCall(
      3,
      'thoughtknot_propose_record',
      { collection: 'risks', id: 'r-existing', record: { title: 'Updated risk' } },
      live.ctx,
    );
    assert.equal(patchRes.result.isError, undefined);
    assert.equal(patchRes.result.structuredContent.saved.action, 'update');
    const patchCall = mock.calls.find((c) => c.op === 'patch');
    assert.equal(patchCall.actorKind, 'ai');
    assert.equal(patchCall.expectedEtag, 'rev:1');
    assert.equal(live.journal.length, 2);
  } finally {
    live.cleanup();
  }
});

test('thoughtknot_get_derived returns summary, section filtering, mixed-currency warning, and fails closed', async () => {
  const offline = makeCtx({ sqlcipherAdapter: null, sqlcipherConfigured: true });
  try {
    const res = await dispatchToolCall(1, 'thoughtknot_get_derived', {}, offline.ctx);
    assert.equal(res.result.isError, true);
    assert.match(res.result.content[0].text, /SQLCipher is configured but unavailable/i);
  } finally {
    offline.cleanup();
  }

  const mock = makeMockSqlCipher({
    assets: [
      { id: 'a1', name: 'Bank Cash', category: 'cash', value: 1000, currency: 'AUD' },
      { id: 'a2', name: 'UK Bond', category: 'savings', value: 500, currency: 'GBP' },
    ],
    spend_ongoing: [{ id: 's1', title: 'Hosting', monthly_amount: 300, currency: 'AUD' }],
    spend_one_off: [{ id: 'o1', title: 'Hardware', amount: 600, due_month: '2027-02', currency: 'AUD' }],
  });
  const live = makeCtx({ sqlcipherAdapter: mock.adapter, sqlcipherConfigured: true });
  try {
    const res = await dispatchToolCall(
      2,
      'thoughtknot_get_derived',
      { sections: ['spend_plan', 'assets'], today: '2027-01-15', cashFloor: 200 },
      live.ctx,
    );
    assert.equal(res.result.isError, undefined);
    const sc = res.result.structuredContent;
    assert.deepEqual(sc.sections, ['spend_plan', 'assets']);
    assert.equal(Object.keys(sc.derived).length, 2);
    assert.equal(sc.summary.currency, 'AUD');
    assert.equal(sc.summary.net_equity, 1000);
    assert.equal(sc.summary.monthly_ongoing_total, 300);
    assert.equal(sc.summary.one_off_12m, 600);
    assert.ok(sc.summary.crunch_months.includes('2027-02'));
    assert.ok(sc.summary.mixed_currency_warnings.length >= 1);
    assert.match(res.result.content[0].text, /Warnings:/);
    // Loaded each LIVE_MISSION_STORE exactly once.
    assert.equal(mock.calls.filter((c) => c.op === 'list').length, LIVE_MISSION_STORES.length);

    const badSec = await dispatchToolCall(
      3,
      'thoughtknot_get_derived',
      { sections: ['nonexistent_section'] },
      live.ctx,
    );
    assert.equal(badSec.result.isError, true);
  } finally {
    live.cleanup();
  }
});

test('thoughtknot_list_types returns 47 types, 9 views, fields[], and supports filters', async () => {
  const { ctx, cleanup } = makeCtx();
  try {
    const allRes = await dispatchToolCall(1, 'thoughtknot_list_types', {}, ctx);
    assert.equal(allRes.result.isError, undefined);
    const all = allRes.result.structuredContent;
    assert.equal(all.typeCount, 47);
    assert.equal(all.viewCount, 9);
    assert.equal(all.types.length, 47);
    assert.equal(all.views.length, 9);
    assert.ok(Array.isArray(all.types.find((t) => t.id === 'decisions').fields));

    const missionWritable = await dispatchToolCall(
      2,
      'thoughtknot_list_types',
      { group: 'mission', writableOnly: true, includeViews: false },
      ctx,
    );
    const mw = missionWritable.result.structuredContent;
    assert.equal(mw.typeCount, 15);
    assert.equal(mw.viewCount, 0);
    assert.equal(mw.views, undefined);
    assert.ok(mw.types.every((t) => t.group === 'mission' && t.writable === true));
  } finally {
    cleanup();
  }
});

test('decisions collection is writable and preserves workflow status via thoughtknot_propose_record', async () => {
  assert.equal(getTypeDef('decisions')?.writable, true);
  assert.equal(APP_WRITABLE_COLLECTIONS.has('decisions'), true);

  const { store, ctx, cleanup } = makeCtx();
  try {
    const res = await dispatchToolCall(
      1,
      'thoughtknot_propose_record',
      {
        collection: 'decisions',
        id: 'dec-1',
        record: { title: 'Use WAL journal mode', status: 'proposed', why: 'Better concurrent reads' },
      },
      ctx,
    );
    assert.equal(res.result.isError, undefined);
    const saved = store.get('research', 'decisions', 'dec-1');
    assert.ok(saved);
    assert.equal(saved.title, 'Use WAL journal mode');
    assert.equal(saved.status, 'proposed');
    assert.equal(saved.trust_status, 'not checked');
    assert.equal(saved.source, 'ai');
  } finally {
    cleanup();
  }
});
