// proves: privacy
// Check my app (#3534): it says what works and what does not, changes nothing, and never says what the user wrote.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createAppCheck } from '../src/app-check.mjs';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { windowPass } from '../src/app-window.mjs';
import { readJob, readPrinted } from '../src/background-jobs.mjs';
import { runDualTierBackup } from '../src/backup-cli.mjs';
import { FEEDS, queueFeeds, refreshDueFeeds } from '../src/feed-refresh.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { createProblemLog } from '../src/problem-log.mjs';
import { createStudioServer } from '../src/server.mjs';
import { createWatcherFromTemplate } from '../src/watcher-config.mjs';
import { runDueWatchers } from '../src/watcher-daemon.mjs';
import { saveWatcher } from '../src/watcher-engine.mjs';
import { createBackupCard } from '../web/backup-card.js';
import { createCheck, wordsOf } from '../web/app-check.js';
import { makeFakeDoc } from './fake-dom.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const WORD = 'zanzibar';
const KEY = 'c3'.repeat(32);
const SRC = path.resolve(import.meta.dirname, '..', 'src');

function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function openApp(t) {
  const dir = makeDir(t);
  const vaultRoot = path.join(dir, 'vault');
  const app = createStudioServer({
    vaultRoot,
    configDir: path.join(dir, 'config'),
    researchKeyHex: KEY,
    accessSecret: 'x',
  });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => app.server.close(done)));
  app.coordinator.researchRepo.createNode({
    id: WORD,
    role: 'element',
    kind: 'note',
    title: WORD,
    topic: WORD,
    content_json: { text: WORD },
  });
  const jobs = {
    backup: { isOn: true, vaultRoot },
    watchers: { isOn: true, vaultRoot },
    web: { isOn: true, isRunning: true },
  };
  const makeCheck = (more = {}) =>
    createAppCheck({
      vaultRoot,
      coordinator: app.coordinator,
      store: app.store,
      problems: app.problems,
      runtime: { mode: 'release' },
      readJobImpl: (name) => Promise.resolve(jobs[name]),
      ...more,
    });
  const backUp = () => runDualTierBackup({ vaultRoot, env: { THOUGHTKNOT_RESEARCH_KEY: KEY } });
  return { ...app, dir, vaultRoot, jobs, makeCheck, backUp };
}

/** A watcher that is on, with a name of the user's. It has not run yet. */
const addWatcher = (store) =>
  saveWatcher(store, {
    zone: 'research',
    watcher: createWatcherFromTemplate('cyber-acsc', { id: WORD, name: WORD, enabled: true }),
    source: 'test',
  });

const seen = new Map();
/** The answers by name, such as `{ notes: 'ok' }`. */
async function answersOf(check) {
  const answer = await check();
  assert.doesNotMatch(JSON.stringify(answer), new RegExp(WORD));
  for (const one of answer.checks) seen.set(`${one.id} ${one.why}`, one);
  return Object.fromEntries(answer.checks.map(({ id, why }) => [id, why]));
}

const printOf = (dir) =>
  Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((one) => one.isFile())
      .map((one) => path.join(one.parentPath, one.name))
      // SQLite's own index of its log. Reading a database can touch it.
      .filter((file) => !file.endsWith('-shm'))
      .map((file) => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]),
  );

test('when all is well it says so, and changes nothing', async (t) => {
  const { makeCheck, backUp, dir, store } = await openApp(t);
  backUp();
  addWatcher(store);
  const before = printOf(dir);
  assert.deepEqual(await answersOf(makeCheck({ part: 'plugin' })), {
    notes: 'ok',
    backup: 'same-disk',
    space: 'ok',
    watchers: 'ok',
    lists: 'unused',
    backupJob: 'ok',
    watchersJob: 'ok',
    web: 'ok',
  });
  assert.deepEqual(printOf(dir), before);
});

