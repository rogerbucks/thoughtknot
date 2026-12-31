// Requirements: container_layouts
// Between the words on the screen and the stored ones, with the real Markdown renderer (#3377).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { dragTo, drawMarks, placeOfRange, spotAt, stepBy, wordsIn } from '../web/drawn-words.js';
import { renderContainerLeadBody } from '../web/container-render-views.js';
import { piecesOf, renderMarkdownBody } from '../web/markdown-body.js';
import { plainWords, readWords } from '../web/note-words.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const TEXT = [
  '## The **bed**  ##',
  '',
  'Turn the *soil* and [read **this**](https://a.example/x) twice, ~~or~~ `once` 🌱.',
  'Next line [not a link](ftp://a).',
  '',
  '- [x]   dig *deep*',
  '  * second item  ',
  '3. third item',
  '',
  '> quoted **words**',
  '> - in a list',
  '> ```js',
  '> const quoted = 1;',
  '> const more = 2;',
  '> ```',
  '',
  '| a | b |',
  '|---|---|',
  '| one | two |',
  '',
  '```js',
  'const soil = "wet"; // note',
  '',
  'if (soil) dig();',
  '```',
  'Last ** line.',
].join('\n');

function draw(t, text) {
  const doc = makeFakeDoc();
  doc.createTextNode = (words) => {
    const node = doc.createElement('#text');
    node.textContent = words;
    return node;
  };
  const was = globalThis.window;
  globalThis.window = { ...PAGE_WORDS };
  t.after(() => (globalThis.window = was));
  const code = fs.readFileSync(new URL('../web/mm-markdown.js', import.meta.url), 'utf8');
  vm.runInNewContext(code, { window: globalThis.window, document: doc, URL });
  return { doc, el: renderMarkdownBody(doc, text) };
}
const under = (el) => el.children.flatMap((c) => (c.tagName === '#TEXT' ? [c] : under(c)));
const read = (el) =>
  under(el)
    .map((node) => node.textContent)
    .join('');
const marksIn = (el) => el.querySelectorAll('.tk-hl').map((m) => `${m.dataset.marks}:${read(m)}`);
const at = (text, words, more = {}) => ({
  start: text.indexOf(words),
  end: text.indexOf(words) + words.length,
  ...more,
});

test('each piece of text that is drawn is known by its place in the stored words', (t) => {
  for (const text of [TEXT, TEXT.replaceAll('\n', '\r\n')]) {
    const { el } = draw(t, text);
    const pieces = piecesOf(el);
    for (const { node, at: start } of pieces) {
      assert.equal(TEXT.slice(start, start + node.textContent.length), node.textContent);
    }
    const words = pieces.map(({ node }) => node.textContent).join('');
    for (const some of [
      'bed',
      'this',
      'once',
      '[not a link](ftp://a)',
      'deep',
      'third',
      'quoted',
      'in a list',
      '"wet"',
    ]) {
      assert.ok(words.includes(some), some);
    }
    assert.ok(!words.includes('one') || !words.includes('two'), 'a table comes later');
    assert.ok(!words.includes('const quoted'), 'code in a quote is not one part of the text');
    assert.deepEqual(
      pieces.map((piece) => piece.at),
      pieces.map((piece) => piece.at).toSorted((a, b) => a - b),
    );
  }
});

test('blank space before a summary or a note is counted, though it is not drawn', (t) => {
  const { doc } = draw(t, '');
  for (const blank of ['\n\n', '\r\n  ', '']) {
    const node = { content_json: { summary: `${blank}Turn the *soil* twice.`, note: `${blank}Then water it.` } };
    const drawn = renderContainerLeadBody(doc, node).querySelectorAll('.tk-container-lead-text');
    assert.equal(drawn.length, 2);
    for (const el of drawn) {
      const text = readWords(node, el.dataset.words);
      assert.ok(piecesOf(el).length > 0);
      for (const { node: piece, at: start } of piecesOf(el)) {
        assert.equal(text.slice(start, start + piece.textContent.length), piece.textContent);
      }
    }
  }
});

