// Regression guard: ensure the Antigravity plugin manifest exists under plugins/thoughtknot
// with canonical "thoughtknot" naming and resolves to packages/thoughtknot/src/mcp-server.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(PKG_DIR, '..', '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugins', 'thoughtknot');
const PLUGIN_JSON_PATH = path.join(PLUGIN_DIR, 'plugin.json');
const MCP_CONFIG_PATH = path.join(PLUGIN_DIR, 'mcp_config.json');
const EXPECTED_ENTRY_ARG = '${PLUGIN_ROOT}/../../packages/thoughtknot/src/mcp-server.mjs';

test('plugins/thoughtknot/plugin.json exists, parses as valid JSON, and uses canonical thoughtknot naming', () => {
  assert.ok(fs.existsSync(PLUGIN_JSON_PATH), `Missing ${path.relative(REPO_ROOT, PLUGIN_JSON_PATH)}`);
  const manifest = JSON.parse(fs.readFileSync(PLUGIN_JSON_PATH, 'utf8'));
  assert.equal(manifest.name, 'thoughtknot');
  assert.equal(typeof manifest.description, 'string');
  assert.ok(manifest.description.length > 0, 'plugin.json description must be non-empty');
  assert.ok(!/studio/i.test(manifest.name), `Legacy "studio" branding in plugin.json name: ${manifest.name}`);
  assert.ok(
    !/studio/i.test(manifest.description),
    `Legacy "studio" branding in plugin.json description: ${manifest.description}`,
  );
});

test('plugins/thoughtknot/mcp_config.json points MCP server "thoughtknot" to an existing mcp-server.mjs', () => {
  assert.ok(fs.existsSync(MCP_CONFIG_PATH), `Missing ${path.relative(REPO_ROOT, MCP_CONFIG_PATH)}`);
  const config = JSON.parse(fs.readFileSync(MCP_CONFIG_PATH, 'utf8'));
  assert.ok(config.mcpServers && typeof config.mcpServers === 'object', 'mcp_config.json must define mcpServers');
  assert.deepEqual(Object.keys(config.mcpServers), ['thoughtknot']);

  const entry = config.mcpServers.thoughtknot;
  assert.equal(entry.command, '/bin/sh');
  assert.ok(Array.isArray(entry.args), 'mcp_config.json args must be an array');
  assert.ok(
    entry.args.includes(EXPECTED_ENTRY_ARG),
    `Expected args to include ${EXPECTED_ENTRY_ARG}, got ${JSON.stringify(entry.args)}`,
  );
  assert.ok(
    entry.args.some((arg) => arg.endsWith('exec node "$1" --plugin')),
    'without --plugin it does not show its secret',
  );
  assert.ok(
    !entry.args.some((arg) => /studio/i.test(String(arg))),
    `Legacy "studio" path found in mcp_config.json args: ${JSON.stringify(entry.args)}`,
  );

  const resolvedEntry = path.resolve(EXPECTED_ENTRY_ARG.replace('${PLUGIN_ROOT}', PLUGIN_DIR));
  assert.equal(resolvedEntry, path.join(REPO_ROOT, 'packages', 'thoughtknot', 'src', 'mcp-server.mjs'));
  assert.ok(fs.existsSync(resolvedEntry), `Resolved MCP server entry does not exist: ${resolvedEntry}`);
});
