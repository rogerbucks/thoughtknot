// The app's words in other languages (#3472): the files in translations/, and how one of them reaches the screen.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { languageSettings } from '../src/language-settings.mjs';
import { storedNames, translatedLanguages, translationFor } from '../src/translations.mjs';
import { languageSteps, useRegion } from '../web/region.js';
import { isGivenTitle } from '../web/common-words.js';
import { holdNames, holdWords, shownLanguage, stampOf, wordsFor } from '../web/words.js';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');

test('a language takes its words from its nearest relative, and the two ways to write Chinese stay apart', () => {
  assert.deepEqual(languageSteps('de-AT'), ['de-AT', 'de-Latn', 'de']);
  assert.ok(languageSteps('zh-CN').includes('zh-Hans'));
  assert.ok(!languageSteps('zh-TW').includes('zh-Hans'));
  assert.deepEqual(languageSteps('../../secrets'), []);
  assert.equal(translationFor('zh-SG').language, 'zh-Hans');
  assert.equal(translationFor('zh-TW'), null);
  assert.equal(translationFor('../package'), null);
});

test('a language is a draft until a fluent speaker has checked it, and a damaged file is as if it were not there', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-words-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (text) => fs.writeFileSync(path.join(dir, 'de.json'), text);
  write(JSON.stringify({ checkedOn: '', words: {} }));
  assert.equal(translationFor('de', dir).isDraft, true);
  write(JSON.stringify({ checkedOn: '2027-01-06', words: {} }));
  assert.equal(translationFor('de', dir).isDraft, false);
  write('not json');
  assert.equal(translationFor('de', dir), null);

  assert.equal(languageSettings(dir, { words: 'de-AT' }).words.language, 'de');
  assert.equal('words' in languageSettings(dir), false, 'they are long, so they come only when asked for');
});

test('a text whose English has changed since is in English again, and the others stay', (t) => {
  t.after(() => useRegion({}));
  const words = { save: 'Save', found: { one: '{count} note', other: '{count} notes' }, gone: 'Gone' };
  holdWords('is', {
    'testStamps.save': [stampOf('Save'), 'Vista'],
    'testStamps.found': [stampOf(words.found), { one: '{count} minnispunktur', other: '{count} minnispunktar' }],
    'testStamps.gone': [stampOf('Went away'), 'Farinn'],
    'testStamps.notHere': ['x', 'x'],
  });
  const say = wordsFor('testStamps', words);
  useRegion({ language: 'is' });
  assert.equal(shownLanguage(), 'is');
  assert.equal(say('save'), 'Vista');
  assert.equal(say('found', { count: 2 }), '2 minnispunktar');
  assert.equal(say('gone'), 'Gone');
  assert.ok(say.everywhere('save').includes('Vista'));
});

test('a name that the app stored in one language is still known in another', (t) => {
  t.after(() => holdNames({}));
  assert.ok(!isGivenTitle('Neue Notiz'));
  holdNames(languageSettings(os.tmpdir(), { words: 'en' }).names);
  assert.ok(isGivenTitle('Neue Notiz') && isGivenTitle('ملاحظة جديدة'));
  assert.ok(!isGivenTitle('Einkauf'));
  for (const [key, names] of Object.entries(storedNames())) assert.equal(names.length, 4, `${key} in each language`);
});

test('every translation has the same gaps and plurals as its English', () => {
  assert.deepEqual(translatedLanguages().sort(), ['ar', 'de', 'ja', 'zh-Hans']);
  const said = execFileSync(process.execPath, [path.join(ROOT, 'scripts/translations.mjs'), 'state'], {
    encoding: 'utf8',
  });
  // A changed way to mark the English would put everything back in English, and nothing else would say so.
  assert.equal(stampOf('Calendar'), '1s4thdz');
  for (const language of translatedLanguages()) {
    assert.ok(
      Number(new RegExp(`^${language}: (\\d+) of \\d+`, 'm').exec(said)?.[1]) > 3000,
      `${language} has its words`,
    );
  }
});
