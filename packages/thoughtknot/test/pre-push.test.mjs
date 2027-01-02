// Unit tests for quiet pre-push checks and Prettier format:check flags (#4028).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { STEPS, runPrePush } from '../../../scripts/pre-push.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PRE_PUSH_SCRIPT = path.join(REPO_ROOT, 'scripts', 'pre-push.mjs');

test('package.json format:check passes --log-level warn to prettier', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const script = pkg.scripts['format:check'];
  assert.match(script, /\bprettier\b/);
  assert.match(script, /--check\b/);
  assert.match(script, /--log-level\s+warn\b/);
});

test('runPrePush emits a single summary line and drops passing step chatter', () => {
  const seen = [];
  const output = [];
  const code = runPrePush({
    env: { PATH: process.env.PATH, GIT_DIR: '/tmp/hook-git-dir', GIT_SSH_COMMAND: 'ssh' },
    cwd: REPO_ROOT,
    runner: (cmd, args, options) => {
      seen.push({ cmd, args, env: options.env });
      return {
        status: 0,
        stdout: '> noisy npm banner\nok 100 tests\n',
        stderr: 'passing stderr noise\n',
      };
    },
    write: (text) => output.push(text),
  });

  assert.equal(code, 0);
  assert.equal(seen.length, STEPS.length);
  assert.equal(seen[0].env.GIT_DIR, undefined);
  assert.equal(seen[0].env.GIT_SSH_COMMAND, 'ssh');
  assert.equal(output.join(''), 'pre-push: ok (format, lint, tests, db:rehearsal)\n');
});

test('runPrePush stops at the failing step and emits only its header and error output', () => {
  const ran = [];
  const output = [];
  const code = runPrePush({
    env: { PATH: process.env.PATH },
    cwd: REPO_ROOT,
    runner: (_cmd, args) => {
      const script = args.at(-1);
      ran.push(script);
      if (script === 'lint') {
        return {
          status: 1,
          stdout: 'packages/thoughtknot/src/example.mjs\n  12:3  error  Unexpected var\n',
          stderr: '1 problem (1 error, 0 warnings)\n',
        };
      }
      return { status: 0, stdout: 'noisy passing output\n', stderr: '' };
    },
    write: (text) => output.push(text),
  });

  assert.equal(code, 1);
  assert.deepEqual(ran, ['format:check', 'lint']);
  assert.equal(
    output.join(''),
    [
      'pre-push: lint failed, so nothing was pushed. Fix it and push again.',
      'packages/thoughtknot/src/example.mjs',
      '  12:3  error  Unexpected var',
      '1 problem (1 error, 0 warnings)',
      '',
    ].join('\n'),
  );
});

test('runPrePush falls back to runner error message when stdout and stderr are empty', () => {
  const output = [];
  const code = runPrePush({
    env: { PATH: process.env.PATH },
    steps: [['format', 'npm', ['run', '--silent', 'format:check']]],
    runner: () => ({ status: null, stdout: '', stderr: '', error: new Error('spawnSync npm ENOENT') }),
    write: (text) => output.push(text),
  });

  assert.equal(code, 1);
  assert.equal(
    output.join(''),
    'pre-push: format failed, so nothing was pushed. Fix it and push again.\nspawnSync npm ENOENT\n',
  );
});

test('THOUGHTKNOT_SKIP_PRE_PUSH=1 bypasses checks cleanly in-process and via CLI', () => {
  let called = false;
  const output = [];
  const code = runPrePush({
    env: { THOUGHTKNOT_SKIP_PRE_PUSH: '1' },
    runner: () => {
      called = true;
      return { status: 0, stdout: '', stderr: '' };
    },
    write: (text) => output.push(text),
  });

  assert.equal(code, 0);
  assert.equal(called, false);
  assert.equal(output.join(''), 'pre-push: skipped (THOUGHTKNOT_SKIP_PRE_PUSH=1). CI still checks the pull request.\n');

  const cli = spawnSync(process.execPath, [PRE_PUSH_SCRIPT], {
    cwd: REPO_ROOT,
    env: { ...process.env, THOUGHTKNOT_SKIP_PRE_PUSH: '1' },
    encoding: 'utf8',
  });
  assert.equal(cli.status, 0);
  assert.equal(cli.stdout, '');
  assert.equal(cli.stderr, 'pre-push: skipped (THOUGHTKNOT_SKIP_PRE_PUSH=1). CI still checks the pull request.\n');
});
