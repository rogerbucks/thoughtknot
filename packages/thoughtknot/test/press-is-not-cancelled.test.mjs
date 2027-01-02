// A handler such as `box.onpointerdown = () => (isTyped = false)` answers `false`, and then the browser cancels the press: a
// list did not open, and text could not be selected. This reads all screens for it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const WEB = new URL('../web/', import.meta.url);
const ANSWERS = /\.on[a-z]+ = \(?[\w, ]*\)? => \(?[\w.]+ = /;

test('no handler of a press answers with what it sets, because false would cancel the press', () => {
  const found = fs
    .readdirSync(WEB)
    .filter((name) => name.endsWith('.js'))
    .flatMap((name) =>
      fs
        .readFileSync(new URL(name, WEB), 'utf8')
        .split('\n')
        .flatMap((line, i) => (ANSWERS.test(line) ? [`${name}:${i + 1} ${line.trim()}`] : [])),
    );
  assert.deepEqual(found, [], 'write `void (…)` or braces');
});
