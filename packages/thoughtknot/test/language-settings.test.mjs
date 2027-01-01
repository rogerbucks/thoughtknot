// Settings › Language & Region, and the note that tells AI how the user writes (#3467, #3469).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { languageSettings, noteForAi, tellStyle, withStyleNote } from '../src/language-settings.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { handleLanguageTool } from '../src/settings-save.mjs';
import { handleAiRoutes } from '../src/server-routes.mjs';
import { makeFakeDoc } from './fake-dom.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const BRISBANE = { language: 'en-AU', timeZone: 'Australia/Brisbane' };
const configIn = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-language-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const plain = (text) => text.replace(/\s/g, ' ');

test('everything is automatic and AI is told nothing until the user says so', (t) => {
  const configDir = configIn(t);
  const first = languageSettings(configDir, { device: BRISBANE });
  assert.deepEqual(first.region, {});
  assert.deepEqual(first.ai, { on: false, zone: false });
  assert.match(first.note, /Australian English/, 'the user sees what would be sent');
  assert.equal(noteForAi({ configDir }), '');
  assert.deepEqual(fs.readdirSync(configDir), [], 'reading saves nothing');

  languageSettings(configDir, { region: { dateOrder: 'ymd', language: 'nonsense!', extra: 'x' }, device: BRISBANE });
  const kept = JSON.parse(fs.readFileSync(path.join(configDir, 'language.json'), 'utf8'));
  assert.deepEqual(kept, { region: { dateOrder: 'ymd' }, ai: { on: false, zone: false }, device: {} });
  fs.writeFileSync(path.join(configDir, 'language.json'), 'not json');
  assert.deepEqual(languageSettings(configDir).region, {}, 'a damaged file is as if nothing was set');
  assert.throws(() => languageSettings(configDir, { region: 'de' }), /must be an object/);
});

test('the note says how the user writes, and the time zone only with its own switch', (t) => {
  const configDir = configIn(t);
  languageSettings(configDir, { ai: { on: true }, device: BRISBANE });
  const note = plain(noteForAi({ configDir }));
  assert.equal(
    note,
    'How the user writes: Australian English, unless they use another language. In text, write dates as 31/12/2026, times as 5:05 pm, numbers as 1,234.5 and money as $1,234.50 (AUD). Use metric units. Weeks start on Monday. In tool fields, keep dates as 2026-12-31 and numbers plain.',
  );
  languageSettings(configDir, { ai: { on: true, zone: true }, device: BRISBANE });
  assert.match(noteForAi({ configDir }), /Their time zone is Australia\/Brisbane\./);
  assert.deepEqual(languageSettings(configDir, { ai: { on: false } }).ai, { on: false, zone: false });
  assert.equal(noteForAi({ configDir }), '');

  languageSettings(configDir, { region: { language: 'ar-EG' }, ai: { on: true }, device: BRISBANE });
  assert.doesNotMatch(noteForAi({ configDir }), /[\u200e\u200f\u061c]/, 'hidden marks would jumble the sentence');
});

test('what Settings shows is what AI is told, also after the device moved', (t) => {
  const configDir = configIn(t);
  languageSettings(configDir, { ai: { on: true, zone: true }, device: BRISBANE });
  const { note } = languageSettings(configDir, { device: { language: 'en-GB', timeZone: 'Europe/London' } });
  assert.match(note, /British English[\s\S]*Europe\/London/);
  assert.equal(noteForAi({ configDir }), note);
});

