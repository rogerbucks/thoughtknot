// Requirements: container_layouts
// Every way in which words change under a highlight, from the table in the design (#3377).
import assert from 'node:assert/strict';
import test from 'node:test';
import { changeOf, followMarks, moveThrough } from '../web/moving-marks.js';
import { keptBy, mark } from '../web/note-screen-marks.js';

/** A text box: « and » are round the highlighted words. */
function box(marked) {
  let text = '';
  const marks = [];
  for (const piece of marked.split(/(?=[«»])/)) {
    if (piece[0] === '«') marks.push({ id: `m${marks.length + 1}`, color: 'yellow', start: text.length });
    if (piece[0] === '»') marks.at(-1).end = text.length;
    text += piece.replace(/[«»]/g, '');
  }
  const follow = followMarks(text, marks);
  let undo = [];
  let redo = [];
  const at = (words, n = 0) => {
    let from = text.indexOf(words);
    for (let i = 0; i < n; i += 1) from = text.indexOf(words, from + 1);
    assert.ok(from >= 0, `"${words}" is in the text`);
    return from;
  };
  const me = {
    follow,
    at,
    text: () => text,
    /** Replaces the letters from `p` to `q`, as the browser does it. */
    put(p, q, ins, type = 'insertText') {
      undo.push(text);
      redo = [];
      text = text.slice(0, p) + ins + text.slice(q);
      follow.type(text, p + ins.length, type, [p, q]);
      return me;
    },
    type(p, words) {
      for (const [i, letter] of [...words].entries())
        me.put(p + [...words].slice(0, i).join('').length, p + [...words].slice(0, i).join('').length, letter);
      return me;
    },
    /** Selects some words and does something to them. */
    over(words, ins, n) {
      const p = at(words, n);
      me.put(p, p + words.length, [...ins][0] ?? '', ins ? 'insertText' : 'deleteContentBackward');
      return ins ? me.type(p + [...ins][0].length, [...ins].slice(1).join('')) : me;
    },
    cut(words, n) {
      const p = at(words, n);
      return me.put(p, p + words.length, '', 'deleteByCut');
    },
    /** Presses a button such as List on some words. */
    press(kind, words) {
      const p = at(words);
      const next = mark(kind, text, p, p + words.length);
      const kept = keptBy(kind, text.slice(next.from, next.to), next.words);
      undo.push(text);
      text = text.slice(0, next.from) + next.words + text.slice(next.to);
      follow.type(text, next.from + next.words.length, 'insertText', null, { ...next, kept });
      return me;
    },
    paste: (p, words) => me.put(p, p, words, 'insertFromPaste'),
    undo() {
      redo.push(text);
      text = undo.pop();
      follow.type(text, 0, 'historyUndo');
      return me;
    },
    redo() {
      undo.push(text);
      text = redo.pop();
      follow.type(text, text.length, 'historyRedo');
      return me;
    },
    shows() {
      const edges = follow.list().flatMap(({ start, end }) => [
        [start, '«'],
        [end, '»'],
      ]);
      edges.sort((a, b) => b[0] - a[0] || (a[1] === '«' ? -1 : 1));
      return edges.reduce((all, [n, sign]) => all.slice(0, n) + sign + all.slice(n), text);
    },
  };
  return me;
}

test('words added or deleted before it move it along', () => {
  assert.equal(box('Dig the «new bed» now.').type(0, 'Now ').shows(), 'Now Dig the «new bed» now.');
  assert.equal(box('Dig the «new bed» now.').over('Dig ', '').shows(), 'the «new bed» now.');
  assert.equal(box('Dig the «new bed» now.').over('now', 'later').shows(), 'Dig the «new bed» later.');
});

test('words added inside it make it grow, and words deleted inside it make it shrink', () => {
  const it = box('Dig the «new bed» now.');
  assert.equal(it.type(it.at(' bed'), ' flower').shows(), 'Dig the «new flower bed» now.');
  assert.equal(it.over('flower ', '').shows(), 'Dig the «new bed» now.');
  assert.equal(it.over('the new ', '').shows(), 'Dig «bed» now.');
  assert.equal(it.over('ed now', '').shows(), 'Dig «b».');
});

