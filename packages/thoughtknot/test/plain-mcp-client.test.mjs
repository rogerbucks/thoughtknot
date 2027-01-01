// proves: storage_contract
// ThoughtKnot without Antigravity: a plain MCP client over stdio, then the web app on the same vault.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import vm from 'node:vm';
import { createStudioServer } from '../src/server.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const PKG = path.resolve(import.meta.dirname, '..');
const KEY = crypto.randomBytes(32).toString('hex');

/** The smallest MCP client: JSON lines over stdio, no UI capability and no host-specific fields. */
function connectPlainClient(t, { vaultRoot, configDir }) {
  const child = spawn(process.execPath, [path.join(PKG, 'src', 'mcp-server.mjs')], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...process.env,
      THOUGHTKNOT_VAULT_ROOT: vaultRoot,
      THOUGHTKNOT_CONFIG_DIR: configDir,
      THOUGHTKNOT_RESEARCH_KEY: KEY,
      THOUGHTKNOT_STORAGE_ENGINE: 'sqlite',
      THOUGHTKNOT_MCP_WATCH: '0',
    },
  });
  const exited = new Promise((done) => child.once('exit', done));
  t.after(() => child.kill());
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const request = async (method, params) => {
    id += 1;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    for (;;) {
      const { value, done } = await lines.next();
      if (done) throw new Error('The MCP server stopped.');
      const msg = JSON.parse(value);
      if (msg.id === id) return msg.result ?? assert.fail(JSON.stringify(msg.error));
    }
  };
  const call = async (name, args) => {
    const result = await request('tools/call', { name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    assert.ok(
      result.content.some((c) => c.type === 'text' && c.text),
      `${name} must answer in plain text too`,
    );
    return result.structuredContent;
  };
  const close = () => {
    child.stdin.end();
    return exited;
  };
  return { request, call, close };
}

test('a plain MCP client searches, reads and proposes, and the web app shows the note for review', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-plain-client-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dirs = { vaultRoot: path.join(dir, 'vault'), configDir: path.join(dir, 'config') };

  const client = connectPlainClient(t, dirs);
  await client.request('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'plain-client', version: '1.0.0' },
  });
  const { tools } = await client.request('tools/list', {});
  const jobs = ['thoughtknot_search', 'thoughtknot_get', 'thoughtknot_propose_note'];
  for (const name of jobs) {
    const tool = tools.find((x) => x.name === name);
    assert.ok(tool && !tool._meta?.ui?.visibility, `${name} must be open to any MCP client`);
  }
  await client.call('thoughtknot_propose_note', {
    id: 'plain-1',
    name: 'Kookaburra survey',
    topic: 'birds',
    note: 'Counted seven kookaburras at dawn.',
  });
  assert.match(JSON.stringify(await client.call('thoughtknot_search', { query: 'kookaburras' })), /plain-1/);
  const read = await client.call('thoughtknot_get', { collection: 'items', id: 'plain-1' });
  assert.equal(read.record.trust_status, 'not checked');
  await client.close();

  const app = createStudioServer({ spaces: null, ...dirs, researchKeyHex: KEY, dbPollMs: 60_000 });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  t.after(() => {
    app.server.closeAllConnections();
    return new Promise((done) => app.server.close(done));
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: app.accessSecret }),
  });
  const headers = { cookie: login.headers.get('set-cookie').split(';')[0] };
  const get = async (route) => (await fetch(base + route, { headers })).json();
  const { records } = await get('/api/zones/research/collections/items');
  assert.match(JSON.stringify(await get('/api/zones/research/search?q=kookaburras')), /plain-1/);

  // The same review inbox module that both apps load.
  const sandbox = { window: { ...PAGE_WORDS }, document: {}, URL };
  vm.runInNewContext(fs.readFileSync(path.join(PKG, 'web', 'mm-review-inbox.js'), 'utf8'), sandbox);
  const inbox = sandbox.window.__TK_REVIEW_INBOX__.computeInboxSummary({ items: records });
  assert.ok(inbox.needsCheck.some((entry) => (entry.rec || entry).id === 'plain-1'));
});
