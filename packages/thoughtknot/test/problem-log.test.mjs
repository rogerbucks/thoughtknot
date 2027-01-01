// proves: privacy
// The problem log (#3533): it says what failed, and never what the user wrote.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import test from 'node:test';
import vm from 'node:vm';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { windowPass } from '../src/app-window.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { buildStage2JsBundle, placeInBundle } from '../src/mcp-stage2-bundle.mjs';
import { browserOf, createProblemLog, factsOf, routeShape, screenFacts, toolShape } from '../src/problem-log.mjs';
import { Refusal } from '../src/schema.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const WORD = 'zanzibar';
const WEB = path.resolve(import.meta.dirname, '..', 'web');

function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-problems-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const filesOf = (log) => fs.readdirSync(log.dir).map((name) => fs.readFileSync(path.join(log.dir, name), 'utf8'));
const assertClean = (log) => {
  const all = [...filesOf(log), log.report()].join('\n');
  assert.doesNotMatch(all, new RegExp(WORD, 'i'));
};

/** Errors that carry a user's words in every place that an error has. */
function leakyErrors() {
  const lines = new Error(`Failed on\n    at ${WORD} (/x/${WORD}.mjs:1:2)\n    at y (/x/src/server.mjs:7:7)`);
  const named = Object.assign(new Error(WORD), { name: WORD, code: `ERR_${WORD.toUpperCase()}` });
  const sqlite = Object.assign(new Error(`near "${WORD}": syntax error`), {
    name: 'SqliteError',
    code: `SQLITE_IOERR_${WORD.toUpperCase()}`,
  });
  const caused = new Error('outer', { cause: new Error(WORD) });
  let read;
  try {
    ({})[WORD][WORD]();
  } catch (err) {
    read = err;
  }
  const stackOnly = { message: 'x', stack: `Error: x\n    at Object.${WORD} (${WORD}/problem-log.mjs:3:4)` };
  return { lines, named, sqlite, caused, read, stackOnly, text: WORD, none: null };
}

test('no word from an error reaches the log, wherever the error carries it', (t) => {
  const log = createProblemLog({ configDir: makeDir(t) });
  for (const err of Object.values(leakyErrors())) {
    assert.ok(log.record(routeShape(WORD, `/api/core/private/nodes/${WORD}/marks`), err));
    assert.ok(log.record(toolShape(WORD), err));
    assert.ok(
      log.record(toolShape('thoughtknot_core_request', { method: WORD, path: `/nodes/${WORD}?q=${WORD}` }), err),
    );
  }
  assertClean(log);
});

test('it still says enough to find the fault', () => {
  const { lines, sqlite, read } = leakyErrors();
  assert.deepEqual(factsOf(sqlite).code, 'SQLITE_IOERR');
  assert.equal(factsOf(sqlite).meaning, 'a query was not valid');
  assert.equal(factsOf(read).error, 'TypeError');
  assert.equal(factsOf(read).meaning, 'used something that was not there');
  assert.equal(
    factsOf(lines).frames.includes('src/server.mjs:7:7'),
    false,
    'a line in a message is not a line of code',
  );
  let own;
  try {
    windowPass(null);
  } catch (err) {
    own = err;
  }
  assert.match(factsOf(own).frames[0], /^src\/app-window\.mjs:\d+:\d+$/);
  assert.equal(routeShape('PATCH', '/api/core/research/nodes/my-title/marks'), 'PATCH /api/core/:x/nodes/:x/marks');
  assert.equal(
    browserOf('Mozilla/5.0 (iPhone; x) AppleWebKit/6 (KHTML) Version/18.2 Mobile/1 Safari/6'),
    'Safari 18, iPhone',
  );
  assert.equal(browserOf(WORD), null);
});

test('what a screen sends is checked again', () => {
  const sent = {
    name: WORD,
    meaning: WORD,
    screen: WORD,
    frames: [`${WORD}.js:1:1`, 'app.js:5:6', { a: WORD }, { toString: 1 }],
  };
  assert.deepEqual(screenFacts(sent), {
    doing: null,
    error: 'Error',
    code: null,
    meaning: null,
    frames: ['web/app.js:5:6'],
  });
  for (const odd of [null, WORD, [], 5]) assert.equal(screenFacts(odd).error, 'Error');
});