test('a backup that is missing, old or changed needs the user', async (t) => {
  const { makeCheck, backUp, vaultRoot, jobs, dir } = await openApp(t);
  assert.equal((await answersOf(makeCheck())).backup, 'missing');
  const { results } = backUp();
  const later = () => new Date(Date.now() + 49 * 3_600_000);
  assert.equal((await answersOf(makeCheck({ now: later }))).backup, 'old');
  fs.appendFileSync(path.join(vaultRoot, 'backups', results.research.snapshot, 'research.sqlite'), 'x');
  assert.equal((await answersOf(makeCheck())).backup, 'damaged');
  // The job can save somewhere else, and that counts.
  const backupRoot = path.join(dir, 'other');
  runDualTierBackup({ vaultRoot, backupRoot, env: { THOUGHTKNOT_RESEARCH_KEY: KEY } });
  jobs.backup.backupRoot = backupRoot;
  assert.equal((await answersOf(makeCheck())).backup, 'same-disk');
});

test('little room for backups needs the user before one fails', async (t) => {
  const { makeCheck, backUp, jobs, vaultRoot } = await openApp(t);
  backUp();
  t.mock.method(fs, 'statfsSync', () => ({ bavail: 2, bsize: 1e6 }));
  const { checks } = await makeCheck()();
  const space = checks.find(({ id }) => id === 'space');
  assert.equal(space.why, 'low');
  assert.match(wordsOf(space).means, /Only 2 MB is free/);
  assert.equal((await answersOf(makeCheck())).space, 'low');
  jobs.backup.backupRoot = path.join(vaultRoot, 'not-connected');
  assert.equal((await answersOf(makeCheck())).space, 'gone');
  t.mock.method(fs, 'statfsSync', () => ({ bavail: 0, bsize: 1e6 }));
  assert.throws(backUp, /too full for a backup/);
});

test('private notes are tested only while they are open', async (t) => {
  const { makeCheck, store, coordinator, backUp } = await openApp(t);
  store.keyRing.init('a passphrase that is long enough');
  coordinator.openPrivate(store.keyRing);
  let answers = await answersOf(makeCheck());
  assert.deepEqual([answers.private, answers.privateBackup], ['ok', 'missing']);
  coordinator.lockPrivate();
  backUp();
  answers = await answersOf(makeCheck());
  assert.deepEqual([answers.private, answers.privateBackup], ['locked', 'same-disk']);
});

test('a damaged file is found, and is in the problem log', async (t) => {
  const { makeCheck, coordinator, problems } = await openApp(t);
  const real = coordinator.researchDb;
  t.after(() => (coordinator.researchDb = real));
  const damaged = Object.assign(new Error(WORD), { name: 'SqliteError', code: 'SQLITE_CORRUPT' });
  for (const pragma of [
    () => [{ quick_check: `row ${WORD} missing from index` }],
    () => {
      throw damaged;
    },
  ]) {
    coordinator.researchDb = { isOpen: () => true, db: { pragma } };
    assert.equal((await answersOf(makeCheck())).notes, 'damaged');
  }
  assert.match(problems.report(), /checking the app\nWhat: SqliteError SQLITE_CORRUPT/);
  assert.doesNotMatch(problems.report(), new RegExp(WORD));
  coordinator.researchDb = null;
  assert.equal((await answersOf(makeCheck())).notes, 'closed');
});

test('a job that is off, failed or for another vault needs the user', async (t) => {
  const { makeCheck, jobs, store, dir } = await openApp(t);
  addWatcher(store);
  const jobsNow = async (backup, watchers = backup) => {
    Object.assign(jobs, { backup, watchers });
    const { backupJob, watchersJob } = await answersOf(makeCheck());
    return [backupJob, watchersJob];
  };
  assert.deepEqual(await jobsNow({ isOn: false }), ['off', 'off']);
  assert.deepEqual(await jobsNow({ ...jobs.web, vaultRoot: dir }), ['elsewhere', 'elsewhere']);
  assert.deepEqual(await jobsNow(null), ['unknown', 'unknown']);
  const vaultRoot = path.join(dir, 'vault');
  assert.deepEqual(await jobsNow({ isOn: true, hasFailed: true, vaultRoot }), ['failed', 'failed']);
  assert.deepEqual(await jobsNow({ isOn: true, hasFailed: true, isRunning: true, vaultRoot }), ['ok', 'ok']);
  const privateDir = path.join(vaultRoot, 'private');
  fs.mkdirSync(privateDir, { recursive: true });
  fs.writeFileSync(path.join(privateDir, 'n1.sealed.json'), '{}');
  assert.deepEqual(await jobsNow({ isOn: true, hasFailed: true, vaultRoot }), ['no-key', 'failed']);
  fs.writeFileSync(path.join(vaultRoot, 'private.sqlite'), '');
  assert.equal((await answersOf(makeCheck())).privateBackup, 'no-key');
  fs.rmSync(path.join(vaultRoot, 'private.sqlite'));
  fs.rmSync(path.join(privateDir, 'n1.sealed.json'));
  // A job that starts a script doesn't show its vault or where it saves, so neither it nor a missing backup is a fault.
  assert.deepEqual(await jobsNow({ isOn: true, vaultRoot: '' }), ['script', 'script']);
  assert.equal((await answersOf(makeCheck())).backup, 'script');
  Object.assign(jobs, { web: { isOn: true, isRunning: false } });
  assert.equal((await answersOf(makeCheck({ part: 'plugin' }))).web, 'off');
});

