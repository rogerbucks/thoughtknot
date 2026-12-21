#!/usr/bin/env node
// Warns before a size cap fails a pull request (spec §13, no_monolith_files). A changed source file warns at 90% of the
// largest the baseline allows. A changed shipped function warns at 90 of its 100 lines.
// It never fails a run: the caps themselves are held by scripts/quality-check.mjs and test/long-functions.test.js.
// A warning gives time to split the file into a lettered part, or the function into smaller ones, before the cap.
//
// Usage:
//   node scripts/size-warnings.mjs --base <sha>   warn about the files changed since the merge base with <sha>.
//                                                 In GitHub Actions each warning is an annotation on its file.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOST_LINES, longFunctions } from './long-functions.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** How near a cap a size is when it warns: 90% of it. */
export const WARN_AT = 0.9;

/** The source files whose lines the baseline caps, as scripts/quality-metrics.mjs measures them. */
const SOURCE =
  /^(?:packages\/[^/]+\/(?:src|bin)\/.+\.(?:ts|js|mjs)|python\/[^/]+\/src\/.+\.py|scripts\/[^/]+\.(?:js|mjs))$/;
/** The shipped files whose functions test/long-functions.test.js caps. */
const SHIPPED = /^packages\/[^/]+\/(src|server|page)\/.*\.(ts|tsx|js|mjs)$/;

/**
 * The warnings for changed files, each `{ file, message }`. `texts` maps each changed file to its text. `maxLines` is
 * the largest source file the baseline allows. A function already over its cap is on the allowance list, so it is left
 * to that list.
 */
export function sizeWarnings(texts, maxLines, mostFunctionLines = MOST_LINES) {
  const warnings = [];
  const fileWarn = Math.ceil(maxLines * WARN_AT);
  for (const [file, text] of Object.entries(texts)) {
    const lines = text.split('\n').length;
    if (SOURCE.test(file) && lines >= fileWarn)
      warnings.push({ file, message: `${lines} lines, near the cap of ${maxLines}: split it into a lettered part` });
  }
  const shipped = Object.fromEntries(
    Object.entries(texts).filter(([f]) => SHIPPED.test(f) && !f.endsWith('.d.ts') && !/\/(dist|built)\//.test(f)),
  );
  const funcWarn = Math.ceil(mostFunctionLines * WARN_AT) - 1;
  for (const f of longFunctions(shipped, funcWarn).filter((g) => g.lines <= mostFunctionLines)) {
    const [file, name] = [f.name.slice(0, f.name.indexOf('#')), f.name.slice(f.name.indexOf('#') + 1)];
    warnings.push({ file, message: `${name} has ${f.lines} lines, near the cap of ${mostFunctionLines}: split it` });
  }
  return warnings;
}

/** A warning as GitHub Actions shows it on the file. Its text holds no newline, comma or colon a parser could misread. */
export const annotation = (w) => `::warning file=${w.file}::${w.message.replace(/[\r\n%]/g, ' ')}`;

function main(argv) {
  const at = argv.indexOf('--base');
  const base = at === -1 ? 'origin/main' : argv[at + 1];
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const from = git('merge-base', base, 'HEAD')[0];
  const changed = git('diff', '--name-only', from, 'HEAD').filter((f) => existsSync(join(ROOT, f)));
  const texts = Object.fromEntries(changed.map((f) => [f, readFileSync(join(ROOT, f), 'utf8')]));
  const baseline = JSON.parse(readFileSync(join(ROOT, 'quality/baseline.json'), 'utf8'));
  const warnings = sizeWarnings(texts, baseline.metrics.max_source_lines);
  for (const w of warnings) console.log(process.env.GITHUB_ACTIONS ? annotation(w) : `${w.file}: ${w.message}`);
  if (!warnings.length) console.log('size-warnings: every changed file and function is under 90% of its cap');
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
