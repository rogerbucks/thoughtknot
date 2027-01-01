// A server on an empty made-up vault, for the tests that load a folder (#3589).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const SECRET = crypto.randomBytes(24).toString('hex');
export const PASS = crypto.randomBytes(24).toString('hex');
export const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export async function start(t, zone = 'research') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-folder-'));
  const srv = createStudioServer({
    spaces: null,
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    accessSecret: SECRET,
    researchKeyHex: 'd4'.repeat(32),
    dbPollMs: 0,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => srv.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  const signIn = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: SECRET }),
  });
  const cookie = signIn.headers.get('set-cookie').split(';')[0];
  const { csrf } = await signIn.json();
  const ask = (at, { headers = {}, ...more } = {}) =>
    fetch(`${base}${at}`, { ...more, headers: { cookie, 'x-thoughtknot-csrf': csrf, ...headers } });
  const send = async (at, body, zoneNow = zone) => {
    const headers = { 'content-type': 'application/json' };
    const r = await ask(`/api/core/${zoneNow}${at}`, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const sendFile = async (about, buf) => {
    const headers = { 'x-thoughtknot-name': encodeURIComponent(JSON.stringify(about)) };
    const r = await ask(`/api/core/${zone}/loads/files`, { method: 'POST', headers, body: buf });
    return { status: r.status, ...(await r.json()) };
  };
  const read = async (at) => (await ask(`/api/core/${zone}${at}`)).json();
  return { dir, srv, ask, send, sendFile, read, coordinator: srv.coordinator };
}
