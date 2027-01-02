// Unit tests for scripts/dev-fast.mjs: mechanical invariants, UI parity, ship-packet, and targeted runner (#4007).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildShipPacket,
  checkUiParity,
  countFileLines,
  findLongFunctions,
  findUnsafeDomSinks,
  runMechanicalChecks,
} from '../scripts/dev-fast.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEV_FAST = path.join(REPO_ROOT, 'scripts', 'dev-fast.mjs');

function makeTempRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-dev-fast-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'packages/thoughtknot/src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'packages/thoughtknot/web'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'packages/thoughtknot/web/index.html'),
    '<html><span id="app-version-badge"></span></html>\n',
  );
  fs.writeFileSync(
    path.join(dir, 'packages/thoughtknot/web/mcp-shell.html'),
    '<html><span id="appVersionBadge"></span><div id="hostAuthBar" hidden></div>{{BRIDGE_JS}}{{APP_JS}}</html>\n',
  );
  return dir;
}

test('findLongFunctions detects >100-line functions and ignores strings/comments/regexes', () => {
  const shortFn = ['export function ok() {', '  const s = "a { b }";', '  // }', '  return /}/;', '}'].join('\n');
  assert.deepEqual(findLongFunctions(shortFn), []);

  const bodyLines = Array.from({ length: 101 }, (_, i) => `  const x${i} = ${i};`).join('\n');
  const longFn = `export function tooBig() {\n${bodyLines}\n}\n`;
  const hits = findLongFunctions(longFn);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].name, 'tooBig');
  assert.ok(hits[0].lines > 100);
});

test('findUnsafeDomSinks catches innerHTML, outerHTML, insertAdjacentHTML, and window.prompt', () => {
  const bad = [
    '// safe comment innerHTML',
    'el.' + 'inner' + 'HTML = val;',
    'el.' + 'outer' + 'HTML = val;',
    'el.' + 'insertAdjacent' + 'HTML("beforeend", val);',
    'window.' + 'prompt("enter");',
  ].join('\n');
  const hits = findUnsafeDomSinks(bad, 'packages/thoughtknot/web/test.js');
  assert.equal(hits.length, 4);
  assert.deepEqual(
    hits.map((h) => h.line),
    [2, 3, 4, 5],
  );
});

test('checkUiParity rejects browser-only web/index.html changes without MCP App touchpoint', () => {
  const errors = checkUiParity(['packages/thoughtknot/web/index.html'], REPO_ROOT);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Browser UI changed without updating Antigravity MCP App/);

  const ok = checkUiParity(
    ['packages/thoughtknot/web/index.html', 'packages/thoughtknot/web/mcp-shell.html'],
    REPO_ROOT,
  );
  assert.deepEqual(ok, []);
});

test('runMechanicalChecks flags >385-line src file, long function, and unsafe DOM sink', (t) => {
  const dir = makeTempRepo(t);
  const longSrc = Array.from({ length: 386 }, (_, i) => `export const c${i} = ${i};`).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'packages/thoughtknot/src/oversize.mjs'), longSrc);
  const badWeb = 'export function f() {\n  document.body.' + 'inner' + 'HTML = "x";\n}\n';
  fs.writeFileSync(path.join(dir, 'packages/thoughtknot/web/bad.js'), badWeb);

  const res = runMechanicalChecks({
    rootDir: dir,
    changedFiles: ['packages/thoughtknot/src/oversize.mjs', 'packages/thoughtknot/web/bad.js'],
  });
  assert.equal(res.ok, false);
  assert.equal(res.srcLineViolations.length, 1);
  assert.equal(res.srcLineViolations[0].lines, 386);
  assert.equal(res.unsafeDomSinks.length, 1);
  assert.equal(countFileLines(longSrc), 386);
});

test('buildShipPacket writes compact markdown digest with mechanical summary', (t) => {
  const outPath = path.join(os.tmpdir(), `tk-ship-packet-test-${process.pid}.md`);
  t.after(() => fs.rmSync(outPath, { force: true }));
  const built = buildShipPacket({ rootDir: REPO_ROOT, baseRef: 'HEAD', outPath });
  assert.equal(built.outPath, outPath);
  assert.ok(fs.existsSync(outPath));
  const content = fs.readFileSync(outPath, 'utf8');
  assert.match(content, /# ThoughtKnot Ship Packet/);
  assert.match(content, /Mechanical invariants:/);
  assert.match(content, /Risky-area gate:/);
});

test('dev-fast CLI test subcommand runs targeted test with quiet reporter and SCRIPT REPORT', (t) => {
  const tmpTest = path.join(os.tmpdir(), `tk-targeted-${process.pid}.test.mjs`);
  t.after(() => fs.rmSync(tmpTest, { force: true }));
  fs.writeFileSync(
    tmpTest,
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('fast', () => assert.equal(1 + 1, 2));\n",
  );

  const out = execFileSync(process.execPath, [DEV_FAST, 'test', tmpTest], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 20_000,
  });
  assert.match(out, /ok 1 tests/);
  assert.match(out, /=== SCRIPT REPORT ===/);
  assert.match(out, /Status: OK \(exit 0\)/);

  const missing = spawnSync(process.execPath, [DEV_FAST, 'test'], { cwd: REPO_ROOT, encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /=== SCRIPT REPORT ===/);
});
