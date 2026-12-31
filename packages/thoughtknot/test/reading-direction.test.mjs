// Words are read in their own direction, and the note's styles don't fix a side (#3454).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { keyIn } from '../web/note-way.js';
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

/**
 * These are places on a drawing, a map or a line of time, the middle of the screen, an arrow or a tick that is drawn with
 * borders, or a side that the user chose, and not a side where reading starts.
 */
const PLACES = new RegExp(
  [
    /\.tk-(?:drag-copy|map-lines|note-item\.is-(?:foot|row)|word-ink|live-ink|ink-corner|slash-palette|w-tick)/,
    /\.tk-(?:links|ink-now|map-small-in|tl-moment|tl-dot|tl-playhead|tl-way)|\.tl-(?:grid-)?seg/,
    /&::after\s*$|\.tk-slot(?::[^{]*)?::after|\.tk-cycle-arrow|data-span='float-/,
  ]
    .map((one) => one.source)
    .join('|'),
);
const SIDE = /^(?:(?:margin|padding|border)-)?(?:left|right)(?:-\w+)?$/;

function sidesIn(css) {
  const found = [];
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (PLACES.test(selector)) continue;
    for (const line of body.split(';')) {
      const [name, value = ''] = line.split(':').map((part) => part.trim());
      let plainValue = value.replace('!important', '').trim();
      while (/\([^()]*\)/.test(plainValue)) plainValue = plainValue.replace(/\([^()]*\)/g, '');
      if (name === 'left' && value === '50%') continue; // the middle is the middle
      const four = /^(?:margin|padding|inset|border-(?:width|style|color))$/.test(name) ? plainValue.split(/\s+/) : [];
      const isUneven = four.length === 4 && four[1] !== four[3];
      if (SIDE.test(name) || isUneven || (/^(?:text-align|float|clear)$/.test(name) && /^(?:left|right)\b/.test(value)))
        found.push(`${selector.trim()} { ${name}: ${value} }`);
    }
  }
  return found;
}

test('every style uses start and end, and not left and right', () => {
  assert.deepEqual(
    sidesIn('.a { margin: 0 1px 0 2px } .b { left: 0 } .c { text-align: right } .d { padding: 1px 2px }'),
    ['.a { margin: 0 1px 0 2px }', '.b { left: 0 }', '.c { text-align: right }'],
  );
  for (const name of fs.readdirSync(new URL('../web/', import.meta.url)).filter((one) => one.endsWith('.css')))
    assert.deepEqual(sidesIn(read(name)), [], name);
});

test('drawings and boards count from the left in every language', () => {
  const css = read('mission-theme.css');
  assert.match(css, /\nsvg,\n\.canvas-wrap,\n\.mm-canvas-box \{\s*direction: ltr;/);
  assert.match(css, /\nsvg text \{\s*unicode-bidi: plaintext;/);
  // The words on a card, and in the box of an empty board, go with the page. The box itself stands as the cards do.
  const turned =
    /:is\(\.node-layer, #nodes\) > :not\(\.canvas-empty\),\n:root\[dir='rtl'\] \.canvas-empty > \* \{\s*direction: rtl;/;
  assert.match(css, turned);
});

test('the next one is to the left where the page is read from the right, unless a note is read the other way', () => {
  const page = { dir: 'rtl' };
  const place = (way) => ({
    ownerDocument: { documentElement: page },
    closest: () => (way ? { dataset: { way } } : null),
  });
  assert.equal(keyIn('ArrowLeft', place(null)), 'ArrowRight');
  assert.equal(keyIn('ArrowLeft', place('ltr')), 'ArrowLeft');
  assert.equal(keyIn('Home', place(null)), 'Home');
  page.dir = 'ltr';
  assert.equal(keyIn('ArrowLeft', place(null)), 'ArrowLeft');
  assert.equal(keyIn('ArrowLeft', place('rtl')), 'ArrowRight');
});
