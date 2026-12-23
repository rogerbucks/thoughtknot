// Runs the research app's browser scenarios, in parts. Each scenario is a tests/<name>.cjs that must print what
// tests/expected/<name>.txt holds. The scenarios drive the built page over a mock of the artifact runtime
// (tests/mock.js). They run in the Chrome that THOUGHTKNOT_CHROME names, or the first one on the PATH.
//
// One test file has 300 seconds, and all the scenarios together pass that. So test/scenarios-<from>-<to>.test.js runs
// those whose first letter is in its range. A new scenario joins its part by its name, with no list to edit, and the
// others stay where they are. When a part takes over 150 seconds, split its range into two files, and add both to
// scripts/suite-weights.json. test/app.test.js checks that each scenario is in exactly one part.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ensureBuilt } from '../build.mjs';
import { findChrome } from '../../../scripts/chrome.mjs';

const SCENARIOS = dirname(fileURLToPath(import.meta.url));
const run = promisify(execFile);
// Each scenario drives its own page over its own mock store, so they run side by side, on half the cores by default.
// THOUGHTKNOT_RESEARCH_SLOTS sets how many run at once. The default is half the cores, as other test files share them.
const SLOTS = Math.max(1, Number(process.env.THOUGHTKNOT_RESEARCH_SLOTS) || Math.floor(availableParallelism() / 2));

/** Every scenario, by name, sorted. */
export const scenarioNames = () =>
  readdirSync(SCENARIOS)
    .filter((f) => f.endsWith('.cjs') && f !== 'pw.cjs')
    .map((f) => f.slice(0, -4))
    .sort();

/** Whether a scenario belongs to the test file `file`, by the range of first letters in the file's name. */
export function partOf(file) {
  const m = /^scenarios-([a-z])-([a-z])\.test\.js$/.exec(basename(file));
  if (!m || m[1] > m[2]) throw new Error(`${basename(file)}: name a part scenarios-<from>-<to>.test.js, as in a-c`);
  return (name) => name[0] >= m[1] && name[0] <= m[2];
}

/** A scenario's printout with what changes from run to run (trailing spaces, times, generated ids) made constant. */
const steady = (out) =>
  out
    .replace(/[ \t]+$/gm, '')
    .replace(/\d{13}/g, 'TIME')
    .replace(/(?<![0-9a-z])(?=[a-z]*\d)(?=\d*[a-z])[0-9a-z]{10}(?![0-9a-z])/g, 'ID');

/** Makes a test of each scenario in the part that the test file at `url` names. */
export function runScenarios(url) {
  const mine = partOf(fileURLToPath(url));
  describe('the research app in a real browser', { concurrency: SLOTS }, () => {
    ensureBuilt();
    let chrome, why;
    try {
      chrome = findChrome(process.env.THOUGHTKNOT_CHROME);
    } catch {
      why = 'no Chrome found here (set THOUGHTKNOT_CHROME): the scenarios run in CI';
      if (process.env.GITHUB_ACTIONS) throw new Error('CI must run the research app scenarios, and found no Chrome');
      console.warn(why);
    }
    // One Chrome for all the scenarios: each connects to it and opens its own contexts. Starting one Chrome per
    // scenario cost a second or more each and crowded a loaded machine until some crashed.
    let server;
    before(async () => {
      if (!why && names.length) server = await chromium.launchServer({ executablePath: chrome });
    });
    after(async () => {
      await server?.close();
    });
    // RESEARCH_SCENARIOS, a comma list, runs only those: the CI plan sets it when a change reaches only some scenarios
    const only = (process.env.RESEARCH_SCENARIOS || '').split(',').filter(Boolean);
    const names = scenarioNames().filter((n) => mine(n) && (!only.length || only.includes(n)));
    for (const name of names)
      test(`scenario ${name} prints what it should`, { skip: why ?? false, timeout: 180_000 }, async () => {
        const { stdout: out } = await run(process.execPath, [join(SCENARIOS, `${name}.cjs`)], {
          encoding: 'utf8',
          timeout: 170_000,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, THOUGHTKNOT_CHROME: chrome, THOUGHTKNOT_PW_WS: server?.wsEndpoint() ?? '' },
        }).catch((e) => {
          // A one-line reporter shows only the first line, so lead with the scenario's own error.
          const err = String(e.stderr || ''),
            why = String(e.stdout || '').match(/^CRASH (.*)$/m) || err.match(/^\s*((?:\w*Error\b|\w+\.\w+: ).*)$/m),
            last = err.trim().split('\n').pop();
          const said = e.killed
            ? `stopped at the time limit (${e.signal || 'killed'})`
            : why
              ? why[1]
              : last || e.message.split('\n')[0];
          // the whole error output goes to the log, so a failure in CI can be read there
          if (err) console.error(`--- ${name} error output ---\n${err}`);
          // and name the step that timed out, as Playwright's call log gives it
          const step = `${e.stdout || ''}\n${err}`.replace(/\x1b\[\d+m/g, '').match(/^\s*- (waiting for .*)$/m);
          throw new Error(`${name}: ${said}${step ? ` (${step[1]})` : ''}`, { cause: e });
        });
        const want = join(SCENARIOS, 'expected', `${name}.txt`);
        assert.ok(existsSync(want), `no expected output for ${name}`);
        assert.equal(steady(out), readFileSync(want, 'utf8'));
      });
  });
}
