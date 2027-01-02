// Unit tests for packages/thoughtknot/src/tk-cli.mjs: space-plugin/space-router door routing,
// single- & multi-workspace --in enforcement, Finance exclusion, --fields projection, unknown-flag refusal,
// Tier 1 private/private.sqlite refusal, and pre-flight OmlxClient egress guard (#4007).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { countFileLines, findLongFunctions } from '../../../scripts/dev-fast.mjs';
import { createStudioServer } from '../src/server.mjs';
import { withJobs, withSpaceGiven } from '../src/space-access.mjs';
import { appPlaces } from '../src/space-keys.mjs';
import { requireSpaceList } from '../src/space-list.mjs';
import { changeAccess, createSpace } from '../src/spaces.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { OmlxClient } from '../src/omlx-client.mjs';
import { executeTkCli, parseTkCliArgs, pickProjectedFields, projectReadResult } from '../src/tk-cli.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TK_CLI_PATH = path.join(PKG_DIR, 'src', 'tk-cli.mjs');
const TEST_KEY = crypto.randomBytes(32).toString('hex');

function makeVault(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-cli-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const coord = new StudioSqliteCoordinator({
    vaultRoot: dir,
    ownerRole: 'server',
    keyHex: TEST_KEY,
  });
  coord.close();
  return dir;
}

