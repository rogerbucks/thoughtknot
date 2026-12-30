// End-to-end stdio JSON-RPC test spawning src/mcp-server.mjs as a real subprocess in an isolated temp vault.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const MCP_SERVER_PATH = path.resolve(import.meta.dirname, '..', 'src', 'mcp-server.mjs');

function startMcpSubprocess({ vaultRoot, configDir }) {
  const child = spawn(process.execPath, [MCP_SERVER_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      THOUGHTKNOT_DISABLE_KEYCHAIN: '1',
      THOUGHTKNOT_VAULT_ROOT: vaultRoot,
      THOUGHTKNOT_CONFIG_DIR: configDir,
      THOUGHTKNOT_CONFIG_PATH: path.join(configDir, 'thoughtknot.json'),
      THOUGHTKNOT_SQLCIPHER_URL: '',
      THOUGHTKNOT_SQLCIPHER_TOKEN: '',
      THOUGHTKNOT_RESEARCH_KEY: '',
      THOUGHTKNOT_STORAGE_ENGINE: '',
    },
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });

  const pending = new Map();
  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      waiter.resolve(msg);
    }
  });
  child.on('exit', (code, signal) => {
    for (const waiter of pending.values()) {
      waiter.reject(new Error(`MCP server exited early (code=${code}, signal=${signal}): ${stderr}`));
    }
    pending.clear();
  });

  const send = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
  const request = (msg, timeoutMs = 10_000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(msg.id);
        reject(new Error(`Timed out waiting for JSON-RPC response id=${msg.id}; stderr=${stderr}`));
      }, timeoutMs);
      pending.set(msg.id, {
        resolve: (resp) => {
          clearTimeout(timer);
          resolve(resp);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      send(msg);
    });

  const shutdown = async () => {
    rl.close();
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
    child.stdin.end();
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    }, 3000);
    timer.unref?.();
    const result = await exited;
    clearTimeout(timer);
    return result;
  };

  return { child, send, request, shutdown, getStderr: () => stderr };
}

test('mcp-server.mjs responds to initialize, tools/list, thoughtknot_list_types, and thoughtknot_list over stdio and exits cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-stdio-e2e-'));
  const vaultRoot = path.join(tmpDir, 'vault');
  const configDir = path.join(tmpDir, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });

  const proc = startMcpSubprocess({ vaultRoot, configDir });
  try {
    // 1. initialize
    const initRes = await proc.request({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'stdio-e2e', version: '1.0' } },
    });
    assert.equal(initRes.jsonrpc, '2.0');
    assert.equal(initRes.id, 1);
    assert.equal(initRes.error, undefined);
    assert.equal(initRes.result?.serverInfo?.name, 'thoughtknot');
    assert.ok(initRes.result?.capabilities?.tools);

    // 2. notifications/initialized (no response expected)
    proc.send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });

    // 3. tools/list
    const toolsRes = await proc.request({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    assert.equal(toolsRes.jsonrpc, '2.0');
    assert.equal(toolsRes.id, 2);
    assert.equal(toolsRes.error, undefined);
    const tools = toolsRes.result?.tools;
    assert.ok(Array.isArray(tools) && tools.length > 0, 'Expected non-empty tools list');
    const toolNames = new Set(tools.map((t) => t.name));
    for (const expected of ['thoughtknot_list_types', 'thoughtknot_list', 'thoughtknot_app_snapshot']) {
      assert.ok(toolNames.has(expected), `Missing expected tool: ${expected}`);
    }

    // 4. thoughtknot_list_types (assert on stable structuredContent shape)
    const typesRes = await proc.request({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'thoughtknot_list_types', arguments: {} },
    });
    assert.equal(typesRes.jsonrpc, '2.0');
    assert.equal(typesRes.id, 3);
    assert.equal(typesRes.error, undefined);
    assert.equal(typesRes.result?.isError, undefined);
    const typesSc = typesRes.result?.structuredContent;
    assert.ok(Array.isArray(typesSc?.types) && typesSc.types.length > 0, 'Expected structuredContent.types array');

    // 5. thoughtknot_list (assert on stable structuredContent shape)
    const listRes = await proc.request({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'thoughtknot_list', arguments: { collection: 'goals' } },
    });
    assert.equal(listRes.jsonrpc, '2.0');
    assert.equal(listRes.id, 4);
    assert.equal(listRes.error, undefined);
    assert.equal(listRes.result?.isError, undefined);
    const listSc = listRes.result?.structuredContent;
    assert.equal(listSc?.zone, 'research');
    assert.equal(listSc?.collection, 'goals');
    assert.ok(Array.isArray(listSc?.records), 'Expected structuredContent.records array');
    assert.equal(proc.getStderr(), '', `Unexpected stderr output: ${proc.getStderr()}`);
  } finally {
    await proc.shutdown();
    assert.ok(proc.child.exitCode !== null || proc.child.signalCode !== null, 'MCP subprocess must exit cleanly');
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tmpDir), false, 'Temp vault directory must be cleaned up');
  }
});
