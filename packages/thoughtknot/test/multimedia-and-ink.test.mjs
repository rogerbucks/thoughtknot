// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';
import { buildObjectAttachedInkPayload, createGlobalInkController, resolveVisibleInk } from '../web/ink-anywhere.js';
import {
  extractUnifiedBlocks,
  isMediaBlockPrivacyBlocked,
  renderUnifiedMultimediaBody,
} from '../web/multimedia-block-view.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTestServer() {
  const dir = makeTmpDir('tk-stage4-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'stage4-media-ink-secret-0123456789';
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
    baseUrl,
    accessSecret,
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

function makeEl(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    type: '',
    dataset: {},
    attrs: {},
    children: [],
    setAttribute(k, v) {
      el.attrs[k] = String(v);
    },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) el.appendChild(n);
    },
    findAll(pred) {
      const out = [];
      const walk = (n) => {
        if (pred(n)) out.push(n);
        for (const c of n.children || []) walk(c);
      };
      walk(el);
      return out;
    },
  };
  return el;
}

const fakeDoc = {
  createElement: (tag) => makeEl(tag),
  createElementNS: (_ns, tag) => makeEl(tag),
};

test('#3120 HTTP: unified multi-media blocks & fields on Note/Comment/Data enforce Tier 1/Tier 2 privacy', async () => {
  const srv = await startTestServer();
  try {
    const auth = await login(srv.baseUrl, srv.accessSecret);
    const created = await reqJson(srv.baseUrl, '/api/core/research/nodes', {
      method: 'POST',
      body: {
        id: 'note-mm-1',
        role: 'element',
        kind: 'comment',
        title: 'Design Review Comment',
        topic: 'ui',
        content_json: { text: 'Initial feedback' },
      },
      ...auth,
    });
    assert.equal(created.status, 201);

    // Append rich text, image, audio, file, and structured fields
    const updated = await reqJson(srv.baseUrl, '/api/core/research/nodes/note-mm-1/blocks', {
      method: 'POST',
      body: {
        expected_rev: created.data.node.rev,
        blocks: [
          { type: 'rich_text', text: 'Updated review with screenshot and voice memo.' },
          { type: 'image', src: '/blobs/screenshot-1.png', alt: 'Layout screenshot' },
          { type: 'audio', src: '/blobs/memo-1.mp3', title: 'Voice memo' },
          { type: 'file', filename: 'spec.pdf', mime: 'application/pdf', size: 20480 },
        ],
        fields: { severity: 'high', owner: 'Roger' },
      },
      ...auth,
    });
    assert.equal(updated.status, 200);
    const parsed = JSON.parse(updated.data.node.content_json);
    assert.equal(parsed.blocks.length, 4);
    assert.equal(parsed.fields.severity, 'high');

    // The history says who and when by itself: what a page sends about that is not used.
    const said = { now: '2020-01-01T00:00:00.000Z', actor_id: 'someone-else', source: 'elsewhere' };
    // Replacing the blocks without saying which version they come from could lose a newer change.
    const replaced = { method: 'POST', body: { blocks: [], ...said }, ...auth };
    assert.equal((await reqJson(srv.baseUrl, '/api/core/research/nodes/note-mm-1/blocks', replaced)).status, 428);
    const added = { append_blocks: [{ type: 'rich_text', text: 'One more' }], ...said };
    const more = await reqJson(srv.baseUrl, '/api/core/research/nodes/note-mm-1/blocks', {
      method: 'POST',
      body: added,
      ...auth,
    });
    assert.equal(more.status, 200);
    assert.equal(JSON.parse(more.data.node.content_json).blocks.length, 5);
    assert.ok(more.data.node.updated_at > '2026');
    const log = await reqJson(srv.baseUrl, '/api/core/research/revisions?table_name=nodes&record_id=note-mm-1', auth);
    for (const row of log.data.revisions) {
      assert.deepEqual([row.source, row.actor_id.startsWith('human')], ['http_core', true]);
      assert.ok(row.recorded_at > '2026');
    }

    // Tier 1 private media block must be refused in Tier 2 research node
    const blocked = await reqJson(srv.baseUrl, '/api/core/research/nodes/note-mm-1/blocks', {
      method: 'POST',
      body: {
        expected_rev: more.data.node.rev,
        append_blocks: [{ type: 'image', src: '/private/passport.png', privacy_tier: 'tier1_private' }],
      },
      ...auth,
    });
    assert.equal(blocked.status, 403);
  } finally {
    await srv.close();
  }
});

