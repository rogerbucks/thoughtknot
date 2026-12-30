import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHotReloadDispatcher, createStudioMcpHandler, resolveMcpScope } from '../src/mcp-server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

let bumpCounter = 1;

function writeModule(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  const nextTime = new Date(Date.now() + bumpCounter++ * 2000);
  fs.utimesSync(filePath, nextTime, nextTime);
}

function makeTempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-tools-changed-'));
  const handlersPath = path.join(dir, 'mcp-handlers.mjs');
  const toolsPath = path.join(dir, 'tools.mjs');
  return { dir, handlersPath, toolsPath };
}

function writeHandlersFixture(handlersPath) {
  writeModule(
    handlersPath,
    [
      `import { TOOLS, LABEL } from './tools.mjs';`,
      `export function createStudioMcpHandler() {`,
      `  return {`,
      `    async handleRequest(msg) {`,
      `      if (msg.method === 'initialize') {`,
      `        return { jsonrpc: '2.0', id: msg.id, result: { capabilities: { tools: { listChanged: true } } } };`,
      `      }`,
      `      if (msg.method === 'tools/list') {`,
      `        return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } };`,
      `      }`,
      `      return { jsonrpc: '2.0', id: msg.id, result: { label: LABEL } };`,
      `    },`,
      `    close() {},`,
      `  };`,
      `}`,
      '',
    ].join('\n'),
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, { timeoutMs = 3000, stepMs = 20 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(stepMs);
  }
  return false;
}

test('initialize advertises capabilities.tools.listChanged and preserves resources per profile', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-init-caps-'));
  const trustedVault = path.join(tmpDir, 'trusted');
  const extVault = path.join(tmpDir, 'external');
  fs.mkdirSync(trustedVault, { recursive: true });
  fs.mkdirSync(extVault, { recursive: true });
  const trustedHandler = createStudioMcpHandler({
    vaultRoot: trustedVault,
    configPath: path.join(tmpDir, 'no-config.json'),
  });
  let extHandler;
  try {
    const trustedInit = await trustedHandler.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    assert.deepEqual(trustedInit.result.capabilities, { tools: { listChanged: true }, resources: {} });

    const extScope = resolveMcpScope({
      profile: 'external-research',
      topics: 'topic-a',
      vaultRoot: extVault,
      readOnly: true,
    });
    extHandler = createStudioMcpHandler({
      scope: extScope,
      vaultRoot: extVault,
      configPath: path.join(tmpDir, 'no-config.json'),
    });
    const extInit = await extHandler.handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    assert.deepEqual(extInit.result.capabilities, { tools: { listChanged: true } });
  } finally {
    extHandler?.close();
    trustedHandler.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('hot-reload emits zero notifications when tool names and schemas are unchanged', async () => {
  const { dir, handlersPath, toolsPath } = makeTempFixture();
  let notifications = 0;
  let dispatch;
  try {
    writeModule(
      toolsPath,
      [
        `export const LABEL = 'v1';`,
        `export const TOOLS = [{ name: 'alpha', inputSchema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } } } }];`,
        '',
      ].join('\n'),
    );
    writeHandlersFixture(handlersPath);

    dispatch = await createHotReloadDispatcher({
      handlersPath,
      srcDir: dir,
      onToolsChanged: () => {
        notifications += 1;
      },
    });
    await dispatch({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal((await dispatch({ jsonrpc: '2.0', id: 2, method: 'ping' })).result.label, 'v1');

    // Change non-tool label and reorder schema keys — digest remains identical.
    writeModule(
      toolsPath,
      [
        `export const LABEL = 'v2';`,
        `export const TOOLS = [{ name: 'alpha', inputSchema: { properties: { b: { type: 'number' }, a: { type: 'string' } }, type: 'object' } }];`,
        '',
      ].join('\n'),
    );
    assert.equal((await dispatch({ jsonrpc: '2.0', id: 3, method: 'ping' })).result.label, 'v2');
    assert.equal(notifications, 0);
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hot-reload suppresses notifications before initialize and emits once per change after initialize', async () => {
  const { dir, handlersPath, toolsPath } = makeTempFixture();
  let notifications = 0;
  let dispatch;
  try {
    writeModule(
      toolsPath,
      `export const LABEL = 'v1';\nexport const TOOLS = [{ name: 'alpha', inputSchema: { type: 'object' } }];\n`,
    );
    writeHandlersFixture(handlersPath);

    dispatch = await createHotReloadDispatcher({
      handlersPath,
      srcDir: dir,
      onToolsChanged: () => {
        notifications += 1;
      },
    });

    // Load v1, then change to v2 BEFORE initialize -> 0 notifications.
    assert.equal((await dispatch({ jsonrpc: '2.0', id: 1, method: 'ping' })).result.label, 'v1');
    writeModule(
      toolsPath,
      `export const LABEL = 'v2';\nexport const TOOLS = [{ name: 'alpha', inputSchema: { type: 'object' } }, { name: 'beta', inputSchema: { type: 'object' } }];\n`,
    );
    assert.equal((await dispatch({ jsonrpc: '2.0', id: 2, method: 'ping' })).result.label, 'v2');
    assert.equal(notifications, 0);

    // Initialize now succeeds.
    await dispatch({ jsonrpc: '2.0', id: 3, method: 'initialize', params: {} });
    assert.equal(notifications, 0);

    // Change schema after initialize -> emits once.
    writeModule(
      toolsPath,
      `export const LABEL = 'v3';\nexport const TOOLS = [{ name: 'alpha', inputSchema: { type: 'object', required: ['x'] } }, { name: 'beta', inputSchema: { type: 'object' } }];\n`,
    );
    assert.equal((await dispatch({ jsonrpc: '2.0', id: 4, method: 'ping' })).result.label, 'v3');
    assert.equal(notifications, 1);

    // Subsequent call with no further source change -> still 1.
    assert.equal((await dispatch({ jsonrpc: '2.0', id: 5, method: 'ping' })).result.label, 'v3');
    assert.equal(notifications, 1);
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('idle watchIntervalMs detects tool catalog changes and dispatch.close() stops watching cleanly', async () => {
  const { dir, handlersPath, toolsPath } = makeTempFixture();
  let notifications = 0;
  let dispatch;
  try {
    writeModule(
      toolsPath,
      `export const LABEL = 'v1';\nexport const TOOLS = [{ name: 'alpha', inputSchema: { type: 'object' } }];\n`,
    );
    writeHandlersFixture(handlersPath);

    dispatch = await createHotReloadDispatcher({
      handlersPath,
      srcDir: dir,
      watchIntervalMs: 25,
      onToolsChanged: () => {
        notifications += 1;
      },
    });
    await dispatch({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(notifications, 0);

    writeModule(
      toolsPath,
      `export const LABEL = 'v2';\nexport const TOOLS = [{ name: 'alpha', inputSchema: { type: 'object' } }, { name: 'gamma', inputSchema: { type: 'object' } }];\n`,
    );
    const detected = await waitFor(() => notifications === 1);
    assert.equal(detected, true, 'Expected idle watcher to detect tool change and emit notification');

    // Close stops the watcher cleanly and prevents further notifications.
    dispatch.close();
    dispatch.close();
    writeModule(
      toolsPath,
      `export const LABEL = 'v3';\nexport const TOOLS = [{ name: 'delta', inputSchema: { type: 'object' } }];\n`,
    );
    await sleep(100);
    assert.equal(notifications, 1);
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
