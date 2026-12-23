#!/usr/bin/env node
// The guard against an override that freezes a dependency at an exact version (SEC risk: minimatch, semver).
// An override such as "minimatch": "11.0.9" holds every copy at that one version. When an advisory then names the
// version, the override itself keeps the flaw in, and npm cannot move it without a hand edit. An override is a range,
// as "^11.0.22", so a fixed release is taken at the next install. The few pins that must stay exact are listed here.
//
// Usage: node scripts/override-pins.mjs   lists each exact override that is not allowed; exits 1 if there is one.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Packages whose override may stay an exact version. */
export const EXACT_ALLOWED = new Set(['moment']);
const EXACT = /^\d+\.\d+\.\d+(?:[-+][\w.+-]*)?$/;

/** The package an override key names: "minimatch@>=7 <11" is minimatch, "@scope/pkg@1" is @scope/pkg. */
const nameOf = (key) => key.replace(/^(@?[^@]+)@.*$/, '$1');

/** The exact-pinned overrides of a package.json object, as "key: value" lines. Nested overrides are read too. */
export function exactOverrides(pkg) {
  const found = [];
  const walk = (o, parent) => {
    for (const [key, value] of Object.entries(o ?? {})) {
      if (value && typeof value === 'object') walk(value, nameOf(key));
      else if (EXACT.test(String(value)) && !EXACT_ALLOWED.has(parent ?? nameOf(key))) found.push(`${key}: ${value}`);
    }
  };
  walk(pkg.overrides, null);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bad = exactOverrides(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')));
  for (const line of bad) console.error(`override pinned to one version: ${line}. Use a range such as ^x.y.z.`);
  process.exit(bad.length ? 1 : 0);
}