test('a calendar with other years is named in the note', (t) => {
  const configDir = configIn(t);
  const noteWith = (region) => languageSettings(configDir, { region, device: BRISBANE }).note;
  assert.match(noteWith({ calendar: 'persian' }), /1405 \(Persian Calendar, for 2026-12-31\)/);
  assert.match(noteWith({ calendar: null, language: 'th' }), /2569 \(Buddhist Calendar/);
});

test('an assistant gets the note after an answer, never after an error, and the user’s own window never', async (t) => {
  const dir = configIn(t);
  const settingsStore = new AppSettingsStore({ configDir: path.join(dir, 'config') });
  const handler = createStudioMcpHandler({
    vaultRoot: path.join(dir, 'vault'),
    settingsStore,
    configPath: path.join(dir, 'config', 'studio.json'),
    getSetupStatus: () => ({ needsSetup: false, issues: [] }),
  });
  t.after(() => handler.close());
  const call = (name, args, how) =>
    handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, how);
  const list = ['thoughtknot_list', { collection: 'items' }];
  const isTold = (answer) => JSON.stringify(answer).includes('How the user writes');
  assert.equal(isTold(await call(...list)), false);

  const refused = await call('thoughtknot_app_language', { ai: { on: true } });
  assert.equal(refused.result.isError, true);
  assert.equal(noteForAi(settingsStore), '', 'an assistant can’t turn it on');

  const saved = await call('thoughtknot_app_language', { ai: { on: true }, device: BRISBANE }, { isSignedIn: true });
  assert.equal(saved.result.structuredContent.ai.on, true);
  assert.equal(isTold(await call(...list)), true);
  assert.equal(isTold(await call(...list, { isSignedIn: true })), false);
  assert.equal(isTold(await call('thoughtknot_get', { collection: 'items', id: 'nowhere' })), false);
  assert.equal(isTold(await call('thoughtknot_app_language', {})), false, 'nor can it read the settings');
});

test('an outside connection has no settings, so it never gets the note', () => {
  const answer = { result: { content: [{ type: 'text', text: 'x' }] } };
  assert.equal(tellStyle(answer, null), answer);
  assert.throws(() => handleLanguageTool(1, 'thoughtknot_app_language', {}, { isAppWindow: true }), /Only the user/);
});

test('the local AI is told in its one system message', async (t) => {
  const appSettings = { configDir: configIn(t) };
  const asked = [{ role: 'user', content: 'Hello' }];
  assert.equal(withStyleNote(asked, appSettings), asked);
  languageSettings(appSettings.configDir, { ai: { on: true }, device: BRISBANE });
  const [first, ...rest] = withStyleNote([{ role: 'system', content: 'Be brief.' }, ...asked], appSettings);
  assert.match(first.content, /^How the user writes[\s\S]*\n\nBe brief\.$/);
  assert.deepEqual(rest, asked);

  let sent = null;
  const omlx = { chat: async ({ messages }) => ((sent = messages), { text: '' }) };
  const res = { writeHead: () => res, setHeader() {}, end() {} };
  const url = new URL('http://127.0.0.1/api/ai/chat');
  const ask = (body) => {
    const req = (async function* () {
      yield Buffer.from(JSON.stringify(body));
    })();
    Object.assign(req, { headers: { 'content-type': 'application/json' }, method: 'POST' });
    return handleAiRoutes({ req, res, method: 'POST', pathname: url.pathname, url, omlx, appSettings });
  };
  // Which vault the words are from has to be said, so private ones can't pass as research by leaving it out.
  await assert.rejects(ask({ messages: asked }), /Unknown vault zone/);
  assert.equal(sent, null);
  await ask({ messages: asked, zone: 'research' });
  assert.equal(sent.length, 2);
  assert.match(sent[0].content, /Australian English/);
});

