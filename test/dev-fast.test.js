// Unit tests for scripts/dev-fast.mjs: mechanical invariants, legacy function grandfathering,
// regex-safe comment stripping, UI parity, ship-packet, and targeted runner (#4007).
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
  filterNewOrGrownLongFunctions,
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

test('findLongFunctions and filterNewOrGrownLongFunctions pass untouched legacy functions and flag new/grown ones', () => {
  const shortFn = ['export function ok() {', '  const s = "a { b }";', '  // }', '  return /}/;', '}'].join('\n');
  assert.deepEqual(findLongFunctions(shortFn), []);

  const body102 = Array.from({ length: 101 }, (_, i) => `  const x${i} = ${i};`).join('\n');
  const legacySrc = `export function legacyBig() {\n${body102}\n}\n`;
  const hits = findLongFunctions(legacySrc);
  assert.equal(hits.length, 1);

  // Untouched or shrunk legacy >100-line function passes when present in baseSource
  assert.deepEqual(filterNewOrGrownLongFunctions(hits, legacySrc), []);

  // Grown legacy function fails
  const grownSrc = `export function legacyBig() {\n${body102}\n  const extra = 1;\n}\n`;
  assert.equal(filterNewOrGrownLongFunctions(findLongFunctions(grownSrc), legacySrc).length, 1);

  // Newly added >100-line function fails
  const addedSrc = `${legacySrc}\nexport function brandNewBig() {\n${body102}\n}\n`;
  const addedHits = filterNewOrGrownLongFunctions(findLongFunctions(addedSrc), legacySrc);
  assert.deepEqual(
    addedHits.map((h) => h.name),
    ['brandNewBig'],
  );
});

test('findUnsafeDomSinks handles regex literals containing /* without dropping sinks on later lines', () => {
  const tricky = [
    'const cleaned = p.replace(/\\/*$/, "");',
    'el.' + 'inner' + 'HTML = val;',
    '/* closing comment */',
    'el.' + 'outer' + 'HTML = val;',
    'el.' + 'insertAdjacent' + 'HTML("beforeend", val);',
    'window.' + 'prompt("enter");',
  ].join('\n');
  const hits = findUnsafeDomSinks(tricky, 'packages/thoughtknot/web/test.js');
  assert.deepEqual(
    hits.map((h) => h.line),
    [2, 4, 5, 6],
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

test('runMechanicalChecks flags >385-line src file and unsafe DOM sink while ignoring unchanged legacy long fn', (t) => {
  const dir = makeTempRepo(t);
  const longSrc = Array.from({ length: 386 }, (_, i) => `export const c${i} = ${i};`).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'packages/thoughtknot/src/oversize.mjs'), longSrc);

  const legacyLines = Array.from({ length: 105 }, (_, i) => `  const y${i} = ${i};`).join('\n');
  const legacyFn = `export function legacyUi() {\n${legacyLines}\n}\n`;
  const webWithSink = `${legacyFn}export function f() {\n  document.body.` + 'inner' + 'HTML = "x";\n}\n';
  fs.writeFileSync(path.join(dir, 'packages/thoughtknot/web/bad.js'), webWithSink);

  const res = runMechanicalChecks({
    rootDir: dir,
    changedFiles: ['packages/thoughtknot/src/oversize.mjs', 'packages/thoughtknot/web/bad.js'],
    baseSourceReader: (rel) => (rel.endsWith('bad.js') ? legacyFn : null),
  });
  assert.equal(res.ok, false);
  assert.equal(res.srcLineViolations.length, 1);
  assert.equal(res.longFunctions.length, 0, 'pre-existing legacyUi() must not fail mechanical check');
  assert.equal(res.unsafeDomSinks.length, 1);
  assert.equal(countFileLines(longSrc), 386);
});

test('buildShipPacket writes compact digest and dev-fast check fails loudly on bad --base ref', (t) => {
  const outPath = path.join(os.tmpdir(), `tk-ship-packet-test-${process.pid}.md`);
  t.after(() => fs.rmSync(outPath, { force: true }));
  const built = buildShipPacket({ rootDir: REPO_ROOT, baseRef: 'HEAD', outPath });
  assert.equal(built.outPath, outPath);
  assert.ok(fs.existsSync(outPath));
  assert.match(fs.readFileSync(outPath, 'utf8'), /# ThoughtKnot Ship Packet/);

  const badBase = spawnSync(process.execPath, [DEV_FAST, 'check', '--base', 'refs/heads/no-such-ref-xyz'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(badBase.status, 1);
  assert.match(badBase.stdout, /Cannot resolve base ref/);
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

  const missing = spawnSync(process.execPath, [DEV_FAST, 'test'], { cwd: REPO_ROOT, encoding: 'utf8' });
  assert.equal(missing.status, 2);
});
