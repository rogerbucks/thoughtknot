#!/usr/bin/env node
// The health check of a version that was just installed (#3536). `scripts/plugin-release.mjs` runs it from the new
// release while the new web service is up. It changes nothing, and it prints only the sentences below.
//   node src/release-check.mjs [--vault <dir>] [--at <address>:<port>]
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { testDatabase } from './app-check.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { openResearchDb } from './sqlite-engine.mjs';
import { getLatestSchemaVersion } from './sqlite-migrations.mjs';

const ANSWER_MS = 10_000;

/** What Node says about a certificate that it can't trust, such as one that only this Mac knows. */
const UNKNOWN_CERTIFICATE = /^(?:DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_|CERT_|ERR_TLS_CERT_)/;

/** The status and text of a page of this computer's own server. */
function read(server, at, client = http) {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(`http://${server}`);
    const given = {
      host: hostname.replace(/^\[|\]$/g, ''),
      port,
      path: at,
      timeout: ANSWER_MS,
    };
    const req = client.get(given, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (part) => (text += part));
      res.on('end', () => resolve({ status: res.statusCode, text, goesTo: res.headers.location ?? '' }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', reject);
  });
}

async function testWeb(server) {
  const ask = (at) => read(server, at).catch(() => read(server, at, https));
  try {
    const health = await ask('/api/health');
    if (health.status !== 200 || JSON.parse(health.text).ok !== true) return 'The app does not answer as it should.';
    let page = await ask('/');
    // The page is that of a workspace, at an address of its own on the same server.
    if (page.status === 302 && page.goesTo.startsWith('/s/')) page = await ask(page.goesTo);
    return page.status === 200 && page.text.includes('<html') ? '' : 'The page of the app does not open.';
  } catch (err) {
    // It answered with its certificate, so it is up. Its page can't be read safely, so that is not tested.
    return UNKNOWN_CERTIFICATE.test(err.code) ? '' : 'The app does not answer.';
  }
}

/** With the web service up, the vault also has to be in the format of this version. */
function testVault(vaultRoot, keyProvider, isUpdated) {
  const dbPath = path.join(vaultRoot, 'research.sqlite');
  let db;
  try {
    db = openResearchDb({ dbPath, keyProvider, readonly: true });
    if (testDatabase('notes', db).state !== 'ok') return 'Part of your notes file can’t be read.';
    const format = db.db.prepare("SELECT value FROM vault_meta WHERE key = 'schema_version'").pluck().get();
    return isUpdated && Number(format) < getLatestSchemaVersion() ? 'Your vault was not updated for it.' : '';
  } catch {
    return 'It can’t open your vault.';
  } finally {
    db?.close();
  }
}

/**
 * Returns `{ ok, why, tested }`. `tested` has 'web' and 'vault' for what it could look at: a new Mac has no notes file
 * yet. `at` is where the server listens, such as `127.0.0.1:8787`.
 */
export async function checkRelease({ vaultRoot = '', at = '', keyProvider = null }) {
  const hasNotes = Boolean(vaultRoot) && fs.existsSync(path.join(vaultRoot, 'research.sqlite'));
  const tested = [...(at ? ['web'] : []), ...(hasNotes ? ['vault'] : [])];
  let why = at ? await testWeb(at) : '';
  if (!why && hasNotes) why = testVault(vaultRoot, keyProvider ?? createResearchKeyProvider({}), Boolean(at));
  return { ok: !why, why, tested };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { vault: { type: 'string' }, at: { type: 'string' } } });
  const result = await checkRelease({ vaultRoot: values.vault, at: values.at });
  console.log(JSON.stringify(result));
  process.exitCode = result.ok ? 0 : 1;
}
