// The rules of the box where words are typed as they will look, without a screen (#3451).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { mark } from '../web/note-screen-marks.js';
import {
  back,
  below,
  besideEmbed,
  enter,
  forward,
  isOnEmbed,
  placeFor,
  passEmbed,
  placeLine,
  remove,
  takeAway,
  tick,
  turn,
  type,
} from '../web/note-screen-words-change.js';
import { readLines, seenIn } from '../web/note-screen-words-read.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const box = { window: { ...PAGE_WORDS }, URL, setTimeout };
const file = path.resolve(import.meta.dirname, '../web/mm-markdown.js');
vm.runInNewContext(fs.readFileSync(file, 'utf8'), box);
const drawn = (text) => {
  const pieces = [];
  const onText = (node, at) => pieces.push([at, node.textContent]);
  box.window.__TK_MARKDOWN__.renderMarkdown(text, { document: makeFakeDoc(), onText });
  return pieces.map(([, words]) => words).join('');
};
/** `|` is the cursor, and two of them are the ends of what is chosen. */
const at = (words) => {
  const [a, b, c] = words.split('|');
  return c === undefined ? [a + b, a.length, a.length] : [a + b + c, a.length, a.length + b.length];
};
const show = ({ text, start }) => `${text.slice(0, start)}|${text.slice(start)}`;
const typed = (words, more, memory) => show(type(...at(words), more, memory));
const entered = (words) => show(enter(...at(words)));
const backed = (words) => show(back(at(words)[0], at(words)[1]));
const deleted = (words) => show(forward(at(words)[0], at(words)[1]));
const cut = (words) => show(remove(...at(words)));

const SAMPLES = [
  'Plain words, and **bold**, *italic*, ~~gone~~ and `code *not italic*`.',
  '# One\n## Two **b**\n#### Four',
  '- a\n- **b** c\n  - deeper\n* star\n+ plus',
  '1. one\n2) two\n10. ten',
  '- [ ] open\n- [x] done\n- [X] *also*\n- [y] not a box',
  '> said\n> > twice\n> - in a list',
  '**bold *and italic* too** *a **b** c*',
  '***both*** and **a *b*** and *a **b*** and **a****b** and **a***b* and ***a** b*',
  '[site](https://example.com/a?b=1) [bad](javascript:alert(1)) [here](#part) [no](/x) [ ](https://a.b)',
  '```js\nconst a = **1**;\n# no\n```\nafter',
  'loose * star, 2 * 3 * 4, **open, `tick, ~~wave, [half](',
  '#no heading\n####### seven\n-no list\n1.no',
  'שלום **עולם** hello\n- פריט',
  '\n\nblank first\n\n\n\nblank last\n\n',
  '<b>raw</b> &amp; {{x}} :::note [^1]\n![pic](https://example.com/a.png)',
  '~~~\ntilde\n~~~',
];

test('no letter is left out, whatever the text holds', () => {
  for (const text of [...SAMPLES, '| a | b |\n|---|---|\n| **1** | 2 |\nafter']) {
    const lines = readLines(text);
    assert.equal(lines.map(({ from, to }) => text.slice(from, to)).join('\n'), text);
    for (const line of lines) {
      let place = line.from;
      for (const part of line.parts) {
        assert.equal(part.from, place, JSON.stringify([text, part]));
        place = part.to;
      }
      assert.equal(place, line.to);
    }
  }
});

