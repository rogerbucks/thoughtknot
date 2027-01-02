// Reading a folder of notes (#3589): links, tags, and what is left out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { leftOut, linkFinder, noteFrom, splitTop, wordsIn } from '../web/folder-read.js';
import { PAGE_WORDS } from './page-words.mjs';

const FILES = [
  { path: 'Plan.md', id: 'plan', isNote: true, aliases: ['The plan'] },
  { path: 'Beds/North.md', id: 'north', isNote: true },
  { path: 'Beds/Old/North.md', id: 'old-north', isNote: true },
  { path: 'Beds/Café beds.md', id: 'cafe', isNote: true },
  { path: 'Photos/Bed one.jpg', id: 'photo' },
  { path: 'Costs.xlsx', id: 'costs' },
];
const read = (words, path = 'Diary.md') => noteFrom(path, words, linkFinder(FILES));

test('links between notes lead to the notes that came in', () => {
  const cases = [
    ['[[Plan]]', '[Plan](tk:note/plan)'],
    ['See [[plan|my plan]] now', 'See [my plan](tk:note/plan) now'],
    ['[[The plan]]', '[The plan](tk:note/plan)'],
    ['[[Plan#Spring]]', '[Plan (Spring)](tk:note/plan)'],
    ['[[North]]', '[North](tk:note/north)'],
    ['[[Old/North]]', '[Old/North](tk:note/old-north)'],
    ['| [[Plan\\|p]] |', '| [p](tk:note/plan) |'],
    ['[n](Beds/North.md)', '[n](tk:note/north)'],
    ['[c](Beds/Caf%C3%A9%20beds.md#top)', '[c (top)](tk:note/cafe)'],
    ['[c](<Beds/Cafe\u0301 beds.md>)', '[c](tk:note/cafe)'],
    ['[sheet](./Costs.xlsx "Costs")', '[sheet](tk:note/costs)'],
  ];
  for (const [words, expected] of cases) assert.equal(read(words).text, expected);
  assert.equal(read('[[North]]', 'Beds/Old/Diary.md').links[0], 'old-north', 'the same folder comes first');
  assert.equal(read('[n](../North.md)', 'Beds/Old/Diary.md').links[0], 'north');
});

test('a picture on its own line is shown there, and inside a line it is a link', () => {
  const shown = '[Shown here: card](tk:note/photo?as=card)';
  assert.equal(read('One\n![[Bed one.jpg|300]]\nTwo').text, `One\n${shown}\nTwo`);
  assert.equal(read('![Bed one](Photos/Bed%20one.jpg)').text, shown);
  assert.equal(read('![Ann, 1962](<Photos/Bed one.jpg>)').text, `${shown}\nAnn, 1962`, 'its words stay under it');
  assert.equal(read('![[Bed one.jpg]] `x`').text, '[Bed one.jpg](tk:note/photo) `x`');
  assert.equal(read('The ![[Bed one.jpg|300]] bed').text, 'The [Bed one.jpg](tk:note/photo) bed');
});

test('what leads nowhere, the web and code stay as they are', () => {
  const words = [
    '[[Nowhere]] and [x](missing.md) and [out](../../secret.md)',
    '[web](https://example.com/a.md) ![pic](https://example.com/a.png) [mail](mailto:a@example.com) [here](#top)',
    '`[[Plan]]`',
    '```\n[[Plan]] #code\n```',
    '~~~\n[[Plan]]',
  ].join('\n\n');
  const { text, links, lost, tags } = read(words);
  assert.equal(text, words);
  assert.deepEqual([links, lost, tags], [[], 3, []]);
});

test('tags come from the top and from the words, and the rest of the top is kept', () => {
  const words =
    '---\ntags:\n  - Beans\n  - "raised bed"\nstatus: open\n---\n\n# Bed\nPlant #spring/early (#sun) #2024 a#b #über';
  const note = read(words);
  assert.deepEqual(note.tags, ['beans', 'raised-bed', 'spring/early', 'sun']);
  assert.ok(note.text.startsWith('# Bed\n'));
  assert.ok(note.text.endsWith('```yaml\ntags:\n  - Beans\n  - "raised bed"\nstatus: open\n```'));
  assert.equal(read('---\ntags: [a, b]\n---\nWords').text, 'Words');
  assert.deepEqual(read('---\ntags: a b\n---\n').tags, ['a', 'b']);
  assert.match(
    read('---\ntags: [ñ]\n---\nWords').text,
    /tags: \[ñ\]/,
    'a tag that can’t be used is still in the words',
  );
  assert.deepEqual(splitTop('---\naliases: [One, "Two, too"]\n---\n').aliases[0], 'One');
  for (const top of ['tags:\n- a\n\n- b', 'tags: one\n- two']) {
    assert.ok(read(`---\n${top}\n---\nWords`).text.includes(top), 'a list that is not read whole is kept');
  }
  const lines = '---\nJust words\n---\nMore';
  assert.equal(read(lines).text, lines, 'two lines across the page');
  assert.equal(read('---\nnot closed').text, '---\nnot closed');
});