test('the same fault keeps its number, and the log keeps its size', (t) => {
  let ms = Date.parse('2026-12-31T00:00:00Z');
  const log = createProblemLog({ configDir: makeDir(t), now: () => new Date((ms += 10_000)) });
  const fault = (n) => ({ name: 'Error', message: '', stack: `Error\n    at server.mjs:${n}:1` });
  assert.equal(log.record('GET /', fault(1)), 1);
  assert.equal(log.record('GET /', fault(1)), 1);
  assert.match(log.report(1), /2 times since/);
  for (let n = 2; n <= 230; n += 1) assert.equal(log.record('GET /', fault(n)), n);
  assert.equal(fs.readdirSync(log.dir).length, 200);
  assert.equal(log.summary().latest.number, 230);
  assert.equal(fs.statSync(log.dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(log.dir, '230.json')).mode & 0o777, 0o600);
});

test('two processes never take the same number, and a log that cannot be written stops nothing', (t) => {
  const configDir = makeDir(t);
  const [web, plugin] = ['server', 'plugin'].map((part) => createProblemLog({ configDir, part }));
  assert.deepEqual(
    [web, plugin, web].map((log, i) => log.record('starting', { stack: `at app.js:${i + 1}:1` })),
    [1, 2, 3],
  );
  fs.writeFileSync(path.join(configDir, 'problems', '9.json'), '{"half');
  assert.equal(web.summary().count, 3);
  assert.equal(web.record('answering', new Error('x')), 10);
  const blocked = path.join(configDir, 'file');
  fs.writeFileSync(blocked, '');
  const log = createProblemLog({ configDir: blocked });
  assert.equal(log.record('starting', new Error('x')), null);
  assert.equal(log.report(), null);
});

test('one damaged file does not stop the log', (t) => {
  const log = createProblemLog({ configDir: makeDir(t) });
  log.record('starting', new Error('x'));
  const odd = ['{"at":"2026"}', 'null', '[]', '{"at":"a","last_at":"b","times":1}', '{"half'];
  odd.forEach((text, i) => fs.writeFileSync(path.join(log.dir, `${50 + i}.json`), text));
  assert.deepEqual([log.summary().count, log.summary().latest.number], [1, 1]);
  assert.match(log.report(), /Problem 1,/);
  assert.equal(log.record('answering', new RangeError('x')), 55);
});

test('a screen that keeps failing cannot push out what the server noted', (t) => {
  const log = createProblemLog({ configDir: makeDir(t) });
  assert.equal(log.record('starting', new Error('x')), 1);
  for (let n = 1; n <= 210; n += 1) log.recordScreen({ name: 'Error', frames: [`app.js:${n}:1`] });
  assert.equal(log.summary().count, 101);
  assert.match(log.report(1), /Problem 1,[\s\S]*starting/);
});

test('a process that stops by a fault says why, and still stops', (t) => {
  const configDir = makeDir(t);
  const file = path.resolve(import.meta.dirname, '../src/problem-log.mjs');
  const code = `const { createProblemLog } = await import(${JSON.stringify(file)});
    createProblemLog({ configDir: ${JSON.stringify(configDir)} }).watchProcess();
    Promise.reject(new TypeError('${WORD}'));`;
  assert.notEqual(spawnSync(process.execPath, ['--input-type=module', '-e', code]).status, 0);
  const log = createProblemLog({ configDir });
  assert.match(log.report(), /stopped without warning\nWhat: TypeError/);
  assertClean(log);
});

async function openServer(t) {
  const dir = makeDir(t);
  const app = createStudioServer({
    spaces: null,
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    researchKeyHex: 'c3'.repeat(32),
    accessSecret: 'code',
  });
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => app.server.close(done)));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', body: JSON.stringify({ secret: 'code' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const { csrf } = await (await fetch(`${base}/api/status`, { headers: { cookie } })).json();
  const ask = (at, { signedIn = true, ...opts } = {}) =>
    fetch(base + at, { ...opts, headers: signedIn ? { cookie, 'x-thoughtknot-csrf': csrf } : {} });
  return { ...app, ask };
}

