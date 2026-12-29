#!/usr/bin/env node
// Auto-reloading stdio MCP shim for ThoughtKnot (Tier 2).
// - Re-exports all public symbols from ./mcp-handlers.mjs for tests and callers.
// - On every incoming stdio JSON-RPC message, checks mcp-handlers.mjs mtime on disk
//   and dynamically reloads the module if changed — eliminating plugin Off/On toggles.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

export {
  APP_URI,
  SERVER_INFO,
  buildMcpAppHtml,
  createStudioMcpHandler,
  expandHome,
  loadUserStudioConfig,
} from './mcp-handlers.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const HANDLERS_PATH = path.resolve(THIS_DIR, 'mcp-handlers.mjs');

async function createHotReloadDispatcher() {
  let loadedMtime = 0;
  let handler = null;

  async function ensureFresh() {
    const statMtime = fs.statSync(HANDLERS_PATH).mtimeMs;
    if (handler && statMtime === loadedMtime) return handler;
    const prev = handler;
    const mod = await import(`${pathToFileURL(HANDLERS_PATH).href}?v=${statMtime}`);
    handler = mod.createStudioMcpHandler();
    loadedMtime = statMtime;
    prev?.close?.();
    return handler;
  }

  async function dispatch(msg) {
    const current = await ensureFresh();
    return current.handleRequest(msg);
  }
  dispatch.close = () => {
    handler?.close?.();
    handler = null;
  };
  return dispatch;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dispatch = await createHotReloadDispatcher();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('close', () => dispatch.close());
  process.on('SIGINT', () => {
    dispatch.close();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    dispatch.close();
    process.exit(0);
  });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch (err) {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }) + '\n',
      );
      return;
    }
    try {
      const resp = await dispatch(msg);
      if (resp) process.stdout.write(JSON.stringify(resp) + '\n');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32603, message } }) + '\n',
      );
    }
  });
}