test('#3121 HTTP: object-attached Ink Anywhere anchors strokes cleanly to Note, Media, or Container', async () => {
  const srv = await startTestServer();
  try {
    const auth = await login(srv.baseUrl, srv.accessSecret);
    const makeNode = (body) => reqJson(srv.baseUrl, '/api/core/research/nodes', { method: 'POST', body, ...auth });
    await makeNode({ id: 'page-1', role: 'container', kind: 'page', title: 'Review Page', topic: 'ui' });
    await makeNode({ id: 'note-1', role: 'element', kind: 'note', title: 'Draft Spec', topic: 'ui' });

    // Attach element-anchored ink to note-1
    const elInk = await reqJson(srv.baseUrl, '/api/core/research/ink/annotate', {
      method: 'POST',
      body: {
        target_id: 'note-1',
        anchor_space: 'element',
        strokes: [
          {
            path_json: [
              [0.1, 0.2],
              [0.8, 0.4],
            ],
            color: '#facc15',
            width: 3,
          },
        ],
      },
      ...auth,
    });
    assert.equal(elInk.status, 201);
    assert.equal(elInk.data.edge.kind, 'annotates');
    assert.equal(elInk.data.edge.anchor_space, 'element');
    assert.equal(elInk.data.edge.to_id, 'note-1');
    assert.equal(elInk.data.stroke_ids.length, 1);

    // Attach container-anchored ink to page-1
    const ctInk = await reqJson(srv.baseUrl, '/api/core/research/ink/annotate', {
      method: 'POST',
      body: {
        target_id: 'page-1',
        anchor_space: 'container',
        strokes: [
          {
            path_json: [
              [0.2, 0.2],
              [0.5, 0.7],
            ],
            color: '#38bdf8',
          },
        ],
      },
      ...auth,
    });
    assert.equal(ctInk.status, 201);
    assert.equal(ctInk.data.edge.anchor_space, 'container');

    // Fetch ink specifically for note-1
    const forNote = await reqJson(srv.baseUrl, '/api/core/research/ink/for-target/note-1', auth);
    assert.equal(forNote.status, 200);
    assert.equal(forNote.data.ink_nodes.length, 1);
    assert.equal(forNote.data.strokes.length, 1);
    assert.equal(forNote.data.edges[0].anchor_space, 'element');
  } finally {
    await srv.close();
  }
});

