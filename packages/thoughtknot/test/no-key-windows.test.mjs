// A key is only ever typed in Settings of the user's own signed-in page (#3961). A window of the computer that asks for
// one can't be told from a fake one, so no part of the app may open one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FOLDERS = ['../src', '../web', '../ops', '../scripts', '../../../scripts', '../../../plugins'].map((one) =>
  path.join(HERE, one),
);
/** What asks for typed words in a window of macOS, Windows or Linux. */
const ASKS =
  /display ?dialog|hidden ?answer|text ?returned|Get-Credential|Read-Host|InputBox|tkinter|pinentry|zenity|kdialog|\baskpass\b/i;

test('no part of the app opens a window of the computer that asks for a key', () => {
  let read = 0;
  for (const folder of FOLDERS.filter((one) => fs.existsSync(one))) {
    for (const name of fs.readdirSync(folder, { recursive: true }).map(String)) {
      if (!/\.(?:mjs|cjs|js|sh|command|py|ps1|applescript)$/.test(name) || name.includes('node_modules')) continue;
      read += 1;
      assert.doesNotMatch(fs.readFileSync(path.join(folder, name), 'utf8'), ASKS, name);
    }
  }
  assert.ok(read > 100, `only ${read} files were read, so this test looks in the wrong place`);
});

test('no tool changes a key', () => {
  const names = THOUGHTKNOT_TOOLS.map(({ name }) => name).filter((name) => /key|token|secret|password/.test(name));
  assert.deepEqual(names, []);
});
