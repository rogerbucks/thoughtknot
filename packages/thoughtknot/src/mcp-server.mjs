#!/usr/bin/env node
// Auto-reloading stdio MCP shim for ThoughtKnot (Tier 2).
// - Re-exports all public symbols from ./mcp-handlers.mjs for tests and callers.
// - On every incoming stdio JSON-RPC message, fingerprints all src/**/*.mjs files
//   and propagates a reload query token through node:module registerHooks so
//   transitive ESM imports reload atomically — eliminating plugin Off/On toggles.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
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
export { parseMcpCliArgs, resolveMcpScope } from './mcp-scope.mjs';
import { expandHome } from './mcp-html.mjs';
import { parseMcpCliArgs } from './mcp-scope.mjs';
import { factsOf, isExpected, openPluginLog } from './problem-log.mjs';
import { faultText } from './problem-tool.mjs';

const SELF_PATH = fileURLToPath(import.meta.url);
const THIS_DIR = path.dirname(SELF_PATH);
const HANDLERS_PATH = path.resolve(THIS_DIR, 'mcp-handlers.mjs');
/** Goes to the workspaces when there is a list of them, and to `mcp-handlers.mjs` as before when there is none. */
const PLUGIN_PATH = path.resolve(THIS_DIR, 'space-plugin.mjs');
const VERSION_PARAM = 'tk_reload';

function collectMjsEntries(rootDir, currentDir, resolvedIgnorePath, entries) {
  let dirents;
  try {
    dirents = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const rel = path.relative(rootDir, currentDir) || '.';
      entries.push(`${rel}:missing`);
      return;
    }
    throw err;
  }
  for (const dirent of dirents) {
    const fullPath = path.join(currentDir, dirent.name);
    if (dirent.isDirectory()) {
      collectMjsEntries(rootDir, fullPath, resolvedIgnorePath, entries);
      continue;
    }
    if (!dirent.isFile() || !dirent.name.endsWith('.mjs')) continue;
    if (resolvedIgnorePath && path.resolve(fullPath) === resolvedIgnorePath) continue;
    const rel = path.relative(rootDir, fullPath);
    try {
      const stat = fs.statSync(fullPath);
      entries.push(`${rel}:${stat.size}:${stat.mtimeMs}`);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        entries.push(`${rel}:missing`);
      } else {
        throw err;
      }
    }
  }
}

export function computeSourceFingerprint(srcDir = THIS_DIR, { ignorePath = SELF_PATH } = {}) {
  const resolvedRoot = path.resolve(srcDir);
  const resolvedIgnorePath = ignorePath ? path.resolve(ignorePath) : null;
  const entries = [];
  collectMjsEntries(resolvedRoot, resolvedRoot, resolvedIgnorePath, entries);
  entries.sort();
  return crypto.createHash('sha256').update(entries.join('\n')).digest('hex').slice(0, 16);
}

const DEFAULT_WATCH_INTERVAL_MS = 2000;

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item) ?? 'null').join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

