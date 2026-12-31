// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTestServer() {
  const dir = makeTmpDir('tk-slice5-srv-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'slice5-test-secret-0123456789';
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

async function reqJson(baseUrl, pathname, { method = 'GET', body, cookie, csrf } = {}) {
  const headers = {};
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

test('Slice 5 HTTP API: timelines & cues CRUD, CAS rev, AI gate, ownership triggers, and visual props validation', async () => {
  const env = await startTestServer();
  try {
    // Unauthenticated rejected
    const unauth = await reqJson(env.baseUrl, '/api/core/research/timelines');
    assert.equal(unauth.status, 403);

    const { cookie, csrf } = await login(env.baseUrl, env.accessSecret);

    // Seed container, element, ink node + stroke, and media audio node
    await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'map-1',
        role: 'container',
        kind: 'map',
        title: 'Walkthrough Map',
        topic: 't1',
        default_layout: 'spatial',
      },
    });
    await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'ink-1', role: 'element', kind: 'ink', title: 'Sketch', topic: 't1' },
    });
    await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'other-1', role: 'element', kind: 'text', title: 'Other', topic: 't1' },
    });
    await reqJson(env.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'audio-1', role: 'element', kind: 'media', title: 'Narration.mp3', topic: 't1' },
    });
    await reqJson(env.baseUrl, '/api/core/research/ink-strokes', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        stroke_id: 'stroke-1',
        ink_node_id: 'ink-1',
        seq: 1,
        min_x: 0,
        min_y: 0,
        max_x: 1,
        max_y: 1,
        path_json: [
          [0, 0],
          [1, 1],
        ],
        color: '#22c55e',
        width: 2,
      },
    });

    // AI actor refused on timeline creation (even if body spoofs actor_kind: 'human')
    const aiTrack = await dispatchMcpCoreRequest(
      1,
      { method: 'POST', path: '/timelines', body: { container_id: 'map-1', name: 'AI Track', actor_kind: 'human' } },
      { coordinator: env.srv.coordinator },
    );
    assert.equal(aiTrack.result.structuredContent.status, 403);

    // Human creates timeline track with synced audio
    const tr = await reqJson(env.baseUrl, '/api/core/research/timelines', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'tl-1',
        container_id: 'map-1',
        name: 'Board Walkthrough',
        audio_node_id: 'audio-1',
        duration_ms: 8000,
      },
    });
    assert.equal(tr.status, 201);
    assert.equal(tr.data.timeline.rev, 1);

    // CAS update + stale rev conflict
    const trUpd = await reqJson(env.baseUrl, '/api/core/research/timelines/tl-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { duration_ms: 10000 } },
    });
    assert.equal(trUpd.status, 200);
    assert.equal(trUpd.data.timeline.rev, 2);

    const trStale = await reqJson(env.baseUrl, '/api/core/research/timelines/tl-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { name: 'Stale' } },
    });
    assert.equal(trStale.status, 409);

    // AI refused on cue creation (even if body spoofs actor_kind: 'human')
    const aiCue = await dispatchMcpCoreRequest(
      2,
      {
        method: 'POST',
        path: '/timeline-cues',
        body: { track_id: 'tl-1', target_node_id: 'ink-1', props_json: { opacity: 0.5 }, actor_kind: 'human' },
      },
      { coordinator: env.srv.coordinator },
    );
    assert.equal(aiCue.result.structuredContent.status, 403);

    // Invalid visual prop rejected
    const badProp = await reqJson(env.baseUrl, '/api/core/research/timeline-cues', {
      method: 'POST',
      cookie,
      csrf,
      body: { track_id: 'tl-1', target_node_id: 'ink-1', props_json: { arbitrary_evil: true } },
    });
    assert.equal(badProp.status, 400);

    // Ownership trigger: stroke-1 belongs to ink-1, NOT other-1
    const badOwner = await reqJson(env.baseUrl, '/api/core/research/timeline-cues', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        track_id: 'tl-1',
        target_node_id: 'other-1',
        target_stroke_id: 'stroke-1',
        props_json: { stroke_progress: 0.5 },
      },
    });
    assert.equal(badOwner.status, 400);

    // Valid stroke cue succeeds
    const cueRes = await reqJson(env.baseUrl, '/api/core/research/timeline-cues', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'cue-1',
        track_id: 'tl-1',
        step_idx: 0,
        at_ms: 500,
        duration_ms: 400,
        easing: 'ease-out',
        target_node_id: 'ink-1',
        target_stroke_id: 'stroke-1',
        props_json: { visible: true, stroke_progress: 1, highlight: true },
      },
    });
    assert.equal(cueRes.status, 201);
    assert.equal(cueRes.data.cue.rev, 1);

    // Cue CAS update + stale conflict
    const cueUpd = await reqJson(env.baseUrl, '/api/core/research/timeline-cues/cue-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { props_json: { opacity: 0.9, scale: 1.1 } } },
    });
    assert.equal(cueUpd.status, 200);
    assert.equal(cueUpd.data.cue.rev, 2);

    const cueStale = await reqJson(env.baseUrl, '/api/core/research/timeline-cues/cue-1', {
      method: 'PATCH',
      cookie,
      csrf,
      body: { expected_rev: 1, patch: { at_ms: 900 } },
    });
    assert.equal(cueStale.status, 409);

    // GET timeline returns track + cues
    const trGet = await reqJson(env.baseUrl, '/api/core/research/timelines/tl-1', { cookie });
    assert.equal(trGet.status, 200);
    assert.equal(trGet.data.cues.length, 1);

    // Delete cue & soft-delete track
    const cueDel = await reqJson(env.baseUrl, '/api/core/research/timeline-cues/cue-1', {
      method: 'DELETE',
      cookie,
      csrf,
    });
    assert.equal(cueDel.status, 200);
    const trDel = await reqJson(env.baseUrl, '/api/core/research/timelines/tl-1', {
      method: 'DELETE',
      cookie,
      csrf,
    });
    assert.equal(trDel.status, 200);
    const trAfter = await reqJson(env.baseUrl, '/api/core/research/timelines', { cookie });
    assert.equal(trAfter.data.count, 0);
  } finally {
    await env.close();
  }
});

