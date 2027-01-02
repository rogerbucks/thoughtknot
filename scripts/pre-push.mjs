#!/usr/bin/env node
// no-report
// Local pre-push checks for ThoughtKnot (packages/thoughtknot): format, lint, and tests.
// Skip in an emergency with `git push --no-verify` or THOUGHTKNOT_SKIP_PRE_PUSH=1.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withoutGitHookEnv } from './git-env.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export const STEPS = [
  ['format', 'npm', ['run', '--silent', 'format:check']],
  ['lint', 'npm', ['run', '--silent', 'lint']],
  ['tests', 'npm', ['run', '--silent', 'test:ai']],
  ['db:rehearsal', 'npm', ['run', '--silent', 'db:rehearsal', '--workspace', 'packages/thoughtknot']],
];

function defaultRunner(cmd, args, options) {
  return spawnSync(cmd, args, { ...options, stdio: 'pipe', encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES });
}

function appendCaptured(write, text) {
  if (!text) return;
  const trimmed = String(text).trimEnd();
  if (trimmed) write(`${trimmed}\n`);
}

/** Run the pre-push check sequence quietly; return 0 on pass/skip or 1 with only the failing step's output. */
export function runPrePush({
  env = process.env,
  cwd = ROOT,
  steps = STEPS,
  runner = defaultRunner,
  write = (text) => process.stderr.write(text),
} = {}) {
  if (env.THOUGHTKNOT_SKIP_PRE_PUSH === '1') {
    write('pre-push: skipped (THOUGHTKNOT_SKIP_PRE_PUSH=1). CI still checks the pull request.\n');
    return 0;
  }
  const childEnv = withoutGitHookEnv(env);
  for (const [label, cmd, args] of steps) {
    const result = runner(cmd, args, { cwd, env: childEnv });
    if (result?.status !== 0) {
      write(`pre-push: ${label} failed, so nothing was pushed. Fix it and push again.\n`);
      appendCaptured(write, result?.stdout);
      appendCaptured(write, result?.stderr);
      const hasOutput = Boolean(String(result?.stdout ?? '').trim() || String(result?.stderr ?? '').trim());
      if (!hasOutput && result?.error) write(`${result.error.message || result.error}\n`);
      return 1;
    }
  }
  const labels = steps.map(([label]) => label).join(', ');
  write(`pre-push: ok (${labels})\n`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = runPrePush();
