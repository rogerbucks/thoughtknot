#!/usr/bin/env node
// no-report (stdio JSON-RPC MCP transport bridge; stdout is reserved strictly for protocol frames)
// Zero-secret stdio -> HTTPS Streamable HTTP bridge for /mcp/external (#3289).
// Reads the Bearer token strictly from an environment variable (refuses --token argv).

import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Refusal } from './schema.mjs';

export const DEFAULT_TOKEN_ENV = 'THOUGHTKNOT_EXTERNAL_TOKEN';
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Validates that the target endpoint uses https:// or loopback http:// only. */
export function validateBridgeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    throw new Refusal('schema', 'Invalid --url for MCP HTTP bridge.');
  }
  if (parsed.protocol === 'https:') return parsed;
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return parsed;
  throw new Refusal('forbidden', 'Bridge only allows https:// URLs or loopback http:// (127.0.0.1, localhost, [::1]).');
}

/** Parses bridge CLI arguments, strictly refusing plaintext --token arguments. */
export function parseBridgeCliArgs(argv = []) {
  let url = '';
  let tokenEnv = DEFAULT_TOKEN_ENV;
  let caPath = '';
  for (let i = 0; i < argv.length; i += 1) {
    const raw = String(argv[i] || '');
    const eq = raw.indexOf('=');
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    if (flag === '--token') {
      throw new Refusal('forbidden', 'Refusing --token on argv; pass the token via --token-env <ENV_VAR> instead.');
    }
    if (flag !== '--url' && flag !== '--token-env' && flag !== '--ca') {
      throw new Refusal('schema', `Unknown CLI flag: ${raw}`);
    }
    const val = eq > 0 ? raw.slice(eq + 1) : argv[i + 1];
    if (val === undefined || (eq < 0 && String(val).startsWith('--'))) {
      throw new Refusal('schema', `Missing value for flag: ${flag}`);
    }
    if (eq < 0) i += 1;
    if (flag === '--url') url = String(val).trim();
    if (flag === '--token-env') tokenEnv = String(val).trim();
    if (flag === '--ca') caPath = String(val).trim();
  }
  if (!url) throw new Refusal('schema', 'Missing required --url <https://.../mcp/external>.');
  if (!ENV_NAME_RE.test(tokenEnv)) throw new Refusal('schema', `Invalid --token-env variable name: ${tokenEnv}`);
  const parsedUrl = validateBridgeUrl(url);
  return { url: parsedUrl, tokenEnv, caPath };
}

function postJsonRpc({ url, token, caCert, bodyText }) {
  const client = url.protocol === 'https:' ? https : http;
  const payload = Buffer.from(bodyText, 'utf8');
  const options = {
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port || (url.protocol === 'https:' ? 443 : 80),
    path: `${url.pathname}${url.search}`,
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json',
      'content-length': payload.length,
    },
    ...(caCert ? { ca: caCert } : {}),
  };
  return new Promise((resolve, reject) => {
    const req = client.request(options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function writeErrorFrame(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })}\n`);
}

async function handleLine(trimmed, cfg) {
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    writeErrorFrame(null, -32700, 'Parse error: invalid JSON on stdin.');
    return;
  }
  const hasId = msg && typeof msg === 'object' && !Array.isArray(msg) && msg.id !== undefined && msg.id !== null;
  const id = hasId ? msg.id : null;
  try {
    const res = await postJsonRpc({ url: cfg.url, token: cfg.token, caCert: cfg.caCert, bodyText: trimmed });
    if (res.status === 202 || res.status === 204) return;
    if (res.status >= 200 && res.status < 300) {
      const out = res.body.trim();
      if (out) process.stdout.write(`${JSON.stringify(JSON.parse(out))}\n`);
      return;
    }
    const detail = `Remote /mcp/external returned HTTP ${res.status}.`;
    process.stderr.write(`${detail}\n`);
    if (hasId || Array.isArray(msg)) writeErrorFrame(id, -32000, detail);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Bridge transport error: ${detail}\n`);
    if (hasId || Array.isArray(msg)) writeErrorFrame(id, -32603, 'Bridge transport error.');
  }
}

export async function runBridgeMain(argv = process.argv.slice(2)) {
  const opts = parseBridgeCliArgs(argv);
  const token = String(process.env[opts.tokenEnv] || '').trim();
  if (!token) throw new Refusal('auth', `Environment variable ${opts.tokenEnv} is empty or unset.`);
  const caCert = opts.caPath ? fs.readFileSync(path.resolve(opts.caPath)) : null;
  const cfg = { url: opts.url, token, caCert };
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    chain = chain.then(() => handleLine(trimmed, cfg));
  });
  await new Promise((resolve) => rl.on('close', resolve));
  await chain;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBridgeMain(process.argv.slice(2)).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
