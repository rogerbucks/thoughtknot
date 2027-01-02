// The history of the settings that one device keeps for itself (#3509).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createDeviceHistory, deviceHistory } from '../web/device-history.js';
import { openHistory } from '../web/note-history.js';
import { openRealScreen } from './note-screen-fixture.mjs';

/** The display settings of a page, and a browser that keeps them. */
function makePage({ isKept = true, start = {} } = {}) {
  const kept = new Map();
  const told = new Set();
  const prefs = { uiZoom: 1, themeMode: 'auto', lightTheme: 'blue-white', darkTheme: 'midnight-slate', ...start };
  const tell = () => told.forEach((fn) => fn({ ...prefs }));
  const page = {
    at: Date.parse('2027-01-01T02:00:00.000Z'),
    storage: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) },
    kept,
    prefs: {
      getPrefs: () => ({ ...prefs }),
      isKeptHere: () => isKept,
      setPref: (key, value) => ((prefs[key] = value), tell()),
      usePrefs: (more) => (Object.assign(prefs, more), tell()),
      subscribe: (fn) => told.add(fn),
    },
  };
  page.given = { prefs: () => page.prefs, storage: () => page.storage, now: () => page.at };
  page.set = (key, value, later = 120_000) => ((page.at += later), page.prefs.setPref(key, value));
  return page;
}
const said = ({ parts }) => parts.map(({ name, was, now }) => [name, was, now]);
function open(options) {
  const page = makePage(options);
  const history = createDeviceHistory(page.given);
  history.watch();
  history.watch();
  return { page, history };
}

test('a change says the old and the new value, and is kept when the page is opened again', () => {
  const { page, history } = open();
  page.set('textSize', 1.3);
  page.set('access', true);
  page.set('welcome', 3);
  const [access, size] = createDeviceHistory(page.given).list();
  assert.deepEqual(said(access), [['Accessibility view', 'Off', 'On']]);
  assert.deepEqual(said(size), [['Text size', 'The usual', '130%']]);
  assert.equal(size.label, 'Changed the setting "Text size"');
  assert.equal(history.list().length, 2, 'what is no setting is left out');
  assert.equal(history.list({ words: '130' }).length, 1);
  assert.equal(history.list({ words: 'lettering' }).length, 0);
});

test('a choice that is on until it is turned off says so, and goes back to on', () => {
  const { page, history } = open();
  page.set('swipes', false);
  const [change] = history.list();
  assert.deepEqual(said(change), [['Swipes', 'On', 'Off']]);
  assert.equal(history.putBack(change.step), true);
  assert.notEqual(page.prefs.getPrefs().swipes, false);
});

test('one press that sets two things, or a size pressed a few times, is one change', () => {
  const { page, history } = open();
  page.set('lightTheme', 'warm-linen');
  page.set('darkTheme', 'deep-forest', 5);
  for (const size of [1.1, 1.2, 1.3]) page.set('uiZoom', size, 5000);
  const [zoom, themes] = history.list();
  assert.deepEqual(said(zoom), [['UI Zoom', '100%', '130%']]);
  assert.equal(themes.label, 'Changed the setting "Light theme" and 1 more');
  page.set('uiZoom', 1, 5000);
  assert.equal(history.list().length, 1, 'and nothing is left of one that ends where it began');
});

test('an old setting is put back as a change of its own, but not over a later one', () => {
  const { page, history } = open();
  page.set('textSize', 1.3);
  page.set('textSize', 1.5);
  const [later, first] = history.list();
  assert.equal(history.putBack(first.step), false);
  assert.equal(page.prefs.getPrefs().textSize, 1.5);
  assert.equal(history.putBack(later.step), true);
  assert.equal(page.prefs.getPrefs().textSize, 1.3);
  assert.equal(history.list().length, 3);
  assert.equal(history.putBack(first.step), true);
  assert.equal(page.prefs.getPrefs().textSize, undefined, 'the usual size, also when that changes later');
  assert.equal(history.putBack(history.list()[0].step), true, 'and that can be put back too');
  assert.equal(page.prefs.getPrefs().textSize, 1.3);
});

