// The user's language and formats (#3466), and the app's words by key (#3470).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { buildLanguageJs } from '../src/mcp-stage2-bundle.mjs';
import { REGION_CHOICES, cleanRegion, makeRegion, region, useRegion } from '../web/region.js';
import { groupName, isGivenTitle, newTitle } from '../web/common-words.js';
import { commandLabel, filterSlashCommands, parseSlashCommand } from '../web/slash-commands.js';

import { parseFormula } from '../web/formula-parse.js';
import { runSteps, toRaw } from '../web/formula-run.js';
import { ROLES, THEMES, lookName } from '../web/note-theme-values.js';
import { formulaTyped } from '../web/note-typed.js';
import { totalOf } from '../web/note-totals.js';
import { lessAction } from '../web/less-on-screen.js';
import { addTranslation, shownDirection, shownLanguage, translationFaults, wordsFor } from '../web/words.js';

const WEB = path.resolve(import.meta.dirname, '..', 'web');
const on = (language, saved = {}) => makeRegion(saved, { languages: [language] });
/** Formats use several kinds of space and hidden direction marks, and which ones differs between versions. */
const plain = (text) => text.replace(/[\u200e\u200f\u061c]/g, '').replace(/\s/g, ' ');

test('the formats start from the device', () => {
  const australia = on('en-AU');
  assert.equal(australia.day('2026-12-31', 'figures'), '31/12/2026');
  assert.equal(australia.number(1234567.5), '1,234,567.5');
  assert.equal(australia.money(1234.5, 'AUD'), '$1,234.50');
  assert.equal(australia.currency, 'AUD');
  assert.equal(australia.firstDay, 1);
  assert.equal(on('en-US').day('2026-12-31', 'figures'), '12/31/2026');
  assert.equal(on('en-US').firstDay, 7);
  assert.equal(on('en-US').units, 'us');
  assert.equal(on('de-DE').number(1234567.5), '1.234.567,5');
  assert.equal(on('ar-EG').direction, 'rtl');
  assert.equal(on('ja-JP').weekdays('short')[0], '日');
  assert.equal(on('not a language!').region, 'GB');
});

test('each format can be changed alone, and the rest stay', () => {
  const mixed = on('en-US', { dateOrder: 'dmy', clock: '24', numbers: '1.234,5', firstDay: '1', timeZone: 'UTC' });
  assert.equal(mixed.day('2026-12-31', 'figures'), '31/12/2026');
  assert.equal(mixed.day('2026-12-31'), '31 Dec 2026');
  assert.equal(mixed.time('2026-12-31T17:05:00Z'), '17:05');
  assert.equal(mixed.number(1234.5), '1.234,5');
  assert.equal(mixed.money(1234.5, 'USD'), '$1.234,50');
  assert.equal(mixed.weekdays('short')[0], 'Mon');
  assert.equal(mixed.currency, 'USD');
  assert.equal(on('en-AU', { dateOrder: 'ymd' }).day('2026-12-31', 'figures'), '2026-12-31');
  assert.equal(on('en-AU', { language: 'de' }).region, 'AU', 'a language alone does not move the user');
  for (const [key, choices] of Object.entries(REGION_CHOICES)) {
    for (const choice of choices) assert.ok(on('en-AU', { [key]: choice }).moment('2026-12-31T17:05:00Z'), choice);
  }
});

test('a number keeps all of its digits, and an amount keeps its own currency', () => {
  const australia = on('en-AU');
  assert.equal(australia.number('0.10'), '0.10');
  assert.equal(australia.number('12345678901234567890.123456789'), '12,345,678,901,234,567,890.123456789');
  assert.match(australia.money(5, 'JPY'), /JP|¥/, 'yen is never shown as dollars');
  assert.doesNotMatch(australia.money(-0.2, 'AUD', { whole: true }), /-/);
  assert.equal(plain(australia.money(5, 'no such')), '5');
  assert.equal(australia.number('about 5'), 'about 5');
});

