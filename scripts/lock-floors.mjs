#!/usr/bin/env node
// The lowest safe version of each package that an advisory has hit (security, SEC-39). A flawed range
// names the versions to refuse and the version that fixes it. The lock file may hold no copy in a flawed range.
// This is the rule: add a range here when an advisory is fixed, and the lock can never take that copy back.
// npm audit and the release check (security-alerts.mjs) still catch new advisories; this keeps a fixed one fixed.
//
// Usage: node scripts/lock-floors.mjs      exits 1 and names each flawed copy in package-lock.json.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Each range is from (included) to before (excluded). `fixed` is the version to move to. */
export const FLAWED = {
  semver: [
    { from: '6.0.0', before: '6.3.2', fixed: '6.3.2', advisory: 'GHSA-rfgr-cjwv-66j6' },
    { from: '7.0.0', before: '7.8.6', fixed: '7.8.6', advisory: 'GHSA-rfgr-cjwv-66j6' },
  ],
};

/** The [major, minor, patch] of a version. */
const parts = (version) => version.split(/[.-]/).slice(0, 3).map(Number);

/** Whether version a comes before version b. */
export function isBefore(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

/** Every locked copy that falls in a flawed range, as { path, version, fixed, advisory }. */
export function flawedCopies(lock, flawed = FLAWED) {
  const found = [];
  for (const [path, { version }] of Object.entries(lock.packages ?? {})) {
    const name = path.split('node_modules/').pop();
    for (const range of flawed[name] ?? []) {
      if (version && !isBefore(version, range.from) && isBefore(version, range.before)) {
        found.push({ path, version, fixed: range.fixed, advisory: range.advisory });
      }
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  const flawed = flawedCopies(lock);
  for (const f of flawed) console.error(`lock-floors: ${f.path} is ${f.version}; move to ${f.fixed} or later (${f.advisory})`);
  process.exit(flawed.length ? 1 : 0);
}
