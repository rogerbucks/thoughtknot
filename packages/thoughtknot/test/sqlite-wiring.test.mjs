// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { createStudioServer } from '../src/server.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const INTAKE_CLI = path.resolve(THIS_DIR, '../src/intake.mjs');
const TEST_KEY = crypto.randomBytes(32).toString('hex');

function dispatch(server, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const rawBody = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.headers = {
      host: '127.0.0.1:8787',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    const chunks = [];
    res.setHeader = (k, v) => {
      res.headers[k.toLowerCase()] = v;
    };
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) res.headers[k.toLowerCase()] = v;
      return res;
    };
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text || '{}') });
    };
    server.emit('request', req, res);
  });
}

function attachSseClient(server, cookie) {
  const req = new EventEmitter();
  req.method = 'GET';
  req.url = '/api/events';
  req.headers = { host: '127.0.0.1:8787', cookie };
  const events = [];
  const waiters = [];
  const res = {
    writeHead() {},
    write(chunk) {
      const str = String(chunk);
      for (const line of str.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const evt = JSON.parse(line.slice(6));
        events.push(evt);
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          if (waiters[i].pred(evt)) {
            waiters[i].resolve(evt);
            waiters.splice(i, 1);
          }
        }
      }
      return true;
    },
    end() {},
  };
  server.emit('request', req, res);
  return {
    events,
    waitFor(pred, timeoutMs = 2000) {
      const existing = events.find(pred);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for SSE event')), timeoutMs);
        waiters.push({
          pred,
          resolve: (evt) => {
            clearTimeout(timer);
            resolve(evt);
          },
        });
      });
    },
    disconnect() {
      req.emit('close');
    },
  };
}

