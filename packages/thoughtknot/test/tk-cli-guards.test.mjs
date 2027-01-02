// What the command line tool never does: use another vault than the one that was named, act as Antigravity, send notes to
// an address that the caller picks, or keep quiet about a change that clashed (#4007).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseTkCliArgs } from '../src/tk-cli-args.mjs';

const CLI = fileURLToPath(new URL('../src/tk-cli.mjs', import.meta.url));

function start(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-cli-guards-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: home, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' };
  env.THOUGHTKNOT_RESEARCH_KEY = 'd4'.repeat(32);
  const own = path.join(home, 'own');
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [CLI, ...args, '--json'], { env, cwd: home }));
  const fails = (...args) => {
    const { status, stdout } = spawnSync(process.execPath, [CLI, ...args, '--json'], { env, cwd: home });
    assert.equal(status, 1);
    return JSON.parse(String(stdout)).error;
  };
  return { home, own, run, fails };
}

test('a settings folder of its own never leads to the notes in the home of the user', (t) => {
  const { home, own, run, fails } = start(t);
  const at = ['--config-dir', own];
  run('propose-note', ...at, '--id', 'mine', '--name', 'Mine');
  const settings = path.join(own, 'thoughtknot.json');
  // Any setting that is saved makes this file, and it need not say where the vault is.
  for (const words of ['{"vaultRoot":""}', '{"theme":"dark"}']) {
    fs.writeFileSync(settings, words);
    assert.deepEqual(run('list', 'items', ...at).data.records.map(({ id }) => id), ['mine']); // prettier-ignore
  }
  assert.equal(run('list', 'items', '--config', settings).data.records.length, 1);
  assert.equal(fs.existsSync(path.join(home, '.thoughtknot')), false);
  fs.writeFileSync(settings, '{ half');
  assert.match(fails('list', 'items', ...at), /could not be read/);
  // Where the settings name a vault, that one is used.
  const other = path.join(home, 'other');
  fs.writeFileSync(settings, JSON.stringify({ vaultRoot: other }));
  assert.deepEqual(run('list', 'items', ...at).data.records, []);
  assert.ok(fs.existsSync(other));
});

test('the settings folder of the app, when it is named, keeps the usual vault', (t) => {
  const { home, run } = start(t);
  const folder = path.join(home, '.config', 'thoughtknot');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'thoughtknot.json'), '{"theme":"dark"}');
  run('propose-note', '--id', 'usual', '--name', 'Usual');
  for (const named of [
    ['--config-dir', folder],
    ['--config', path.join(folder, 'thoughtknot.json')],
  ]) {
    assert.deepEqual(run('list', 'items', ...named).data.records.map(({ id }) => id), ['usual']); // prettier-ignore
  }
  assert.equal(fs.existsSync(path.join(folder, 'vault')), false);
});

test('no flag makes it Antigravity, or chooses where notes are sent', () => {
  assert.throws(() => parseTkCliArgs(['list', 'items', '--plugin']), /--plugin/);
  assert.throws(() => parseTkCliArgs(['list', 'items', '--plugin', 'yes']), /Unknown CLI flag/);
  assert.throws(() => parseTkCliArgs(['list', 'items', '--omlx-url', 'http://127.0.0.1:1/v1']), /Unknown CLI flag/);
  assert.equal(parseTkCliArgs(['search', 'constructor']).toolArgs.query, 'constructor');
});

test('a note is changed from its version, and a clash is told also in JSON', (t) => {
  const { own, run, fails } = start(t);
  const note = (words, ...more) =>
    run('propose-note', '--config-dir', own, '--id', 'plan', '--name', 'Plan', '--note', words, ...more);
  note('The shed is red.');
  const second = note('The shed is green.', '--started-from', '1');
  assert.equal(second.status, 'OK');
  const late = note('The shed is blue.', '--started-from', '1');
  assert.match(late.notices.join(' '), /yours are kept beside them/);
  const narrow = note('The shed is white.', '--started-from', '1', '--fields', 'id');
  assert.match(narrow.notices.join(' '), /yours are kept beside them/);
  assert.match(
    fails('propose-note', '--config-dir', own, '--name', 'Plan', '--started-from', 'two'),
    /must be a whole number/,
  );
});

test('an error of the system does not show a path', (t) => {
  const { home, fails } = start(t);
  const file = path.join(home, 'a-file');
  fs.writeFileSync(file, '');
  assert.doesNotMatch(fails('list', 'items', '--vault', path.join(file, 'vault')), /a-file|tk-cli-guards/);
});
