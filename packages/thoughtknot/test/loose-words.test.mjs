import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import { wordsInAList } from '../../../scripts/loose-words.mjs';
import { WORDS_TO_MOVE } from '../../../scripts/words-to-move.mjs';

const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web');

/** The words that the check finds in a piece of screen code. */
function found(code) {
  const linter = new Linter();
  const config = { plugins: { tk: { rules: { words: wordsInAList } } }, rules: { 'tk/words': 'error' } };
  return linter.verify(code, config).map(({ message }) => /^Put "(.*)" in a word list/.exec(message)?.[1] ?? message);
}

test('words that a person reads or hears are found outside a word list', () => {
  assert.deepEqual(found("mk(doc, 'button', 'btn-tiny', 'Add a row');"), ['Add a row']);
  assert.deepEqual(found("button.setAttribute('aria-label', 'Close');"), ['Close']);
  assert.deepEqual(found("box.placeholder = 'Type a name';"), ['Type a name']);
  assert.deepEqual(found('say.textContent = `${count} items`;'), ['… items']);
  assert.deepEqual(found("const MODES = [{ id: 'list', label: 'As a list' }];"), ['As a list']);
});

test('words in a list, and names for the computer, are left alone', () => {
  assert.deepEqual(found("const say = wordsFor('table', { add: 'Add a row' }); mk(doc, 'p', '', say('add'));"), []);
  assert.deepEqual(found("const say = wordsFor('steps', {}); say(`${step}Title`);"), []);
  assert.deepEqual(found("throw new Error('This never reaches a person');"), []);
  assert.deepEqual(found("if (['Enter', 'Home'].includes(ev.key)) box.className = 'tk-box is-open';"), []);
  assert.deepEqual(found("host.querySelector('button.tk-add, a[href]'); link.href = 'https://example.com/a b';"), []);
});

test('the list of files still to do names only files, each once', () => {
  assert.deepEqual([...new Set(WORDS_TO_MOVE)].sort(), WORDS_TO_MOVE);
  for (const file of WORDS_TO_MOVE) assert.match(file, /^[a-z0-9-]+\.js$/);
  assert.ok(fs.existsSync(path.join(WEB_DIR, 'common-words.js')) && !WORDS_TO_MOVE.includes('common-words.js'));
});