test('a change made in another tab can be put back here, and what else that tab changed stays', () => {
  const { page, history } = open();
  const other = makePage();
  other.kept = page.kept;
  const there = createDeviceHistory({ ...other.given, storage: () => page.storage });
  there.watch();
  other.set('textSize', 1.3);
  other.set('corners', 'round');
  page.storage.setItem('tk-studio:ui-prefs', JSON.stringify(other.prefs.getPrefs()));
  const [, size] = history.list();
  assert.equal(history.putBack(size.step), true);
  const now = page.prefs.getPrefs();
  assert.deepEqual([now.textSize, now.corners], [undefined, 'round']);
  assert.equal(history.list().length, 3);
  assert.deepEqual(said(history.list()[0]), [['Text size', '130%', 'The usual']]);
});

test('a setting that another tab gave its usual value again stays so when this one puts something back', () => {
  const { page, history } = open();
  page.set('textSize', 1.3);
  page.set('corners', 'round');
  const { textSize: _gone, ...kept } = page.prefs.getPrefs();
  page.storage.setItem('tk-studio:ui-prefs', JSON.stringify(kept));
  assert.equal(history.putBack(history.list()[0].step), true);
  const now = page.prefs.getPrefs();
  assert.deepEqual([now.textSize, now.corners], [undefined, undefined]);
});

test('the page follows its settings before any note is read, also when it makes them late', (t) => {
  const page = makePage();
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = { localStorage: page.storage };
  const own = createDeviceHistory();
  own.watch();
  globalThis.window.__TK_UI_PREFS__ = page.prefs;
  own.watch();
  page.set('textSize', 1.3);
  assert.equal(own.list().length, 1);
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(
    app,
    /\nbindSettingsScreen\(\{[^;]*\}\);\nkeeping\.look\.watch\(\);/,
    'right after the settings are made',
  );
});

test('it keeps the newest 200, and a window or a list that keeps nothing does no harm', () => {
  const { page, history } = open();
  for (let i = 0; i < 205; i += 1) page.set('themeMode', i % 2 ? 'dark' : 'light');
  assert.equal(history.list().length, 200);
  page.kept.set('tk-studio:device-history', '[{"id":"x","at":"y","changes":[{"key":"constructor"}]}]');
  assert.deepEqual(history.list(), []);
  page.kept.set('tk-studio:device-history', '{');
  assert.deepEqual(history.list(), []);
  const window = open({ isKept: false });
  window.page.set('textSize', 1.3);
  assert.deepEqual(window.history.list(), []);
});

test('History shows it as on this device, not for one note, and puts it back', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const page = makePage();
  page.at = Date.now();
  const { window: was } = globalThis;
  globalThis.window = Object.assign(was ?? {}, { __TK_UI_PREFS__: page.prefs });
  Object.defineProperty(globalThis.window, 'localStorage', { configurable: true, value: page.storage });
  t.after(() => {
    delete globalThis.window.__TK_UI_PREFS__;
    delete globalThis.window.localStorage;
    globalThis.window = was;
  });
  deviceHistory.watch();
  page.set('textSize', 1.3, 0);
  const ctx = fx.ws.inner();
  const rows = () => fx.all().filter((el) => el.classList.contains('tk-hist-head') && /"Text size"/.test(fx.words(el)));
  const until = async (isTrue) => {
    for (let i = 0; i < 200 && !isTrue(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(isTrue(), String(isTrue));
  };
  await openHistory(ctx);
  await until(() => rows().length === 1);
  assert.match(fx.words(rows()[0]), /You.*On this device\./);
  await fx.click(rows()[0]);
  await fx.click(fx.byKey('history-back'));
  await until(() => rows().length === 2);
  assert.equal(page.prefs.getPrefs().textSize, undefined);
  assert.match(fx.said(), /The old setting is back/);

  await fx.click(fx.byKey('history-filter'));
  await fx.click(fx.byKey('history-kind-words'));
  await until(() => rows().length === 0);
  await fx.click(fx.byKey('history-kind-setting'));
  await until(() => rows().length === 2);
  await openHistory(ctx, { node: ctx.local.nodes.find(({ id }) => id === 'diary') });
  await until(() => fx.all().some((el) => el.classList.contains('tk-hist-head')) || /No changes yet/.test(fx.words(fx.hostEl))); // prettier-ignore
  assert.equal(rows().length, 0);
});
