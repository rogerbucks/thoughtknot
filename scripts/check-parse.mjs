#!/usr/bin/env node
// Refuses a commit when a staged JavaScript or TypeScript file does not parse, so a cut-off file never lands.
// It parses the staged content (the index), not the working copy, with esbuild, which the repository already has.
//
// Usage:
//   node scripts/check-parse.mjs     staged files (the pre-commit hook).
//
// Exits 1 and names each file and line that does not parse.
import { execFileSync } from 'node:child_process';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const LOADERS = {
  '.js': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.jsx': 'jsx',
  '.ts': 'ts',
  '.mts': 'ts',
  '.cts': 'ts',
  '.tsx': 'tsx',
};

// The first problem that stops `text` parsing as the file `name`, or null. A file of another kind is never parsed.
// Declaration files (.d.ts) are left to the type check: esbuild refuses their bare `const X: T;` lines.
export function findParseError(name, text) {
  if (/\.d\.[mc]?ts$/i.test(name)) return null;
  const loader = LOADERS[extname(name).toLowerCase()];
  if (!loader) return null;
  try {
    transformSync(text, { loader, logLevel: 'silent' });
    return null;
  } catch (error) {
    const first = error?.errors?.[0];
    return { line: first?.location?.line ?? 1, message: first?.text ?? String(error?.message ?? error) };
  }
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 30 });

function stagedFiles() {
  return git('diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR')
    .toString('utf8')
    .split('\0')
    .filter((name) => name && LOADERS[extname(name).toLowerCase()])
    .map((name) => ({ name, text: git('show', `:${name}`).toString('utf8') }));
}

function main() {
  const found = [];
  for (const { name, text } of stagedFiles()) {
    const problem = findParseError(name, text);
    if (problem) found.push({ name, ...problem });
  }
  if (!found.length) return 0;
  console.error(`Refused: ${found.length} staged file${found.length === 1 ? '' : 's'} that will not parse.`);
  for (const f of found) console.error(`  ${f.name}:${f.line} — ${f.message}`);
  console.error('Finish or fix the file, stage it again, then commit.');
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
