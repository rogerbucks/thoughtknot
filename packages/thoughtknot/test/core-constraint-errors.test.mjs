// Requirements: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { translateSqliteConstraintError } from '../src/core-constraints.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

async function startTestServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-constraints-'));
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const accessSecret = 'constraints-test-secret-012345';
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

async function reqJson(baseUrl, pathname, { method = 'POST', body, cookie, csrf } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  if (csrf) headers['x-thoughtknot-csrf'] = csrf;
  const r = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

test('translateSqliteConstraintError maps SQLite constraint codes cleanly without leaking internals', () => {
  const fk = translateSqliteConstraintError({
    code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
    message: 'FOREIGN KEY constraint failed',
  });
  assert.equal(fk.code, 'not_found');

  const uniq = translateSqliteConstraintError({
    code: 'SQLITE_CONSTRAINT_UNIQUE',
    message: 'UNIQUE constraint failed: nodes.id',
  });
  assert.equal(uniq.code, 'already_exists');
  assert.doesNotMatch(uniq.message, /nodes\.id/);

  const pk = translateSqliteConstraintError({
    code: 'SQLITE_CONSTRAINT_PRIMARYKEY',
    message: 'UNIQUE constraint failed: nodes.id',
  });
  assert.equal(pk.code, 'already_exists');

  for (const code of [
    'SQLITE_CONSTRAINT_CHECK',
    'SQLITE_CONSTRAINT_NOTNULL',
    'SQLITE_CONSTRAINT_DATATYPE',
    'SQLITE_CONSTRAINT_TRIGGER',
  ]) {
    const mapped = translateSqliteConstraintError({ code, message: 'internal detail' });
    assert.equal(mapped.code, 'schema');
    assert.doesNotMatch(mapped.message, /internal detail/);
  }

  assert.equal(translateSqliteConstraintError({ code: 'SQLITE_BUSY', message: 'database is locked' }), null);
  assert.equal(translateSqliteConstraintError(new Error('boom')), null);
});

test('/api/core/research/nodes rejects invalid enums, required fields, and bad patches with 400', async () => {
  const env = await startTestServer();
  try {
    const { cookie, csrf } = await login(env.baseUrl, env.accessSecret);
    const post = (p, body) => reqJson(env.baseUrl, p, { method: 'POST', body, cookie, csrf });
    const patch = (p, body) => reqJson(env.baseUrl, p, { method: 'PATCH', body, cookie, csrf });

    const badNodes = [
      { role: 'bogus_role', kind: 'text', topic: 't1' },
      { role: 'element', kind: 'text', topic: 't1', persistence: 'ephemeral' },
      { role: 'element', kind: '', topic: 't1' },
      { role: 'element', topic: 't1' },
      { role: 'element', kind: 'text', topic: '   ' },
      { role: 'element', kind: 'text' },
      { role: 'element', kind: 'text', topic: 't1', lifecycle_status: 'invalid' },
      { role: 'element', kind: 'text', topic: 't1', bin_state: 'gone' },
      { role: 'element', kind: 'text', topic: 't1', default_chrome: 'fancy' },
      { role: 'element', kind: 'text', topic: 't1', nesting_style: 'nested' },
      { role: 'element', kind: 'text', topic: 't1', inspector_binding: 'other' },
      { role: 'element', kind: 'text', topic: 't1', query_grammar: 'sql' },
    ];
    for (const payload of badNodes) {
      const res = await post('/api/core/research/nodes', payload);
      assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(payload)}, got ${res.status}`);
      assert.equal(res.data.code, 'schema');
    }

    const nRes = await post('/api/core/research/nodes', {
      id: 'n-child',
      role: 'element',
      kind: 'text',
      title: 'Child',
      topic: 't1',
    });
    assert.equal(nRes.status, 201);

    const badPatches = [{ lifecycle_status: 'nope' }, { persistence: 'ephemeral' }, { topic: '' }];
    for (const p of badPatches) {
      const res = await patch('/api/core/research/nodes/n-child', { expected_rev: 1, patch: p });
      assert.equal(res.status, 400);
    }

    const dup = await post('/api/core/research/nodes', {
      id: 'n-child',
      role: 'element',
      kind: 'text',
      title: 'Duplicate',
      topic: 't1',
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'already_exists');
  } finally {
    await env.close();
  }
});

test('/api/core/research/* maps FK, check, and snapshot failures to 400/404 and allows valid creates', async () => {
  const env = await startTestServer();
  try {
    const { cookie, csrf } = await login(env.baseUrl, env.accessSecret);
    const post = (p, body) => reqJson(env.baseUrl, p, { method: 'POST', body, cookie, csrf });

    assert.equal(
      (await post('/api/core/research/nodes', { id: 'c-root', role: 'container', kind: 'map', topic: 't1' })).status,
      201,
    );
    assert.equal(
      (await post('/api/core/research/nodes', { id: 'n-child', role: 'element', kind: 'text', topic: 't1' })).status,
      201,
    );

    assert.equal((await post('/api/core/research/edges', { to_id: 'n-child', kind: 'rel' })).status, 400);
    assert.equal((await post('/api/core/research/edges', { from_id: 'c-root', kind: 'rel' })).status, 400);
    assert.equal(
      (await post('/api/core/research/edges', { from_id: 'missing-from', to_id: 'n-child', kind: 'rel' })).status,
      404,
    );
    assert.equal(
      (await post('/api/core/research/edges', { from_id: 'c-root', to_id: 'missing-to', kind: 'rel' })).status,
      404,
    );

    assert.equal((await post('/api/core/research/placements', { child_id: 'n-child' })).status, 400);
    assert.equal((await post('/api/core/research/placements', { parent_id: 'c-root' })).status, 400);
    assert.equal(
      (await post('/api/core/research/placements', { parent_id: 'missing-p', child_id: 'n-child' })).status,
      404,
    );
    assert.equal(
      (await post('/api/core/research/placements', { parent_id: 'c-root', child_id: 'missing-c' })).status,
      404,
    );

    assert.equal((await post('/api/core/research/snapshots', {})).status, 400);
    assert.equal((await post('/api/core/research/snapshots', { root_node_id: 'missing-root' })).status, 404);
    assert.equal(
      (await post('/api/core/research/snapshots', { root_node_id: 'missing-root', payload: { ok: true } })).status,
      404,
    );

    const badEdgeCheck = await post('/api/core/research/edges', {
      from_id: 'c-root',
      to_id: 'n-child',
      kind: 'rel',
      direction_mode: 'sideways',
    });
    assert.equal(badEdgeCheck.status, 400);
    assert.equal(badEdgeCheck.data.code, 'schema');
    assert.doesNotMatch(badEdgeCheck.data.error, /CHECK constraint/i);

    assert.equal(
      (await post('/api/core/research/edges', { id: 'e-ok', from_id: 'c-root', to_id: 'n-child', kind: 'rel' })).status,
      201,
    );
    assert.equal(
      (await post('/api/core/research/placements', { id: 'p-ok', parent_id: 'c-root', child_id: 'n-child' })).status,
      201,
    );
    assert.equal(
      (await post('/api/core/research/snapshots', { id: 's-ok', root_node_id: 'c-root', payload: { nodes: [] } }))
        .status,
      201,
    );
  } finally {
    await env.close();
  }
});