test('text is never guessed at, and system files are left out', () => {
  const bytes = (...list) => new Uint8Array(list);
  assert.equal(wordsIn('a.md', new TextEncoder().encode('\ufeffcafé\r\nbed')), 'café\nbed');
  assert.equal(wordsIn('a.txt', bytes(0xff, 0xfe, 0x61, 0x00)), 'a');
  assert.equal(wordsIn('a.txt', bytes(0x63, 0xe9)), null, 'an older kind of text is kept as a file');
  assert.equal(wordsIn('a.md', bytes(0x61, 0x00, 0x62)), null);
  assert.equal(wordsIn('a.docx', bytes(0x61)), null);
  assert.equal(wordsIn('a.md', new Uint8Array(800_000).fill(0x61)), null);
  const paths = ['.DS_Store', 'a/.git/config', 'Thumbs.db', '.Plan.md.icloud', 'a.b/c.md'];
  assert.deepEqual(paths.map(leftOut), ['system', 'system', 'system', 'cloud', null]);
});

test('a link to a note is one that the app opens, and nothing else with that start is a link', () => {
  const make = (tag) => ({
    tag,
    attributes: {},
    children: [],
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    append(...all) {
      this.children.push(...all);
    },
  });
  const doc = { createElement: make, createTextNode: (text) => ({ text }) };
  const page = { window: { ...PAGE_WORDS }, URL, document: doc };
  vm.runInNewContext(fs.readFileSync(new URL('../web/mm-markdown.js', import.meta.url), 'utf8'), page);
  const linksIn = (words) => {
    const found = [];
    const look = (el) => {
      if (el?.tag === 'a') found.push(el.attributes);
      for (const child of el?.children ?? []) look(child);
    };
    look(page.window.__TK_MARKDOWN__.renderMarkdown(words));
    return found;
  };
  assert.deepEqual(JSON.parse(JSON.stringify(linksIn('See [Plan](tk:note/abc-1).'))), [
    { href: '#', 'data-note': 'abc-1' },
  ]);
  // What Copy link gives is such a link too, with a name or as it was pasted.
  page.window.__TK_MARKDOWN__.titleOfNote = (id) => (id === 'abc-1' ? 'Plan' : null);
  const own = 'http://localhost:8788/app?note=abc-1';
  const named = (words) => JSON.parse(JSON.stringify(linksIn(words)));
  assert.deepEqual(named(`[x](${own})`), [{ href: '#', 'data-note': 'abc-1' }]);
  assert.deepEqual(named(`Go to ${own}&at=s%3A1. Then`), [{ href: '#', 'data-note': 'abc-1', 'data-at': 's:1' }]);
  // Another site, and another workspace.
  for (const at of ['https://example.org/app?note=abc-1', 'http://localhost:8788/s/other/app?note=abc-1'])
    assert.deepEqual(named(`See ${at}`), [], at);
  for (const at of ['tk:note/a b', 'tk:note/<x>', 'tk:other/abc', 'javascript:alert(1)']) {
    assert.deepEqual(linksIn(`[x](${at})`), [], at);
  }
});

test('a title at the top is read as other apps write it', () => {
  for (const [own, title] of [
    ["'Ann''s plan'", "Ann's plan"],
    ['Foo # draft', 'Foo'],
    ['C# notes', 'C# notes'],
    ['"A \\"b\\" #1" # draft', 'A "b" #1'],
    ["'One' and 'two'", "'One' and 'two'"],
    ['# nothing', ''],
  ]) {
    assert.equal(splitTop(`---\ntitle: ${own}\n---\nWords`).title, title, own);
  }
});

test('a remark after a title is not lost', () => {
  const read = (own) => noteFrom('a.md', `---\ntitle: ${own}\n---\nWords`, () => null).text;
  assert.match(read('Issue #42'), /title: Issue #42/);
  assert.equal(read('C# notes'), 'Words');
  assert.equal(read('"Issue #42"'), 'Words');
});

test('odd text takes no longer than other text', () => {
  const from = Date.now();
  for (const part of ['![[', '[', '`', '![[Plan]] ', '[a](', '#', '```\n']) read(part.repeat(20_000));
  assert.equal(splitTop(`---\ntitle: a${' '.repeat(200_000)}b\n---\n`).title.length, 200_002);
  assert.ok(Date.now() - from < 5000);
});