test('highlights are drawn on their words, and everything around them stays as it was', (t) => {
  const { doc, el } = draw(t, TEXT);
  const before = read(el);
  const count = el.querySelectorAll('a').length + el.querySelectorAll('strong').length;
  drawMarks(doc, el, [
    at(TEXT, 'soil* and [read **this', { id: 'long', color: 'green' }),
    at(TEXT, 'read', { id: 'short', color: 'pink' }),
    at(TEXT, 'one | two', { id: 'table', color: 'blue' }),
  ]);
  assert.equal(read(el), before);
  assert.equal(el.querySelectorAll('a').length + el.querySelectorAll('strong').length, count);
  assert.deepEqual(marksIn(el), ['long:soil', 'long: and ', 'short long:read', 'long: ', 'long:this']);
  const [, , both] = el.querySelectorAll('.tk-hl');
  assert.deepEqual([both.dataset.color, both.title], ['pink', 'Highlighted in pink'], 'the shorter one is on top');
  for (const { node, at: start } of piecesOf(el)) {
    assert.equal(TEXT.slice(start, start + node.textContent.length), node.textContent);
  }
});

test('selected words are found in the stored ones, without the spaces around them', (t) => {
  const { el } = draw(t, TEXT);
  const all = piecesOf(el).map(({ node }) => node);
  const [from, to] = ['soil', ' twice, '].map((words) => all.find((node) => node.textContent === words));
  const range = (more) => ({
    intersectsNode: (node) => all.indexOf(node) >= all.indexOf(from) && all.indexOf(node) <= all.indexOf(to),
    ...{ startContainer: from, startOffset: 2, endContainer: to, endOffset: 6 },
    ...more,
  });
  const words = 'il* and [read **this**](https://a.example/x) twice';
  assert.deepEqual(placeOfRange(el, range(), TEXT), at(TEXT, words, { words }));
  assert.equal(placeOfRange(el, range({ intersectsNode: () => false }), TEXT), null);
  const spaces = { intersectsNode: (node) => node === to, startContainer: to, startOffset: 0, endOffset: 1 };
  assert.equal(placeOfRange(el, range(spaces), TEXT), null);
  assert.deepEqual(spotAt(el, TEXT.indexOf('soil') + 2), { node: from, offset: 2 });
});

test('a highlight gets longer and shorter by the words that are drawn, and keeps one', (t) => {
  const { el } = draw(t, TEXT);
  const words = wordsIn(el, TEXT);
  const seen = words.map(({ start, end }) => TEXT.slice(start, end));
  assert.deepEqual(seen.slice(0, 8), ['The', 'bed', 'Turn', 'the', 'soil', 'and', 'read', 'this']);
  assert.ok(!seen.includes('https'), 'an address is not drawn');
  const soil = at(TEXT, 'soil');
  const show = (place) => place && TEXT.slice(place.start, place.end);
  assert.equal(show(stepBy(words, soil, 'start', -1)), 'the *soil');
  assert.equal(show(stepBy(words, soil, 'end', 1)), 'soil* and');
  assert.deepEqual([stepBy(words, soil, 'start', 1), stepBy(words, soil, 'end', -1)], [null, null]);
  assert.equal(show(stepBy(words, at(TEXT, 'soil* and'), 'end', -1)), 'soil');
  assert.equal(stepBy(words, words[0], 'start', -1), null);
  assert.equal(show(dragTo(words, soil, 'end', TEXT.indexOf('and [') + 2)), 'soil* and');
  assert.equal(show(dragTo(words, soil, 'end', 0)), 'soil', 'dragged past its own start');
  assert.equal(show(dragTo(words, soil, 'start', TEXT.length)), 'soil');
});

test('words without spaces between them are found too', (t) => {
  const text = '今日は庭に水をまく。';
  const { el } = draw(t, text);
  assert.ok(wordsIn(el, text).length > 2);
});

test('in a list, highlights are named by their words and not by the signs in them', () => {
  assert.equal(plainWords('- soil* and [read **this**](https://a.example/x)\n\n## Next'), 'soil and read this Next');
  assert.equal(plainWords('one two three', 7), 'one two...');
  assert.equal(plainWords('**'), '**');
});
