// The tests a merge runs (spec §13, capped_test_run; 1 Dec 2026, #2609). The whole suite runs through suite-run.mjs
// under the ceilings, behind the machine-wide lock a push takes. Not `npm run test:ai`, with every file at once.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { path } from './repository/repo.js';
import { SUITE_COMMAND, suiteEnv } from '../scripts/post-merge-tests.mjs';
import { SUITE_MEMORY_MB, SUITE_MINUTES, prePushPlan } from '../scripts/pre-push.mjs';

describe('the post-merge tests', () => {
  test('run the whole suite as pre-push does: suite-run under the ceiling, with the same ceilings', () => {
    const plan = prePushPlan({ files: ['a.js'], platform: 'linux', base: 'main', cargo: false, whole: true });
    const [, , ...suite] = plan.steps.find(([label]) => label === 'the whole suite');
    assert.deepEqual(SUITE_COMMAND, ['node', ...suite]);
    const env = suiteEnv({ PATH: '/bin' });
    assert.equal(env.THOUGHTKNOT_TEST_MEMORY_MB, SUITE_MEMORY_MB);
    assert.equal(env.THOUGHTKNOT_TEST_MINUTES, SUITE_MINUTES);
  });

  test('wait on the lock a push takes, and name it with the command under --list', () => {
    const r = spawnSync(process.execPath, [path('scripts/post-merge-tests.mjs'), '--list'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /scripts\/suite-run\.mjs/);
    assert.match(r.stdout, /thoughtknot-locks\/whole-suite$/m);
  });
});
