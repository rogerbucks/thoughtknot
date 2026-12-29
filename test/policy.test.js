// Repository policy checks for ThoughtKnot (packages/thoughtknot): licence, pinned dependencies, and pinned workflows.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { exists, read, readJSON, jsPackages, workflowFiles, usesRefs } from './repository/repo.js';

const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const SHA_PIN = /@[0-9a-f]{40}$/;
// Only packages/thoughtknot may declare runtime dependencies: SQLite3MC storage engine (#3115) and @simplewebauthn/server for WebAuthn Passkeys (#3193).
const RUNTIME_ALLOWED = new Set();
const THOUGHTKNOT_RUNTIME_ALLOWED = new Set(['better-sqlite3-multiple-ciphers', '@simplewebauthn/server']);
const TEST_FRAMEWORKS = ['jest', 'mocha', 'vitest', 'ava', 'tap', 'jasmine', 'uvu', 'chai'];

const allDeps = (pkg) => ({
  ...pkg.dependencies,
  ...pkg.devDependencies,
  ...pkg.optionalDependencies,
  ...pkg.peerDependencies,
});

describe('repository basics', () => {
  test('README.md and MPL-2.0 LICENSE are present', () => {
    for (const f of ['README.md', 'LICENSE']) {
      assert.ok(exists(f), `${f} exists`);
      assert.ok(read(f).trim(), `${f} is not empty`);
    }
    assert.match(read('LICENSE'), /^Mozilla Public License Version 2\.0/m);
  });

  test('every package declares MPL-2.0', () => {
    for (const p of jsPackages()) assert.equal(readJSON(`${p}/package.json`).license, 'MPL-2.0', p);
  });
});

describe('supply chain and CI hygiene', () => {
  test('every dependency in every package is pinned to an exact version', () => {
    for (const p of jsPackages()) {
      const pkg = readJSON(`${p}/package.json`);
      for (const [name, spec] of Object.entries(allDeps(pkg))) {
        assert.match(spec, EXACT, `${p}: ${name}@${spec} is not exact`);
      }
    }
  });

  test('no external JS test framework is installed (Node built-in test runner only)', () => {
    for (const p of jsPackages()) {
      const deps = Object.keys(allDeps(readJSON(`${p}/package.json`)));
      for (const fw of TEST_FRAMEWORKS) assert.ok(!deps.includes(fw), `${p} should not depend on ${fw}`);
    }
  });

  test('only allowed runtime dependencies are declared', () => {
    const workspaceNames = new Set(jsPackages().map((p) => readJSON(`${p}/package.json`).name));
    for (const p of jsPackages()) {
      const deps = Object.keys(readJSON(`${p}/package.json`).dependencies ?? {});
      const allowed = p === 'packages/thoughtknot' ? THOUGHTKNOT_RUNTIME_ALLOWED : RUNTIME_ALLOWED;
      const other = deps.filter((d) => !allowed.has(d) && !workspaceNames.has(d));
      assert.deepEqual(other, [], `${p} has runtime dependencies beyond the allowed`);
    }
  });

  test('every GitHub Actions uses: reference is pinned to a 40-character commit SHA', () => {
    for (const file of workflowFiles()) {
      const text = read(file);
      for (const ref of usesRefs(text)) {
        assert.match(ref, SHA_PIN, `${file}: ${ref} is not pinned to a 40-char SHA`);
      }
    }
  });

  test('no workflow grants write-all permissions', () => {
    for (const file of workflowFiles()) {
      assert.doesNotMatch(read(file), /^\s*permissions:\s*write-all\b/m, `${file} must not grant write-all`);
    }
  });
});