test('Tier 2 research.sqlite replaces :8788 proxy, supports CRUD+backup, and pushes SSE on MCP & CLI commits', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-wire-t2-'));
  const { server, accessSecret } = createStudioServer({
    spaces: null,
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    researchKeyHex: TEST_KEY,
    dbPollMs: 30,
    autoLockMs: 0,
  });
  const mcp = createStudioMcpHandler({
    vaultRoot: dir,
    configPath: path.join(dir, '.cfg', 'thoughtknot.json'),
    researchKeyHex: TEST_KEY,
  });

  try {
    const login = await dispatch(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const { csrf } = login.json();
    const authed = { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' };

    // 0. A change in one window is told to the others: which vault and from which browser, and nothing of what it was.
    const other = attachSseClient(server, cookie);
    const sent = await dispatch(server, {
      method: 'POST',
      url: '/api/core/research/nodes?by=browser-one',
      headers: authed,
      body: { id: 'told', role: 'element', kind: 'note', title: 'Not told', topic: 'garden' },
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.json()));
    await dispatch(server, { url: '/api/core/research/nodes/told', headers: { cookie } });
    const told = other.events.filter(({ type }) => type === 'notes_changed');
    assert.deepEqual(told, [{ type: 'notes_changed', zone: 'research', by: 'browser-one' }]);
    other.disconnect();

    // 1. /api/sqlcipher/* works natively on research.sqlite without any :8788 daemon.
    const caps = await dispatch(server, { url: '/api/sqlcipher/capabilities', headers: { cookie } });
    assert.equal(caps.status, 200);
    assert.equal(caps.json().adapter, 'sqlite3mc');

    const created = await dispatch(server, {
      method: 'POST',
      url: '/api/sqlcipher/stores/goals/items',
      headers: authed,
      body: { payload: { id: 'goal-1', title: 'Retire Legacy Proxy' } },
    });
    assert.equal(created.status, 201);
    const etag = created.json().etag;
    assert.equal(etag, 'rev:1');

    const patched = await dispatch(server, {
      method: 'PATCH',
      url: '/api/sqlcipher/stores/goals/items/goal-1',
      headers: authed,
      body: { patch: { title: 'Retire Legacy Proxy v2' }, expectedEtag: etag },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json().etag, 'rev:2');

    // 2. Attach SSE client; commit from separate MCP handler triggers PRAGMA data_version SSE refresh.
    const sse = attachSseClient(server, cookie);
    const mcpSave = await mcp.handleRequest({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_app_save',
        arguments: { collection: 'goals', record: { id: 'goal-mcp', title: 'From Separate MCP' } },
      },
    });
    assert.equal(mcpSave.result.isError, undefined);
    const sseEvt1 = await sse.waitFor((e) => e.type === 'external_change' && e.zone === 'research');
    assert.ok(sseEvt1.changeSeq >= 1);

    // 3. Commit from separate intake-cli.mjs OS process triggers another PRAGMA data_version SSE refresh.
    const inboxDir = path.join(dir, 'research', 'inbox');
    fs.mkdirSync(inboxDir, { recursive: true });
    fs.writeFileSync(path.join(inboxDir, 'signal.md'), '# External CLI Note\nCross-process WAL signal.\n', 'utf8');
    const prevSeq = sseEvt1.changeSeq;
    execFileSync(process.execPath, [INTAKE_CLI, '--vault', dir, '--zone', 'research', '--once', '--json'], {
      env: { ...process.env, THOUGHTKNOT_RESEARCH_KEY: TEST_KEY },
      encoding: 'utf8',
    });
    const sseEvt2 = await sse.waitFor((e) => e.type === 'external_change' && e.changeSeq > prevSeq);
    assert.ok(sseEvt2.changeSeq > prevSeq);
    sse.disconnect();

    // 4. Native MCP backup tools work without :8788 daemon.
    const bkpNow = await mcp.handleRequest({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'thoughtknot_backup_now', arguments: {} },
    });
    assert.equal(bkpNow.result.isError, undefined);
    assert.equal(bkpNow.result.structuredContent.backupStatus.count, 1);
  } finally {
    mcp.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tier 1 private.sqlite is server-exclusive, checkpoints + zeroizes sidecars on Lock Now, and MCP refuses Tier 1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-wire-t1-'));
  const { server, coordinator, accessSecret } = createStudioServer({
    spaces: null,
    vaultRoot: dir,
    configDir: path.join(dir, '.cfg'),
    researchKeyHex: TEST_KEY,
    dbPollMs: 0,
    autoLockMs: 0,
  });
  const mcp = createStudioMcpHandler({
    vaultRoot: dir,
    configPath: path.join(dir, '.cfg', 'thoughtknot.json'),
    researchKeyHex: TEST_KEY,
  });

  try {
    const login = await dispatch(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const { csrf } = login.json();
    const authed = { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' };

    // Init private vault -> server opens private.sqlite.
    const initRes = await dispatch(server, {
      method: 'POST',
      url: '/api/host/vault/init',
      headers: authed,
      body: { passphrase: 'tier1-server-only-passphrase-14' },
    });
    assert.equal(initRes.status, 200);
    assert.equal(coordinator.privateDb?.isOpen(), true);

    // Save a private record -> mirrored into encrypted private.sqlite.
    const putRes = await dispatch(server, {
      method: 'PUT',
      url: '/api/zones/private/collections/topics/priv-1',
      headers: authed,
      body: { name: 'Server Owned Private Topic', rev: 1 },
    });
    assert.equal(putRes.status, 200);
    assert.ok(coordinator.privateRepo.getNode('priv-1'));

    // MCP coordinator refuses opening private.sqlite fail-closed.
    const mcpCoord = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'mcp', keyHex: TEST_KEY });
    try {
      assert.throws(() => mcpCoord.openPrivate({}), /exclusively by server\.mjs/);
    } finally {
      mcpCoord.close();
    }
    const mcpPrivRefusal = await mcp.handleRequest({
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: { name: 'thoughtknot_list', arguments: { zone: 'private', collection: 'topics' } },
    });
    assert.equal(mcpPrivRefusal.error.code, -32602);

    // Lock Now -> private.sqlite closed, checkpointed, and -wal/-shm sidecars zeroized & removed.
    const lockRes = await dispatch(server, { method: 'POST', url: '/api/host/vault/lock', headers: authed });
    assert.equal(lockRes.status, 200);
    assert.equal(coordinator.privateDb, null);
    assert.equal(fs.existsSync(path.join(dir, 'private.sqlite-wal')), false);
    assert.equal(fs.existsSync(path.join(dir, 'private.sqlite-shm')), false);
    const rawDb = fs.readFileSync(path.join(dir, 'private.sqlite'));
    assert.equal(rawDb.includes(Buffer.from('Server Owned Private Topic')), false);
  } finally {
    mcp.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
