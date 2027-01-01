// proves: storage_contract, security_contract
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { keepFeedsFresh } from '../src/feed-refresh.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { keepReminding } from '../src/reminder-notices.mjs';
import { addReminder, saveSettings } from '../src/reminders.mjs';
import { SpaceReminders, placeOfJob } from '../src/space-jobs.mjs';
import { resolveSpacesRoot } from '../src/space-files.mjs';
import { appPlaces } from '../src/space-keys.mjs';
import { changeSpaceState, requireSpaceList } from '../src/space-list.mjs';
import { tryAlone } from '../src/space-locks.mjs';
import { settingsOfSpace, spaceSettingsPath } from '../src/space-settings.mjs';
import { adoptFirstSpace, createSpace, openSpace } from '../src/spaces.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { createWatcherFromTemplate } from '../src/watcher-config.mjs';
import { runDueWatchers } from '../src/watcher-daemon.mjs';
import { saveWatcher } from '../src/watcher-engine.mjs';
import { dispatchWatcherNotifications } from '../src/watcher-notify.mjs';

const JOB = path.join(import.meta.dirname, '..', 'src', 'watcher-daemon.mjs');

/** The first workspace, with mail of its own, and two others. */
function threeSpaces(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-space-jobs-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const vaultRoot = path.join(home, 'vault');
  const configDir = path.join(home, 'config');
  const env = { THOUGHTKNOT_CONFIG_DIR: configDir, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', HOME: home };
  const app = appPlaces({ homeDir: home, env });
  const keyHex = crypto.randomBytes(32).toString('hex');
  const db = openResearchDb({
    dbPath: path.join(vaultRoot, 'research.sqlite'),
    keyProvider: new EnvKeyProvider({ keyHex }),
  });
  const { code: first } = adoptFirstSpace({ ...app, vaultRoot, db });
  db.close();
  const a = createSpace({ ...app, name: 'Client A', kind: 'client' }).code;
  const b = createSpace({ ...app, name: 'Client B', kind: 'client' }).code;
  const key = crypto.randomBytes(32);
  const appSettings = new AppSettingsStore({ configDir, keyProvider: { getKey: () => key, setKey() {} } });
  appSettings.updateSettings({
    fastmailMailbox: 'First mail',
    tier1Markers: ['mango'],
    omlxUrl: 'http://127.0.0.1:9/v1',
  });
  appSettings.setSecret('fastmailToken', 'token-of-the-first');
  appSettings.setSecret('omlxApiKey', 'model-key');
  return { home, app, env: { ...env, THOUGHTKNOT_RESEARCH_KEY: keyHex }, vaultRoot, first, a, b, appSettings };
}

test('mail and alerts are set for each workspace, and none means none', (t) => {
  const { app, a, b, appSettings } = threeSpaces(t);
  const [ofA, ofB] = [a, b].map((code) => settingsOfSpace(appSettings, app, code));
  const mail = ({ fastmailMailbox, watcherAllowedEmails }) => [fastmailMailbox, watcherAllowedEmails];
  assert.deepEqual(mail(ofA.getSettings()), ['', []]);
  assert.equal(ofA.getSecret('fastmailToken'), '');
  assert.equal(ofA.listSecretStatus().secrets.fastmailToken.configured, false);
  assert.deepEqual(
    [ofA.getSettings().tier1Markers, ofA.getSettings().omlxUrl, ofA.getSecret('omlxApiKey')],
    [['mango'], 'http://127.0.0.1:9/v1', 'model-key'],
    'the words that mark private text and the model are the same for all',
  );

  ofA.updateSettings({ fastmailMailbox: 'Client A mail', watcherAllowedEmails: ['Desk@Example.com'] });
  ofA.setSecret('fastmailToken', 'token-of-client-a');
  ofB.setSecret('fastmailToken', 'token-of-client-b');
  assert.deepEqual(mail(ofA.getSettings()), ['Client A mail', ['desk@example.com']]);
  assert.deepEqual(
    [ofA, ofB].map((one) => one.getSecret('fastmailToken')),
    ['token-of-client-a', 'token-of-client-b'],
  );
  assert.equal(mail(ofB.getSettings())[0], '');
  assert.equal(appSettings.getSecret('fastmailToken'), 'token-of-the-first');
  assert.equal(appSettings.getSettings().fastmailMailbox, 'First mail');
  const file = fs.readFileSync(spaceSettingsPath(app.configDir), 'utf8');
  assert.doesNotMatch(file, /Client A mail|token-of|example\.com/, 'a mailbox or an address can name a client');

  // What belongs to the whole app is not changed from here.
  assert.throws(() => ofA.updateSettings({ omlxUrl: 'http://127.0.0.1:1/v1' }), { code: 'unavailable' });
  assert.throws(() => ofA.setSecret('omlxApiKey', 'x'), { code: 'unavailable' });
  ofA.deleteSecret('fastmailToken');
  assert.equal(ofA.getSecret('fastmailToken'), '');
  assert.equal(ofB.getSecret('fastmailToken'), 'token-of-client-b');

  // A copy of one under another code doesn't open, and a damaged file gives none.
  const mixed = JSON.parse(fs.readFileSync(spaceSettingsPath(app.configDir), 'utf8'));
  mixed.spaces[a] = mixed.spaces[b];
  fs.writeFileSync(spaceSettingsPath(app.configDir), JSON.stringify(mixed));
  assert.throws(() => ofA.getSecret('fastmailToken'), { code: 'unavailable' });
  fs.writeFileSync(spaceSettingsPath(app.configDir), '{');
  assert.throws(() => ofB.getSecret('fastmailToken'), { code: 'unavailable' });
  assert.deepEqual(mail(ofB.getSettings()), ['', []]);
  ofB.setSecret('fastmailToken', 'again');
  assert.equal(ofB.getSecret('fastmailToken'), 'again');
});

const RSS = `<rss><channel><title>ACSC</title><item><title>Node.js CVE-2026-8888</title><link>https://www.cyber.gov.au/n</link><description>Update Node.js. Critical.</description></item></channel></rss>`;
const feed = async () => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from(RSS) });

