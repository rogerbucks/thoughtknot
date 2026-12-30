import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHotReloadDispatcher } from '../src/mcp-server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

let bumpCounter = 1;

function writeModule(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  const nextTime = new Date(Date.now() + bumpCounter++ * 2000);
  fs.utimesSync(filePath, nextTime, nextTime);
}

function makeTempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-hot-reload-'));
  const handlersPath = path.join(dir, 'mcp-handlers.mjs');
  const depPath = path.join(dir, 'dep.mjs');
  const leafPath = path.join(dir, 'sub', 'leaf.mjs');
  return { dir, handlersPath, depPath, leafPath };
}

test('hot-reload propagates cache busting when a transitive dependency adds a named export', async () => {
  const { dir, handlersPath, depPath } = makeTempFixture();
  let dispatch;
  try {
    writeModule(depPath, `export const versionLabel = () => 'v1';\n`);
    writeModule(
      handlersPath,
      [
        `import { versionLabel } from './dep.mjs';`,
        `export function createStudioMcpHandler() {`,
        `  return {`,
        `    async handleRequest(msg) {`,
        `      return { jsonrpc: '2.0', id: msg.id, result: { label: versionLabel() } };`,
        `    },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );

    dispatch = await createHotReloadDispatcher({ handlersPath, srcDir: dir });
    const first = await dispatch({ id: 1 });
    assert.deepEqual(first.result, { label: 'v1' });

    writeModule(
      depPath,
      [
        `export const versionLabel = () => 'v2-updated';`,
        `export function hasExplicitSqlCipherConfig() {`,
        `  return true;`,
        `}`,
        '',
      ].join('\n'),
    );
    writeModule(
      handlersPath,
      [
        `import { hasExplicitSqlCipherConfig, versionLabel } from './dep.mjs';`,
        `export function createStudioMcpHandler() {`,
        `  return {`,
        `    async handleRequest(msg) {`,
        `      return {`,
        `        jsonrpc: '2.0',`,
        `        id: msg.id,`,
        `        result: { label: versionLabel(), configured: hasExplicitSqlCipherConfig() },`,
        `      };`,
        `    },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );

    const second = await dispatch({ id: 2 });
    assert.deepEqual(second.result, { label: 'v2-updated', configured: true });
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hot-reload detects edits in transitive and nested dependencies without touching mcp-handlers.mjs', async () => {
  const { dir, handlersPath, depPath, leafPath } = makeTempFixture();
  let dispatch;
  try {
    writeModule(leafPath, `export const leafValue = 'leaf-1';\n`);
    writeModule(
      depPath,
      [`import { leafValue } from './sub/leaf.mjs';`, `export const summary = () => \`dep-1:\${leafValue}\`;`, ''].join(
        '\n',
      ),
    );
    writeModule(
      handlersPath,
      [
        `import { summary } from './dep.mjs';`,
        `export function createStudioMcpHandler() {`,
        `  return {`,
        `    async handleRequest(msg) {`,
        `      return { jsonrpc: '2.0', id: msg.id, result: { summary: summary() } };`,
        `    },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );

    dispatch = await createHotReloadDispatcher({ handlersPath, srcDir: dir });
    assert.equal((await dispatch({ id: 1 })).result.summary, 'dep-1:leaf-1');

    writeModule(
      depPath,
      [`import { leafValue } from './sub/leaf.mjs';`, `export const summary = () => \`dep-2:\${leafValue}\`;`, ''].join(
        '\n',
      ),
    );
    assert.equal((await dispatch({ id: 2 })).result.summary, 'dep-2:leaf-1');

    writeModule(leafPath, `export const leafValue = 'leaf-2';\n`);
    assert.equal((await dispatch({ id: 3 })).result.summary, 'dep-2:leaf-2');
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hot-reload recovers cleanly after a transient syntax error in a transitive dependency', async () => {
  const { dir, handlersPath, depPath } = makeTempFixture();
  let dispatch;
  try {
    writeModule(depPath, `export const status = 'ok-initial';\n`);
    writeModule(
      handlersPath,
      [
        `import { status } from './dep.mjs';`,
        `export function createStudioMcpHandler() {`,
        `  return {`,
        `    async handleRequest(msg) {`,
        `      return { jsonrpc: '2.0', id: msg.id, result: { status } };`,
        `    },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );

    dispatch = await createHotReloadDispatcher({ handlersPath, srcDir: dir });
    assert.equal((await dispatch({ id: 1 })).result.status, 'ok-initial');

    writeModule(depPath, `export const status = (\n`);
    await assert.rejects(() => dispatch({ id: 2 }), SyntaxError);

    writeModule(depPath, `export const status = 'ok-recovered';\n`);
    assert.equal((await dispatch({ id: 3 })).result.status, 'ok-recovered');
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hot-reload coalesces concurrent requests onto a single reload generation', async () => {
  const { dir, handlersPath, depPath } = makeTempFixture();
  let dispatch;
  try {
    const countFile = path.join(dir, 'handler-creations.log');
    writeModule(depPath, `export const tag = 'gen-1';\n`);
    writeModule(
      handlersPath,
      [
        `import fs from 'node:fs';`,
        `import { tag } from './dep.mjs';`,
        `export function createStudioMcpHandler() {`,
        `  fs.appendFileSync(${JSON.stringify(countFile)}, \`\${tag}\\n\`);`,
        `  return {`,
        `    async handleRequest(msg) {`,
        `      return { jsonrpc: '2.0', id: msg.id, result: { tag } };`,
        `    },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );

    dispatch = await createHotReloadDispatcher({ handlersPath, srcDir: dir });
    assert.equal((await dispatch({ id: 1 })).result.tag, 'gen-1');

    writeModule(depPath, `export const tag = 'gen-2';\n`);
    const [r1, r2] = await Promise.all([dispatch({ id: 2 }), dispatch({ id: 3 })]);
    assert.equal(r1.result.tag, 'gen-2');
    assert.equal(r2.result.tag, 'gen-2');

    const creations = fs.readFileSync(countFile, 'utf8').trim().split('\n');
    assert.deepEqual(creations, ['gen-1', 'gen-2']);
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