async function computeToolsDigest(targetHandler) {
  try {
    const resp = await targetHandler.handleRequest({
      jsonrpc: '2.0',
      id: '__tk_tools_digest__',
      method: 'tools/list',
      params: {},
    });
    const tools = resp?.result?.tools;
    if (!Array.isArray(tools)) return null;
    const catalog = tools
      .map((t) => ({ name: t?.name ?? '', inputSchema: t?.inputSchema ?? null }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return crypto.createHash('sha256').update(stableJson(catalog)).digest('hex');
  } catch {
    return null;
  }
}

function registerReloadHook(srcDirUrl) {
  return registerHooks({
    resolve(specifier, context, nextResolve) {
      const res = nextResolve(specifier, context);
      if (!context.parentURL || !context.parentURL.includes(`${VERSION_PARAM}=`)) return res;
      if (!res?.url || !res.url.startsWith(srcDirUrl)) return res;
      const parentVersion = new URL(context.parentURL).searchParams.get(VERSION_PARAM);
      if (!parentVersion) return res;
      const resolvedUrl = new URL(res.url);
      if (!resolvedUrl.pathname.endsWith('.mjs')) return res;
      resolvedUrl.searchParams.set(VERSION_PARAM, parentVersion);
      return { ...res, url: resolvedUrl.href };
    },
  });
}

function startIdleWatcher({ watchIntervalMs, realSrcDir, shouldCheck, onChange }) {
  if (!Number.isFinite(watchIntervalMs) || watchIntervalMs <= 0) return null;
  const timer = setInterval(() => {
    if (!shouldCheck()) return;
    let currentFingerprint;
    try {
      currentFingerprint = computeSourceFingerprint(realSrcDir);
    } catch {
      return;
    }
    onChange(currentFingerprint);
  }, watchIntervalMs);
  timer.unref?.();
  return timer;
}

const startHandler = (mod, options) => (mod.createPluginHandler ?? mod.createStudioMcpHandler)(options);

async function createStaticDispatcher({ handlersUrl, handlerOptions, eagerInit }) {
  const mod = await import(handlersUrl);
  let activeHandler = eagerInit ? startHandler(mod, handlerOptions) : null;
  let closed = false;
  const dispatch = async (msg) => {
    if (closed) throw new Error('MCP dispatcher is closed.');
    if (!activeHandler) activeHandler = startHandler(mod, handlerOptions);
    return activeHandler.handleRequest(msg);
  };
  dispatch.close = () => {
    if (closed) return;
    closed = true;
    activeHandler?.close?.();
    activeHandler = null;
  };
  return dispatch;
}

export async function createHotReloadDispatcher({
  handlersPath = HANDLERS_PATH,
  srcDir = THIS_DIR,
  handlerOptions = undefined,
  eagerInit = false,
  onToolsChanged = null,
  watchIntervalMs = 0,
  hotReload = true,
} = {}) {
  const realHandlersPath = fs.realpathSync(handlersPath);
  const realSrcDir = fs.realpathSync(srcDir);
  const handlersUrl = pathToFileURL(realHandlersPath).href;
  if (!hotReload) return createStaticDispatcher({ handlersUrl, handlerOptions, eagerInit });
  const srcDirUrl = pathToFileURL(realSrcDir.endsWith(path.sep) ? realSrcDir : realSrcDir + path.sep).href;
  const hook = registerReloadHook(srcDirUrl);

  let loadedFingerprint = '';
  let toolsDigest = null;
  let initialized = false;
  // A fresh handler is told again who is connected, because the assistant says so only once.
  let hello = null;
  let reloadSeq = 0;
  let handler = null;
  let inflightReload = null;
  let closed = false;

  async function performReload() {
    const targetFingerprint = computeSourceFingerprint(realSrcDir);
    if (handler && targetFingerprint === loadedFingerprint) return handler;
    const prev = handler;
    const prevToolsDigest = toolsDigest;
    const versionToken = `${++reloadSeq}-${targetFingerprint}`;
    const mod = await import(`${handlersUrl}?${VERSION_PARAM}=${versionToken}`);
    const nextHandler = startHandler(mod, handlerOptions);
    if (closed) {
      nextHandler?.close?.();
      throw new Error('MCP hot-reload dispatcher is closed.');
    }
    if (hello) await nextHandler.handleRequest(hello);
    const nextToolsDigest = await computeToolsDigest(nextHandler);
    if (closed) {
      nextHandler?.close?.();
      throw new Error('MCP hot-reload dispatcher is closed.');
    }
    handler = nextHandler;
    loadedFingerprint = targetFingerprint;
    if (nextToolsDigest !== null) toolsDigest = nextToolsDigest;
    prev?.close?.();
    const changed = prevToolsDigest !== null && nextToolsDigest !== null && nextToolsDigest !== prevToolsDigest;
    if (initialized && changed && typeof onToolsChanged === 'function') onToolsChanged();
    return handler;
  }

  async function ensureFresh() {
    if (closed) throw new Error('MCP hot-reload dispatcher is closed.');
    if (inflightReload) return inflightReload;
    const currentFingerprint = computeSourceFingerprint(realSrcDir);
    if (handler && currentFingerprint === loadedFingerprint) return handler;
    inflightReload = performReload().finally(() => {
      inflightReload = null;
    });
    return inflightReload;
  }

  const watchTimer = startIdleWatcher({
    watchIntervalMs,
    realSrcDir,
    shouldCheck: () => !closed && initialized && !inflightReload,
    onChange: (fp) => {
      if (handler && fp === loadedFingerprint) return;
      ensureFresh().catch(() => {});
    },
  });

  async function dispatch(msg) {
    const current = await ensureFresh();
    const resp = await current.handleRequest(msg);
    if (msg?.method === 'initialize' && resp && !resp.error) {
      initialized = true;
      hello = msg;
    }
    return resp;
  }
  dispatch.close = () => {
    if (closed) return;
    closed = true;
    if (watchTimer) clearInterval(watchTimer);
    handler?.close?.();
    handler = null;
    loadedFingerprint = '';
    toolsDigest = null;
    hook.deregister();
  };
  if (eagerInit) await ensureFresh();
  return dispatch;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let scope;
  try {
    scope = parseMcpCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  const devMode = Boolean(scope.devMode || process.env.THOUGHTKNOT_DEV === '1');
  const hotReload = devMode || process.env.THOUGHTKNOT_MCP_HOT_RELOAD === '1';
  const watchIntervalMs = hotReload && process.env.THOUGHTKNOT_MCP_WATCH !== '0' ? DEFAULT_WATCH_INTERVAL_MS : 0;
  const explicitVault = scope.vaultRoot || process.env.THOUGHTKNOT_VAULT_ROOT || '';
  const vaultRoot = explicitVault
    ? expandHome(explicitVault)
    : devMode
      ? path.join(os.tmpdir(), 'thoughtknot-dev-vault')
      : undefined;
  const handlerOptions = { scope, devMode, hotReload, ...(vaultRoot ? { vaultRoot } : {}) };
  const problems = openPluginLog({ isExternal: scope.isExternal, devMode, vaultRoot });
  problems?.watchProcess();
  const onToolsChanged = () => {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) + '\n');
  };
  let dispatch;
  try {
    dispatch = await createHotReloadDispatcher({
      handlersPath: PLUGIN_PATH,
      handlerOptions: { ...handlerOptions, onToolsChanged },
      eagerInit: scope.isExternal,
      onToolsChanged,
      watchIntervalMs,
      hotReload,
    });
  } catch (err) {
    if (!isExpected(err)) problems?.record('starting', err);
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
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
      if (!isExpected(err)) problems?.record('answering', err);
      const message = isExpected(err) ? err.message : faultText(null, factsOf(err).code);
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32603, message } }) + '\n',
      );
    }
  });
}