test('words added right before or after it leave it as it was', () => {
  const it = box('Dig the «new bed» now.');
  assert.equal(it.type(it.at(' now'), 's').shows(), 'Dig the «new bed»s now.');
  assert.equal(it.type(it.at('new'), 'big ').shows(), 'Dig the big «new bed»s now.');
  assert.equal(it.paste(it.at('s now'), ' x').shows(), 'Dig the big «new bed» xs now.');
});

test('words typed over it take its place, whatever they begin or end with', () => {
  for (const words of ['old bed', 'new', 'bed', 'x', 'new beds', 'one two three', 'neww bed']) {
    assert.equal(box('Dig the «new bed» now.').over('new bed', words).shows(), `Dig the «${words}» now.`, words);
  }
  assert.equal(box('Dig the «new bed» now.').over('new bed ', 'it ').shows(), 'Dig the «it »now.');
});

test('it stops growing once the cursor was somewhere else', () => {
  const it = box('Dig the «new bed» now.').over('new bed', 'it');
  it.type(0, 'So: ');
  assert.equal(it.type(it.at(' now'), 's').shows(), 'So: Dig the «it»s now.');
});

test('typing over a part of it keeps the part that is left', () => {
  assert.equal(box('Dig the «new bed» now.').over('the new', 'a').shows(), 'Dig a« bed» now.');
  assert.equal(box('Dig the «new bed» now.').over('bed now', 'one').shows(), 'Dig the «new »one.');
});

test('a corrected word at either end of it stays in it', () => {
  assert.equal(
    box('Dig the «new bde» now.').put(12, 15, 'bed', 'insertReplacementText').shows(),
    'Dig the «new bed» now.',
  );
  assert.equal(box('Dig the «nwe bed» now.').over('nwe', 'new').shows(), 'Dig the «new bed» now.');
  assert.equal(box('Dig the «new bed» now.').over('bed', 'plot').shows(), 'Dig the «new plot» now.');
});

test('words that are cut and pasted take it with them, also more than one', () => {
  const it = box('Dig the «new bed» now. Then rest.').cut('new bed');
  assert.equal(it.shows(), 'Dig the  now. Then rest.');
  assert.equal(it.follow.lost(), 1);
  assert.equal(it.paste(it.at('.', 1), ' new bed').shows(), 'Dig the  now. Then rest «new bed».');
  assert.equal(it.follow.lost(), 0);
  const two = box('a «b» c «d» e. End.').cut('a b c d e.');
  assert.equal(two.paste(two.text().length, 'a b c d e.').shows(), ' End.a «b» c «d» e.');
});

test('pasting the same words twice puts it on them once', () => {
  const it = box('Dig the «new bed» now.').cut('new bed').paste(0, 'new bed');
  assert.equal(it.paste(0, 'new bed').shows(), 'new bed«new bed»Dig the  now.');
});

test('only the same words bring it back, not longer words that hold them', () => {
  assert.equal(box('I «am» here.').cut('am').paste(0, 'The camp').shows(), 'The campI  here.');
});

test('all its words deleted takes it away, and Undo and Redo bring back exactly what was', () => {
  const it = box('Dig the «new bed» now.');
  const was = it.shows();
  assert.equal(it.over('the new bed', '').shows(), 'Dig  now.');
  assert.equal(it.follow.lost(), 1);
  assert.equal(it.undo().shows(), was);
  assert.equal(it.follow.lost(), 0);
  assert.equal(it.redo().shows(), 'Dig  now.');
  assert.equal(it.undo().over('new bed', 'it').undo().undo().shows(), was);
  it.cut('new bed').paste(0, 'new bed');
  assert.equal(it.undo().undo().shows(), was);
});