test('a line that breaks says so, and the others still answer', async (t) => {
  const { makeCheck, store, jobs, vaultRoot } = await openApp(t);
  addWatcher(store);
  const broken = (word) =>
    Object.defineProperty({ isOn: true, vaultRoot }, word, {
      get() {
        throw new Error(WORD);
      },
    });
  Object.assign(jobs, { backup: broken('hasFailed'), watchers: broken('hasFailed'), web: broken('isRunning') });
  const { checks } = await makeCheck({ part: 'plugin' })();
  const whyOf = (id) => checks.find((check) => check.id === id)?.why;
  assert.deepEqual(['backupJob', 'watchersJob', 'web'].map(whyOf), Array(3).fill('failed-check'));
  assert.equal(checks.find(({ id }) => id === 'notes').state, 'ok');
  assert.doesNotMatch(JSON.stringify(checks), new RegExp(WORD));
});

test('a watcher that fails is counted, and is in the problem log without its words', async (t) => {
  const { makeCheck, store, problems } = await openApp(t);
  assert.equal((await answersOf(makeCheck())).watchers, 'unused');
  addWatcher(store);
  const fetchImpl = () => Promise.reject(new Error(WORD));
  const out = await runDueWatchers(store, { force: true, fetchImpl, problems });
  assert.equal(out.errors, 1);
  assert.match(problems.report(), /running a watcher/);
  assert.doesNotMatch(problems.report(), new RegExp(WORD));
  const { checks } = await makeCheck()();
  assert.equal(checks.find(({ id }) => id === 'watchers').count, 1);
  assert.equal((await answersOf(makeCheck())).watchers, 'failed');
});

test('a public list that fails is a line of its own, and is in the problem log', async (t) => {
  const { makeCheck, store, problems } = await openApp(t);
  queueFeeds(store);
  const fail = async () => {
    throw new TypeError(WORD);
  };
  const feeds = FEEDS.map((feed) => ({ ...feed, refresh: feed.source === FEEDS[0].source ? fail : async () => ({}) }));
  await refreshDueFeeds(store, { feeds, problems });
  const { checks } = await makeCheck()();
  assert.deepEqual(
    checks.find(({ id }) => id === 'lists'),
    { id: 'lists', state: 'fix', why: 'failed', count: 1 },
  );
  assert.equal((await answersOf(makeCheck())).watchers, 'unused');
  assert.match(problems.report(), /updating a public list\nWhat: TypeError/);
  assert.doesNotMatch(problems.report(), new RegExp(WORD));
});

test('a test copy is not told off for having no backup and no jobs', async (t) => {
  const { makeCheck } = await openApp(t);
  const readJobImpl = () => assert.fail('the jobs belong to the real copy');
  const answers = await answersOf(makeCheck({ runtime: { mode: 'test' }, readJobImpl }));
  assert.deepEqual(answers, { notes: 'ok', backup: 'test', watchers: 'unused', lists: 'unused', jobs: 'test' });
});

test('a check that breaks is one line, and the others still run', async (t) => {
  const { makeCheck, store } = await openApp(t);
  const broken = {
    ...store,
    list: () => {
      throw new Error(WORD);
    },
  };
  const answers = await answersOf(makeCheck({ store: broken }));
  assert.deepEqual([answers.notes, answers.watchers], ['ok', 'failed-check']);
});