test('a stored day never moves with the time zone, and one that is not a day comes back as it was', () => {
  for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    assert.equal(on('en-AU', { timeZone }).day('2026-12-31'), '31 Dec 2026');
  }
  assert.equal(on('en-AU').day('2026-02-30'), '2026-02-30');
  assert.equal(on('en-AU').day('soon'), 'soon');
  assert.equal(on('en-AU').day(null), '');
  assert.equal(on('en-AU').moment(null), '');
});

test('relative formats instants from seconds to years and returns empty for invalid inputs', () => {
  const au = on('en-AU');
  const now = new Date('2027-01-15T12:00:00Z');
  assert.equal(au.relative('2027-01-15T11:59:30Z', now), 'now');
  assert.equal(au.relative('2027-01-15T11:55:00Z', now), '5 minutes ago');
  assert.equal(au.relative('2027-01-15T09:00:00Z', now), '3 hours ago');
  assert.equal(au.relative('2027-01-14T12:00:00Z', now), 'yesterday');
  assert.equal(au.relative('2027-01-12T12:00:00Z', now), '3 days ago');
  assert.equal(au.relative('2027-01-01T12:00:00Z', now), '2 weeks ago');
  assert.equal(au.relative('2026-11-16T12:00:00Z', now), '2 months ago');
  assert.equal(au.relative('2025-01-15T12:00:00Z', now), '2 years ago');
  assert.equal(au.relative(null, now), '');
  assert.equal(au.relative('', now), '');
  assert.equal(au.relative('not-a-date', now), '');
  assert.equal(au.relative('2027-01-15T12:00:00Z', 'bad'), '');
});

test('a saved setting that makes no sense is left out', () => {
  const saved = { language: '??', region: 'Brisbane', clock: '25', timeZone: 'Mars/Base', currency: 'dollars', x: 1 };
  assert.deepEqual(cleanRegion(saved), {});
  assert.deepEqual(cleanRegion('text'), {});
  assert.deepEqual(cleanRegion({ clock: '24', region: 'NZ' }), { clock: '24', region: 'NZ' });
});

test('words come in the user’s language, with its plurals, and fall back to English', (t) => {
  t.after(() => useRegion({}));
  const say = wordsFor('test', { items: { one: '{count} item', other: '{count} items' }, saved: 'Saved {when}' });
  addTranslation('pl', {
    'test.items': { one: '{count} rzecz', few: '{count} rzeczy', many: '{count} rzeczy', other: '{count} rzeczy' },
  });
  useRegion({ language: 'en-AU' });
  assert.equal(say('items', { count: 1 }), '1 item');
  assert.equal(say('items', { count: 1200 }), '1,200 items');
  assert.equal(shownLanguage(), 'en-AU');
  useRegion({ language: 'pl-PL' });
  assert.equal(say('items', { count: 3 }), '3 rzeczy');
  assert.equal(say('saved', { when: 'x' }), 'Saved x', 'no Polish words for this one yet');
  assert.equal(shownLanguage(), 'pl');
  useRegion({ language: 'fr-FR' });
  assert.equal(shownLanguage(), 'en-GB', 'the page is still in English');
  useRegion({ language: 'en-XA' });
  assert.match(say('saved', { when: 'today' }), /^\[Šávéd today ·+\]$/);
  useRegion({ language: 'ar-XB' });
  assert.equal(region().direction, 'rtl');
  assert.throws(() => say('nothing'), /have no "nothing"/);
});

test('a translation with a missing value or an unknown key is refused', () => {
  wordsFor('check', { updated: 'Updated {when}', found: { one: '{count} item', other: '{count} items' } });
  assert.deepEqual(translationFaults({ 'check.updated': 'Aktualisiert: {when}' }), []);
  assert.equal(translationFaults({ 'check.updated': 'Aktualisiert' }).length, 1);
  assert.equal(translationFaults({ 'check.gone': 'Weg' }).length, 1);
  assert.equal(translationFaults({ 'check.found': '{count} Dinge' }).length, 1);
  assert.equal(translationFaults({ 'check.found': { other: '{count} Dinge', some: '{count}' } }).length, 1);
  assert.throws(() => addTranslation('de', { 'check.updated': 'Aktualisiert' }), /not added/);
});

