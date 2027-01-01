// proves: security_contract
// The history of the settings (#3509): what changed, putting it back, and what is never written down.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { NAMED } from '../src/settings-log.mjs';
import { readSettings } from '../src/reminders.mjs';
import { CHANGE_FASTMAIL_KEY_TOOL, handleChangeFastmailKeyTool } from '../src/secret-prompt.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
import { LANGUAGE_TOOL } from '../src/language-settings.mjs';
import { handleLanguageTool, saveReminderSettings } from '../src/settings-save.mjs';
import { FIRST_SETTINGS } from '../web/reminder-times.js';
import { REGION_CHOICES } from '../web/region.js';
import { drawParts, openHistory } from '../web/note-history.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';
import { start } from './folder-load-fixture.mjs';
import { openVault } from './baseline-vault.mjs';

async function until(isTrue) {
  for (let i = 0; i < 200 && !isTrue(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(isTrue(), String(isTrue));
}

async function open(t) {
  const app = await start(t);
  const key = Buffer.alloc(32, 7);
  app.srv.appSettings._customKeyProvider = { getKey: () => key, setKey: () => {} };
  const host = async (method, at, body) => {
    const headers = { 'content-type': 'application/json' };
    const r = await app.ask(`/api/host/${at}`, { method, headers, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const save = (body) => host('PUT', 'settings', body);
  const list = async (query = '') => (await app.read(`/history${query}`)).changes;
  const back = (step) => app.send('/history/setting', { step });
  return { ...app, host, save, list, back };
}
const said = ({ parts }) => parts.map(({ name, was, now }) => [name, was, now]);

test('a setting that changed is in the history, can be found and put back, and that can be put back too', async (t) => {
  const app = await open(t);
  assert.equal((await app.save({ settings: { stepInOnDoubleClick: true } })).settings.stepInOnDoubleClick, true);
  await app.save({ settings: { stepInOnDoubleClick: true } });
  const [on, ...none] = await app.list('?kind=setting');
  assert.equal(none.length, 0, 'saving the same again is no change');
  assert.equal(on.label, 'Changed the setting "Double-click to step into nested containers"');
  assert.deepEqual([on.by, on.setting], ['me', { can: true }]);
  assert.deepEqual(said(on), [['Double-click to step into nested containers', 'Off', 'On']]);
  assert.equal((await app.list('?words=double-click')).length, 1);

  assert.equal((await app.back(on.step)).status, 200);
  assert.equal(app.srv.appSettings.getSettings().stepInOnDoubleClick, false);
  const refused = await app.back(on.step);
  assert.equal(refused.status, 409);
  assert.match(refused.error, /changed again since/);
  const [off] = await app.list();
  assert.deepEqual(said(off)[0].slice(1), ['On', 'Off']);
  await app.back(off.step);
  assert.equal(app.srv.appSettings.getSettings().stepInOnDoubleClick, true);
});

test('the language, the reminders and the way of working are put back in the same way', async (t) => {
  const app = await open(t);
  await app.host('POST', 'language', { device: { language: 'en-AU' } });
  assert.equal((await app.list()).length, 0, 'the window only read them');
  await app.host('POST', 'language', { region: { dateOrder: 'ymd', currency: 'AUD' }, ai: { on: true } });
  const [language] = await app.list();
  assert.equal(language.label, 'Changed the setting "Dates" and 2 more');
  assert.deepEqual(said(language), [
    ['Dates', 'Automatic', 'Year first'],
    ['Money for new fields', 'Automatic', 'Australian Dollar'],
    ['Tell AI my language and formats', 'Off', 'On'],
  ]);
  await app.back(language.step);
  const now = await app.host('POST', 'language', {});
  assert.deepEqual([now.region, now.ai.on], [{}, false]);

  await app.send('/reminders', { settings: { isOn: true, from: '20:00' } });
  const [reminders] = await app.list();
  assert.deepEqual(said(reminders), [
    ['Reminders', 'Off', 'On'],
    ['Quiet time starts', '21:00', '20:00'],
  ]);
  await app.back(reminders.step);
  assert.deepEqual((await app.read('/reminders')).settings, { ...FIRST_SETTINGS });

  const { setWorkflow, readWorkflow } = await import('../src/workflow.mjs');
  setWorkflow(app.coordinator.researchDb, 'check');
  const [way] = await app.list();
  assert.deepEqual(said(way), [['When changes by assistants show', 'Straight away', 'After I check']]);
  // Less strict is for the window that asks who it is.
  await Promise.resolve(app.back(way.step)).catch(() => {});
  assert.equal(readWorkflow(app.coordinator.researchDb), 'check');
  setWorkflow(app.coordinator.researchDb, 'straight');
  await app.back((await app.list())[0].step);
  assert.equal(readWorkflow(app.coordinator.researchDb), 'check');
});

test('one press in History puts the old setting back, and says why when it can not', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  saveReminderSettings(fx.repo.studioDb, { isQuiet: false });
  const isRow = (el) => el.classList.contains('tk-hist-head') && /"Quiet time"/.test(fx.words(el));
  const isBack = (el) => el.dataset?.k === 'history-back';
  await openHistory(fx.ws.inner());
  await until(() => fx.all().some(isRow));
  await fx.click(fx.all().find(isRow));
  await until(() => fx.all().some(isBack));
  await fx.click(fx.all().find(isBack));
  await until(() => readSettings(fx.repo.studioDb.db).isQuiet);
  await until(() => fx.all().filter(isRow).length === 2);
  assert.match(fx.said(), /The old setting is back/);
  await fx.click(fx.all().find(isBack));
  await until(() => /not put back\. It was changed again since/.test(fx.said()));
});

test('no key, address, folder, private word or time zone is ever in the history', async (t) => {
  const app = await open(t);
  const settings = {
    fastmailMailbox: 'zz-mailbox',
    tier1Markers: ['zz-marker'],
    watcherAllowedEmails: ['zz-me@example.com'],
    vaultRoot: '/zz-folder',
    omlxUrl: 'http://zz-host/v1',
  };
  const saved = await app.save({ settings, secrets: { fastmailToken: 'zz-secret', zzOther: 'zz-two' } });
  assert.equal(saved.status, 200, saved.error);
  await app.save({ clearSecrets: ['fastmailToken'] });
  await app.host('POST', 'language', { region: { timeZone: 'Africa/Lagos' } });
  await app.send('/reminders', { settings: { zone: 'Africa/Lagos' } });
  const rows = app.coordinator.researchDb.db.prepare("SELECT * FROM revisions WHERE table_name = 'settings'").all();
  assert.equal(rows.length, 5);
  assert.doesNotMatch(JSON.stringify(rows), /zz|Lagos/);

  const changes = await app.list();
  assert.deepEqual(
    changes.flatMap(({ parts }) => parts.map(({ name }) => name)).sort(),
    ['A key', 'Address of the local AI', 'Fastmail key', 'Fastmail key', 'Fastmail mailbox', 'Folder of your notes', 'Time zone', 'Time zone of quiet time', 'Who alerts can be sent to', 'Words that make a note private'], // prettier-ignore
  );
  for (const one of changes) {
    assert.deepEqual(one.setting, { can: false });
    assert.equal((await app.back(one.step)).status, 404);
  }
  const drawn = drawParts({ doc: makeFakeDoc() }, changes[0]).map((el) => el.textContent);
  assert.deepEqual(drawn, ['Time zone of quiet time', 'It changed. For safety, its value is not kept here.']);
});

test('every setting has a name, so none is left out of the history', () => {
  const all = new AppSettingsStore({ configDir: '/nowhere-at-all' }).getSettings();
  // Those are worked out from the others.
  const own = Object.keys(all).filter((key) => !key.startsWith('resolved'));
  assert.deepEqual(Object.keys(NAMED.app).sort(), own.sort());
  assert.deepEqual(Object.keys(NAMED.reminders).sort(), Object.keys(FIRST_SETTINGS).sort());
  for (const key of Object.keys(REGION_CHOICES)) assert.ok(NAMED.language[key], key);
});

test('a save that fails half-way logs what it saved, and says that it failed', async (t) => {
  const app = await open(t);
  const out = await app.save({ settings: { stepInOnDoubleClick: true }, clearSecrets: ['not a name!'] });
  assert.notEqual(out.status, 200);
  assert.deepEqual(said((await app.list())[0])[0].slice(1), ['Off', 'On']);

  await app.save({ secrets: { fastmailToken: 'one' } });
  const half = await app.save({ clearSecrets: ['fastmailToken'], secrets: { 'not a name!': 'two' } });
  assert.notEqual(half.status, 200);
  assert.equal(app.srv.appSettings.getSecret('fastmailToken'), '');
  const keys = (await app.list('?words=fastmail')).map(({ label }) => label);
  assert.equal(keys.length, 2, 'the key that went is in the history');

  app.srv.appSettings.listSecretStatus = () => {
    throw new Error('unreadable');
  };
  const worse = await app.save({ settings: { stepInOnDoubleClick: false }, secrets: { 'not a name!': 'two' } });
  assert.notEqual(worse.status, 200);
  assert.deepEqual(said((await app.list())[0])[0].slice(1), ['On', 'Off'], 'also when the keys cannot be read');
});

test('what can be put back is, also when another value of the same save is not kept, and old rows stay whole', async (t) => {
  const app = await open(t);
  await app.save({ settings: { stepInOnDoubleClick: true, fastmailMailbox: 'zz' } });
  const [both] = await app.list();
  assert.deepEqual(await app.back(both.step), { status: 200, ok: true, left: true });
  const now = app.srv.appSettings.getSettings();
  assert.deepEqual([now.stepInOnDoubleClick, now.fastmailMailbox], [false, 'zz']);
  const labels = async () => (await app.list()).map(({ label }) => label);
  await app.save({ settings: { fastmailMailbox: 'zz-2' } });
  const { setWorkflow } = await import('../src/workflow.mjs');
  for (const way of ['check', 'straight', 'check']) setWorkflow(app.coordinator.researchDb, way);
  const parts = async () => (await app.list()).map(said);
  const saidBefore = await parts();
  const before = await labels();
  compactRevisions(app.coordinator.researchDb, { olderThanIso: '2099-01-01T00:00:00.000Z', keepNewest: 0 });
  assert.deepEqual(await labels(), before);
  assert.deepEqual(await parts(), saidBefore, 'with each value, also of the way of working');
});

test('the key window and the Antigravity window write in the history too', async (t) => {
  const app = await open(t);
  const { appSettings } = app.srv;
  const { coordinator } = app;
  const secretPrompt = {
    platform: 'darwin',
    execFileImpl: (_c, _a, _o, done) => done(null, 'key:fmu1-abcdefabcdefabcdef', ''),
  };
  const said = await handleChangeFastmailKeyTool(
    1,
    CHANGE_FASTMAIL_KEY_TOOL,
    {},
    { isAppWindow: true, appSettings, coordinator, secretPrompt },
  );
  assert.equal(said.result.structuredContent.state, 'saved', JSON.stringify(said));
  handleLanguageTool(1, LANGUAGE_TOOL, { region: { clock: '24' } }, { isAppWindow: true, appSettings, coordinator });
  assert.deepEqual(
    (await app.list()).map(({ label }) => label),
    ['Changed the setting "Clock"', 'Changed the setting "Fastmail key"'],
  );
});

test('an assistant is not told that a setting changed, and can put none back', async (t) => {
  const v = openVault(t);
  const { savingSettings } = await import('../src/settings-log.mjs');
  let isOn = false;
  savingSettings(v.db, { group: 'reminders', read: () => ({ isOn }) }, () => (isOn = true));
  const seen = await v.ask('GET', '/revisions');
  assert.doesNotMatch(JSON.stringify(seen), /settings|Reminders/);
  const step = v.db.db.prepare("SELECT tx_id FROM revisions WHERE table_name = 'settings'").pluck().get();
  const out = await v.ask('POST', '/history/setting', { step });
  assert.equal(out.structuredContent.ok, false);
  assert.ok(fs.existsSync(path.dirname(v.vaultRoot)));
});
