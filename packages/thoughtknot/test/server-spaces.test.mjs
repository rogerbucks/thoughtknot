// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { NEW_SPACE_TOOLS, NOT_IN_NEW_SPACES } from '../src/server-spaces.mjs';
import { createStudioServer } from '../src/server.mjs';
import { FileAppKey } from '../src/space-keys.mjs';
import { changeSpaceState, listPath, runAlone } from '../src/space-list.mjs';
import { tryAlone } from '../src/space-locks.mjs';
import { createSpace } from '../src/spaces.mjs';

const KEY = crypto.randomBytes(32).toString('hex');
const ACCESS_CODE = crypto.randomUUID();

/** Starts the web app on a free port and signs in. */
async function start(t, { isOn = true, home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-wall-')) } = {}) {
  const configDir = path.join(home, 'config');
  const app = {
    configDir,
    spacesRoot: path.join(home, 'spaces'),
    keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
  };
  const made = createStudioServer({
    vaultRoot: path.join(home, 'vault'),
    configDir,
    researchKeyHex: KEY,
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: isOn ? app : null,
  });
  const { server, spaces } = made;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let isStopped = false;
  const stop = async () => {
    if (isStopped) return;
    isStopped = true;
    server.close();
    await once(server, 'close');
  };
  t.after(async () => {
    await stop();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const base = `http://localhost:${server.address().port}`;
  let cookie = '';
  const ask = async (url, { method = 'GET', body, csrf = '' } = {}) => {
    const res = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // A page, not an answer of the API.
    }
    return { status: res.status, text, json, headers: res.headers };
  };
  const signedIn = await ask('/api/auth/login', { method: 'POST', body: { secret: ACCESS_CODE } });
  cookie = signedIn.headers.get('set-cookie').split(';')[0];
  /** One workspace as its page sees it: its address and its own token. */
  const page = async (code) => {
    const { csrf } = (await ask(`/s/${code}/api/status`)).json;
    const at = (url, options = {}) => ask(`/s/${code}${url}`, { csrf, ...options });
    const write = (title) =>
      at('/api/core/research/nodes', {
        method: 'POST',
        body: { role: 'element', kind: 'note', topic: 'workspace-main', title },
      });
    const tool = (name, args = {}) => at('/api/thoughtknot/rpc', { method: 'POST', body: { name, arguments: args } });
    return { code, csrf, at, write, tool };
  };
  /** Live updates of one workspace, as they come in. */
  const listen = (code) =>
    new Promise((resolve) => {
      const seen = { text: '', isEnded: false };
      const req = http.get(`${base}/s/${code}/api/events`, { headers: { cookie } }, (res) => {
        res.on('data', (part) => {
          seen.text += part;
          resolve(seen);
        });
        res.on('close', () => (seen.isEnded = true));
      });
      req.on('error', () => (seen.isEnded = true));
    });
  return { ...made, app, home, ask, page, listen, stop, appCsrf: signedIn.json.csrf, first: spaces?.firstCode };
}

async function until(check, what) {
  for (let left = 100; left > 0; left -= 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(what);
}

test('while it is switched off, the app is as before and knows no workspace address', async (t) => {
  const { ask, appCsrf, app } = await start(t, { isOn: false });
  assert.equal((await ask('/s/abcdefghijkl/api/status')).status, 404);
  const saved = await ask('/api/core/research/nodes', {
    method: 'POST',
    csrf: appCsrf,
    body: { role: 'element', kind: 'note', topic: 'workspace-main', title: 'As before' },
  });
  assert.equal(saved.status, 201);
  assert.equal(fs.existsSync(listPath(app.configDir)), false);
  assert.equal(fs.existsSync(app.spacesRoot), false);
});

test('what is written in one workspace is in no answer of another', async (t) => {
  const { app, page, first } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const b = await page(createSpace({ ...app, name: 'Client B', kind: 'client' }).code);
  const pages = [
    [await page(first), 'mangofirst'],
    [a, 'mangoalpha'],
    [b, 'mangobravo'],
  ];
  const ids = new Map();
  for (const [here, word] of pages) {
    const saved = await here.write(`Secret ${word}`);
    assert.equal(saved.status, 201, saved.text);
    ids.set(word, saved.json.node.id);
  }
  for (const [here, own] of pages) {
    const others = pages.map(([, word]) => word).filter((word) => word !== own);
    const answers = [
      await here.at('/api/status'),
      await here.at('/api/core/research/nodes'),
      await here.at('/api/core/research/search?q=mango'),
      await here.at('/api/zones/research/search?q=mango'),
      await here.at('/api/core/research/revisions'),
      await here.at('/api/host/confirms'),
      await here.tool('thoughtknot_app_snapshot'),
      await here.tool('thoughtknot_search', { query: 'mango' }),
      await here.tool('thoughtknot_core_query', { where: [] }),
      ...(await Promise.all(others.map((word) => here.at(`/api/core/research/nodes/${ids.get(word)}`)))),
    ];
    for (const { text } of answers) for (const word of others) assert.equal(text.includes(word), false, text);
    const finds = answers.filter(({ text }) => text.includes(own)).length;
    assert.ok(finds >= 5, `only ${finds} answers had its own note, so this test looks in the wrong place`);
    for (const word of others) {
      assert.equal((await here.at(`/api/core/research/nodes/${ids.get(word)}`)).status, 404);
    }
  }
});

test("a page's token works in its own workspace only", async (t) => {
  const { app, ask, page, first, appCsrf } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const own = await page(first);
  const body = { role: 'element', kind: 'note', topic: 'workspace-main', title: 'Wrong place' };
  for (const [code, csrf] of [
    [a.code, own.csrf],
    [a.code, appCsrf],
    [first, a.csrf],
    [first, appCsrf],
  ]) {
    const res = await ask(`/s/${code}/api/core/research/nodes`, { method: 'POST', csrf, body });
    assert.equal(res.status, 403);
  }
  assert.equal((await a.write('Right place')).status, 201);
});

test('a request that names no workspace is refused, and a wrong code gives one answer', async (t) => {
  const { ask, appCsrf } = await start(t);
  for (const url of ['/api/core/research/nodes', '/api/zones/research/collections/topics', '/api/events']) {
    const res = await ask(url, { csrf: appCsrf });
    assert.deepEqual([res.status, res.json.code], [409, 'reload'], url);
  }
  const lost = [];
  for (const code of ['abcdefghijkl', 'UPPERCASE', 'x', '..%2Fvault', '']) {
    lost.push((await ask(`/s/${code}/api/core/research/nodes`)).text);
  }
  assert.equal(new Set(lost).size, 1, lost.join('\n'));
  for (const url of [
    '/s/abcdefghijkl/api/host/settings',
    '/s/abcdefghijkl/styles.css',
    '/s/abcdefghijkl/mcp/external',
  ]) {
    assert.equal((await ask(url)).status, 404, url);
  }
});

test('without a sign-in every code gives the same answer, and the page is the same', async (t) => {
  const { app, first, server } = await start(t);
  const a = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const get = async (url) => {
    const res = await fetch(`http://localhost:${server.address().port}${url}`);
    return `${res.status} ${await res.text()}`;
  };
  const codes = [first, a.code, 'abcdefghijkl'];
  const api = await Promise.all(codes.map((code) => get(`/s/${code}/api/core/research/nodes`)));
  assert.equal(new Set(api).size, 1);
  assert.match(api[0], /^403/);
  const pages = await Promise.all(codes.map((code) => get(`/s/${code}/app`)));
  assert.equal(new Set(pages).size, 1);
  assert.match(pages[0], /^200/);
});

test('live updates reach only windows on the same workspace', async (t) => {
  const { app, page, listen, first } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const [inA, inFirst] = [await listen(a.code), await listen(first)];
  const record = { name: 'Only here' };
  const saved = await a.at('/api/zones/research/collections/topics/only-here', { method: 'PUT', body: record });
  assert.equal(saved.status, 200, saved.text);
  await until(() => inA.text.includes('only-here'), 'no live update came');
  const own = await page(first);
  await own.at('/api/zones/research/collections/topics/in-first', { method: 'PUT', body: record });
  await until(() => inFirst.text.includes('in-first'), 'no live update came');
  assert.equal(inFirst.text.includes('only-here'), false);
  assert.equal(inA.text.includes('in-first'), false);
});

test('a new workspace has no private notes, mail, files or backups yet, and says so', async (t) => {
  const { app, page } = await start(t);
  const code = createSpace({ ...app, name: 'Mine', kind: 'personal' }).code;
  const mine = await page(code);
  for (const [method, url] of [
    ['GET', '/api/core/private/nodes'],
    ['GET', '/api/zones/private/collections/topics'],
    ['POST', '/api/host/vault/init'],
    ['POST', '/api/host/import'],
    ['POST', '/api/zones/research/intake/run'],
    ['POST', '/api/zones/research/references/capture'],
    ['GET', '/api/zones/research/watchers'],
    ['GET', '/api/sqlcipher/capabilities'],
  ]) {
    assert.equal((await mine.at(url, { method, body: method === 'POST' ? {} : undefined })).status, 503, url);
  }
  for (const name of NOT_IN_NEW_SPACES) {
    assert.equal((await mine.tool(name)).status, 503, name);
  }
  const names = THOUGHTKNOT_TOOLS.map((tool) => tool.name).sort();
  assert.deepEqual([...NEW_SPACE_TOOLS, ...NOT_IN_NEW_SPACES].sort(), names, 'every tool is on one of the two lists');
  assert.equal(fs.existsSync(path.join(app.spacesRoot, code, 'private')), false);
});

test('one that another program needs alone is let go, and opens again after', async (t) => {
  const { app, page, listen, spaces } = await start(t);
  const { code } = createSpace({ ...app, name: 'Client A', kind: 'client' });
  const a = await page(code);
  await a.write('Before');
  const live = await listen(code);
  assert.equal(tryAlone(app.configDir, code), null);
  let during = null;
  await runAlone(app, code, { during: 'updating', waitMs: 5000 }, async () => {
    during = await a.at('/api/core/research/nodes');
  });
  assert.equal(during.status, 503);
  await until(() => live.isEnded, 'the live updates went on');
  assert.match((await a.at('/api/core/research/nodes')).text, /Before/);

  changeSpaceState(app, code, { from: 'ready', to: 'archived' });
  assert.equal((await a.write('Too late')).status, 503);
  spaces.look();
  tryAlone(app.configDir, code)();
});

test('one that nobody uses is closed, and one with an open window is not', async (t) => {
  const { app, page, listen, spaces } = await start(t);
  const a = await page(createSpace({ ...app, name: 'Client A', kind: 'client' }).code);
  const b = await page(createSpace({ ...app, name: 'Client B', kind: 'client' }).code);
  await listen(b.code);
  spaces.closeAfterMs = 0;
  spaces.look();
  assert.deepEqual([...spaces.open.keys()], [b.code]);
  assert.equal((await a.write('Open again')).status, 201);
});

test('with a damaged list the app starts, and no notes are shown or made', async (t) => {
  const before = await start(t);
  const { code } = createSpace({ ...before.app, name: 'Client A', kind: 'client' });
  await before.stop();
  fs.writeFileSync(listPath(before.app.configDir), '{}');
  const { ask, home } = await start(t, { home: before.home });
  for (const at of [before.first, code]) {
    const res = await ask(`/s/${at}/api/core/research/nodes`);
    assert.deepEqual([res.status, res.json.code], [503, 'needs_repair']);
  }
  assert.equal((await ask('/api/status')).status, 200);
  assert.equal(fs.readFileSync(listPath(path.join(home, 'config')), 'utf8'), '{}');
});