test('every answer has a sentence, and says what to do when it needs the user', () => {
  assert.ok(seen.size > 20, 'the tests above ran first');
  const unknown = wordsOf({ id: 'x', why: 'x' }).means;
  for (const [key, one] of seen) {
    const { means, next } = wordsOf(one);
    assert.doesNotMatch(`${means} ${next}`, /[{}]|undefined/, key);
    if (one.why !== 'unknown') assert.notEqual(means, unknown, key);
    if (one.state === 'fix') assert.ok(next, `${key} says no next step`);
  }
});

/** The window, over an answer from the local page or from the plugin. */
function openWindow({ isWhole = true, ...way }) {
  const doc = makeFakeDoc();
  doc.body = doc.createElement('body');
  doc.getElementById = (id) => (isWhole && id === 'btnBackup' ? {} : null);
  const { createElement } = doc;
  doc.createElement = (tag) => Object.assign(createElement.call(doc, tag), tag === 'dialog' ? { showModal() {} } : {});
  const check = createCheck({ doc, ...way });
  const find = (cls) => [...doc.body.querySelectorAll(cls)];
  return { check, said: () => find('.tk-check-said')[0].textContent, find };
}
const LINES = [
  { id: 'lists', state: 'none', why: 'unused' },
  { id: 'notes', state: 'ok', why: 'ok' },
  { id: 'backup', state: 'fix', why: 'missing' },
];

test('the window puts what needs the user first, with a step they can follow on that page', async () => {
  const asked = [];
  const api = async (...given) => (asked.push(given), { checks: LINES });
  const callTool = async (...given) => (asked.push(given), { structuredContent: { checks: LINES } });
  const page = openWindow({ api, isWhole: false });
  await page.check.open();
  assert.equal(page.said(), '1 thing needs you.');
  const states = page.find('.tk-check-state').map((one) => one.textContent);
  assert.deepEqual(states, ['Needs you', 'Works', 'Not tested']);
  assert.equal(page.find('.tk-check-next').length, 1);

  const plugin = openWindow({ callTool });
  await plugin.check.open();
  assert.equal(plugin.said(), '1 thing needs you.');
  assert.deepEqual(asked, [
    ['/api/host/check', { method: 'POST', body: {} }],
    ['thoughtknot_problem', { action: 'check' }],
  ]);
  assert.match(wordsOf(LINES[2], false).next, /^Press Backup in Settings/);
  assert.match(
    wordsOf({ id: 'lists', why: 'failed', count: 1 }, false).next,
    /^Press Open ThoughtKnot at the top first\./,
  );
  assert.match(wordsOf(LINES[2]).next, /^Press Backup/);
});

test('the window says when all is well, and when the check could not run', async () => {
  const good = openWindow({ api: async () => ({ checks: LINES.slice(0, 2) }) });
  await good.check.open();
  assert.equal(good.said(), 'Everything that was tested works.');
  const broken = openWindow({
    api: async () => {
      throw new Error('No connection');
    },
  });
  await broken.check.open();
  assert.equal(broken.said(), 'The check could not run: No connection');
  assert.equal(broken.find('.tk-check-line').length, 0);
});

const PRINTED = `gui/501/com.thoughtknot.backup = {
	active count = 0
	path = /Volumes/A/Library/LaunchAgents/com.thoughtknot.backup.plist
	state = not running

	program = /usr/local/bin/node
	arguments = {
		/usr/local/bin/node
		/x/src/backup-cli.mjs
		--once
		--vault
		/Volumes/A/My Vault
		--backup-root=/Volumes/B
	}

	default environment = {
		PATH => /usr/bin:/bin
	}

	runs = 3
	last exit code = 78: EX_CONFIG
}`;

test('it reads what macOS says about a job', async () => {
  assert.deepEqual(readPrinted(PRINTED), {
    isOn: true,
    isRunning: false,
    hasFailed: true,
    vaultRoot: '/Volumes/A/My Vault',
    backupRoot: '/Volumes/B',
  });
  const never = readPrinted(PRINTED.replace('78: EX_CONFIG', '(never exited)').replace('runs = 3', 'pid = 12'));
  assert.deepEqual([never.isRunning, never.hasFailed], [true, false]);
  const ask = (err, text = '') =>
    readJob('backup', {
      platform: 'darwin',
      uid: 501,
      execFileImpl: (_file, args, _opts, done) => {
        assert.deepEqual(args, ['print', 'gui/501/com.thoughtknot.backup']);
        done(err, text);
      },
    });
  assert.equal((await ask(null, PRINTED)).isOn, true);
  assert.deepEqual(await ask(Object.assign(new Error('x'), { code: 113 })), { isOn: false });
  assert.equal(await ask(Object.assign(new Error('x'), { code: 'ENOENT' })), null);
  assert.equal(await readJob('backup', { platform: 'linux' }), null);
});