test('the same letters show while typing as when it is read', () => {
  for (const text of SAMPLES) {
    const seen = readLines(text)
      .filter((line) => !/^(?:`{3}|~{3})/.test(text.slice(line.from, line.to)))
      .map((line) => seenIn(text, line))
      .join('');
    assert.equal(seen.replaceAll(/\s/g, ''), drawn(text).replaceAll(/\s/g, ''), text);
  }
});

test('what each line is, and which way it is read', () => {
  const kinds = (text) => readLines(text).map(({ kind }) => kind);
  assert.deepEqual(kinds('# a\n- b\n- [ ] c\n1. d\n> e\n---\nf'), [
    'heading',
    'bullet',
    'task',
    'step',
    'text',
    'rule',
    'text',
  ]);
  const code = '> ```\n> - [ ] b\n> ```\n> - [ ] c\n> ```\n> d\n- [ ] e';
  assert.deepEqual(
    kinds(code),
    ['code', 'code', 'code', 'task', 'code', 'code', 'task'],
    'code in a quote ends with it',
  );
  assert.deepEqual(kinds('```\n> ```\n- [ ] a\n```'), ['code', 'code', 'code', 'code']);
  assert.deepEqual(
    readLines('- [x] שלום\nHi שלום\n12').map(({ way }) => way),
    ['rtl', 'ltr', 'ltr'],
  );
  const gaps = (text) => readLines(text).flatMap(({ isGap }, i) => (isGap ? [i] : []));
  assert.deepEqual(gaps('a\n\nb'), [1]);
  assert.deepEqual(gaps('a\n\n'), [1]);
  assert.deepEqual(gaps('a\n\n\n\nb'), [1, 3]);
  assert.deepEqual(gaps('a\n'), []);
  assert.deepEqual(gaps(''), []);
});

test('typing puts letters where the cursor is, and never in front of the signs of a line', () => {
  assert.equal(typed('|', 'a'), 'a|');
  assert.equal(typed('|# Title', 'A '), '# A |Title');
  assert.equal(typed('**bold|**', 'er'), '**bolder|**');
  assert.equal(typed('a |b| c', 'x'), 'a x| c');
  assert.equal(typed('**|bold|**', 'x'), 'x|');
});

test('a space after marked words goes behind the signs, and the next word goes on in them', () => {
  const first = type(...at('*one|*'), ' ');
  assert.equal(show(first), '*one* |');
  const second = type(first.text, first.start, first.end, 't', first);
  assert.equal(show(second), '*one t|*');
  assert.equal(typed('***both|***', ' '), '***both*** |');
  assert.equal(typed('`code|`', ' '), '`code |`');
});

test('bold that is turned on before the words', () => {
  assert.equal(typed('a |', 'b', { looks: ['**'] }), 'a **b|**');
  assert.equal(typed('**a|**', 'b', { looks: ['*'] }), '**a***b|*');
  assert.equal(typed('**a|**', ' ', turn({}, '**')), '**a** |');
  assert.equal(typed('***a|***', 'b', turn({}, '*')), '***a*b|**');
  const space = type(...at('**a|**'), ' ');
  assert.equal(show(type(space.text, space.start, space.end, 'b', turn(space, '**'))), '**a** b|');
  assert.deepEqual(turn(turn({}, '*'), '*'), { looks: [] });
});

test('italic right after bold is read as it was typed', () => {
  const looks = (text) =>
    readLines(text)[0]
      .parts.filter((p) => p.looks.length > 0 && text[p.from] !== '*')
      .map((p) => [text.slice(p.from, p.to), ...p.looks]);
  assert.deepEqual(looks('**a***b*'), [
    ['a', 'bold'],
    ['b', 'italic'],
  ]);
  assert.deepEqual(looks('**a *b***'), [
    ['a ', 'bold'],
    ['b', 'bold', 'italic'],
  ]);
});

test('signs at the start of a line make a to-do', () => {
  assert.equal(typed('[]|', ' '), '- [ ] |');
  assert.equal(typed('/todo|', ' '), '- [ ] |');
  assert.equal(typed('a\n- [ ]|', ' '), 'a\n- [ ] |');
  assert.equal(typed('[x]|', ' '), '- [x] |');
  assert.equal(typed('a []|', ' '), 'a [] |');
});

test('Enter goes on to the next paragraph or item, and ends a list on an empty one', () => {
  assert.equal(entered('one|'), 'one\n\n|');
  assert.equal(entered('one\n\n|'), 'one\n\n\n|');
  assert.equal(entered('- a|'), '- a\n- |');
  assert.equal(entered('- [x] a|b'), '- [x] a\n- [ ] |b');
  assert.equal(entered('9. a|'), '9. a\n10. |');
  assert.equal(entered('- a\n- |'), '- a\n\n|');
  assert.equal(entered('> a|'), '> a\n> |');
  assert.equal(entered('# Title|'), '# Title\n\n|');
  assert.equal(entered('```\na|\n```'), '```\na\n|\n```');
  assert.equal(entered('a **bo|ld** c'), 'a **bo**\n\n**|ld** c');
  assert.equal(entered('**bold|** c'), '**bold**\n\n| c');
});

test('Backspace takes off what a line is, then joins it to the one before', () => {
  assert.equal(backed('# |Title'), '|Title');
  assert.equal(backed('- [ ] |a'), '|a');
  assert.equal(backed('> - |a'), '> |a');
  assert.equal(backed('one\n\n|two'), 'one|two');
  assert.equal(backed('one\n|two'), 'one|two');
  assert.equal(backed('a **b|** c'), 'a | c');
  assert.equal(backed('**bold** |'), '**bold**|');
  assert.equal(backed('**bold**|'), '**bol|**');
  assert.equal(backed('a 👩‍👩‍👧|'), 'a |');
  assert.equal(backed('|a'), '|a');
});

test('Delete joins the next line, without its signs', () => {
  assert.equal(deleted('one|\n\n- two'), 'one|two');
  assert.equal(deleted('a|**b**'), 'a|');
  assert.equal(deleted('one|'), 'one|');
});

test('Delete takes a word or the rest of a line, and Backspace too', () => {
  const taken = (words, kind) => {
    const [a, b, c] = words.split('|');
    const start = kind.endsWith('Forward') ? a.length : a.length + b.length;
    const [from, to] = [a.length, a.length + b.length];
    return show(takeAway(a + b + c, { start, end: start, from, to, kind }));
  };
  assert.equal(taken('|one| two', 'deleteWordForward'), '| two');
  assert.equal(taken('a |**b** c|\nd', 'deleteSoftLineForward'), 'a |\nd');
  assert.equal(taken('|o|ne', 'deleteContentForward'), '|ne');
  assert.equal(taken('one|\n\n|two', 'deleteWordForward'), 'one|two');
  assert.equal(taken('one |two|', 'deleteWordBackward'), 'one |');
  assert.equal(taken('|- |one', 'deleteContentBackward'), '|one');
});

test('signs stay in pairs when words are cut across them', () => {
  assert.equal(cut('a **b|c** d|e'), 'a **b|**e');
  assert.equal(cut('a |**bc** d|e'), 'a |e');
  assert.equal(cut('- a|b\n- c|d'), '- a|d');
  assert.equal(cut('|# all\n\nof it|'), '|');
});

test('a tick changes one letter', () => {
  assert.equal(tick('a\n- [ ] b', 2), 'a\n- [x] b');
  assert.equal(tick('- [X] b', 0), '- [ ] b');
  assert.equal(tick('- b', 0), null);
});

test('typing a letter and taking it back changes nothing, at any place in any text', () => {
  for (const text of SAMPLES) {
    for (let i = 0; i <= text.length; i += 1) {
      const next = type(text, i, i, 'q');
      const shape = (words, cursor) => readLines(words, cursor).map(({ kind, pairs }) => [kind, pairs.length]);
      if (placeFor(readLines(text, i), i) !== i) continue;
      // A letter between loose signs can make them count, and then taking it away takes them too.
      if (JSON.stringify(shape(text, i)) !== JSON.stringify(shape(next.text, next.start))) continue;
      assert.equal(back(next.text, next.start).text, text, JSON.stringify([text, i]));
    }
  }
});

const SHOWN = '[Shown here: table](tk:note/beds?as=table)';

test('something shown in the words is one closed line, chosen first and removed second (#3459)', () => {
  const text = `Before\n\n${SHOWN}\n\nAfter`;
  const from = 8;
  const to = from + SHOWN.length;
  const lines = readLines(text);
  assert.deepEqual([lines[2].kind, lines[2].from, lines[2].to], ['embed', from, to]);
  assert.equal(readLines(`\`\`\`\n${SHOWN}\n\`\`\``)[1].kind, 'code', 'in code it is only text');
  assert.deepEqual(back(text, to + 2), { text, start: from, end: to });
  assert.deepEqual(forward(text, 6), { text, start: from, end: to });
  assert.ok(isOnEmbed(lines, from, to) && !isOnEmbed(lines, 0, to));
  assert.equal(remove(text, from, to).text, 'Before\n\n\n\nAfter');
  assert.equal(below(text, to).text, `Before\n\n${SHOWN}\n\n\n\nAfter`);
});

test('with it chosen, keys write below it and never over it, and the arrows go past it', () => {
  const text = `Before\n\n${SHOWN}`;
  const [from, to] = [8, text.length];
  assert.equal(show(besideEmbed(text, from, to, 'insertText', 'New')), `${text}\n\nNew|`);
  assert.equal(show(besideEmbed(text, from, to, 'insertParagraph')), `${text}\n\n|`);
  assert.equal(show(besideEmbed(text, from, to, 'deleteContentBackward')), 'Before\n\n|');
  assert.equal(besideEmbed(text, from, to, 'formatBold'), null);
  const go = (words, key, isFromRight) => {
    const lines = readLines(words);
    return passEmbed(words, lines, lines.find((line) => line.kind === 'embed').from, key, isFromRight);
  };
  const [latin, hebrew] = ['Before', 'לפני'].map((words) => `${words}\n\n${SHOWN}\n\nx`);
  const after = (words) => ({ at: words.length - 1 });
  assert.deepEqual(
    ['ArrowLeft', 'ArrowUp'].map((key) => go(latin, key)),
    [{ at: 6 }, { at: 6 }],
  );
  assert.deepEqual(
    ['ArrowRight', 'ArrowDown'].map((key) => go(latin, key)),
    [after(latin), after(latin)],
  );
  assert.deepEqual(
    ['ArrowRight', 'ArrowUp'].map((key) => go(hebrew, key)),
    [{ at: 4 }, { at: 4 }],
  );
  assert.deepEqual(
    ['ArrowLeft', 'ArrowDown'].map((key) => go(hebrew, key)),
    [after(hebrew), after(hebrew)],
  );
  assert.deepEqual(go(SHOWN, 'ArrowLeft', true), { at: null }, 'with no words it goes with the note');
  assert.deepEqual(go(SHOWN, 'ArrowLeft'), { at: 0 });
});

test('it is put on a line of its own, and buttons leave its line as it is', () => {
  assert.deepEqual(placeLine('One two', 4, 4, SHOWN), { text: `One\n\n${SHOWN}\n\ntwo`, start: 49, end: 49 });
  assert.equal(placeLine('', 0, 0, SHOWN).text, `${SHOWN}\n\n`);
  const text = `One\n${SHOWN}\ntwo`;
  assert.equal(mark('bold', text, 0, text.length).words, `**One**\n${SHOWN}\n**two**`);
  assert.equal(mark('list', text, 0, text.length).words, `- One\n${SHOWN}\n- two`);
});

test('Enter at the start of a line moves the line down as it is, with an empty one above it', () => {
  assert.equal(entered('- [x] |Done thing'), '- [ ] \n- [x] |Done thing');
  assert.equal(entered('- [ ] a\n- [x] |b'), '- [ ] a\n- [ ] \n- [x] |b');
  assert.equal(entered('# |Title'), '\n\n# |Title');
  assert.equal(entered('- |one'), '- \n- |one');
  assert.equal(entered('1. |one'), '1. \n2. |one');
});
