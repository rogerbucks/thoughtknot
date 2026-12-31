// Tests for thoughtknot_propose_container and thoughtknot_propose_placements MCP tools (#3263).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listPlacements, updatePlacement } from '../src/core-repo-crud.mjs';
import { attachNodeTags } from '../src/core-repo-tags-focus.mjs';
import { computeConfirmDigest } from '../src/core-repo.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { readFirst } from './read-first.mjs';

const TEST_KEY = crypto.randomBytes(32).toString('hex');
const T0 = '2026-06-15T10:00:00.000Z';

function makeHarness(prefix = 'tk-ctr-mcp-') {
  const prev = process.env.THOUGHTKNOT_DISABLE_KEYCHAIN;
  process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const vaultRoot = path.join(root, 'vault');
  const cfgDir = path.join(root, 'cfg');
  fs.mkdirSync(path.join(vaultRoot, 'research'), { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  const mcp = createStudioMcpHandler({
    vaultRoot,
    coordinator: coord,
    store,
    configPath: path.join(cfgDir, 'config.json'),
  });
  return {
    coord,
    repo: coord.researchRepo,
    store,
    mcp,
    call: (id, name, args = {}) =>
      mcp.handleRequest({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name, arguments: readFirst(coord.researchDb.db, args) },
      }),
    cleanup: () => {
      mcp.close();
      coord.close();
      fs.rmSync(root, { recursive: true, force: true });
      if (prev === undefined) delete process.env.THOUGHTKNOT_DISABLE_KEYCHAIN;
      else process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = prev;
    },
  };
}

test('container MCP tools are registered in THOUGHTKNOT_TOOLS as AI-callable Tier 2 tools', () => {
  for (const name of ['thoughtknot_propose_container', 'thoughtknot_propose_placements']) {
    const tool = THOUGHTKNOT_TOOLS.find((t) => t.name === name);
    assert.ok(tool, `Expected ${name} to be registered in THOUGHTKNOT_TOOLS`);
    assert.equal(tool._meta?.ui?.visibility, undefined, `${name} must remain AI-callable (not app-only)`);
    assert.equal(tool.inputSchema?.type, 'object');
    assert.ok(Array.isArray(tool.inputSchema?.required) && tool.inputSchema.required.length > 0);
  }
});

test('thoughtknot_propose_container creates/updates containers with atomic children without mutating child records', async () => {
  const h = makeHarness('tk-ctr-create-');
  try {
    const n1 = h.repo.createNode(
      { id: 'el-a', role: 'element', kind: 'note', title: 'Alpha', topic: 't1', content_json: { note: 'Keep A' } },
      { actorKind: 'human', now: T0 },
    );
    const n2 = h.repo.createNode(
      { id: 'el-b', role: 'element', kind: 'note', title: 'Beta', topic: 't1', content_json: { note: 'Keep B' } },
      { actorKind: 'human', now: T0 },
    );
    const res = await h.call(1, 'thoughtknot_propose_container', {
      id: 'ctr-brief',
      kind: 'page',
      title: 'Project Brief',
      summary: 'Top-level synthesis',
      note: 'Detailed framing',
      topic: 't1',
      default_layout: 'columns',
      default_chrome: 'whisper',
      nesting_style: 'indented',
      tags: ['brief', 'v1'],
      properties: { customKey: 'customVal' },
      children: [
        { child_id: 'el-a', order_idx: 0, col: 0, col_span: 1, row_span: 1, section: 'Overview' },
        { child_id: 'el-b', order_idx: 1, col: 1, x: 20, y: 40, w: 300, h: 180, tab_order: 2 },
      ],
    });
    assert.equal(res.result.isError, undefined);
    const sc = res.result.structuredContent;
    assert.equal(sc.zone, 'research');
    assert.equal(sc.action, 'create');
    assert.equal(sc.id, 'ctr-brief');
    assert.equal(sc.role, 'container');
    assert.equal(sc.kind, 'page');
    assert.equal(sc.default_layout, 'columns');
    assert.equal(sc.default_chrome, 'whisper');
    assert.equal(sc.nesting_style, 'indented');
    assert.equal(sc.trust_status, 'not checked');
    assert.equal(sc.created_by_kind, 'ai');
    assert.equal(sc.placement_count, 2);
    assert.match(res.result.content[0].text, /ctr-brief/);
    assert.match(res.result.content[0].text, /layout=columns/);
    assert.match(res.result.content[0].text, /2 placement\(s\)/);
    assert.match(res.result.content[0].text, /trust_status="not checked"/);

    // A tag that the user adds is still there after the assistant changes the note without naming tags.
    attachNodeTags(h.coord.researchDb, 'ctr-brief', 'mine');
    await h.call(2, 'thoughtknot_propose_container', { id: 'ctr-brief', kind: 'page', title: 'Brief', topic: 't1' });
    assert.deepEqual(JSON.parse(h.repo.getNode('ctr-brief').properties_json).tags, ['brief', 'mine', 'v1']);

    // Canonical child records must be completely untouched (Content != Placement != Layout).
    assert.deepEqual(h.repo.getNode('el-a'), n1);
    assert.deepEqual(h.repo.getNode('el-b'), n2);

    // Check placements stamped created_by_kind='ai' and preserve section metadata.
    const plcs = listPlacements(h.coord.researchDb, { parentId: 'ctr-brief' });
    assert.equal(plcs.length, 2);
    assert.ok(plcs.every((p) => p.created_by_kind === 'ai'));
    assert.equal(JSON.parse(plcs[0].properties_json).section, 'Overview');
    assert.equal(plcs[1].w, 300);
    assert.equal(plcs[1].tab_order, 2);

    // Updating title without default_layout preserves existing layout='columns'.
    const upd = await h.call(2, 'thoughtknot_propose_container', {
      id: 'ctr-brief',
      kind: 'page',
      title: 'Project Brief (Updated)',
      topic: 't1',
    });
    assert.equal(upd.result.isError, undefined);
    assert.equal(upd.result.structuredContent.action, 'update');
    assert.equal(upd.result.structuredContent.default_layout, 'columns');
    assert.equal(h.repo.getNode('ctr-brief').title, 'Project Brief (Updated)');

    const logged = h.coord.researchDb.db
      .prepare("SELECT * FROM revisions WHERE table_name = 'nodes' AND record_id = 'ctr-brief' ORDER BY rev_id DESC")
      .get();
    assert.deepEqual([logged.actor_kind, logged.source, logged.op], ['ai', 'mcp', 'update']);
    assert.equal(logged.trust_status, h.repo.getNode('ctr-brief').trust_status);

    // Topic default layout is 'spatial'; grouping creates role='container' without _legacy_collection; tabs/chart work.
    const tRes = await h.call(3, 'thoughtknot_propose_container', { id: 'topic-x', kind: 'topic', title: 'Topic X' });
    assert.equal(tRes.result.structuredContent.default_layout, 'spatial');
    const gRes = await h.call(4, 'thoughtknot_propose_container', {
      id: 'grp-x',
      kind: 'grouping',
      title: 'Cluster',
      default_layout: 'tabs',
    });
    assert.equal(gRes.result.structuredContent.default_layout, 'tabs');
    assert.equal(JSON.parse(h.repo.getNode('grp-x').properties_json)._legacy_collection, undefined);
    const cRes = await h.call(5, 'thoughtknot_propose_container', {
      id: 'ctr-chart',
      kind: 'container',
      title: 'Chart Panel',
      default_layout: 'chart',
    });
    assert.equal(cRes.result.structuredContent.default_layout, 'chart');
  } finally {
    h.cleanup();
  }
});

test('thoughtknot_propose_container atomically refuses missing children, self-loops, and cycles without partial writes', async () => {
  const h = makeHarness('tk-ctr-atomic-');
  try {
    h.repo.createNode({ id: 'n-ok', role: 'element', kind: 'note', title: 'OK', topic: 't1' });
    h.repo.createNode({ id: 'ctr-a', role: 'container', kind: 'container', title: 'A', topic: 't1' });
    h.repo.createNode({ id: 'ctr-b', role: 'container', kind: 'container', title: 'B', topic: 't1' });
    h.repo.createPlacement({ id: 'p-ab', parent_id: 'ctr-a', child_id: 'ctr-b', order_idx: 0 });

    const missing = await h.call(1, 'thoughtknot_propose_container', {
      id: 'ctr-should-not-exist',
      title: 'Atomic Fail',
      children: [{ child_id: 'n-ok' }, { child_id: 'does-not-exist' }],
    });
    assert.equal(missing.result.isError, true);
    assert.match(missing.result.content[0].text, /not found/i);
    assert.equal(h.repo.getNode('ctr-should-not-exist'), null);

    const selfLoop = await h.call(2, 'thoughtknot_propose_container', {
      id: 'ctr-self',
      title: 'Self',
      children: [{ child_id: 'ctr-self' }],
    });
    assert.equal(selfLoop.result.isError, true);
    assert.match(selfLoop.result.content[0].text, /not found|Self-placement/i);
    assert.equal(h.repo.getNode('ctr-self'), null);

    const existingSelf = await h.call(3, 'thoughtknot_propose_container', {
      id: 'ctr-a',
      title: 'A',
      children: [{ child_id: 'ctr-a' }],
    });
    assert.equal(existingSelf.result.isError, true);
    assert.match(existingSelf.result.content[0].text, /Self-placement/i);

    const cycle = await h.call(4, 'thoughtknot_propose_container', {
      id: 'ctr-b',
      title: 'B',
      children: [{ child_id: 'ctr-a' }],
    });
    assert.equal(cycle.result.isError, true);
    assert.match(cycle.result.content[0].text, /cycle/i);
    assert.equal(listPlacements(h.coord.researchDb, { parentId: 'ctr-b' }).length, 0);
  } finally {
    h.cleanup();
  }
});

test('thoughtknot_propose_placements promotes note elements safely while preserving content, trust, and rev', async () => {
  const h = makeHarness('tk-ctr-promote-');
  try {
    const rawNote = h.repo.createNode(
      {
        id: 'note-parent',
        role: 'element',
        kind: 'note',
        title: 'Verified Anchor',
        topic: 't1',
        content_json: { note: 'Verified content body' },
      },
      { actorKind: 'human', now: T0 },
    );
    const official = h.repo.updateNode(
      rawNote.id,
      rawNote.rev,
      { trust_status: 'official' },
      { actorKind: 'human', now: T0, confirmDigest: computeConfirmDigest(rawNote) },
    );
    h.repo.createNode({ id: 'child-1', role: 'element', kind: 'note', title: 'Subnote', topic: 't1' });
    h.repo.createNode({ id: 'media-1', role: 'element', kind: 'media', title: 'Clip', topic: 't1' });

    // Without promoteParent, note parent is rejected.
    const denied = await h.call(1, 'thoughtknot_propose_placements', {
      parent_id: 'note-parent',
      placements: [{ child_id: 'child-1' }],
    });
    assert.equal(denied.result.isError, true);
    assert.match(denied.result.content[0].text, /promoteParent/i);

    // Missing child must fail BEFORE promoting parent.
    const badChild = await h.call(2, 'thoughtknot_propose_placements', {
      parent_id: 'note-parent',
      promoteParent: true,
      placements: [{ child_id: 'missing-id' }],
    });
    assert.equal(badChild.result.isError, true);
    assert.equal(h.repo.getNode('note-parent').role, 'element');

    // Non-promotable media element is rejected even with promoteParent=true.
    const badKind = await h.call(3, 'thoughtknot_propose_placements', {
      parent_id: 'media-1',
      promoteParent: true,
      placements: [{ child_id: 'child-1' }],
    });
    assert.equal(badKind.result.isError, true);
    assert.match(badKind.result.content[0].text, /note\/items/i);

    // Valid promotion succeeds and preserves content, trust, verified_at, and rev.
    const ok = await h.call(4, 'thoughtknot_propose_placements', {
      parent_id: 'note-parent',
      promoteParent: true,
      default_layout: 'grid',
      placements: [{ child_id: 'child-1', order_idx: 0, col_span: 2 }],
    });
    assert.equal(ok.result.isError, undefined);
    assert.equal(ok.result.structuredContent.promoted, true);
    assert.match(ok.result.content[0].text, /\[promoted\]/);
    const after = h.repo.getNode('note-parent');
    assert.equal(after.role, 'container');
    assert.equal(after.default_layout, 'grid');
    assert.equal(after.rev, official.rev);
    assert.equal(after.trust_status, 'official');
    assert.equal(after.verified_at, official.verified_at);
    assert.deepEqual(JSON.parse(after.content_json), { note: 'Verified content body' });
  } finally {
    h.cleanup();
  }
});

test('replace_ai_only replaces AI placements and NEVER deletes or overwrites human placements', async () => {
  const h = makeHarness('tk-ctr-replace-');
  try {
    h.repo.createNode({ id: 'ctr-mix', role: 'container', kind: 'page', title: 'Mixed', topic: 't1' });
    for (const cid of ['c-human', 'c-ai-1', 'c-ai-2', 'c-ai-3']) {
      h.repo.createNode({ id: cid, role: 'element', kind: 'note', title: cid, topic: 't1' });
    }
    const humanPlc = h.repo.createPlacement(
      { id: 'p-human', parent_id: 'ctr-mix', child_id: 'c-human', order_idx: 0, x: 10, y: 20 },
      { actorKind: 'human', now: T0 },
    );
    h.repo.createPlacement(
      { id: 'p-ai-1', parent_id: 'ctr-mix', child_id: 'c-ai-1', order_idx: 1 },
      { actorKind: 'ai', now: T0 },
    );
    h.repo.createPlacement(
      { id: 'p-ai-2', parent_id: 'ctr-mix', child_id: 'c-ai-2', order_idx: 2 },
      { actorKind: 'ai', now: T0 },
    );

    // Replace AI placements: keep/reorder c-ai-2, add c-ai-3, omit c-ai-1, attempt to overwrite c-human.
    const res = await h.call(1, 'thoughtknot_propose_placements', {
      parent_id: 'ctr-mix',
      mode: 'replace_ai_only',
      placements: [
        { child_id: 'c-human', order_idx: 99, x: 999 },
        { child_id: 'c-ai-2', order_idx: 5 },
        { child_id: 'c-ai-3', order_idx: 6 },
      ],
    });
    assert.equal(res.result.isError, undefined);
    const sc = res.result.structuredContent;
    assert.deepEqual(sc.removed_placement_ids, ['p-ai-1']);
    assert.deepEqual(sc.protected_placement_ids, ['p-human']);
    assert.equal(sc.updated_count, 1);
    assert.equal(sc.created_count, 1);
    assert.match(res.result.content[0].text, /1 placed by others stay/);

    const remaining = listPlacements(h.coord.researchDb, { parentId: 'ctr-mix' });
    const ids = remaining.map((p) => p.child_id).sort();
    assert.deepEqual(ids, ['c-ai-2', 'c-ai-3', 'c-human']);
    const humanAfter = remaining.find((p) => p.id === 'p-human');
    assert.equal(humanAfter.order_idx, humanPlc.order_idx);
    assert.equal(humanAfter.x, humanPlc.x);
    assert.equal(humanAfter.rev, humanPlc.rev);

    // Empty placements[] in replace_ai_only removes all AI placements while keeping human placement.
    const clear = await h.call(2, 'thoughtknot_propose_placements', {
      parent_id: 'ctr-mix',
      mode: 'replace_ai_only',
      placements: [],
    });
    assert.equal(clear.result.isError, undefined);
    assert.equal(clear.result.structuredContent.removed_count, 2);
    assert.deepEqual(clear.result.structuredContent.protected_placement_ids, ['p-human']);
    assert.deepEqual(
      listPlacements(h.coord.researchDb, { parentId: 'ctr-mix' }).map((p) => p.id),
      ['p-human'],
    );
  } finally {
    h.cleanup();
  }
});

test('refuses Tier 1 private/, official trust status, duplicate children, and demotes official container on substantive AI update', async () => {
  const h = makeHarness('tk-ctr-sec-');
  try {
    const rawCtr = h.repo.createNode(
      { id: 'ctr-off', role: 'container', kind: 'page', title: 'Official Page', topic: 't1' },
      { actorKind: 'human', now: T0 },
    );
    h.repo.updateNode(
      rawCtr.id,
      rawCtr.rev,
      { trust_status: 'official' },
      { actorKind: 'human', now: T0, confirmDigest: computeConfirmDigest(rawCtr) },
    );
    h.repo.createNode({ id: 'n-dup', role: 'element', kind: 'note', title: 'Dup', topic: 't1' });

    const tier1Zone = await h.call(1, 'thoughtknot_propose_container', { title: 'Nope', zone: 'private' });
    assert.equal(tier1Zone.error?.code, -32602);
    const tier1Id = await h.call(2, 'thoughtknot_propose_container', { title: 'Nope', id: 'private/secret' });
    assert.equal(tier1Id.result.isError, true);
    const tier1Child = await h.call(3, 'thoughtknot_propose_placements', {
      parent_id: 'ctr-off',
      placements: [{ child_id: 'private/x' }],
    });
    assert.equal(tier1Child.result.isError, true);

    const officialCtr = await h.call(4, 'thoughtknot_propose_container', {
      title: 'Fake Official',
      trust_status: 'official',
    });
    assert.equal(officialCtr.result.isError, true);
    const officialChild = await h.call(5, 'thoughtknot_propose_container', {
      title: 'Child Official',
      children: [{ child_id: 'n-dup', status: 'official' }],
    });
    assert.equal(officialChild.result.isError, true);
    const officialProp = await h.call(6, 'thoughtknot_propose_placements', {
      parent_id: 'ctr-off',
      placements: [{ child_id: 'n-dup', properties: { trust_status: 'official' } }],
    });
    assert.equal(officialProp.result.isError, true);

    const dup = await h.call(7, 'thoughtknot_propose_placements', {
      parent_id: 'ctr-off',
      placements: [{ child_id: 'n-dup' }, { child_id: 'n-dup' }],
    });
    assert.equal(dup.result.isError, true);
    assert.match(dup.result.content[0].text, /Duplicate/i);

    const demote = await h.call(8, 'thoughtknot_propose_container', {
      id: 'ctr-off',
      kind: 'page',
      title: 'Edited By AI',
      topic: 't1',
    });
    assert.equal(demote.result.isError, undefined);
    assert.equal(h.repo.getNode('ctr-off').trust_status, 'not checked');
    assert.equal(h.repo.getNode('ctr-off').verified_at, null);
  } finally {
    h.cleanup();
  }
});

test('an assistant can set the properties of its own place, but not the size that the user chose', async () => {
  const h = makeHarness('tk-ctr-size-');
  try {
    h.repo.createNode({ id: 'item', role: 'element', kind: 'note', title: 'Item', topic: 't1' });
    h.repo.createNode({ id: 'box', role: 'container', kind: 'note', title: 'Box', topic: 't1' });
    const put = (n, properties) =>
      h.call(n, 'thoughtknot_propose_placements', { parent_id: 'box', placements: [{ child_id: 'item', properties }] });
    const propsNow = () => {
      const [place] = listPlacements(h.coord.researchDb, { parentId: 'box' });
      return { place, props: JSON.parse(place.properties_json) };
    };
    await put(1, { mine: 1, look: { across: 12 } });
    assert.deepEqual([propsNow().props.mine, propsNow().props.look], [1, undefined]);
    const { place, props } = propsNow();
    const patch = { properties_json: { ...props, look: { across: 8 } }, col_span: 3, x: 300, y: 70, h: 90 };
    updatePlacement(h.coord.researchDb, place.id, place.rev, patch, { actorKind: 'human' });
    await put(2, { mine: 2, look: { across: 12 } });
    assert.deepEqual([propsNow().props.mine, propsNow().props.look], [2, { across: 8 }]);
    const { col_span: span, x, y, h: high } = propsNow().place;
    assert.deepEqual([span, x, y, high], [3, 300, 70, 90]);
  } finally {
    h.cleanup();
  }
});
