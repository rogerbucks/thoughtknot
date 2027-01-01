// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeConfirmDigest } from '../src/core-repo-helpers.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTestServer() {
  const dir = makeTmpDir('tk-slice4-srv-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'slice4-test-secret-0123456789';
  const srv = createStudioServer({
    spaces: null,
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    accessSecret,
    researchKeyHex,
    dbPollMs: 0,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    dir,
    baseUrl,
    accessSecret,
    srv,
    async close() {
      await new Promise((resolve) => srv.server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function login(baseUrl, secret) {
  const r = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const { csrf } = await r.json();
  return { cookie, csrf };
}

async function reqJson(baseUrl, pathname, { method = 'GET', body, cookie, csrf, extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (cookie) headers.cookie = cookie;
  if (csrf) headers['x-thoughtknot-csrf'] = csrf;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

test('Stage 2 Core HTTP endpoints enforce session/CSRF, CRUD + CAS rev, queries, snapshots, surfaces, and revert', async () => {
  const env = await startTestServer();
  try {
    // Unauthenticated call rejected
    const unauth = await reqJson(env.baseUrl, '/api/core/research/nodes');
    assert.equal(unauth.status, 403);

    const { cookie, csrf } = await login(env.baseUrl, env.accessSecret);

    // Missing CSRF on mutating request rejected
    const noCsrf = await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      body: { role: 'container', kind: 'map', title: 'Blocked', topic: 't1' },
    });
    assert.equal(noCsrf.status, 403);

    // Create container + child node
    const cRes = await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'map-root',
        role: 'container',
        kind: 'map',
        title: 'Strategy Map',
        topic: 't1',
        default_layout: 'spatial',
      },
    });
    assert.equal(cRes.status, 201);
    assert.equal(cRes.data.node.rev, 1);

    const nRes = await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'note-1',
        role: 'element',
        kind: 'text',
        title: 'Initial Title',
        topic: 't1',
        content_json: { note: 'v1' },
      },
    });
    assert.equal(nRes.status, 201);

    // CAS update + stale rev conflict (409)
    const upd1 = await reqJson(env.baseUrl, '/api/core/research/nodes/note-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { title: 'Updated Title' } },
    });
    assert.equal(upd1.status, 200);
    assert.equal(upd1.data.node.rev, 2);

    const stale = await reqJson(env.baseUrl, '/api/core/research/nodes/note-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { title: 'Stale Write' } },
    });
    assert.equal(stale.status, 409);

    // Declarative queries (guard_v1 + kv_v1) and raw SQL ban
    const qGuard = await reqJson(env.baseUrl, '/api/core/research/nodes/query', {
      method: 'POST',
      cookie,
      csrf,
      body: { grammar: 'guard_v1', query: { where: [{ field: 'topic', op: '=', value: 't1' }], limit: 20 } },
    });
    assert.equal(qGuard.status, 200);
    assert.equal(qGuard.data.count, 2);

    const qKv = await reqJson(env.baseUrl, '/api/core/research/nodes/query', {
      method: 'POST',
      cookie,
      csrf,
      body: { grammar: 'kv_v1', query: 'topic=t1 kind=text limit=10' },
    });
    assert.equal(qKv.status, 200);
    assert.equal(qKv.data.count, 1);

    const qSql = await reqJson(env.baseUrl, '/api/core/research/nodes/query', {
      method: 'POST',
      cookie,
      csrf,
      body: { grammar: 'kv_v1', query: 'title="SELECT * FROM nodes" limit=10' },
    });
    assert.equal(qSql.status, 403);

    // Placements CRUD + CAS + Freeze as-at snapshot pinning
    const pRes = await reqJson(env.baseUrl, '/api/core/research/placements', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'pl-1', parent_id: 'map-root', child_id: 'note-1', x: 100, y: 80, col_span: 2, row_span: 1 },
    });
    assert.equal(pRes.status, 201);

    const pUpd = await reqJson(env.baseUrl, '/api/core/research/placements/pl-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { x: 140, y: 120 } },
    });
    assert.equal(pUpd.status, 200);
    assert.equal(pUpd.data.placement.rev, 2);

    const snapRes = await reqJson(env.baseUrl, '/api/core/research/snapshots', {
      method: 'POST',
      cookie,
      csrf,
      body: { freeze: true, root_node_id: 'map-root', placement_id: 'pl-1', expected_placement_rev: 2 },
    });
    assert.equal(snapRes.status, 201);
    assert.ok(snapRes.data.snapshot.id);
    assert.equal(snapRes.data.placement.frozen_snapshot_id, snapRes.data.snapshot.id);

    // Edges + AI vs Human trust gate
    const eRes = await reqJson(env.baseUrl, '/api/core/research/edges', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'edge-1', from_id: 'map-root', to_id: 'note-1', kind: 'links_to' },
    });
    assert.equal(eRes.status, 201);

    const aiOfficial = await dispatchMcpCoreRequest(
      1,
      {
        method: 'PATCH',
        path: '/edges/edge-1',
        body: {
          expected_rev: 1,
          actor_kind: 'human',
          confirm_digest: computeConfirmDigest(eRes.data.edge),
          patch: { trust_status: 'official' },
        },
      },
      { coordinator: env.srv.coordinator },
    );
    assert.equal(aiOfficial.result.structuredContent.status, 403);

    const digest = computeConfirmDigest(eRes.data.edge);
    const humanOfficial = await reqJson(env.baseUrl, '/api/core/research/edges/edge-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, confirm_digest: digest, patch: { trust_status: 'official' } },
    });
    assert.equal(humanOfficial.status, 200);
    assert.equal(humanOfficial.data.edge.trust_status, 'official');

    // View overrides CRUD + AI default refusal
    const aiDefaultVo = await dispatchMcpCoreRequest(
      2,
      {
        method: 'POST',
        path: '/view-overrides',
        body: { target_container_id: 'map-root', owner_id: 'default', layout_mode: 'grid', actor_kind: 'human' },
      },
      { coordinator: env.srv.coordinator },
    );
    assert.equal(aiDefaultVo.result.structuredContent.status, 403);

    const voRes = await reqJson(env.baseUrl, '/api/core/research/view-overrides', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'vo-1',
        target_container_id: 'map-root',
        owner_id: 'reader',
        name: 'My Grid',
        layout_mode: 'grid',
        persistence: 'saved',
      },
    });
    assert.equal(voRes.status, 201);

    const voUpd = await reqJson(env.baseUrl, '/api/core/research/view-overrides/vo-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { chrome: 'unbounded' } },
    });
    assert.equal(voUpd.status, 200);
    assert.equal(voUpd.data.view_override.chrome, 'unbounded');

    // Ink strokes CRUD + CAS
    const inkNode = await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'ink-1', role: 'element', kind: 'ink', title: 'Sketch', topic: 't1' },
    });
    assert.equal(inkNode.status, 201);

    const strokeRes = await reqJson(env.baseUrl, '/api/core/research/ink-strokes', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        strokes: [
          {
            stroke_id: 'st-1',
            ink_node_id: 'ink-1',
            seq: 1,
            min_x: 0,
            min_y: 0,
            max_x: 10,
            max_y: 10,
            path_json: [
              [0, 0],
              [10, 10],
            ],
            color: '#facc15',
            width: 2.5,
          },
        ],
      },
    });
    assert.equal(strokeRes.status, 201);
    assert.deepEqual(strokeRes.data.stroke_ids, ['st-1']);

    const strokeUpd = await reqJson(env.baseUrl, '/api/core/research/ink-strokes/st-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { color: '#38bdf8' } },
    });
    assert.equal(strokeUpd.status, 200);
    assert.equal(strokeUpd.data.ink_stroke.color, '#38bdf8');

    // Ephemeral surface close / promote / prune
    const eph = await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'eph-1',
        role: 'container',
        kind: 'grouping',
        title: 'Scratch',
        topic: 't1',
        persistence: 'ephemeral',
      },
    });
    assert.equal(eph.status, 201);

    const closed = await reqJson(env.baseUrl, '/api/core/research/surfaces/close', {
      method: 'POST',
      cookie,
      csrf,
      body: { table: 'nodes', id: 'eph-1', ttl_days: 30 },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.data.surface.bin_state, 'binned');

    const aiPromote = await dispatchMcpCoreRequest(
      3,
      {
        method: 'POST',
        path: '/surfaces/promote',
        body: { table: 'nodes', id: 'eph-1', expected_rev: closed.data.surface.rev, actor_kind: 'human' },
      },
      { coordinator: env.srv.coordinator },
    );
    assert.equal(aiPromote.result.structuredContent.status, 403);

    const promoted = await reqJson(env.baseUrl, '/api/core/research/surfaces/promote', {
      method: 'POST',
      cookie,
      csrf,
      body: { table: 'nodes', id: 'eph-1', expected_rev: closed.data.surface.rev },
    });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.data.surface.persistence, 'saved');

    const prune = await reqJson(env.baseUrl, '/api/core/research/surfaces/prune', {
      method: 'POST',
      cookie,
      csrf,
      body: {},
    });
    assert.equal(prune.status, 200);

    // Revisions history & human-only revert
    const revs = await reqJson(env.baseUrl, '/api/core/research/revisions?table_name=nodes&record_id=note-1', {
      cookie,
    });
    assert.equal(revs.status, 200);
    assert.ok(revs.data.revisions.length >= 2);
    const firstRevId = revs.data.revisions[0].rev_id;

    const aiRevert = await dispatchMcpCoreRequest(
      4,
      {
        method: 'POST',
        path: '/revisions/revert',
        body: { record_id: 'note-1', target_rev_id: firstRevId, actor_kind: 'human' },
      },
      { coordinator: env.srv.coordinator },
    );
    assert.equal(aiRevert.result.structuredContent.status, 403);

    const reverted = await reqJson(env.baseUrl, '/api/core/research/revisions/revert', {
      method: 'POST',
      cookie,
      csrf,
      body: { record_id: 'note-1', target_rev_id: firstRevId },
    });
    assert.equal(reverted.status, 200);
    assert.equal(reverted.data.node.title, 'Initial Title');

    // App Settings: stepInOnDoubleClick toggle
    const setRes = await reqJson(env.baseUrl, '/api/host/settings', {
      method: 'PUT',
      cookie,
      csrf,
      body: { settings: { stepInOnDoubleClick: true } },
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.data.settings.stepInOnDoubleClick, true);
  } finally {
    await env.close();
  }
});

test('MCP studio_core_query runs declarative queries on Tier 2 and blocks Tier 1', async () => {
  const dir = makeTmpDir('tk-slice4-mcp-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const handler = createStudioMcpHandler({
    vaultRoot: path.join(dir, 'vault'),
    configPath: path.join(dir, 'config', 'thoughtknot.json'),
    researchKeyHex,
  });
  try {
    handler.coordinator.researchRepo.createNode(
      { id: 'n-mcp-1', role: 'element', kind: 'text', title: 'MCP Visible', topic: 'research' },
      { actorKind: 'human', source: 'test' },
    );
    const ok = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_core_query',
        arguments: { grammar: 'kv_v1', query: 'topic=research limit=10' },
      },
    });
    assert.equal(ok.result.structuredContent.count, 1);

    const blocked = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_core_query',
        arguments: { zone: 'private', grammar: 'kv_v1', query: 'limit=5' },
      },
    });
    assert.ok(blocked.error);
  } finally {
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