test('the scripts of the Antigravity app get the same formats and words', () => {
  const html = buildMcpAppHtml({ webDir: WEB });
  assert.ok(!html.includes('{{LANGUAGE_JS}}'));
  const script = buildLanguageJs(WEB);
  assert.ok(html.includes(script), 'the page carries it');
  const page = vm.createContext({ Intl, console });
  page.window = page;
  page.globalThis = page;
  page.navigator = { languages: ['de-DE'] };
  vm.runInContext(script, page);
  assert.equal(vm.runInContext('window.__TK_REGION__.region().number(1234.5)', page), '1.234,5');
  assert.equal(
    vm.runInContext("window.__TK_WORDS__.wordsFor('a', { b: 'Read {n}' })('b', { n: 1000 })", page),
    'Read 1.000',
  );
});

/** These still ask the browser themselves. A name leaves this list when its file changes to region.js. Add none. */
const STILL_TO_CHANGE = new Set([
  'field-values.js', // signs of a currency, for reading what was typed (#3468)
  'drawn-words.js', // splits words, and shows none
]);

test('no other file writes dates or numbers by itself', () => {
  const own = /\.toLocale(?:Date|Time)?String\(|\bIntl\.|\[\s*['"]Jan(?:uary)?['"]/;
  const found = fs
    .readdirSync(WEB)
    .filter((name) => name.endsWith('.js') && !['region.js', 'words.js'].includes(name) && !STILL_TO_CHANGE.has(name))
    .filter((name) => own.test(fs.readFileSync(path.join(WEB, name), 'utf8')));
  assert.deepEqual(found, [], 'use region() from web/region.js: docs/design/language-and-region.md');
});

test('Burmese keeps the ordinary calendar, because Node 24 stops at any other', () => {
  const burmese = makeRegion({ language: 'my', calendar: 'buddhist' }, { languages: ['en-AU'] });
  assert.equal(burmese.calendar, 'gregory');
});

test('an action is in one group in every language, and its words follow the language', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const action = lessAction();
  assert.deepEqual([action.group, groupName(action.group), action.label], ['View', 'How it looks', 'Less on screen']);
  useRegion({}, { languages: ['en-XA'] });
  assert.equal(action.group, 'View');
  assert.match(groupName(action.group), /^\[Hów/);
  assert.match(action.label, /^\[Léšš/);
  assert.equal(groupName('Sort by'), 'Sort by');
});

test('something new gets its name in the language of the user, and the app knows that it gave it', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  assert.deepEqual([newTitle('note'), newTitle('table')], ['New Note', 'New Table']);
  assert.ok(isGivenTitle('New Text') && !isGivenTitle('Shopping'));
  useRegion({}, { languages: ['en-XA'] });
  assert.match(newTitle('note'), /^\[Ñéw/);
  assert.ok(isGivenTitle(newTitle('note')) && isGivenTitle('New Note'));
});

test('a name that the app gave in another language is still known as one', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  addTranslation('nl', { 'newTitles.note': 'Nieuwe notitie' });
  useRegion({ language: 'nl' });
  assert.equal(newTitle('note'), 'Nieuwe notitie');
  useRegion({ language: 'fr' });
  assert.ok(isGivenTitle('Nieuwe notitie') && isGivenTitle('New Note') && !isGivenTitle('Boodschappen'));
});

test('what is wrong with a formula is said in the language of the user, and an answer that is kept is not', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const wrong = (work) => {
    try {
      return work();
    } catch (err) {
      return err.message ?? err.why;
    }
  };
  const said = () => [
    wrong(() => parseFormula('=SUM(')),
    wrong(() => parseFormula('=1/0') && runSteps(parseFormula('=1/0'), {})),
    wrong(() => toRaw({ name: 'Out', kind: 'number' }, 'words')),
  ];
  assert.match(said()[2], /^This works out to words, and Out holds numbers\.$/);
  useRegion({}, { languages: ['en-XA'] });
  for (const text of said()) assert.match(text, /^\[.*·\]$/);
  assert.equal(toRaw({ name: 'Out', kind: 'text' }, true), 'Yes');
});

test('where a semicolon stands between values, a formula without one asks for it', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const missing = () => formulaTyped('=SUM(2 3)', []);
  assert.throws(
    missing,
    /^FormulaError: A comma or a closing bracket is missing before 3\.$|A comma or a closing bracket/,
  );
  useRegion({}, { languages: ['de-DE'] });
  assert.throws(missing, /A semicolon or a closing bracket is missing before/);
  addTranslation('da', { 'noteTyped.semicolon': 'Der mangler et semikolon før {sign}.' });
  useRegion({ language: 'da' }, { languages: ['da-DK'] });
  assert.throws(missing, /Der mangler et semikolon før 3\./);
});

test('every theme, role and choice has a name', () => {
  const keys = Object.values(ROLES).flatMap((role) =>
    Object.values(role.sets ?? {}).flatMap(([what, choices]) => [what, ...choices.map(([, name]) => name)]),
  );
  assert.ok(keys.length > 30);
  for (const key of [...Object.keys(THEMES), ...Object.keys(ROLES), ...keys]) assert.ok(lookName(key), key);
});

test('a count goes to an assistant as a plain number too, because its text is written the way of the user', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  useRegion({}, { languages: ['de-DE'] });
  const field = { id: 'f', key: 'name', name: 'Name', kind: 'text', choices: [], settings: {} };
  const rows = Array.from({ length: 1200 }, (_, i) => ({
    id: `r${i}`,
    role: 'note',
    properties_json: { name: `n${i}` },
  }));
  assert.deepEqual(totalOf(field, 'count', rows), { text: '1.200', leftOut: 0, size: 1200 });
});

