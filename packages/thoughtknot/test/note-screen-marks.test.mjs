// Requirements: container_layouts
// The buttons for bold, headings, lists and links (#3374). In each text ‹ and › are around the chosen words, and ‹
// alone is the cursor with nothing chosen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mark, markButtons } from '../web/note-screen-marks.js';
import { makeFakeDoc } from './fake-dom.mjs';

const START = '‹';
const END = '›';

function press(kind, shown) {
  const text = shown.replaceAll(/[‹›]/g, '');
  const start = shown.indexOf(START);
  const end = shown.includes(END) ? shown.indexOf(END) - 1 : start;
  const next = mark(kind, text, start, end);
  const out = text.slice(0, next.from) + next.words + text.slice(next.to);
  const close = next.end > next.start ? END : '';
  return out.slice(0, next.start) + START + out.slice(next.start, next.end) + close + out.slice(next.end);
}

/** Pressing once gives the second text, and pressing again gives the first one back. */
function bothWays(kind, before, after) {
  assert.equal(press(kind, before), after);
  assert.equal(press(kind, after), before);
}

test('bold and italic go around the chosen words, and come off again', () => {
  bothWays('bold', 'Turn ‹the soil› now', 'Turn **‹the soil›** now');
  bothWays('italic', 'Turn ‹the soil› now', 'Turn *‹the soil›* now');
  bothWays('italic', 'Turn **‹the soil›** now', 'Turn ***‹the soil›*** now');
  bothWays('bold', 'Turn *‹the soil›* now', 'Turn ***‹the soil›*** now');
  assert.equal(press('bold', 'Turn ‹**the soil**› now'), 'Turn ‹the soil› now');
  assert.equal(press('bold', 'Turn ‹'), 'Turn **‹**', 'ready to type');
});

test('a space at the edge stays outside the signs, which would not work next to one', () => {
  assert.equal(press('bold', 'Turn‹ the soil ›now'), 'Turn **‹the soil›** now');
});

test('each chosen line gets its own signs, because bold does not go on in the next one', () => {
  for (const [kind, sign] of [
    ['bold', '**'],
    ['italic', '*'],
  ]) {
    bothWays(kind, '‹One\n\nTwo›', `‹${sign}One${sign}\n\n${sign}Two${sign}›`);
    bothWays(kind, '‹- One\n- [ ] Two›', `‹- ${sign}One${sign}\n- [ ] ${sign}Two${sign}›`);
  }
  assert.equal(press('bold', '‹**One**\nTwo›'), '‹**One**\n**Two**›', 'the one that has it keeps it');
});

test('a heading or a list item stays one when it is made bold', () => {
  assert.equal(press('bold', '‹## Title›'), '## **‹Title›**');
  assert.equal(press('italic', '‹1. One›'), '1. *‹One›*');
  assert.equal(press('bold', '- ‹'), '- **‹**');
});

test('bold words among the chosen ones become part of one, and nothing is cut in half', () => {
  assert.equal(press('bold', '‹**a** and **b**›'), '**‹a and b›**');
  assert.equal(press('italic', '‹*a* and *b*›'), '*‹a and b›*');
  assert.equal(press('italic', '‹2 * 3 * 4›'), '*‹2 * 3 * 4›*');
});

test('a line becomes a heading, a list or a step, and an ordinary one again', () => {
  bothWays('heading', 'One\nT‹wo\nThree', 'One\n## T‹wo\nThree');
  bothWays('list', '‹One\n\nTwo›', '‹- One\n\n- Two›');
  bothWays('steps', '‹One\nTwo›', '‹1. One\n2. Two›');
  assert.equal(press('steps', '‹- One\n- Two›'), '‹1. One\n2. Two›', 'one sign takes the place of the other');
  assert.equal(press('list', '‹- One\nTwo›'), '‹- One\n- Two›');
  assert.equal(press('list', '‹One\n›Two'), '- ‹One\n›Two', 'a line of which nothing is chosen stays');
  assert.equal(press('heading', '‹'), '## ‹');
  assert.equal(press('heading', '‹\nabc'), '## ‹\nabc');
});

test('a link asks for what is still missing', () => {
  assert.equal(press('link', 'See ‹the shop› first'), 'See [the shop](‹https://›) first');
  assert.equal(press('link', 'See ‹https://x.example/a›'), 'See [‹link›](https://x.example/a)');
  assert.equal(press('link', 'See ‹'), 'See [link](‹https://›)');
  assert.equal(press('link', 'See [the shop](‹https://›) first'), 'See ‹the shop› first', 'pressed again');
});

test('a link leaves everything around the chosen words as it was', () => {
  assert.equal(press('link', 'See ‹shop ›first'), 'See [shop](‹https://›) first');
  assert.equal(press('link', '‹One\n›Two'), '[One](‹https://›)\nTwo');
  assert.equal(press('link', '‹One\nTwo›'), '[One](‹https://›)\nTwo');
  assert.equal(press('link', '‹- a›'), '- [a](‹https://›)');
  assert.equal(press('link', 'See [a](https://a.example)‹'), 'See [a](https://a.example)[link](‹https://›)');
  assert.equal(press('link', 'See ‹[a](https://a.example)'), 'See [link](‹https://›)[a](https://a.example)');
  assert.equal(press('link', '![a‹](https://a.example)'), '![a‹](https://a.example)', 'a picture');
  assert.equal(press('link', '‹![a](https://a.example)›'), '‹![a](https://a.example)›', 'all of a picture');
  assert.equal(press('link', '‹See [a](https://a.example)›'), '‹See [a](https://a.example)›', 'a link among them');
});

test('the buttons and their keys change the text the way typing does', () => {
  const doc = makeFakeDoc();
  const box = doc.createElement('textarea');
  let typed = 0;
  box.oninput = () => (typed += 1);
  box.value = 'Soil';
  box.setSelectionRange(0, 4);
  const bar = markButtons(doc, box);
  assert.deepEqual(
    bar.children.map((b) => b.getAttribute('aria-label')),
    ['Bold', 'Italic', 'Heading', 'List', 'To-do', 'Numbered list', 'Link'],
  );
  bar.children[0].onclick();
  assert.deepEqual([box.value, typed, doc.activeElement === box], ['**Soil**', 1, true]);
  box.dispatch('keydown', { key: 'b', ctrlKey: true });
  assert.equal(box.value, 'Soil');
  box.dispatch('keydown', { key: 'b' });
  box.readOnly = true;
  box.dispatch('keydown', { key: 'i', metaKey: true });
  assert.equal(box.value, 'Soil');
});