function inStore(app, code, fn) {
  const space = openSpace({ ...app, code });
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: space.root, keyProvider: { openDb: () => space.db } });
  const store = new SqliteVaultStore(space.root, { coordinator, disablePrivate: true });
  try {
    return fn(store, space.db);
  } finally {
    store.close();
    space.close();
  }
}

const addWatcher = (app, code, id, more = {}) =>
  inStore(app, code, (store) =>
    saveWatcher(store, {
      watcher: createWatcherFromTemplate('cyber-acsc', {
        id,
        enabled: true,
        applicability: { use_assets: false, keywords: ['node'], min_severity: 'low' },
        ...more,
      }),
    }),
  );
const resultOf = (app, code, id) =>
  inStore(app, code, (store) => ({
    status: store.get('research', 'recipes', id).last_status,
    found: store.list('research', 'sources').length,
  }));

test('the watcher job runs what is due in each workspace, and one that fails stops nobody', async (t) => {
  const { app, vaultRoot, first, a, b, appSettings } = threeSpaces(t);
  addWatcher(app, a, 'feed');
  addWatcher(app, b, 'feed');
  addWatcher(app, b, 'mail', { source: { adapter: 'fastmail', url: '', allowed_hosts: [], mailbox: 'Alerts' } });
  const place = placeOfJob(app, vaultRoot);
  const asked = [];
  const run = () =>
    place.inOthers({ appSettings }, ({ store, settingsStore }) =>
      runDueWatchers(store, {
        settingsStore,
        fetchImpl: (url, options) => {
          asked.push(JSON.stringify(options ?? {}));
          return feed(url);
        },
      }),
    );
  assert.deepEqual(await run(), [
    { code: a, ran: 1, errors: 0, total: 1 },
    { code: b, ran: 2, errors: 1, total: 2 },
  ]);
  assert.deepEqual(resultOf(app, a, 'feed'), { status: 'completed', found: 1 });
  assert.equal(resultOf(app, b, 'mail').status, 'error', 'it has no key, and the one of the first is not used');
  assert.doesNotMatch(asked.join(), /token-of-the-first/);
  assert.deepEqual(
    (await run()).map((one) => one.ran),
    [0, 0],
    'nothing is due twice',
  );

  // Alone in one, archived, and with files that are gone.
  const release = tryAlone(app.configDir, a);
  assert.match((await run())[0].skipped, /using it/);
  release();
  changeSpaceState(app, a, { from: 'ready', to: 'archived' });
  fs.rmSync(path.join(app.spacesRoot, b, 'space-key.json'));
  const [only, ...more] = await run();
  assert.deepEqual([only.code, only.errors, more.length], [b, 1, 0]);

  assert.equal(place.isFirstOn(), true);
  const letGo = place.hold();
  assert.equal(tryAlone(app.configDir, first), null, 'no restore runs through it');
  letGo();
  changeSpaceState(app, first, { from: 'ready', to: 'archived' });
  assert.equal(place.isFirstOn(), false);
  const elsewhere = placeOfJob(app, path.join(vaultRoot, 'other'));
  await assert.rejects(
    elsewhere.inOthers({ appSettings }, run),
    { part: 'place' },
    'nobody is left out without a word',
  );
});