test('with the same words more than once, it stays on its own', () => {
  assert.equal(box('red red «red» red').type(0, 'red ').shows(), 'red red red «red» red');
  assert.equal(box('red red «red» red').over('red ', '', 1).shows(), 'red «red» red');
  assert.equal(box('red «red» red').over('red ', '', 0).shows(), '«red» red');
  const letters = box('aa«aa»aa');
  assert.equal(letters.put(1, 1, 'a').shows(), 'aaa«aa»aa');
  assert.equal(letters.put(5, 5, 'a').shows(), 'aaa«aa»aaa');
  assert.equal(letters.put(4, 4, 'a').shows(), 'aaa«aaa»aaa');
  assert.equal(letters.put(0, 1, '').shows(), 'aa«aaa»aaa');
});

test('emoji, other alphabets and new lines are counted right', () => {
  const it = box('🌱🌿 «新しい花壇» 🌱\nשלום «עולם»\nend');
  it.type(0, '🌿é');
  assert.equal(it.shows(), '🌿é🌱🌿 «新しい花壇» 🌱\nשלום «עולם»\nend');
  it.over('花', '草🌼').over('עולם', 'ילד');
  assert.equal(it.shows(), '🌿é🌱🌿 «新しい草🌼壇» 🌱\nשלום «ילד»\nend');
  it.type(it.at('שלום'), '\n\n');
  assert.equal(it.shows(), '🌿é🌱🌿 «新しい草🌼壇» 🌱\n\n\nשלום «ילד»\nend');
});

test('one emoji in the place of a similar one is never cut in half', () => {
  // These two share their first half.
  assert.deepEqual(changeOf('a🌱b', 'a🌿b', 3), { p: 1, q: 3, ins: '🌿' });
  const it = box('«a🌱»b').put(1, 3, '🌿');
  assert.equal(it.shows(), '«a🌿»b');
});

test('signs put round words, such as bold, keep it on the words', () => {
  const it = box('Dig the «new bed» now.');
  assert.equal(it.put(8, 15, '**new bed**').shows(), 'Dig the **«new bed»** now.');
  assert.equal(it.put(8, 19, 'new bed').shows(), 'Dig the «new bed» now.');
  const lines = box('one «two»\nthree «four»');
  assert.equal(lines.put(0, 18, '- one two\n- three four').shows(), '- one «two»\n- three «four»');
});

test('pasting over a sentence with one word changed keeps it on its own words', () => {
  const it = box('Dig the «new bed» now, please.');
  assert.equal(it.put(0, 27, 'Dig the new bed today, please.').shows(), 'Dig the «new bed» today, please..');
  assert.equal(box('Dig the «bed» now.').put(8, 11, 'new bed').shows(), 'Dig the «new bed» now.');
});

test('a change that says nothing about itself is found from the cursor', () => {
  const follow = followMarks('see see see', [{ id: 'a', color: 'pink', start: 4, end: 7 }]);
  follow.type('see see see see', 4);
  assert.deepEqual([follow.list()[0].start, follow.list()[0].end], [8, 11]);
  follow.type('see see see', 11, 'deleteContentBackward');
  assert.equal(follow.list().length, 1);
});

test('what was selected is not believed when it does not fit the change', () => {
  // Deleting a word with a key takes more than what was selected.
  assert.deepEqual(changeOf('one two three', 'one three', 4, [8, 8]), { p: 4, q: 8, ins: '' });
  assert.deepEqual(changeOf('abc', 'ab', 2, [3, 3]), { p: 2, q: 3, ins: '' });
});

test('highlights are put on and taken off while editing, and undone in order', () => {
  const it = box('Dig the new bed now.');
  const { follow } = it;
  let n = 0;
  const newId = () => `new${(n += 1)}`;
  follow.add({ id: newId(), color: 'blue', start: 8, end: 15 });
  assert.ok(follow.isOn(8, 15) && follow.isOn(9, 11) && !follow.isOn(7, 15) && !follow.isOn(9, 9));
  follow.clear(11, 12, newId);
  assert.equal(it.shows(), 'Dig the «new» «bed» now.');
  assert.deepEqual(
    follow.list().map((one) => one.id),
    ['new1', 'new2'],
  );
  assert.ok(follow.undo());
  assert.equal(it.shows(), 'Dig the «new bed» now.');
  assert.ok(follow.undo());
  assert.equal(it.shows(), 'Dig the new bed now.');
  assert.ok(!follow.undo(), 'then the browser undoes the typing');
});