test('#3120 UI: unified multi-media renderer combines text, media, derived drawer, ink, fields, map chips & privacy lock', () => {
  const mapNode = { id: 'map-1', role: 'container', kind: 'map', title: 'Architecture Map', default_layout: 'spatial' };
  const ocrNode = {
    id: 'ocr-1',
    role: 'element',
    kind: 'text',
    title: 'OCR · Screenshot',
    trust_status: 'not checked',
    content_json: JSON.stringify({ text: 'Extracted diagram heading' }),
  };
  const commentNode = {
    id: 'c-1',
    role: 'element',
    kind: 'comment',
    title: 'Unified Review Comment',
    content_json: JSON.stringify({
      blocks: [
        { type: 'rich_text', text: 'See screenshot and audio clip below.' },
        { type: 'image', src: '/blobs/ok.png', alt: 'OK screenshot', privacy_tier: 'tier2_research' },
        { type: 'image', src: '/private/secret.png', alt: 'Private', privacy_tier: 'tier1_private' },
        { type: 'audio', src: '/blobs/clip.mp3', title: 'Walkthrough' },
        { type: 'file', filename: 'report.pdf', mime: 'application/pdf', size: 12288 },
      ],
      fields: { status: 'review', score: 92 },
      map_refs: ['map-1'],
    }),
  };
  const nodesById = new Map([
    ['map-1', mapNode],
    ['ocr-1', ocrNode],
    ['c-1', commentNode],
  ]);
  const edges = [
    { id: 'e-der', from_id: 'ocr-1', to_id: 'c-1', kind: 'derived_from', properties_json: '{"extractor":"local_ocr"}' },
    { id: 'e-ink', from_id: 'ink-1', to_id: 'c-1', kind: 'annotates', anchor_space: 'element' },
  ];
  const inkStrokes = [
    {
      stroke_id: 'st-1',
      ink_node_id: 'ink-1',
      coord_unit: 'norm',
      path_json: [
        [0.1, 0.2],
        [0.9, 0.8],
      ],
      color: '#facc15',
      width: 2,
    },
  ];

  assert.equal(
    isMediaBlockPrivacyBlocked({ type: 'image', privacy_tier: 'tier1_private' }, { activeZone: 'research' }),
    true,
  );
  assert.equal(
    isMediaBlockPrivacyBlocked({ type: 'image', privacy_tier: 'tier1_private' }, { activeZone: 'private' }),
    false,
  );

  const extracted = extractUnifiedBlocks(commentNode, { nodesById, edges, inkStrokes });
  assert.equal(extracted.blocks.length, 5);
  assert.equal(extracted.mapChips.length, 1);
  assert.equal(extracted.attachedStrokes.length, 1);
  assert.equal(extracted.derivedItems.length, 1);

  let jumpedMap = null;
  const rendered = renderUnifiedMultimediaBody({
    doc: fakeDoc,
    node: commentNode,
    activeZone: 'research',
    nodesById,
    edges,
    inkStrokes,
    inkVisible: true,
    callbacks: { onJumpToNode: (id) => (jumpedMap = id) },
  });

  // Privacy lock rendered for Tier 1 image in Tier 2 view
  const locks = rendered.findAll((el) => el.attrs?.['data-privacy-blocked'] === 'true');
  assert.equal(locks.length, 1);

  // Audio, file, fields, derived drawer, ink preview, and map chip all present in one unified view
  assert.equal(rendered.findAll((el) => el.tagName === 'AUDIO').length, 1);
  assert.equal(rendered.findAll((el) => el.className.includes('tk-mm-file-chip')).length, 1);
  assert.equal(rendered.findAll((el) => el.className.includes('tk-mm-fields')).length, 1);
  assert.equal(rendered.findAll((el) => el.className.includes('tk-derived-drawer')).length, 1);
  assert.equal(rendered.findAll((el) => el.className.includes('tk-mm-ink-attached')).length, 1);

  const mapChip = rendered.findAll((el) => el.className.includes('tk-map-chip'))[0];
  assert.ok(mapChip);
  mapChip.onclick({ stopPropagation() {} });
  assert.equal(jumpedMap, 'map-1');
});

test('#3121 UI: Ideate separated from global Ink Review controller with object-anchored normalized strokes', () => {
  const indexHtml = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.ok(indexHtml.includes('>💡 Ideate</button>'));
  assert.ok(indexHtml.includes('data-global-ink-tool="true"'));
  assert.ok(!indexHtml.includes('Canvas &amp; Ink'));

  let committed = null;
  const ctrl = createGlobalInkController({ onCommitStroke: (p) => (committed = p) });
  assert.equal(ctrl.getState().drawMode, false);
  ctrl.toggleDrawMode(true);
  ctrl.setSurface('stage2');

  const fakeCard = {
    dataset: { nodeId: 'note-42' },
    closest: (sel) => (sel === '[data-node-id]' ? fakeCard : null),
    getBoundingClientRect: () => ({ left: 100, top: 200, width: 200, height: 100 }),
  };

  assert.equal(ctrl.beginStroke({ targetEl: fakeCard, fallbackContainerId: 'page-1', x: 120, y: 220 }), true);
  ctrl.appendPoint(260, 280);
  const payload = ctrl.endStroke();
  assert.ok(payload);
  assert.equal(committed.target_id, 'note-42');
  assert.equal(committed.anchor_space, 'element');
  assert.equal(committed.strokes[0].coord_unit, 'norm');
  assert.deepEqual(committed.strokes[0].path_json, [
    [0.1, 0.2],
    [0.8, 0.8],
  ]);

  const directPayload = buildObjectAttachedInkPayload({
    targetId: 'page-1',
    anchorSpace: 'container',
    points: [
      [10, 20],
      [50, 60],
    ],
  });
  assert.equal(directPayload.anchor_space, 'container');

  // Reading-mode visibility toggle hides ink cleanly without mutating strokes
  const summaryHidden = resolveVisibleInk({
    containerId: 'page-1',
    layoutMode: 'flow',
    strokes: [{ stroke_id: 's1', ink_node_id: 'i1' }],
    annotatesEdges: [{ from_id: 'i1', to_id: 'note-42', kind: 'annotates', anchor_space: 'element' }],
    visibilityState: { globalVisible: false, containerVisible: {} },
    elementIdsInContainer: new Set(['note-42']),
  });
  assert.equal(summaryHidden.visibleStrokes.length, 0);
  assert.equal(summaryHidden.preservedHiddenCount, 1);
});
