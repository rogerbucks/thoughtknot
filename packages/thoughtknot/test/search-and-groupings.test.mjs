// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';
import { evaluateFocusFilter } from '../web/focus-filter.js';
import {
  getGroupingMemberSet,
  listGroupingsFromState,
  renderResearchGroupingsBar,
} from '../web/research-groupings-ui.js';
import { evaluateClientSearch, renderSearchFilterBar } from '../web/search-filter-ui.js';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startTestServer() {
  const dir = makeTmpDir('tk-search-groupings-');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'search-groupings-secret-0123456789';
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
    value: '',
    type: '',
    placeholder: '',
    title: '',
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

const fakeDoc = { createElement: (tag) => makeEl(tag) };

test('#3118 HTTP: /api/core/research/search supports case sensitivity, element-type, field params & Focus Filter awareness', async () => {
  const srv = await startTestServer();
  try {
    const auth = await login(srv.baseUrl, srv.accessSecret);
    const makeNode = (body) => reqJson(srv.baseUrl, '/api/core/research/nodes', { method: 'POST', body, ...auth });

    const n1 = await makeNode({
      id: 's-note-alpha',
      role: 'element',
      kind: 'note',
      title: 'Alpha Strategy Brief',
      topic: 'energy',
      content_json: { text: 'Contains uppercase ALPHA token' },
      properties_json: { owner: 'Alice' },
    });
    assert.equal(n1.status, 201);

    const n2 = await makeNode({
      id: 's-risk-alpha',
      role: 'element',
      kind: 'risk',
      title: 'alpha supply risk',
      topic: 'finance',
      content_json: { text: 'lowercase alpha only' },
    });
    assert.equal(n2.status, 201);

    const n3 = await makeNode({
      id: 's-comment-beta',
      role: 'element',
      kind: 'comment',
      title: 'Review Comment',
      topic: 'energy',
      content_json: { text: 'Mentions Alpha in body only' },
    });
    assert.equal(n3.status, 201);

    // Default case-insensitive search finds all 3
    const ci = await reqJson(srv.baseUrl, '/api/core/research/search?q=ALPHA', auth);
    assert.equal(ci.status, 200);
    assert.equal(ci.data.case_sensitive, false);
    assert.equal(ci.data.count, 3);

    // Case-sensitive search matches only exact 'ALPHA'
    const cs = await reqJson(srv.baseUrl, '/api/core/research/search?q=ALPHA&case_sensitive=true', auth);
    assert.equal(cs.status, 200);
    assert.equal(cs.data.case_sensitive, true);
    assert.deepEqual(
      cs.data.results.map((r) => r.id),
      ['s-note-alpha'],
    );

    // Element-type filter restricts to risk & comment
    const byKind = await reqJson(srv.baseUrl, '/api/core/research/search?q=alpha&kinds=risk,comment', auth);
    assert.equal(byKind.status, 200);
    assert.deepEqual(byKind.data.results.map((r) => r.id).sort(), ['s-comment-beta', 's-risk-alpha']);

    // Field parameter restricts to title only (excludes s-comment-beta which only has Alpha in body)
    const titleOnly = await reqJson(srv.baseUrl, '/api/core/research/search?q=alpha&fields=title', auth);
    assert.equal(titleOnly.status, 200);
    assert.deepEqual(titleOnly.data.results.map((r) => r.id).sort(), ['s-note-alpha', 's-risk-alpha']);

    // Focus Filter awareness via POST /search reports focus_constrained and total_before_focus
    const focused = await reqJson(srv.baseUrl, '/api/core/research/search', {
      method: 'POST',
      body: { q: 'alpha', focus_filter: { topic: 'energy', hops: 0 } },
      ...auth,
    });
    assert.equal(focused.status, 200);
    assert.equal(focused.data.focus_constrained, true);
    assert.equal(focused.data.total_before_focus, 3);
    assert.equal(focused.data.count, 2);
    assert.deepEqual(focused.data.results.map((r) => r.id).sort(), ['s-comment-beta', 's-note-alpha']);
  } finally {
    await srv.close();
  }
});

test('#3119 HTTP: Research Groupings non-destructive membership, scoped search, annotations & paused_linked protection', async () => {
  const srv = await startTestServer();
  try {
    const auth = await login(srv.baseUrl, srv.accessSecret);
    const makeNode = (body) => reqJson(srv.baseUrl, '/api/core/research/nodes', { method: 'POST', body, ...auth });

    await makeNode({ id: 'home-page', role: 'container', kind: 'page', title: 'Home Page', topic: 'research' });
    await makeNode({
      id: 'item-a',
      role: 'element',
      kind: 'note',
      title: 'Solar Evidence',
      topic: 'research',
      content_json: { text: 'Grid storage benchmark' },
    });
    await makeNode({
      id: 'item-b',
      role: 'element',
      kind: 'reference',
      title: 'IEA Report 2026',
      topic: 'research',
      content_json: { text: 'Solar capacity' },
    });
    // Ephemeral scratch surface bundled into the grouping
    await makeNode({
      id: 'eph-scratch',
      role: 'container',
      kind: 'canvas',
      title: 'Scratchpad',
      topic: 'research',
      persistence: 'ephemeral',
      bin_state: 'open',
    });

    // Place item-a in home-page first
    const pHome = await reqJson(srv.baseUrl, '/api/core/research/placements', {
      method: 'POST',
      body: { parent_id: 'home-page', child_id: 'item-a', order_idx: 0 },
      ...auth,
    });
    assert.equal(pHome.status, 201);

    // Create ad-hoc grouping bundling item-a and eph-scratch
    const created = await reqJson(srv.baseUrl, '/api/core/research/groupings', {
      method: 'POST',
      body: { title: 'Solar Deep Dive', persistence: 'ephemeral', member_ids: ['item-a', 'eph-scratch'] },
      ...auth,
    });
    assert.equal(created.status, 201);
    const gid = created.data.grouping.id;
    assert.equal(created.data.grouping.kind, 'grouping');
    assert.equal(created.data.grouping.persistence, 'ephemeral');
    assert.equal(created.data.grouping.member_count, 2);

    // Add item-b non-destructively
    const added = await reqJson(srv.baseUrl, `/api/core/research/groupings/${gid}/members`, {
      method: 'POST',
      body: { member_ids: ['item-b', 'item-a'] },
      ...auth,
    });
    assert.equal(added.status, 200);
    assert.equal(added.data.member_count, 3);

    // Search scoped specifically to this grouping
    const scopedSearch = await reqJson(srv.baseUrl, `/api/core/research/search?q=Solar&grouping_id=${gid}`, auth);
    assert.equal(scopedSearch.status, 200);
    assert.equal(scopedSearch.data.grouping_id, gid);
    assert.deepEqual(scopedSearch.data.results.map((r) => r.id).sort(), ['item-a', 'item-b']);

    // Annotate the grouping
    const ann = await reqJson(srv.baseUrl, `/api/core/research/groupings/${gid}/annotations`, {
      method: 'POST',
      body: { text: 'Need cost per kWh cross-check' },
      ...auth,
    });
    assert.equal(ann.status, 201);
    assert.equal(ann.data.edge.kind, 'annotates');
    assert.equal(ann.data.edge.to_id, gid);

    // Promote grouping to saved -> Medium-reference protection pauses eph-scratch as paused_linked!
    const saved = await reqJson(srv.baseUrl, `/api/core/research/groupings/${gid}/save`, {
      method: 'POST',
      body: { expected_rev: created.data.grouping.rev },
      ...auth,
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.grouping.persistence, 'saved');

    // Close eph-scratch and run ephemeral sweep -> should become paused_linked instead of expiring
    const closed = await reqJson(srv.baseUrl, '/api/core/research/surfaces/close', {
      method: 'POST',
      body: { table: 'nodes', id: 'eph-scratch', now: '2026-01-01T00:00:00.000Z' },
      ...auth,
    });
    assert.equal(closed.status, 200);

    const sweep = await reqJson(srv.baseUrl, '/api/core/research/surfaces/prune', {
      method: 'POST',
      body: { now: '2026-03-01T00:00:00.000Z' },
      ...auth,
    });
    assert.equal(sweep.status, 200);
    assert.ok(sweep.data.pausedNodes.some((p) => p.id === 'eph-scratch' && p.reason === 'in_saved_grouping'));
    assert.ok(!sweep.data.prunedNodes.includes('eph-scratch'));

    // Removing item-a from grouping does NOT delete item-a or its placement in home-page
    const rm = await reqJson(srv.baseUrl, `/api/core/research/groupings/${gid}/members/item-a`, {
      method: 'DELETE',
      ...auth,
    });
    assert.equal(rm.status, 200);
    assert.equal(rm.data.member_count, 2);

    const stillExists = await reqJson(srv.baseUrl, '/api/core/research/nodes/item-a', auth);
    assert.equal(stillExists.status, 200);
    const homePlaces = await reqJson(srv.baseUrl, '/api/core/research/placements?parent_id=home-page', auth);
    assert.equal(homePlaces.data.placements.length, 1);

    // Grouping detail returns members + annotations
    const detail = await reqJson(srv.baseUrl, `/api/core/research/groupings/${gid}`, auth);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.annotations.length, 1);
  } finally {
    await srv.close();
  }
});

test('#3118 & #3119 UI: zero-dependency search filter bar & research groupings bar', () => {
  const nodes = [
    { id: 'n1', role: 'element', kind: 'note', title: 'Alpha Plan', topic: 'energy', content_json: '{"text":"CAPS"}' },
    { id: 'n2', role: 'element', kind: 'risk', title: 'alpha risk', topic: 'finance', content_json: '{"text":"low"}' },
    { id: 'g1', role: 'container', kind: 'grouping', title: 'Energy Set', topic: 'energy', persistence: 'ephemeral' },
  ];
  const placements = [{ id: 'p1', parent_id: 'g1', child_id: 'n1' }];

  const focusEval = evaluateFocusFilter({ nodes, edges: [], placements, filter: { topic: 'energy', hops: 0 } });
  const eval1 = evaluateClientSearch({
    nodes,
    params: { q: 'Alpha', caseSensitive: true, kinds: ['note'] },
    focusEvaluation: focusEval,
    groupingMemberIds: getGroupingMemberSet('g1', placements),
  });
  assert.equal(eval1.count, 1);
  assert.equal(eval1.focusConstrained, true);
  assert.equal(eval1.groupingScoped, true);

  let updatedParams = null;
  const searchHost = makeEl('div');
  renderSearchFilterBar({
    doc: fakeDoc,
    targetEl: searchHost,
    params: { q: 'Alpha', caseSensitive: false, expanded: true },
    evaluation: eval1,
    activeGrouping: nodes[2],
    callbacks: { onChangeParams: (p) => (updatedParams = p) },
  });
  const caseBtn = searchHost.findAll((el) => el.className.includes('tk-case-toggle'))[0];
  assert.ok(caseBtn);
  caseBtn.onclick();
  assert.equal(updatedParams.caseSensitive, true);

  const focusBadge = searchHost.findAll((el) => el.className.includes('tk-search-focus-badge'))[0];
  assert.ok(focusBadge.textContent.includes('Constrained by Focus Filter'));

  const groupings = listGroupingsFromState(nodes, placements);
  assert.equal(groupings.length, 1);
  assert.equal(groupings[0].member_count, 1);

  let savedCalled = null;
  let annotatedText = null;
  const grpHost = makeEl('div');
  renderResearchGroupingsBar({
    doc: fakeDoc,
    targetEl: grpHost,
    groupings,
    activeGroupingId: 'g1',
    selectedNode: nodes[1],
    callbacks: {
      onSaveGrouping: (g) => (savedCalled = g.id),
      onAnnotateGrouping: (_gid, txt) => (annotatedText = txt),
    },
  });
  const saveBtn = grpHost.findAll((el) => el.textContent === 'Save Set')[0];
  assert.ok(saveBtn);
  saveBtn.onclick();
  assert.equal(savedCalled, 'g1');

  const annInput = grpHost.findAll((el) => el.attrs?.['aria-label'] === 'Add grouping annotation')[0];
  annInput.value = 'Check baseline';
  annInput.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.equal(annotatedText, 'Check baseline');
});