test('the screen saves each change at once, and puts it back when that fails', async (t) => {
  const doc = makeFakeDoc();
  const all = (el) => [el, ...el.children.flatMap(all)];
  const host = doc.createElement('div');
  host.replaceChildren = (...nodes) => {
    host.textContent = '';
    host.append(...nodes);
  };
  const by = (id) => all(host).find((el) => el.id === id);
  const says = (text) => all(host).some((el) => el._text.includes(text));
  doc.getElementById = by;
  const kept = new Map();
  const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  globalThis.window = { localStorage };
  globalThis.document = { documentElement: {} };
  await import('../web/language-settings.js');
  const { region } = await import('../web/region.js');
  let told = '';
  const settings = globalThis.window.__TK_LANGUAGE__;
  settings.renderSettings(host, { doc, tagSearchable: (el) => el, tell: (text) => (told = text), drawn() {} });
  assert.equal(by('tk-language-dateOrder').disabled, true, 'nothing to change before the computer answers');

  const asked = [];
  let fail = false;
  let redrawn = 0;
  let refuse = false;
  const configDir = configIn(t);
  const call = async (change) => {
    asked.push(change);
    if (refuse) return undefined;
    if (fail) throw new Error('offline');
    const { words, ...answer } = languageSettings(configDir, change);
    return { ...answer, ...(words !== undefined && { words: hasWords ? words : null }) };
  };
  let hasWords = false;
  await settings.connect({ call, redraw: () => redrawn++ });
  assert.deepEqual(asked, [{}, { words: 'en' }], 'opening the app says nothing about the device');
  assert.equal(by('tk-language-dateOrder').disabled, false);
  assert.ok(says('Nothing is sent'));
  assert.equal(by('tk-language-ai-zone').disabled, true);

  const pick = async (id, value) => {
    by(id).value = value;
    by(id).onchange();
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  await pick('tk-language-language', 'de');
  assert.deepEqual(asked.at(-2).region, { language: 'de' });
  assert.match(region().day('2026-12-31'), /Dez|12/);
  assert.equal(redrawn, 1);
  assert.deepEqual(asked.at(-1), { words: 'de' }, 'the words are asked for once the language is known');
  assert.equal(globalThis.document.documentElement.lang, 'en-GB', 'the words on the screen are still English');
  assert.equal(globalThis.document.documentElement.dir, 'ltr');
  assert.ok(says('Menus are in English for now'));
  await pick('tk-language-language', 'ar-XB');
  assert.equal(globalThis.document.documentElement.dir, 'rtl', 'the page turns around with its words');
  hasWords = true;
  await pick('tk-language-language', 'ar');
  assert.equal(globalThis.document.documentElement.lang, 'ar', 'the words of the language are here');
  assert.equal(globalThis.document.documentElement.dir, 'rtl');
  assert.ok(says('A draft by AI') || says('مسودة'), 'nobody who speaks it has checked it');
  assert.equal(JSON.parse(kept.get('tk-studio:words')).language, 'ar', 'the next start has them at once');
  hasWords = false;
  await pick('tk-language-language', 'de');
  assert.equal(globalThis.document.documentElement.dir, 'ltr');

  globalThis.window.getComputedStyle = () => ({ getPropertyValue: () => '2' });
  doc.documentElement = globalThis.document.documentElement;
  await pick('tk-language-calendar', 'islamic-umalqura');
  const whole = by('tk-language-calendar').parentNode.children.at(-1);
  assert.match(whole._text, /Umm al-Qura/, 'a closed box cuts a long choice short, so it stands below too');
  await pick('tk-language-calendar', '');
  delete globalThis.window.getComputedStyle;

  fail = true;
  await pick('tk-language-dateOrder', 'ymd');
  assert.match(told, /That was not saved/);
  assert.deepEqual(region().set, { language: 'de' });
  assert.deepEqual(JSON.parse(kept.get('tk-studio:region')), { language: 'de' });

  fail = false;

  refuse = true;
  told = '';
  await pick('tk-language-dateOrder', 'ymd');
  assert.match(told, /That was not saved/, 'an answer with no settings in it is a failure too');
  assert.deepEqual(region().set, { language: 'de' });
  assert.equal(by('tk-language-dateOrder').value, '');
  refuse = false;
  by('tk-language-ai').checked = true;
  by('tk-language-ai').onchange();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(asked.at(-1).ai, { on: true });
  assert.ok(says('AI is told exactly this'));
  assert.equal(by('tk-language-ai-zone').disabled, false);

  // The other app turns AI off and picks a clock. This one is older, and must bring neither back.
  languageSettings(configDir, { ai: { on: false }, region: { clock: '24' } });
  await pick('tk-language-dateOrder', 'dmy');
  assert.equal(asked.at(-1).ai, undefined);
  assert.deepEqual(region().set, { language: 'de', dateOrder: 'dmy', clock: '24' });
  assert.equal(by('tk-language-ai').checked, false);
  languageSettings(configDir, { region: { digits: 'thai' } });
  settings.renderSettings(host, { doc, tagSearchable: (el) => el, tell() {}, drawn() {} });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(region().set.digits, 'thai', 'opening Settings reads what the other app saved');
  by('tk-language-reset').onclick();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(region().set, {});
});