test('the server notes a fault in both vaults, gives its number to the user, and tells a stranger nothing', async (t) => {
  const { ask, store, problems, server } = await openServer(t);
  store.get = () => {
    throw new TypeError(`Cannot read properties of undefined (reading '${WORD}')`);
  };
  for (const zone of ['research', 'private']) {
    const res = await ask(`/api/zones/${zone}/collections/items/${WORD}`);
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.deepEqual(body, { code: 'internal', error: 'Something went wrong in the app. (Problem 1)', problem: 1 });
  }
  assertClean(problems);
  const page = await (await ask('/api/host/problems')).json();
  assert.match(page.report, /GET \/api\/zones\/:x\/collections\/items\/:x\nWhat: TypeError, used something/);
  assert.equal((await ask('/api/host/problems', { signedIn: false })).status, 403);
  assert.equal((await ask('/api/host/problems', { method: 'POST', body: '{}', signedIn: false })).status, 403);

  const noted = await ask('/api/host/problems', {
    method: 'POST',
    body: JSON.stringify({ name: 'RangeError', screen: 'notes' }),
  });
  assert.deepEqual(await noted.json(), { problem: 2 });
  assert.match(problems.report(2), /a screen, notes\nWhat: RangeError/);

  const status = t.mock.method(store.keyRing, 'status', () => {
    throw new Error(WORD);
  });
  const own = await (await ask('/api/status')).json();
  status.mock.restore();
  assert.equal(own.problem, 3);
  assert.ok(server.listening);
});

test('a refusal is not a problem', async (t) => {
  const { ask, problems } = await openServer(t);
  assert.equal((await ask('/api/zones/research/collections/items/nowhere')).status, 404);
  assert.equal((await ask('/api/zones/private/collections/items/x')).status, 403);
  assert.deepEqual(problems.summary(), { count: 0, latest: null });
});

function openPlugin(t, clipboard) {
  const dir = makeDir(t);
  const configDir = path.join(dir, 'config');
  const handler = createStudioMcpHandler({
    vaultRoot: path.join(dir, 'vault'),
    researchKeyHex: 'c3'.repeat(32),
    settingsStore: new AppSettingsStore({ configDir }),
    configPath: path.join(configDir, 'studio.json'),
    clipboard,
  });
  t.after(() => handler.close());
  const pass = windowPass(configDir);
  const call = (name, args, isWindow = false) =>
    handler.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { ...args, ...(isWindow ? { window_pass: pass } : {}) } },
    });
  return { call, handler, log: createProblemLog({ configDir }) };
}

test('no tool gives out the log, and an assistant is not told a number', async (t) => {
  let copied = '';
  const execFileImpl = (_file, _args, _opts, done) => {
    const child = new EventEmitter();
    child.stdin = new Writable({
      write: (chunk, _enc, next) => {
        copied += chunk;
        next();
      },
      final: (next) => {
        next();
        done(null);
      },
    });
    return child;
  };
  const { call, handler, log } = openPlugin(t, { platform: 'darwin', execFileImpl });
  const fail = () => {
    throw new RangeError(WORD);
  };
  const { list } = handler.store;
  handler.store.list = fail;
  handler.coordinator.researchRepo.getNode = fail;
  const asAssistant = await call('thoughtknot_list', { collection: 'items' });
  assert.equal(asAssistant.result.content[0].text, 'Something went wrong in the app.');
  const core = { path: `/nodes/${WORD}` };
  assert.equal(
    (await call('thoughtknot_core_request', core)).result.structuredContent.error,
    'Something went wrong in the app.',
  );
  const asWindow = await call('thoughtknot_core_request', core, true);
  assert.equal(asWindow.result.structuredContent.error, 'Something went wrong in the app. (Problem 2)');
  handler.store.list = list;
  assertClean(log);

  for (const args of [
    { action: 'copy' },
    { action: 'note', crash: {} },
    { action: 'read' },
    { action: 'copy', window_pass: 'f'.repeat(64) },
  ]) {
    const { result } = await call('thoughtknot_problem', args);
    assert.equal(result.isError, true);
    assert.equal(result.content[0].text, 'Only the app window can use this.');
  }
  assert.equal(copied, '');
  const answer = JSON.stringify(await call('thoughtknot_problem', { action: 'copy' }, true));
  assert.match(
    copied,
    /Problem 2, .*[\s\S]*the Antigravity plugin, thoughtknot_core_request GET \/nodes\/:x\nWhat: RangeError/,
  );
  assert.doesNotMatch(answer, /RangeError|core_request|Problem \d/);
  const noted = await call('thoughtknot_problem', { action: 'note', crash: { name: 'TypeError' } }, true);
  assert.deepEqual(noted.result.structuredContent, { problem: 3 });
});

