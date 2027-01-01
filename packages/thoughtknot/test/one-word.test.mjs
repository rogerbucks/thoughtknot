// One word, one meaning (#3860): docs/design/ui-standard.md, section 2c.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { allWords } from '../../../scripts/translations.mjs';
import { THOUGHTKNOT_TOOLS } from '../src/mcp-tools-schema.mjs';
import { BUILTIN_TYPES } from '../src/type-registry-defs.mjs';
import { LAYOUTS } from '../web/layout-list.js';
import { getLayout, listLayouts } from '../web/layout-registry.js';

const { source } = await allWords();
const english = [...source].map(([key, said]) => [
  key,
  typeof said === 'string' ? said : Object.values(said).join(' '),
]);
const german = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../translations/de.json'), 'utf8')).words;

test('no label, help topic or message calls a layout or a screen a view', () => {
  const wrong =
    /\b(?:canvas|document|ink|list|table|board|calendar|dashboard|strategy|plan|finance|governance|research|references|watchers|publish|review|inbox|screen|live)(?: & \w+)? views?\b/i;
  assert.deepEqual(
    english.filter(([key, said]) => wrong.test(said) && !/(?:Also|words)$/.test(key)),
    [],
  );
});

test('German has a word of its own for a layout, a view and a screen', () => {
  const said = ([key]) => JSON.stringify(german[key]?.[1] ?? '');
  const isSearch = ([key]) => /(?:Also|words|goOpenShow)$/.test(key);
  const about = (word) => english.filter((one) => new RegExp(`\\b${word}s?\\b`, 'i').test(one[1]) && !isSearch(one));
  assert.deepEqual(
    [...about('layout'), ...about('screen')].filter((one) => /ansicht/i.test(said(one))).map(([key]) => key),
    [],
  );
  assert.equal(german['viewOverrides.savedViews'][1], 'Gespeicherte Ansichten');
});

test('every place that has layouts has the same ones', async () => {
  const same = (all, where) => assert.deepEqual([...new Set(all)].sort(), [...LAYOUTS].sort(), where);
  assert.equal(new Set(LAYOUTS).size, LAYOUTS.length);
  same(
    listLayouts().map(({ mode }) => mode),
    'what can be drawn',
  );
  for (const part of ['', 'Hint', 'Words']) {
    for (const one of LAYOUTS) assert.ok(source.has(`layouts.${one}${part}`), `${one}${part} in the picker`);
  }
  for (const { id, fields } of BUILTIN_TYPES) {
    for (const field of fields) if (field.key === 'default_layout') same(field.enum, id);
  }
  const asked = JSON.stringify(THOUGHTKNOT_TOOLS, (key, value) => {
    if (key === 'default_layout' && value?.enum) same(value.enum, 'a tool');
    return value;
  });
  assert.match(asked, /"default_layout"/);
});

test('a note with an older or unknown layout still opens, as a list', () => {
  for (const older of ['timeline', 'kanban', 'flow', 'made-up', undefined]) assert.equal(getLayout(older).mode, 'flow');
});
