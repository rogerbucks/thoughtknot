// No check in a real browser leaves Chrome open (ES§13, capped_test_run). A test that hung once left its Chrome
// running, and the whole suite waited until Chrome was ended by hand (8 Dec 2026). Each case here makes a check go
// wrong with a real Chrome, then looks for any process still on its profile.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome, startChrome } from '../scripts/chrome.mjs';
import { endAll, processesOn } from '../scripts/chrome-end.mjs';

const HELPER = new URL('../scripts/chrome.mjs', import.meta.url).href;
const NEVER = 'new Promise(() => {})';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** The processes still running on this Chrome profile: Chrome and its helpers each name it. */
const onProfile = (profile) =>
  execFileSync('ps', ['-A', '-ww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 1 << 24 })
    .split('\n')
    .filter((line) => line.includes(profile));

/** Waits a few seconds for the last of them to go, then says none is left. */
async function noneLeft(profile) {
  for (let i = 0; i < 100 && onProfile(profile).length; i++) await pause(100);
  assert.deepEqual(onProfile(profile), []);
}

describe('the processes of one Chrome', () => {
  test('are those that name its profile, and no others', () => {
    const listing = [
      '  11 Chrome --headless=new --user-data-dir=/t/thoughtknot-chrome-a about:blank',
      '  12 Chrome Helper --type=renderer --user-data-dir=/t/thoughtknot-chrome-a',
      '  13 Chrome Helper --type=renderer --user-data-dir=/t/thoughtknot-chrome-b',
      '  14 grep thoughtknot-chrome-a',
    ].join('\n');
    assert.deepEqual(processesOn(listing, '/t/thoughtknot-chrome-a'), [11, 12]);
  });

  test('are looked for after Chrome is killed, and again until none is found', () => {
    const steps = [];
    const gone = 999_999_999; // no process has this number
    const found = [[gone], [gone], []];
    const browser = { exitCode: null, signalCode: null, kill: (signal) => steps.push(signal), pid: gone };
    endAll(browser, '/t/none', () => (steps.push('look'), found.shift()));
    const killed = process.platform === 'win32' ? [] : ['SIGKILL'];
    assert.deepEqual(steps, [...killed, 'look', 'look', 'look']);
  });
});

describe('a check in a real browser that goes wrong leaves no Chrome behind', () => {
  let chrome, why;
  try {
    chrome = findChrome(process.env.THOUGHTKNOT_CHROME);
  } catch {
    why = 'no Chrome found here (set THOUGHTKNOT_CHROME): its closing is checked in CI';
    if (process.env.GITHUB_ACTIONS) throw new Error('CI must check that Chrome closes, and found no Chrome');
    console.warn(why);
  }
  if (process.platform === 'win32') why = 'the processes are listed with ps';
  const options = { skip: why ?? false, timeout: 120_000 };

  test('a call the page never answers fails in its time, and stop ends Chrome and its helpers', options, async () => {
    const browser = await startChrome({ chrome, callMs: 2_000 });
    try {
      assert.ok(onProfile(browser.profile).length > 1, 'Chrome and its helpers are running');
      await assert.rejects(browser.run(NEVER), /Chrome gave no answer to Runtime\.evaluate in 2 s/);
    } finally {
      await browser.stop();
    }
    await noneLeft(browser.profile);
    assert.equal(existsSync(browser.profile), false);
  });

  test('a Chrome open past its time limit is ended, and the call waiting on it fails', options, async () => {
    const browser = await startChrome({ chrome, lifeMs: 4_000 });
    await assert.rejects(browser.run(NEVER), /open longer than 4 s/);
    await assert.rejects(browser.run('1'), /open longer than 4 s/);
    await noneLeft(browser.profile);
    await browser.stop();
  });

  test('a Chrome that dies fails the call waiting on it, rather than leaving it to wait', options, async () => {
    const browser = await startChrome({ chrome });
    try {
      const call = assert.rejects(browser.run(NEVER), /Chrome closed/);
      process.kill(browser.pid, 'SIGKILL');
      await call;
    } finally {
      await browser.stop();
    }
    await noneLeft(browser.profile);
  });

  /** Writes `source` as a script in a folder of its own; `profile()` is what it wrote of its Chrome. */
  const script = (name, source) => {
    const folder = mkdtempSync(join(tmpdir(), 'chrome-closed-'));
    const file = join(folder, name);
    const said = join(folder, 'profile');
    writeFileSync(file, source(JSON.stringify(said)));
    return {
      file,
      profile: () => (existsSync(said) ? readFileSync(said, 'utf8') : ''),
      remove: () => rmSync(folder, { recursive: true, force: true }),
    };
  };

  test('a test file whose test times out still ends, and takes its Chrome with it', options, async () => {
    const hung = script(
      'hung.test.mjs',
      (said) => `import { test } from 'node:test';
import { writeFileSync } from 'node:fs';
import { startChrome } from ${JSON.stringify(HELPER)};
test('hangs', async () => {
  const browser = await startChrome({ chrome: ${JSON.stringify(chrome)}, lifeMs: 8000 });
  writeFileSync(${said}, browser.profile);
  try {
    await browser.run(${JSON.stringify(NEVER)});
  } finally {
    await browser.stop();
  }
});
`,
    );
    try {
      const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
      const child = spawn(process.execPath, ['--test', '--test-timeout=4000', hung.file], { env, stdio: 'ignore' });
      const stuck = setTimeout(() => child.kill('SIGKILL'), 90_000);
      const code = await new Promise((done) => child.once('close', done));
      clearTimeout(stuck);
      assert.equal(code, 1, 'it ended by itself, as a failed test');
      assert.ok(hung.profile(), 'its Chrome had started');
      await noneLeft(hung.profile());
    } finally {
      hung.remove();
    }
  });

  test('a process stopped by a signal, or ended without stop, takes its Chrome with it', options, async () => {
    for (const [ending, expected] of [
      ['setInterval(() => {}, 1000);', 'SIGTERM'],
      ['process.exit(0);', 0],
    ]) {
      const left = script(
        'left.mjs',
        (said) => `import { writeFileSync } from 'node:fs';
import { startChrome } from ${JSON.stringify(HELPER)};
const browser = await startChrome({ chrome: ${JSON.stringify(chrome)} });
writeFileSync(${said}, browser.profile);
${ending}
`,
      );
      try {
        const child = spawn(process.execPath, [left.file], { stdio: 'ignore' });
        const ended = new Promise((done) => child.once('close', (code, signal) => done(signal ?? code)));
        if (expected === 'SIGTERM') {
          for (let i = 0; i < 600 && !left.profile(); i++) await pause(100);
          child.kill('SIGTERM');
        }
        assert.equal(await ended, expected);
        assert.ok(left.profile(), 'its Chrome had started');
        await noneLeft(left.profile());
      } finally {
        left.remove();
      }
    }
  });
});