test('one that the user took off is not counted as gone with its words', () => {
  const it = box('Dig the «new bed» now.');
  it.follow.clear(0, 20, () => 'x');
  assert.equal(it.shows(), 'Dig the new bed now.');
  assert.equal(it.follow.lost(), 0);
});

test('the buttons for lists, headings, bold and links never lose it', () => {
  const steps = box('1. Dig\n2. «Sow»\n3. Water');
  assert.equal(steps.press('list', '1. Dig\n2. Sow\n3. Water').shows(), '- Dig\n- «Sow»\n- Water');
  assert.equal(steps.press('steps', '- Dig\n- Sow\n- Water').shows(), '1. Dig\n2. «Sow»\n3. Water');
  assert.equal(box('1. «Dig»').press('heading', 'Dig').shows(), '## «Dig»');
  const lined = box('one «two\n\n3) three» four').press('list', 'two\n\n3) three');
  assert.equal(lined.shows(), '- one «two\n\n- three» four');
  const link = box('Dig «soil» now').press('link', 'soil');
  assert.equal(link.shows(), 'Dig [«soil»](https://) now');
  assert.equal(link.type(link.at(') now'), 'a.example/page').shows(), 'Dig [«soil»](https://a.example/page) now');
  assert.equal(link.press('link', 'soil').shows(), 'Dig «soil» now');
  const long = 'dig the soil '.repeat(2000);
  const bold = box(`${long}«here» ${long}end`).press('bold', `${long}here ${long}end`);
  assert.equal(bold.shows(), `**${long}«here» ${long}end**`);
  assert.equal(box('a *b* «c» **d**').press('bold', 'a *b* c **d**').shows(), '**a *b* «c» d**');
});

test('Undo goes to what was, also when the same text was typed again', () => {
  const it = box('Dig «soil».');
  it.put(7, 8, '', 'deleteContentBackward').put(7, 7, 'l');
  assert.equal(it.shows(), 'Dig «soi»l.');
  assert.equal(it.undo().undo().shows(), 'Dig «soil».');
  assert.equal(it.redo().redo().shows(), 'Dig «soi»l.');
  it.undo().undo().over('soil', '').type(4, 'soil');
  assert.equal(it.shows(), 'Dig soil.');
  for (let i = 0; i < 5; i += 1) it.undo();
  assert.equal(it.shows(), 'Dig «soil».');
});

test('after thousands of changes, Undo still finds the first text', () => {
  const it = box('«a» b');
  for (let i = 0; i < 2500; i += 1) it.put(i, i, 'x');
  for (let i = 0; i < 2500; i += 1) it.undo();
  assert.equal(it.shows(), '«a» b');
});

test('one that was removed or changed on another screen stays that way after Undo', () => {
  const it = box('Dig «soil» and «sand».').type(0, 'x');
  it.follow.drop('m1');
  it.follow.put({ id: 'm2', color: 'blue', start: it.at('and sand'), end: it.at('.') });
  assert.equal(it.shows(), 'xDig soil «and sand».');
  assert.equal(it.undo().shows(), 'Dig soil «and sand».');
  assert.equal(it.redo().shows(), 'xDig soil «and sand».');
  assert.equal(it.follow.lost(), 0);
});

test('one that comes back after it was removed for good is a new one', () => {
  const it = box('Dig «soil».');
  it.follow.clear(4, 8, () => 'x');
  it.follow.retire('m1', 'm9');
  it.follow.undo();
  assert.deepEqual(it.follow.list(), [{ id: 'm9', color: 'yellow', start: 4, end: 8 }]);
  assert.equal(it.follow.lost(), 0);
});

test('Safari takes composed letters away before it puts the finished word there', () => {
  const it = box('Dig «soil».');
  it.over('soil', 't');
  it.put(4, 5, '', 'deleteCompositionText').put(4, 4, '土', 'insertFromComposition');
  assert.equal(it.shows(), 'Dig «土».');
});