test('a refusal from a tool keeps its own words', async (t) => {
  const { call, log } = openPlugin(t);
  const { result } = await call('thoughtknot_get', { collection: 'nothing', id: 'x' });
  assert.match(result.content[0].text, /not readable/);
  assert.equal(log.summary().count, 0);
  assert.ok(new Refusal('schema', 'x'));
});

test('a line of the bundle leads back to the same line of its file', () => {
  const bundle = buildStage2JsBundle(WEB).split('\n');
  for (const [file, text] of [
    ['app-shell-actions.js', 'export function startShell('],
    ['problem-report.js', 'export function startProblems('],
    ['words.js', 'export function wordsFor('],
  ]) {
    const own = fs.readFileSync(path.join(WEB, file), 'utf8').split('\n');
    const line = own.findIndex((one) => one.startsWith(text)) + 1;
    const inBundle = bundle.findIndex((one) => one.startsWith(text.replace('export ', ''))) + 1;
    assert.deepEqual(placeInBundle(WEB, inBundle), { file, line });
  }
  assert.equal(placeInBundle(WEB, 1), null);
});

/** Runs the watcher of the page by itself. */
function openWatch() {
  const window = new globalThis.EventTarget();
  let ms = 0;
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'problem-watch.js'), 'utf8'), {
    window,
    performance: { now: () => ms },
  });
  const news = [];
  const send = (type, more = {}) => window.dispatchEvent(Object.assign(new globalThis.Event(type), more));
  return { news, send, pass: (by) => (ms += by), watch: window.__TK_PROBLEMS__ };
}

test('a screen notes a fault once, without its words, and knows when the user had just acted', () => {
  const { news, send, pass, watch } = openWatch();
  const err = Object.assign(new TypeError(`Cannot read properties of undefined (reading '${WORD}')`), {});
  err.stack = `TypeError: ${err.message}\n    at ${WORD} (http://localhost:8787/app.js:10:20)`;
  send('error', { error: err });
  watch.listen((one) => news.push(one));
  send('error', { error: err });
  assert.equal(news.length, 1, 'one from before anyone listened, and no repeat');
  assert.deepEqual(
    { ...news[0].crash, frames: [...news[0].crash.frames] },
    {
      name: 'TypeError',
      meaning: 'used something that was not there',
      frames: ['app.js:10:20'],
    },
  );
  assert.doesNotMatch(JSON.stringify(news), new RegExp(WORD));
  assert.equal(news[0].isAct, false);
  pass(5000);
  send('keydown');
  send('error', { error: new RangeError('x') });
  assert.equal(news[1].isAct, true);

  for (const quiet of [
    Object.assign(new Error('Not found'), { status: 404 }),
    Object.assign(new Error('x'), { name: 'AbortError' }),
    new TypeError('Failed to fetch'),
    null,
  ]) {
    send('unhandledrejection', { reason: quiet });
  }
  watch.saw({ problem: 4 }, false);
  assert.equal(news.length, 2, 'a "no", a lost connection and a failed read say nothing');
  watch.saw({ problem: 4 }, true);
  watch.saw({ structuredContent: { error: 'Something went wrong in the app. (Problem 5)' } }, true);
  watch.saw(new Error(`${WORD} (Problem 6)`), true);
  assert.deepEqual(
    news.slice(2).map(({ number }) => number),
    [4, 5],
  );
});
