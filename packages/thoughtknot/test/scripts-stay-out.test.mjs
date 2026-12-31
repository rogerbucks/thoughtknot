// All workspaces have one address and one sign-in (#3553), so nothing that a note holds may ever run as a script.
// proves: security_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../src/server.mjs';
import { FileAppKey } from '../src/space-keys.mjs';

const ACCESS_CODE = crypto.randomUUID();
const RUN = 'globalThis.ran = true';

async function start(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-scripts-'));
  const configDir = path.join(home, 'config');
  const { server } = createStudioServer({
    vaultRoot: path.join(home, 'vault'),
    configDir,
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    accessSecret: ACCESS_CODE,
    dbPollMs: 0,
    spaces: {
      configDir,
      spacesRoot: path.join(home, 'spaces'),
      keyStore: new FileAppKey({ filePath: path.join(configDir, 'app.key') }),
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    fs.rmSync(home, { recursive: true, force: true });
  });
  const base = `http://localhost:${server.address().port}`;
  let headers = {};
  const ask = (url, body, more = {}) =>
    fetch(base + url, { method: body === undefined ? 'GET' : 'POST', body, headers: { ...headers, ...more } });
  const res = await ask('/api/auth/login', JSON.stringify({ secret: ACCESS_CODE }), {
    'content-type': 'application/json',
  });
  headers = { cookie: res.headers.get('set-cookie').split(';')[0], 'x-thoughtknot-csrf': (await res.json()).csrf };
  const { code } = await (
    await ask('/api/host/spaces', JSON.stringify({ name: 'Client A' }), { 'content-type': 'application/json' })
  ).json();
  headers['x-thoughtknot-csrf'] = (await (await ask(`/s/${code}/api/status`)).json()).csrf;
  return { ask, at: `/s/${code}` };
}

/** What a page may run, from its own answer. */
const rulesOf = (res) =>
  Object.fromEntries(
    res.headers
      .get('content-security-policy')
      .split(';')
      .map((rule) => rule.trim().split(/\s+/))
      .map(([name, ...values]) => [name, values]),
  );

test('both pages of a workspace run only scripts that the server knows', async (t) => {
  const { ask, at } = await start(t);
  for (const page of ['/', '/app']) {
    const res = await ask(at + page);
    const html = await res.text();
    const rules = rulesOf(res);
    assert.deepEqual(rules['object-src'], ["'none'"], page);
    assert.deepEqual(rules['base-uri'], ["'none'"], page);
    assert.deepEqual(rules['frame-ancestors'], ["'none'"], page);
    for (const from of rules['script-src']) assert.match(from, /^'(?:self|sha256-[\w+/=]+)'$/, page);
    const inline = html.match(/<script>/gi)?.length ?? 0;
    assert.equal(rules['script-src'].length - 1, inline, page);
  }
});

test('a file from a note runs nothing, whatever it is called and whatever the browser says that it is', async (t) => {
  const { ask, at } = await start(t);
  const files = [
    ['a.js', 'text/javascript', RUN],
    ['a.mjs', 'application/javascript', RUN],
    ['a.html', 'text/html', `<script>${RUN}</script>`],
    ['a.svg', 'image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg"><script>${RUN}</script></svg>`],
    ['a.xhtml', 'application/xhtml+xml', `<html xmlns="http://www.w3.org/1999/xhtml"><script>${RUN}</script></html>`],
    ['a.css', 'text/css', '* { color: red }'],
  ];
  for (const [name, type, words] of files) {
    const added = await ask(`${at}/api/core/research/files?topic=workspace-main`, words, {
      'content-type': type,
      'x-thoughtknot-name': name,
    });
    const { node } = await added.json();
    assert.equal(added.status, 201, name);
    const res = await ask(`${at}/api/core/research/files/${node.id}`);
    assert.equal(res.status, 200, name);
    assert.equal(await res.text(), words);
    // Without a type for scripts, and with nosniff, a page that may run what comes from this address still refuses it.
    assert.doesNotMatch(res.headers.get('content-type'), /javascript|ecmascript|html|xml|css/, name);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', name);
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; sandbox", name);
    assert.match(res.headers.get('content-disposition'), /^attachment/, name);
  }
});
