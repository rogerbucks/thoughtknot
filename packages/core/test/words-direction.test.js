// The direction the interface is read in follows the host (editor spec §42, rtl_mirrors). It is the direction of its
// language, unless the host says its own. It is set as a host is installed and given to the root of each view.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { currentDirection, directionOf, setDirection, setLanguage, SOURCE_LANGUAGE } from '../src/words.ts';

afterEach(() => {
  setLanguage(SOURCE_LANGUAGE);
  setDirection('ltr');
});

describe('the reading direction', () => {
  test('a language written right to left is read right to left, in each region and script, and every other left to right', () => {
    for (const tag of ['ar', 'ar-EG', 'he', 'he-IL', 'fa', 'ur', 'ps', 'yi', 'ckb', 'dv'])
      assert.equal(directionOf(tag), 'rtl', tag);
    for (const tag of ['en', 'en-GB', 'fr-CA', 'zh-Hans', 'ja', 'hi', 'ru', 'tr', 'az-Latn'])
      assert.equal(directionOf(tag), 'ltr', tag);
  });

  test('a tag that is no language is read left to right', () => {
    assert.equal(directionOf('not a language!'), 'ltr');
    assert.equal(directionOf(''), 'ltr');
  });
});
