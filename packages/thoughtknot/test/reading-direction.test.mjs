// Words are read in their own direction, and the note's styles don't fix a side (#3454).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { makeFakeDoc } from './fake-dom.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const WEB = path.resolve(import.meta.dirname, '../web');
const read = (name) => fs.readFileSync(path.join(WEB, name), 'utf8');

function draw(markdown) {
  const box = { window: { ...PAGE_WORDS }, URL, setTimeout };
  vm.runInNewContext(read('mm-markdown.js'), box);
  return box.window.__TK_MARKDOWN__.renderMarkdown(markdown, { document: makeFakeDoc() });
}
const ways = (el) => [...el.children].map((one) => [one.tagName.toLowerCase(), one.getAttribute('dir')]);

test('each block of a note takes its direction from its own words', () => {
  const words = 'Plain\n\n# Heading\n\n- one\n\n1. two\n\n> said\n\n```\ncode\n```';
  assert.deepEqual(ways(draw(words)), [
    ['p', 'auto'],
    ['h3', 'auto'],
    ['ul', 'auto'],
    ['ol', 'auto'],
    ['blockquote', 'ltr'],
    ['div', null],
  ]);
});

test('a quote is read from the right when its first letter is', () => {
  const wayOf = (words) => draw(words).children[0].getAttribute('dir');
  assert.equal(wayOf('> שלום world'), 'rtl');
  assert.equal(wayOf('> 12. "مرحبا"'), 'rtl');
  assert.equal(wayOf('> > سلام'), 'rtl');
  assert.equal(wayOf('> Hello שלום'), 'ltr');
  assert.equal(wayOf('> 日本語 שלום'), 'ltr');
  assert.equal(wayOf('> 123'), 'ltr');
});

/** These are places on a drawing or a map, the middle of the screen, or the picture of a tick, and not a side where reading starts. */
const PLACES =
  /\.tk-(?:drag-copy|map-lines|note-item\.is-(?:foot|row)|word-ink|live-ink|ink-corner|slash-palette|w-tick)/;
const SIDE = /^(?:(?:margin|padding|border)-)?(?:left|right)(?:-\w+)?$/;

function sidesIn(css) {
  const found = [];
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (PLACES.test(selector)) continue;
    for (const line of body.split(';')) {
      const [name, value = ''] = line.split(':').map((part) => part.trim());
      const plainValue = value.replace(/\((?:[^()]|\([^()]*\))*\)|!important/g, '').trim();
      const four = /^(?:margin|padding|inset|border-(?:width|style|color))$/.test(name) ? plainValue.split(/\s+/) : [];
      const isUneven = four.length === 4 && four[1] !== four[3];
      if (SIDE.test(name) || isUneven || (/^(?:text-align|float|clear)$/.test(name) && /^(?:left|right)\b/.test(value)))
        found.push(`${selector.trim()} { ${name}: ${value} }`);
    }
  }
  return found;
}

test('the styles of a note use start and end, and not left and right', () => {
  assert.deepEqual(
    sidesIn('.a { margin: 0 1px 0 2px } .b { left: 0 } .c { text-align: right } .d { padding: 1px 2px }'),
    ['.a { margin: 0 1px 0 2px }', '.b { left: 0 }', '.c { text-align: right }'],
  );
  for (const name of ['mm-markdown.css', 'note-screen.css', 'note-table.css', 'note-fields.css', 'stage2.css'])
    assert.deepEqual(sidesIn(read(name)), [], name);
});
