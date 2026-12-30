#!/usr/bin/env node
// Standalone CLI to mint, list, and revoke external-research Bearer tokens (#3289).
// Writes ONLY SHA-256 digests to <configDir>/external-mcp-tokens.json (mode 0o600).

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TTL_DAYS, ExternalMcpTokenStore } from './external-mcp-tokens.mjs';
import { resolveConfigDir } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';

const VALUE_FLAGS = new Map([
  ['--client-id', 'clientId'],
  ['--topics', 'topics'],
  ['--collections', 'collections'],
  ['--topic-prefix', 'topicPrefix'],
  ['--ttl-days', 'ttlDays'],
  ['--config-dir', 'configDir'],
]);

function printReport({ status, summary, next }) {
  process.stdout.write(
    `\n=== SCRIPT REPORT ===\nStatus: ${status}\nSummary: ${summary}\nConsider next (for Sara): ${next}\n`,
  );
}

function parseList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseTtlFlag(raw) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'none' || s === 'null') return null;
  const n = Number(s);
  if (!Number.isInteger(n)) throw new Refusal('schema', '--ttl-days must be an integer (1-365) or "none".');
  return n;
}

export function parseExternalTokenCliArgs(argv = []) {
  const opts = {
    command: '',
    tokenId: '',
    clientId: '',
    topics: '',
    collections: undefined,
    allowPropose: false,
    allowCreateTopics: false,
    topicPrefix: null,
    ttlDays: DEFAULT_TTL_DAYS,
    configDir: resolveConfigDir(),
    json: false,
    quiet: false,
  };
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const raw = String(argv[i] || '');
    if (raw === '--json') {
      opts.json = true;
      continue;
    }
    if (raw === '--quiet') {
      opts.quiet = true;
      continue;
    }
    if (raw === '--allow-propose') {
      opts.allowPropose = true;
      continue;
    }
    if (raw === '--allow-create-topics') {
      opts.allowCreateTopics = true;
      continue;
    }
    const eq = raw.indexOf('=');
    const flag = eq > 0 ? raw.slice(0, eq) : raw;
    if (VALUE_FLAGS.has(flag)) {
      const val = eq > 0 ? raw.slice(eq + 1) : argv[i + 1];
      if (val === undefined || (eq < 0 && String(val).startsWith('--'))) {
        throw new Refusal('schema', `Missing value for flag: ${flag}`);
      }
      if (eq < 0) i += 1;
      const key = VALUE_FLAGS.get(flag);
      opts[key] = key === 'ttlDays' ? parseTtlFlag(val) : String(val);
      continue;
    }
    if (raw.startsWith('--')) throw new Refusal('schema', `Unknown CLI flag: ${raw}`);
    positionals.push(raw);
  }
  opts.command = positionals[0] || '';
  opts.tokenId = positionals[1] || '';
  if (!opts.command || !['mint', 'list', 'revoke'].includes(opts.command)) {
    throw new Refusal('schema', 'Usage: external-token-cli.mjs <mint|list|revoke> [options]');
  }
  if (opts.command === 'revoke' && !opts.tokenId) {
    throw new Refusal('schema', 'Usage: external-token-cli.mjs revoke <token-id> [--config-dir <dir>] [--json]');
  }
  return opts;
}

function formatTokenLine(rec) {
  const state = rec.revokedAt
    ? `revoked ${rec.revokedAt}`
    : rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()
      ? `expired ${rec.expiresAt}`
      : rec.expiresAt
        ? `active until ${rec.expiresAt}`
        : 'active (no expiry)';
  const mode = rec.scopeConfig.allowPropose ? 'propose' : 'read-only';
  return `${rec.id}  ${rec.clientId}  ${rec.tokenPrefix}...  ${mode}  topics=${rec.scopeConfig.topics.join(',')}  ${state}`;
}

export function runExternalTokenCli(argv = process.argv.slice(2)) {
  const suppressReport = argv.includes('--json') || argv.includes('--quiet');
  try {
    const opts = parseExternalTokenCliArgs(argv);
    const store = new ExternalMcpTokenStore({ configDir: opts.configDir });
    if (opts.command === 'mint') {
      const result = store.mintToken({
        clientId: opts.clientId,
        topics: parseList(opts.topics),
        collections: opts.collections !== undefined ? parseList(opts.collections) : undefined,
        allowPropose: opts.allowPropose,
        allowCreateTopics: opts.allowCreateTopics,
        topicPrefix: opts.topicPrefix,
        ttlDays: opts.ttlDays,
      });
      if (opts.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        process.stdout.write(`Token ID: ${result.record.id}\n`);
        process.stdout.write(`Client:   ${result.record.clientId}\n`);
        process.stdout.write(`Expires:  ${result.record.expiresAt || 'never'}\n`);
        process.stdout.write(`Token:    ${result.token}\n`);
        process.stdout.write(
          'Store this token in an environment variable or secret manager; it will not be shown again.\n',
        );
        if (!suppressReport) {
          printReport({
            status: 'OK',
            summary: `Minted external MCP token ${result.record.id} for client ${result.record.clientId}.`,
            next: 'Export the printed token into THOUGHTKNOT_EXTERNAL_TOKEN for the client or stdio bridge.',
          });
        }
      }
      return 0;
    }
    if (opts.command === 'list') {
      const tokens = store.listTokens();
      if (opts.json) {
        process.stdout.write(`${JSON.stringify({ tokens }, null, 2)}\n`);
      } else {
        if (tokens.length === 0) process.stdout.write('No external MCP tokens configured.\n');
        else for (const rec of tokens) process.stdout.write(`${formatTokenLine(rec)}\n`);
        if (!suppressReport) {
          printReport({
            status: 'OK',
            summary: `Listed ${tokens.length} external MCP token record(s).`,
            next: 'Revoke any unused or expired token IDs with revoke <token-id>.',
          });
        }
      }
      return 0;
    }
    const record = store.revokeToken(opts.tokenId);
    if (opts.json) {
      process.stdout.write(`${JSON.stringify({ ok: true, record }, null, 2)}\n`);
    } else {
      process.stdout.write(`Revoked token ${record.id} (${record.clientId}) at ${record.revokedAt}.\n`);
      if (!suppressReport) {
        printReport({
          status: 'OK',
          summary: `Revoked external MCP token ${record.id}.`,
          next: 'Live servers hot-reload the token store automatically; verify the revoked token gets 401.',
        });
      }
    }
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    if (!suppressReport) {
      printReport({
        status: 'FAIL',
        summary: message,
        next: 'Fix the CLI arguments or token store state and re-run.',
      });
    }
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runExternalTokenCli(process.argv.slice(2));
}