test('the job itself runs them, and leaves an archived first workspace alone', (t) => {
  const { app, env, vaultRoot, first, a } = threeSpaces(t);
  addWatcher(app, a, 'mail', { source: { adapter: 'fastmail', url: '', allowed_hosts: [], mailbox: 'Alerts' } });
  const job = () => {
    const args = [JOB, '--once', '--vault', vaultRoot, '--config-dir', app.configDir, '--json'];
    const done = spawnSync(process.execPath, args, { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.ok(done.stdout, done.stderr);
    return { exitCode: done.status, ...JSON.parse(done.stdout) };
  };
  const out = job();
  assert.deepEqual([out.exitCode, out.errors, out.others.map(({ code, ran }) => [code, ran])[0]], [1, 1, [a, 1]]);
  assert.ok(out.lists);
  changeSpaceState(app, first, { from: 'ready', to: 'archived' });
  const later = job();
  assert.deepEqual([later.exitCode, later.lists, later.others.length], [0, undefined, 2]);
});

/** Just enough of a mail server to take one mail. */
function answerOfMail(body) {
  const account = 'u1';
  const mail = 'urn:ietf:params:jmap:mail';
  if (!body) return { apiUrl: 'https://api.fastmail.com/jmap/api/', primaryAccounts: { [mail]: account } };
  const answers = {
    'Mailbox/get': { list: [{ id: 'd', role: 'drafts' }] },
    'Identity/get': { list: [{ id: 'i', email: 'desk@example.com' }] },
    'Email/set': { created: { alertEmail: { id: 'e' } } },
    'EmailSubmission/set': { created: { alertSub: { id: 's' } } },
  };
  return { methodResponses: JSON.parse(body).methodCalls.map(([name, , id]) => [name, answers[name], id]) };
}

test('a notice or a mail from another workspace says no word of it', async (t) => {
  const { app, a, appSettings } = threeSpaces(t);
  const said = [];
  const settingsStore = settingsOfSpace(appSettings, app, a);
  settingsStore.updateSettings({ watcherAllowedEmails: ['desk@example.com'] });
  settingsStore.setSecret('fastmailToken', 'token-of-client-a');
  const mailed = [];
  await dispatchWatcherNotifications({
    watcher: {
      name: 'Mango deal',
      notifications: { macos_notify: true, min_priority: 'low', email_to: 'desk@example.com' },
    },
    assessed: [{ applicable: true, priority: 'high', item: { title: 'Mango advisory' } }],
    settingsStore,
    fetchImpl: async (_url, { body } = {}) => {
      mailed.push(String(body ?? ''));
      const text = JSON.stringify(answerOfMail(body));
      return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
    },
    execFileImpl: (_file, args) => said.push(args.join(' ')),
    platform: 'darwin',
  });
  assert.equal(said.length, 1);
  assert.doesNotMatch(said[0], /Mango/);
  assert.match(said[0], /A watcher found something/);
  assert.match(mailed.at(-1), /A watcher found something/);
  assert.doesNotMatch(mailed.join(), /Mango/);
});

test('reminders work in every workspace that is not archived, also while it is closed', (t) => {
  const { app, a, b } = threeSpaces(t);
  const NOW = Date.now();
  const HOUR = 3_600_000;
  const remind = (code, due) =>
    inStore(app, code, (_store, db) => {
      saveSettings(db.db, { isOn: true, onMac: true, isQuiet: false });
      const { id } = new CoreRepository(db).createNode({
        role: 'element',
        kind: 'note',
        title: 'Mango deal',
        topic: 'workspace-main',
      });
      addReminder(db, { kind: 'note', node_id: id, due }, NOW);
    });
  remind(a, NOW + HOUR);
  const sent = [];
  const send = ({ title, body }) => sent.push(`${title}: ${body}`);
  const reminders = new SpaceReminders(app, { openParts: () => null, options: { send, platform: 'darwin' } });
  const look = (at) => reminders.check(requireSpaceList(app), at);
  look(NOW);
  assert.deepEqual(sent, []);
  // Closed, without a change, and nothing due: it is not opened again.
  const { nextAt } = reminders.seen.get(a);
  assert.equal(nextAt, NOW + HOUR);
  assert.equal(reminders.seen.get(b).nextAt, Infinity);
  look(NOW + HOUR);
  look(NOW + HOUR + 1);
  assert.deepEqual(sent, ['ThoughtKnot: Something is due in ThoughtKnot.']);

  // One that is set later is seen because the file changed.
  remind(b, NOW + 2 * HOUR);
  look(NOW + 2 * HOUR);
  assert.equal(sent.length, 2);
  remind(a, NOW + 3 * HOUR);
  changeSpaceState(app, a, { from: 'ready', to: 'archived' });
  look(NOW + 3 * HOUR);
  assert.equal(sent.length, 2);
});

test('a fault in one workspace, also in the first, stops nobody else', (t) => {
  const { app, env, vaultRoot, a, b } = threeSpaces(t);
  for (const code of [a, b]) {
    inStore(app, code, (_store, db) => {
      saveSettings(db.db, { isOn: true, onMac: true, isQuiet: false });
      const about = { role: 'element', kind: 'note', title: 'x', topic: 'workspace-main' };
      const { id } = new CoreRepository(db).createNode(about);
      addReminder(db, { kind: 'note', node_id: id, due: Date.now() + 60_000 });
    });
  }
  const noted = [];
  let sent = 0;
  const reminders = new SpaceReminders(app, {
    openParts: (code) => {
      if (code === a) throw new TypeError('broken');
      return null;
    },
    problems: { record: (doing) => noted.push(doing) },
    options: { send: () => (sent += 1), platform: 'darwin' },
  });
  reminders.check(requireSpaceList(app), Date.now() + 120_000);
  assert.deepEqual([sent, noted.length], [1, 1]);

  addWatcher(app, a, 'mail', { source: { adapter: 'fastmail', url: '', allowed_hosts: [], mailbox: 'Alerts' } });
  fs.writeFileSync(path.join(vaultRoot, 'research.sqlite'), 'not a database');
  const args = [JOB, '--once', '--vault', vaultRoot, '--config-dir', app.configDir, '--json'];
  const done = spawnSync(process.execPath, args, { env: { ...process.env, ...env }, encoding: 'utf8' });
  assert.equal(done.status, 1);
  assert.equal(resultOf(app, a, 'mail').status, 'error', 'it had its turn');
});

test('while the web app runs, an archived first workspace is left alone and the others still have their turn', async (t) => {
  const seen = { reminders: 0, lists: 0, others: 0 };
  let isOn = true;
  const spaces = { isFirstOn: () => isOn, remind: () => (seen.others += 1) };
  const first = {
    get researchDb() {
      return void (seen.reminders += 1);
    },
  };
  const store = {
    get isSqliteBacked() {
      return void (seen.lists += 1);
    },
  };
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['setInterval'] });
  const stops = [
    keepReminding(first, { everyMs: 10, spaces }),
    keepFeedsFresh(store, { everyMs: 10, isOn: () => spaces.isFirstOn() }),
  ];
  t.mock.timers.tick(10);
  assert.ok(seen.reminders > 0 && seen.lists > 0 && seen.others === 1, JSON.stringify(seen));
  isOn = false;
  const { reminders, lists } = seen;
  t.mock.timers.tick(10);
  assert.deepEqual(seen, { reminders, lists, others: 2 });
  for (const stop of stops) stop();
  t.mock.timers.tick(10);
  assert.equal(seen.others, 2);
});

test('a settings folder of its own keeps its workspaces in there', () => {
  const home = path.join(os.tmpdir(), 'tk-places');
  const own = path.join(home, 'elsewhere');
  const placesFor = (configDir) => appPlaces({ homeDir: home, env: {}, platform: 'linux', configDir });
  assert.equal(placesFor(own).spacesRoot, path.join(own, 'spaces'));
  assert.equal(placesFor(undefined).spacesRoot, resolveSpacesRoot(home));
});