async function makeWorkspaceEnv(t, { giveSecondToPlugin = true, finance = 'no' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-cli-spaces-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const configDir = path.join(root, 'config');
  const firstVault = path.join(root, 'first');
  const app = appPlaces({ homeDir: root, env: { THOUGHTKNOT_CONFIG_DIR: configDir }, platform: 'linux' });
  const prevKey = process.env.THOUGHTKNOT_RESEARCH_KEY;
  process.env.THOUGHTKNOT_RESEARCH_KEY = TEST_KEY;
  t.after(() => {
    if (prevKey === undefined) delete process.env.THOUGHTKNOT_RESEARCH_KEY;
    else process.env.THOUGHTKNOT_RESEARCH_KEY = prevKey;
  });

  const made = createStudioServer({
    vaultRoot: firstVault,
    configDir: app.configDir,
    researchKeyHex: TEST_KEY,
    dbPollMs: 0,
    spaces: app,
  });
  made.server.listen(0, '127.0.0.1');
  await once(made.server, 'listening');
  try {
    const firstCode = made.spaces.firstCode;
    const { code: secondCode } = createSpace({ ...app, name: 'Work', kind: 'client' });
    const pluginConn = requireSpaceList(app).connections.find((c) => c.kind === 'plugin');
    changeAccess(app, (list) => {
      const next = giveSecondToPlugin ? withSpaceGiven(list, pluginConn.id, secondCode) : list;
      return withJobs(next, pluginConn.id, { finance });
    });
    return { configDir, app, firstVault, firstCode, secondCode };
  } finally {
    made.server.close();
    await once(made.server, 'close');
  }
}

/** As Antigravity itself. No flag gives this. */
const PLUGIN = { isPlugin: true };

test('tk-cli.mjs and tk-cli-args.mjs respect <= 385 line cap and <= 100 line function cap', () => {
  for (const file of ['tk-cli.mjs', 'tk-cli-args.mjs']) {
    const src = fs.readFileSync(path.join(PKG_DIR, 'src', file), 'utf8');
    assert.ok(countFileLines(src) <= 385, `${file} exceeds 385 lines (${countFileLines(src)})`);
    assert.deepEqual(findLongFunctions(src), [], `${file} has function > 100 lines`);
  }
});

test('tk-cli enforces Tier 2 only, refuses unknown flags, and parses --spans', async (t) => {
  const vault = makeVault(t);
  await assert.rejects(
    () => executeTkCli(['list', 'items', '--vault', vault, '--zone', 'private']),
    (err) => err.code === 'privacy',
  );
  await assert.rejects(
    () => executeTkCli(['list', 'items', '--vault', path.join(vault, 'private.sqlite')]),
    (err) => err.code === 'privacy',
  );
  await assert.rejects(
    () => executeTkCli(['propose-note', '--vault', vault, '--name', 'Bad', '--trust-status', 'official']),
    (err) => err.code === 'trust',
  );
  assert.throws(
    () => parseTkCliArgs(['list', 'items', '--ofset', '50']),
    (err) => err.code === 'schema' && /Unknown CLI flag/.test(err.message),
  );
  const withSpans = parseTkCliArgs(['propose-note', '--name', 'Span', '--spans', '[{"id":"s1","text":"hi"}]']);
  assert.equal(withSpans.toolArgs.spans.length, 1);
});

test('tk-cli refuses mismatched --in when only one workspace (or no workspace list) is active', async (t) => {
  // 1) Multi-workspace app where plugin was ONLY granted firstCode (isPlain=true in router)
  const { configDir, firstCode, secondCode } = await makeWorkspaceEnv(t, { giveSecondToPlugin: false });
  await assert.rejects(
    () =>
      executeTkCli(
        ['propose-note', '--config-dir', configDir, '--in', secondCode, '--name', 'Must Not Land In Personal'],
        PLUGIN,
      ),
    (err) => err.code === 'not_found',
  );
  const firstItems = await executeTkCli(['list', 'items', '--config-dir', configDir, '--in', firstCode], PLUGIN);
  assert.equal(firstItems.result.records.length, 0, 'refused --in write must not land in firstCode');

  // 2) Plain vault with no workspace list refuses any --in flag
  const plainVault = makeVault(t);
  await assert.rejects(
    () =>
      executeTkCli([
        'list',
        'items',
        '--vault',
        plainVault,
        '--config-dir',
        path.join(plainVault, '.cfg'),
        '--in',
        'any-code',
      ]),
    (err) => err.code === 'not_found',
  );
});

test('tk-cli routes spaces, --plugin --in <workspace-code>, Finance exclusion, and --fields projection', async (t) => {
  const { configDir, firstCode, secondCode } = await makeWorkspaceEnv(t, { giveSecondToPlugin: true, finance: 'no' });

  // Without --plugin, default open connection only sees first workspace (never impersonates Antigravity)
  const openSpaces = await executeTkCli(['spaces', '--config-dir', configDir]);
  assert.equal(openSpaces.result.mode, 'single');

  const spacesOut = await executeTkCli(['spaces', '--config-dir', configDir], PLUGIN);
  assert.equal(spacesOut.result.mode, 'multi');
  assert.equal(spacesOut.result.workspaces.length, 2);

  await assert.rejects(
    () => executeTkCli(['list', 'items', '--config-dir', configDir], PLUGIN),
    (err) => err.code === 'schema' && /--in/.test(err.message),
  );

  await assert.rejects(
    () =>
      executeTkCli(
        [
          'propose-record',
          '--config-dir',
          configDir,
          '--in',
          secondCode,
          '--collection',
          'assets',
          '--record',
          JSON.stringify({ title: 'Secret Bank', gross_value: 100 }),
        ],
        PLUGIN,
      ),
    (err) => err.code === 'forbidden',
  );

  const proposed = await executeTkCli(
    [
      'propose-note',
      '--config-dir',
      configDir,
      '--in',
      secondCode,
      '--id',
      'space-note-1',
      '--name',
      'Space Two Note',
      '--note',
      'Long body omitted by projection',
    ],
    PLUGIN,
  );
  assert.equal(proposed.toolName, 'thoughtknot_propose_note_in');
  assert.equal(proposed.result.trust_status, 'not checked');
  // Where the note went is a notice, and the answer itself is not.
  assert.equal(proposed.notices[0], 'Saved in Work.');
  assert.doesNotMatch(proposed.notices.join(' '), /Space Two Note/);
  assert.match(proposed.textOutput, /^[^\n]*Space Two Note[^]*\nSaved in Work\./);

  const projectedList = await executeTkCli(
    ['list', 'items', '--config-dir', configDir, '--in', secondCode, '--fields', 'id,name,trust_status'],
    PLUGIN,
  );
  assert.deepEqual(projectedList.result.records, [
    { id: 'space-note-1', name: 'Space Two Note', trust_status: 'not checked' },
  ]);

  const firstList = await executeTkCli(['list', 'items', '--config-dir', configDir, '--in', firstCode], PLUGIN);
  assert.equal(firstList.result.records.length, 0);
});

test('pickProjectedFields and projectReadResult project get/list/search cleanly', () => {
  assert.deepEqual(
    pickProjectedFields({ id: '1', name: 'N', properties: { owner: 'A' }, note: 'big' }, ['id', 'properties.owner']),
    { id: '1', 'properties.owner': 'A' },
  );
  assert.deepEqual(projectReadResult('thoughtknot_get', { record: { id: '1', extra: 9 } }, ['id']).record, { id: '1' });
  assert.deepEqual(projectReadResult('thoughtknot_search', { results: [{ id: '1', s: 'S' }] }, ['id']).results, [
    { id: '1' },
  ]);
});

test('tk-cli isolates --config-dir and routes propose-note, propose-record, get, list, search, intake-run, link', async (t) => {
  const vault = makeVault(t);
  const configDir = path.join(vault, '.isolated-cfg');
  const prevKey = process.env.THOUGHTKNOT_RESEARCH_KEY;
  process.env.THOUGHTKNOT_RESEARCH_KEY = TEST_KEY;
  t.after(() => {
    if (prevKey === undefined) delete process.env.THOUGHTKNOT_RESEARCH_KEY;
    else process.env.THOUGHTKNOT_RESEARCH_KEY = prevKey;
  });

  // --config-dir without --vault writes inside configDir/vault (never real home vault)
  const isolatedOnlyCfg = path.join(vault, '.only-cfg');
  await executeTkCli(['propose-note', '--config-dir', isolatedOnlyCfg, '--id', 'iso-1', '--name', 'Isolated']);
  assert.ok(fs.existsSync(path.join(isolatedOnlyCfg, 'vault')));

  const proposed = await executeTkCli([
    'propose-note',
    '--vault',
    vault,
    '--config-dir',
    configDir,
    '--id',
    'note-alpha',
    '--name',
    'Alpha Note',
    '--note',
    'Solar thermal storage notes',
  ]);
  assert.equal(proposed.result.trust_status, 'not checked');

  const got = await executeTkCli(['get', 'items', 'note-alpha', '--vault', vault, '--config-dir', configDir]);
  assert.equal(got.result.record.name, 'Alpha Note');

  const rec = await executeTkCli([
    'propose-record',
    '--vault',
    vault,
    '--config-dir',
    configDir,
    '--collection',
    'questions',
    '--id',
    'q-1',
    '--record',
    JSON.stringify({ question: 'Is thermal storage viable?' }),
  ]);
  assert.equal(rec.result.saved.trust_status, 'not checked');

  const searched = await executeTkCli(['search', 'thermal', '--vault', vault, '--config-dir', configDir]);
  assert.ok(searched.result.count >= 1);

  const inboxDir = path.join(vault, 'research', 'inbox');
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.writeFileSync(path.join(inboxDir, 'clip.md'), '# Clipping\nBattery storage note\n', 'utf8');
  const intake = await executeTkCli([
    'intake-run',
    '--vault',
    vault,
    '--config-dir',
    configDir,
    '--collection',
    'items',
    '--ocr-mode',
    'none',
  ]);
  assert.equal(intake.result.ingested, 1);

  const linked = await executeTkCli(['link', '--vault', vault, '--config-dir', configDir, '--note', 'note-alpha']);
  assert.match(linked.result.link, /\/app\?note=note-alpha/);
});

test('tk-cli pre-checks oMLX egress before writes, supports loopback mock, and degrades offline', async (t) => {
  const vault = makeVault(t);
  const configDir = path.join(vault, '.isolated-cfg');
  const prevKey = process.env.THOUGHTKNOT_RESEARCH_KEY;
  process.env.THOUGHTKNOT_RESEARCH_KEY = TEST_KEY;
  t.after(() => {
    if (prevKey === undefined) delete process.env.THOUGHTKNOT_RESEARCH_KEY;
    else process.env.THOUGHTKNOT_RESEARCH_KEY = prevKey;
  });

  // An address elsewhere fails BEFORE saving note
  await assert.rejects(
    () =>
      executeTkCli(
        [
          'propose-note',
          '--vault',
          vault,
          '--config-dir',
          configDir,
          '--id',
          'never-saved',
          '--name',
          'Blocked Write',
          '--summarize',
        ],
        { omlxClient: new OmlxClient({ baseUrl: 'https://evil.example.com/v1' }) },
      ),
    (err) => err.code === 'egress_blocked',
  );
  const afterBlocked = await executeTkCli(['list', 'items', '--vault', vault, '--config-dir', configDir]);
  assert.equal(afterBlocked.result.records.length, 0, 'blocked egress must not save note before failing');

  await executeTkCli([
    'propose-note',
    '--vault',
    vault,
    '--config-dir',
    configDir,
    '--id',
    'n-sum',
    '--name',
    'Summary Test',
  ]);
  const mockFetch = async () =>
    new Response(JSON.stringify({ model: 'qwen-local', choices: [{ message: { content: '- concise point' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const withMock = await executeTkCli(
    ['get', 'items', 'n-sum', '--vault', vault, '--config-dir', configDir, '--summarize', '--omlx-model', 'qwen-local'],
    { fetchImpl: mockFetch },
  );
  assert.equal(withMock.summaryAssist.ok, true);

  const offline = await executeTkCli(
    ['get', 'items', 'n-sum', '--vault', vault, '--config-dir', configDir, '--summarize', '--omlx-model', 'qwen-local'],
    {
      fetchImpl: async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:8080');
      },
    },
  );
  assert.equal(offline.summaryAssist.offline, true);
});

test('tk-cli process emits single-encoded JSON with --json and SCRIPT REPORT in plain mode', (t) => {
  const vault = makeVault(t);
  const configDir = path.join(vault, '.isolated-cfg');
  const env = { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', THOUGHTKNOT_RESEARCH_KEY: TEST_KEY };

  const plain = execFileSync(
    process.execPath,
    [TK_CLI_PATH, 'propose-note', '--vault', vault, '--config-dir', configDir, '--name', 'CLI Note'],
    { cwd: PKG_DIR, env, encoding: 'utf8' },
  );
  assert.match(plain, /=== SCRIPT REPORT ===/);

  const jsonOut = execFileSync(
    process.execPath,
    [
      TK_CLI_PATH,
      'list',
      'items',
      '--vault',
      vault,
      '--config-dir',
      configDir,
      '--fields',
      'id,name,trust_status',
      '--json',
    ],
    { cwd: PKG_DIR, env, encoding: 'utf8' },
  );
  const parsed = JSON.parse(jsonOut);
  assert.equal(parsed.status, 'OK');
  assert.equal(parsed.text, undefined);
  assert.equal(parsed.data.records.length, 1);
});
