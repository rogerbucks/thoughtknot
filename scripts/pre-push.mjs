#!/usr/bin/env node
// no-report
// Local pre-push checks for ThoughtKnot (packages/thoughtknot): format, lint, and tests.
// Skip in an emergency with `git push --no-verify` or THOUGHTKNOT_SKIP_PRE_PUSH=1.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withoutGitHookEnv } from './git-env.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const STEPS = [
  ['format', 'npm', ['run', 'format:check']],
  ['lint', 'npm', ['run', 'lint']],
  ['tests', 'npm', ['run', 'test:ai']],
  ['db:rehearsal', 'npm', ['run', 'db:rehearsal', '--workspace', 'packages/thoughtknot']],
];

function main() {
  if (process.env.THOUGHTKNOT_SKIP_PRE_PUSH === '1') {
    console.error('pre-push: skipped (THOUGHTKNOT_SKIP_PRE_PUSH=1). CI still checks the pull request.');
    return 0;
  }
  const env = withoutGitHookEnv(process.env);
  for (const [label, cmd, args] of STEPS) {
    console.error(`pre-push: ${label}`);
    const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env });
    if (result.status !== 0) {
      console.error(`pre-push: ${label} failed, so nothing was pushed. Fix it and push again.`);
      return 1;
    }
  }
  console.error('pre-push: every check passed');
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