test('a corrected copy pasted over a long note keeps every highlight in it', () => {
  const words = Array.from({ length: 6000 }, (_, i) => `word${i % 700}`);
  const old = `teh start ${words.slice(0, 3000).join(' ')} «here it is» ${words.slice(3000).join(' ')} teh end`;
  const it = box(old);
  const text = it.text();
  const from = Date.now();
  assert.equal(it.put(0, text.length, text.replaceAll('teh', 'the')).shows(), old.replaceAll('teh', 'the'));
  assert.ok(Date.now() - from < 500);
});

test('a very different text is not taken for the same one', () => {
  const long = (name) => Array.from({ length: 4000 }, (_, i) => `${name}${i}`).join(' ');
  const it = box(`${long('a')} «here» ${long('b')}`);
  const from = Date.now();
  assert.equal(it.put(0, it.text().length, long('c')).follow.list().length, 0);
  assert.ok(Date.now() - from < 1500);
});

test('Undo of a highlight leaves what another screen did', () => {
  const it = box('Dig «soil» and sand.');
  it.follow.add({ id: 'x', color: 'blue', start: 0, end: 3 });
  it.follow.put({ id: 'far', color: 'green', start: 13, end: 17 });
  it.follow.put({ id: 'm1', color: 'pink', start: 4, end: 12 });
  it.follow.undo();
  assert.deepEqual(
    it.follow.list().map(({ id, color }) => [id, color]),
    [
      ['far', 'green'],
      ['m1', 'pink'],
    ],
  );
});

test('Undo brings back a part that was taken off, in the colour of another screen', () => {
  const it = box('Dig the «good soil» now.');
  it.follow.clear(12, 13, () => 'right');
  it.follow.put({ id: 'm1', color: 'pink', start: 8, end: 12 });
  it.follow.undo();
  assert.deepEqual(it.follow.list(), [{ id: 'm1', color: 'pink', start: 8, end: 17 }]);
});

test('Undo keeps the place that another screen gave it since', () => {
  const it = box('Dig the «good soil» now.');
  it.follow.clear(12, 13, () => 'right');
  it.follow.put({ id: 'm1', color: 'pink', start: 4, end: 12 });
  it.follow.undo();
  assert.deepEqual(it.follow.list(), [{ id: 'm1', color: 'pink', start: 4, end: 12 }]);
});

test('one that got a new id is never there twice', () => {
  const it = box('Dig «soil» now.');
  it.follow.add({ id: 'z', color: 'blue', start: 0, end: 3 });
  it.follow.clear(4, 8, () => 'x');
  it.follow.retire('m1', 'm2');
  it.follow.undo();
  it.follow.put({ id: 'm2', color: 'pink', start: 4, end: 8 });
  it.follow.undo();
  assert.deepEqual(
    it.follow.list().map(({ id, color }) => [id, color]),
    [['m2', 'pink']],
  );
});

test('a place in an older text is found in a newer one', () => {
  const one = { id: 'a', color: 'pink', start: 4, end: 8 };
  assert.equal(moveThrough(one, 'Dig soil.', 'Dig soil.'), one);
  const { start, end } = moveThrough(one, 'Dig soil.', 'Now dig the soil well.');
  assert.deepEqual([start, end], [12, 16]);
  assert.equal(moveThrough(one, 'Dig soil.', 'Dig.'), null);
});

test('a very long text keeps up with typing', () => {
  const long = 'word '.repeat(40_000);
  const follow = followMarks(long, [{ id: 'a', color: 'pink', start: 100_000, end: 100_004 }]);
  const from = Date.now();
  let text = long;
  for (let i = 0; i < 20; i += 1) {
    text = `x${text}`;
    follow.type(text, 1, 'insertText', [0, 0]);
  }
  assert.equal(follow.list()[0].start, 100_020);
  assert.ok((Date.now() - from) / 20 < 50, 'far less than a frame or three for 200,000 letters');
});
