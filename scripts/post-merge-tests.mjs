#!/usr/bin/env node
// The whole suite after a merge, as the pre-push hook runs it (1 Dec 2026). Before, the post-merge hook ran
// `npm run test:ai`, every file at once under `node --test`. That went over the 8 GB memory ceiling most times, so the
// log said FAILED with no test at fault. It also ignored the machine-wide lock, and ran beside a push's suite until
// browser tests timed out.
//
// So it waits for the same lock pre-push takes (scripts/machine-lock.mjs, first come first served), then runs
// scripts/suite-run.mjs under scripts/run-ceiling.mjs with the same ceilings (SUITE_MEMORY_MB, SUITE_MINUTES). The
// output is the quiet runner's, on stdout and stderr, for the hook to keep in its log. The exit status is the run's.
//
// Usage: node scripts/post-merge-tests.mjs          run it, from a checkout.
//        node scripts/post-merge-tests.mjs --list   only print the command and the lock.
//
// Writes: nothing but the lock folder in git's common folder while it waits and runs.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stepEnv, SUITE_STEP, suiteLock } from './pre-push.mjs';
import { withLock } from './machine-lock.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The command, as [command, ...args], that runs the whole suite. It is pre-push's own. */
export const SUITE_COMMAND = ['node', 'scripts/run-ceiling.mjs', 'node', 'scripts/suite-run.mjs'];

/** The environment of the run: pre-push's for the whole suite, so the ceilings are the same. */
export const suiteEnv = (env = process.env) => stepEnv(SUITE_STEP, env);

function runSuite() {
  const [cmd, ...args] = SUITE_COMMAND;
  return new Promise((done) => {
    const child = spawn(cmd === 'node' ? process.execPath : cmd, args, {
      cwd: ROOT,
      stdio: 'inherit',
      env: suiteEnv(),
    });
    child.on('error', (error) => {
      console.error(`post-merge-tests: could not run the suite: ${error.message}`);
      done(2);
    });
    child.on('close', (status) => done(status ?? 1));
  });
}

async function main(argv) {
  if (argv.includes('--list')) {
    console.log(`${SUITE_COMMAND.join(' ')}\nlock: ${suiteLock()}`);
    return 0;
  }
  return withLock(suiteLock(), runSuite, { say: (line) => console.error(`post-merge-tests: ${line}`) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