test('Slice 5 HTTP API: altitude bands, derived_from media drawer, and one-way Tier 1->Tier 2 external_ref stubs', async () => {
  const env = await startTestServer();
  try {
    const { cookie, csrf } = await login(env.baseUrl, env.accessSecret);

    // Seed hierarchy: root -> area -> detail
    for (const n of [
      { id: 'root-c', role: 'container', kind: 'map', title: 'Strategy Root', topic: 't1' },
      { id: 'area-c', role: 'container', kind: 'note', title: 'Area Note', topic: 't1' },
      { id: 'media-1', role: 'element', kind: 'media', title: 'Interview.wav', topic: 't1' },
    ]) {
      const r = await reqJson(env.baseUrl, '/api/core/research/nodes', { method: 'POST', cookie, csrf, body: n });
      assert.equal(r.status, 201);
    }
    await reqJson(env.baseUrl, '/api/core/research/placements', {
      method: 'POST',
      cookie,
      csrf,
      body: { parent_id: 'root-c', child_id: 'area-c' },
    });
    await reqJson(env.baseUrl, '/api/core/research/placements', {
      method: 'POST',
      cookie,
      csrf,
      body: { parent_id: 'area-c', child_id: 'media-1' },
    });

    // Unlinked altitude falls back to root-computed depth (depth 2 -> Level 3 Detail)
    const fallbackAlt = await reqJson(env.baseUrl, '/api/core/research/nodes/media-1/altitude?root_node_id=root-c', {
      cookie,
    });
    assert.equal(fallbackAlt.status, 200);
    assert.equal(fallbackAlt.data.altitude.source, 'depth_fallback');
    assert.equal(fallbackAlt.data.altitude.level, 3);
    assert.equal(fallbackAlt.data.altitude.label, 'Detail');

    // Create custom altitude_band & link via at_altitude
    const band = await reqJson(env.baseUrl, '/api/core/research/altitude-bands', {
      method: 'POST',
      cookie,
      csrf,
      body: { id: 'band-exec', level: 1, title: 'Executive Thesis', scale: 'board', topic: 't1' },
    });
    assert.equal(band.status, 201);

    // Generic node query excludes altitude_band nodes
    const genericNodes = await reqJson(env.baseUrl, '/api/core/research/nodes?topic=t1', { cookie });
    assert.equal(
      genericNodes.data.nodes.some((n) => n.kind === 'altitude_band'),
      false,
    );

    const linked = await reqJson(env.baseUrl, '/api/core/research/altitude-bands/link', {
      method: 'POST',
      cookie,
      csrf,
      body: { node_id: 'media-1', band_id: 'band-exec' },
    });
    assert.equal(linked.status, 201);

    const explicitAlt = await reqJson(env.baseUrl, '/api/core/research/nodes/media-1/altitude?root_node_id=root-c', {
      cookie,
    });
    assert.equal(explicitAlt.data.altitude.source, 'explicit_band');
    assert.equal(explicitAlt.data.altitude.label, 'Executive Thesis');

    // Derived Media Drawer: POST + GET derived_from node stamped trust_status='not checked'
    const der = await reqJson(env.baseUrl, '/api/core/research/nodes/media-1/derived', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        title: 'Transcript Segment 1',
        text: 'We should prioritize local-first encryption.',
        extractor: 'whisper_local',
        timestamp_ms: 1200,
        end_ms: 4500,
      },
    });
    assert.equal(der.status, 201);
    assert.equal(der.data.node.trust_status, 'not checked');
    assert.equal(der.data.edge.kind, 'derived_from');

    const derList = await reqJson(env.baseUrl, '/api/core/research/nodes/media-1/derived', { cookie });
    assert.equal(derList.status, 200);
    assert.equal(derList.data.count, 1);
    assert.equal(derList.data.derived[0].timestamp_ms, 1200);

    // One-way external_ref refused in Tier 2 research zone
    const snapHash = crypto.createHash('sha256').update('research-node-snap').digest('hex');
    const t2Ref = await reqJson(env.baseUrl, '/api/core/research/external-refs', {
      method: 'POST',
      cookie,
      csrf,
      body: { target_tier: 'tier2_research', target_node_id: 'root-c', snapshot_hash: snapHash },
    });
    assert.equal(t2Ref.status, 403);

    // Initialize + unlock Tier 1 private vault, then create local external_ref stub with zero Tier 2 coupling
    const initPriv = await reqJson(env.baseUrl, '/api/host/vault/init', {
      method: 'POST',
      cookie,
      csrf,
      body: { passphrase: 'correct-horse-battery-staple-99' },
    });
    assert.equal(initPriv.status, 200);

    const t1Ref = await reqJson(env.baseUrl, '/api/core/private/external-refs', {
      method: 'POST',
      cookie,
      csrf,
      body: {
        id: 'extref-1',
        title: 'Link to Public Strategy Root',
        topic: 'private-plan',
        target_tier: 'tier2_research',
        target_node_id: 'root-c',
        snapshot_hash: snapHash,
      },
    });
    assert.equal(t1Ref.status, 201);
    assert.equal(t1Ref.data.external_ref.kind, 'external_ref');
    assert.equal(t1Ref.data.external_ref.privacy_tier, 'tier1_private');

    const t1List = await reqJson(env.baseUrl, '/api/core/private/external-refs', { cookie });
    assert.equal(t1List.status, 200);
    assert.equal(t1List.data.count, 1);
  } finally {
    await env.close();
  }
});