test('only the signed-in user and the app window can run it', async (t) => {
  const { server } = await openApp(t);
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = (headers = {}) => fetch(`${base}/api/host/check`, { method: 'POST', headers });
  assert.equal((await ask()).status, 403);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ secret: 'x' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await ask({ cookie })).status, 403);
  const { csrf } = await (await fetch(`${base}/api/status`, { headers: { cookie } })).json();
  const page = await ask({ cookie, 'x-thoughtknot-csrf': csrf });
  assert.equal((await page.json()).checks[0].why, 'ok');

  const dir = makeDir(t);
  const configDir = path.join(dir, 'config');
  const handler = createStudioMcpHandler({
    vaultRoot: path.join(dir, 'vault'),
    researchKeyHex: KEY,
    settingsStore: new AppSettingsStore({ configDir }),
    configPath: path.join(configDir, 'studio.json'),
  });
  t.after(() => handler.close());
  const call = async (args) => {
    const params = { name: 'thoughtknot_problem', arguments: { action: 'check', ...args } };
    return (await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params })).result;
  };
  assert.equal((await call({})).content[0].text, 'Only the app window can use this.');
  const { structuredContent } = await call({ window_pass: windowPass(configDir) });
  assert.equal(structuredContent.checks[0].why, 'ok');
});

test('the signed-in user can make a backup from Settings, and hears only when it was made', async (t) => {
  const { server, makeCheck } = await openApp(t);
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = (method, headers = {}) => fetch(`${base}/api/host/backup`, { method, headers });
  assert.equal((await ask('GET')).status, 403);
  assert.equal((await ask('POST')).status, 403);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ secret: 'x' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await ask('POST', { cookie })).status, 403, 'another page can not ask for one');
  const { csrf } = await (await fetch(`${base}/api/status`, { headers: { cookie } })).json();
  const api = async (_path, { method = 'GET' } = {}) => {
    const answer = await ask(method, { cookie, 'x-thoughtknot-csrf': csrf });
    return answer.json();
  };
  assert.deepEqual(await api(), { at: null });
  const { card, ready } = createBackupCard(makeFakeDoc(), api);
  await ready;
  const [press, said] = card.children.slice(-2);
  assert.equal(said.textContent, 'There is no backup yet.');
  await press.onclick();
  assert.match(said.textContent, /^Backed up .+\.$/);
  assert.deepEqual(Object.keys(await api()), ['at']);
  assert.equal((await answersOf(makeCheck())).backup, 'same-disk', 'it is a whole one');
});

test('a background job that fails is in the problem log', (t) => {
  const dir = makeDir(t);
  const vaultRoot = path.join(dir, WORD);
  fs.mkdirSync(vaultRoot);
  fs.writeFileSync(path.join(vaultRoot, 'research.sqlite'), 'not a database');
  const run = (file, name, ...more) => {
    const configDir = path.join(dir, name);
    const args = [path.join(SRC, file), '--vault', vaultRoot, '--config-dir', configDir, ...more];
    const env = { ...process.env, HOME: dir, THOUGHTKNOT_RESEARCH_KEY: KEY };
    assert.notEqual(spawnSync(process.execPath, args, { env }).status, 0);
    return createProblemLog({ configDir });
  };
  const backup = run('backup-cli.mjs', 'one', '--once').report();
  assert.match(backup, /the backup job, making a backup\nWhat: Error \w+/);
  const watchers = run('watcher-daemon.mjs', 'two', '--once').report();
  assert.match(watchers, /the watcher job, running the watchers\nWhat: Error \w+/);
  assert.doesNotMatch(backup + watchers, new RegExp(WORD));
  assert.equal(run('backup-cli.mjs', 'three').report(), null, 'a person who started it has seen it fail');
});
