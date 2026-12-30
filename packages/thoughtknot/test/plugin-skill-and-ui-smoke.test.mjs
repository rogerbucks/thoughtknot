// Tests for bundled plugin skill (plugins/thoughtknot/skills/thoughtknot/SKILL.md),
// plugin manifest integrity, and repeatable zero-dependency UI smoke verifier.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createStudioServer } from '../src/server.mjs';

const execFileAsync = promisify(execFile);

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(PKG_DIR, '..', '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugins', 'thoughtknot');
const PLUGIN_JSON_PATH = path.join(PLUGIN_DIR, 'plugin.json');
const SKILL_MD_PATH = path.join(PLUGIN_DIR, 'skills', 'thoughtknot', 'SKILL.md');
const UI_SMOKE_PATH = path.join(PKG_DIR, 'scripts', 'ui-smoke-check.mjs');

const PRIVATE_PATH_RE = /(?<![\w.~-])\/(?:Users|home)\/(?!Shared\/)[\w.-]+|\b[A-Za-z]:\\Users\\[\w.-]+/;
const BANNED_BRANDING_RE =
  /\b(?:ThoughtKnot Studio|Mission Studio|Visual Studio|Unified Studio|Studio UI|local Studio|restart Studio|Studio started|Studio host|Studio Publisher|Main Studio)\b/i;

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-zA-Z0-9_-]+):\s*(.+)$/.exec(line.trim());
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

test('plugins/thoughtknot/skills/thoughtknot/SKILL.md exists with valid frontmatter and public-safe content', () => {
  assert.ok(fs.existsSync(SKILL_MD_PATH), `Missing ${path.relative(REPO_ROOT, SKILL_MD_PATH)}`);
  const text = fs.readFileSync(SKILL_MD_PATH, 'utf8');
  const fm = parseFrontmatter(text);
  assert.ok(fm, 'SKILL.md must begin with YAML frontmatter');
  assert.equal(fm.name, 'thoughtknot');
  assert.ok(fm.description && fm.description.length > 20, 'SKILL.md description must be informative');

  // Must cover key MCP tools, extension recipes, invariants, and verification commands
  for (const requiredToken of [
    'thoughtknot_list_types',
    'thoughtknot_list',
    'thoughtknot_core_query',
    'thoughtknot_search',
    'thoughtknot_get_derived',
    'thoughtknot_workback_plan',
    'thoughtknot_propose_record',
    'thoughtknot_capture_reference',
    'thoughtknot_cite_reference',
    'thoughtknot_list_watchers',
    'type-registry-defs.mjs',
    'view-registry.mjs',
    'mcp-html.mjs',
    'not checked',
    'official',
    '<= 385',
    'innerHTML',
    'npm run test:ai',
    'db:rehearsal',
    'backup-cli.mjs',
    'ui-smoke-check.mjs',
  ]) {
    assert.ok(text.includes(requiredToken), `SKILL.md missing required topic: ${requiredToken}`);
  }

  // Zero private/local paths or banned legacy branding
  assert.equal(PRIVATE_PATH_RE.test(text), false, 'SKILL.md must not contain personal home-folder paths');
  assert.equal(BANNED_BRANDING_RE.test(text), false, 'SKILL.md must not contain legacy Studio branding');
  assert.equal(/\b(?:claude\.ai\/code\/session_|Claude-Session:)/i.test(text), false);
});

test('plugins/thoughtknot/plugin.json is valid JSON matching the Antigravity plugin spec', () => {
  const allowedKeys = new Set([
    'name',
    'description',
    'logo',
    'suggestedPrompts',
    'displayName',
    'version',
    'author',
    'homepage',
    'repository',
    'disabled',
  ]);
  const manifest = JSON.parse(fs.readFileSync(PLUGIN_JSON_PATH, 'utf8'));
  assert.equal(manifest.name, 'thoughtknot');
  assert.equal(typeof manifest.description, 'string');
  assert.ok(manifest.description.length > 0);
  for (const key of Object.keys(manifest)) {
    assert.ok(allowedKeys.has(key), `Unexpected top-level field in plugin.json: ${key}`);
  }
});

test('package.json wires test:ui-smoke without adding dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['test:ui-smoke'], 'node scripts/ui-smoke-check.mjs');
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['@simplewebauthn/server', 'better-sqlite3-multiple-ciphers']);
});

test('scripts/ui-smoke-check.mjs --ephemeral exits 0 and prints Status: OK', () => {
  const out = execFileSync(process.execPath, [UI_SMOKE_PATH, '--ephemeral'], {
    cwd: PKG_DIR,
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.match(out, /=== SCRIPT REPORT ===/);
  assert.match(out, /Status: OK \(exit 0\)/);
  assert.match(out, /passed 3\/3 checks/);
});

test('scripts/ui-smoke-check.mjs --live validates /api/health and /app on a running server', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-live-smoke-test-'));
  const vaultRoot = path.join(tmpDir, 'vault');
  const configDir = path.join(tmpDir, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const { server } = createStudioServer({ vaultRoot, configDir, autoLockMs: 0, researchKeyHex });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    const { stdout } = await execFileAsync(
      process.execPath,
      [UI_SMOKE_PATH, '--live', `http://127.0.0.1:${addr.port}`, '--json'],
      {
        cwd: PKG_DIR,
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.status, 'OK');
    assert.equal(parsed.exitCode, 0);
    assert.equal(parsed.checks.length, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