test('the page starts from the right only where its words do', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const from = (language) => {
    useRegion({ language });
    return shownDirection();
  };
  assert.deepEqual([from('en-GB'), from('de'), from('ar-XB'), from('en-XA')], ['ltr', 'ltr', 'rtl', 'ltr']);
  assert.equal(from('he'), 'ltr', 'it has no words yet, so they are in English');
  addTranslation('he', { 'newTitles.note': 'הערה חדשה' });
  assert.equal(from('he-IL'), 'rtl');
});

test('a slash command is typed the same in every language, and says what it does in the language of the user', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const label = (typed) => commandLabel(parseSlashCommand(typed));
  assert.deepEqual([label('/grid'), label('/span 3x2')], ['Switch layout to Grid', 'Grid span 3×2']);
  useRegion({}, { languages: ['en-XA'] });
  assert.match(label('/grid'), /^\[Šwítçh/);
  assert.ok(filterSlashCommands('šwítçh').length > 5, 'what is shown can be searched for');
});

test('a language can have plural forms where English has one text with a count', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const say = wordsFor('testCount', { unread: '{count} unread', name: 'Name' });
  addTranslation('ar', { 'testCount.unread': { two: 'two: {count}', other: 'other: {count}' } });
  useRegion({ language: 'ar', digits: 'latn' });
  assert.deepEqual([say('unread', { count: 2 }), say('unread', { count: 100 })], ['two: 2', 'other: 100']);
  assert.match(translationFaults({ 'testCount.name': { other: 'x' } })[0], /has no count/);
});

test('no two files give their list of words the same name, or one would take the words of the other', () => {
  const names = new Map();
  for (const file of fs.readdirSync(WEB).filter((one) => one.endsWith('.js') && one !== 'words.js')) {
    for (const [, name] of fs.readFileSync(path.join(WEB, file), 'utf8').matchAll(/wordsFor\('([^']+)'/g))
      names.set(name, [...(names.get(name) ?? []), file]);
  }
  assert.ok(names.size > 50);
  assert.deepEqual(
    [...names].filter(([, files]) => files.length > 1),
    [],
  );
});
