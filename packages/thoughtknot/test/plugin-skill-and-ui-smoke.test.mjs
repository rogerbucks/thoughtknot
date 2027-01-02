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
import { extractInlineScripts, stripScriptsAndStyles } from '../scripts/ui-smoke-check.mjs';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { createStudioServer } from '../src/server.mjs';
import { generateLocalTlsCert } from '../src/tls-setup.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const execFileAsync = promisify(execFile);

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(PKG_DIR, '..', '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugins', 'thoughtknot');
const PLUGIN_JSON_PATH = path.join(PLUGIN_DIR, 'plugin.json');
const SKILL_DIR = path.join(PLUGIN_DIR, 'skills', 'thoughtknot');
const SKILL_MD_PATH = path.join(SKILL_DIR, 'SKILL.md');
const SKILL_REFERENCES = ['references/mcp-tools.md', 'references/external-research.md', 'references/extending.md'];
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
  assert.ok(Buffer.byteLength(text, 'utf8') <= 6000, 'SKILL.md must stay compact (<= 6000 bytes)');
});

test('plugins/thoughtknot/skills/thoughtknot/references/*.md exist, are linked, non-empty, and public-safe', () => {
  const skillText = fs.readFileSync(SKILL_MD_PATH, 'utf8');
  for (const relPath of SKILL_REFERENCES) {
    const absPath = path.join(SKILL_DIR, relPath);
    assert.ok(fs.existsSync(absPath), `Missing ${relPath}`);
    const refText = fs.readFileSync(absPath, 'utf8');
    assert.ok(refText.trim().length > 0, `${relPath} must be non-empty`);
    assert.ok(skillText.includes(`(${relPath})`), `SKILL.md must link to ${relPath}`);
    assert.equal(PRIVATE_PATH_RE.test(refText), false, `${relPath} must not contain personal home-folder paths`);
    assert.equal(BANNED_BRANDING_RE.test(refText), false, `${relPath} must not contain legacy Studio branding`);
    assert.equal(/\b(?:claude\.ai\/code\/session_|Claude-Session:)/i.test(refText), false);
  }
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

test('extractInlineScripts and stripScriptsAndStyles handle </script > end tags, unclosed tags, and comments', () => {
  const html = [
    '<scripts>not a script</scripts>',
    '<script type="module" data-x=">">const a = 1;</script >',
    '<script>const b = 2;</SCRIPT\t\nfoo>',
    '<style>body::after{content:"Studio";}</style >',
    '<!-- Studio comment <!-<!--nested-->-> -->',
    '<p>ThoughtKnot Workspace</p>',
  ].join('\n');

  const scripts = extractInlineScripts(html);
  assert.deepEqual(scripts, ['const a = 1;', 'const b = 2;']);

  const stripped = stripScriptsAndStyles(html);
  assert.equal(/\bStudio\b/.test(stripped), false);
  assert.equal(stripped.includes('const a = 1'), false);
  assert.equal(stripped.includes('ThoughtKnot Workspace'), true);

  const unclosed = stripScriptsAndStyles('<p>Safe</p><script>Studio');
  assert.equal(/\bStudio\b/.test(unclosed), false);
  assert.equal(unclosed.includes('Safe'), true);
});

test('ui-smoke-check.mjs keeps TLS verification enabled, validates --ca, and rejects --insecure', async () => {
  const src = fs.readFileSync(UI_SMOKE_PATH, 'utf8');
  assert.equal(/\brejectUnauthorized\b/.test(src), false, 'ui-smoke-check.mjs must never disable TLS verification');
  assert.equal(/<(?:script|style)\\b/.test(src), false, 'ui-smoke-check.mjs must not use regex HTML tag filtering');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-tls-smoke-test-'));
  const vaultRoot = path.join(tmpDir, 'vault');
  const configDir = path.join(tmpDir, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  const settingsStore = new AppSettingsStore({ configDir });
  const gen = generateLocalTlsCert({ tlsDir: path.join(configDir, 'tls'), mode: 'openssl', settingsStore });
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  const { server } = createStudioServer({ vaultRoot, configDir, settingsStore, autoLockMs: 0, researchKeyHex });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    const liveUrl = `https://127.0.0.1:${addr.port}`;

    // Untrusted self-signed cert must fail when --ca is omitted
    await assert.rejects(
      () => execFileAsync(process.execPath, [UI_SMOKE_PATH, '--live', liveUrl, '--json'], { cwd: PKG_DIR }),
      (err) => err.code === 1,
    );

    // Passing --insecure must be rejected
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, [UI_SMOKE_PATH, '--live', liveUrl, '--insecure', '--json'], { cwd: PKG_DIR }),
      (err) => err.code === 1 && /Unknown option: --insecure/.test(err.stdout || err.stderr || ''),
    );

    // Passing explicit --ca succeeds with full certificate validation
    const { stdout } = await execFileAsync(
      process.execPath,
      [UI_SMOKE_PATH, '--live', liveUrl, '--ca', gen.certPath, '--json'],
      { cwd: PKG_DIR, encoding: 'utf8', timeout: 30_000 },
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
