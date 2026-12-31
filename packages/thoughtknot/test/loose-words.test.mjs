import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Linter } from 'eslint';
import { wordListFilled, wordListInSight, wordsInAList } from '../../../scripts/loose-words.mjs';

/** The words that the check finds in a piece of screen code. */
function found(code) {
  const linter = new Linter();
  const config = { plugins: { tk: { rules: { words: wordsInAList } } }, rules: { 'tk/words': 'error' } };
  return linter.verify(code, config).map(({ message }) => /^Put "(.*)" in a word list/.exec(message)?.[1] ?? message);
}

test('words that a person reads or hears are found outside a word list', () => {
  assert.deepEqual(found("mk(doc, 'button', 'btn-tiny', 'Add a row');"), ['Add a row']);
  assert.deepEqual(found("button.setAttribute('aria-label', 'Close');"), ['Close']);
  assert.deepEqual(found("box.placeholder = 'Type a name';"), ['Type a name']);
  assert.deepEqual(found('say.textContent = `${count} items`;'), ['… items']);
  assert.deepEqual(found("const hints = ['/ opens the commands'];"), ['/ opens the commands']);
  assert.deepEqual(found("menu('Add a row|Remove it'.split('|'));"), ['Add a row|Remove it']);
  assert.deepEqual(found("const MODES = [{ id: 'list', label: 'As a list' }];"), ['As a list']);
});

test('words in capitals are found when there are a few, and a word before a value', () => {
  assert.deepEqual(found("line.textContent = 'MAKING IT HAPPEN';"), ['MAKING IT HAPPEN']);
  assert.deepEqual(found('mk("td", "", `🔒 ACTUALS ABOVE · TODAY (${month})`);'), ['🔒 ACTUALS ABOVE · TODAY (…)']);
  assert.deepEqual(found('mk("span", "", `expires ${date}`);'), ['expires …']);
  assert.deepEqual(found("sum(['SUM', 'AVERAGE'], 'AES-GCM', 'AU:AUD GB:GBP', 'SHA-256', `row-${n}`);"), []);
});

test('a sentence built from pieces is found whole, also in the older screens', () => {
  assert.deepEqual(found("mk('span', 'mm-badge', count + ' of ' + total + ' left');"), ['… of … left']);
  assert.deepEqual(found("mk('button', 'mm-icon-btn', isOn ? 'Close' : `Move to ${name}`);"), ['Close', 'Move to …']);
  assert.deepEqual(found("tell('Zero plaintext on disk; it resists theft');"), [
    'Zero plaintext on disk; it resists theft',
  ]);
  assert.deepEqual(found("mk('div', 'mm-row tone-' + tone); el.style.width = by + 'px';"), []);
});

test('words in a list, and names for the computer, are left alone', () => {
  assert.deepEqual(found("const say = wordsFor('table', { add: 'Add a row' }); mk(doc, 'p', '', say('add'));"), []);
  assert.deepEqual(found("save({ trust: 'not checked' }); setAttr(a, 'rel', 'noopener noreferrer');"), []);
  assert.deepEqual(found('const id = `arrow-cat-${column}-${n}`;'), []);
  assert.deepEqual(found('tell(`Move this card to the pre-${name} column`);'), ['Move this card to the pre-… column']);
  assert.deepEqual(found("const say = wordsFor('steps', {}); say(`${step}Title`);"), []);
  assert.deepEqual(found("const act = { scope: 'app', group: 'View' }; go('/api/core x');"), []);
  assert.deepEqual(found("const keys = ['g f', 'as a list'];"), ['as a list'], 'keys, and words');
  assert.deepEqual(found("const kinds = 'text media data ink'.split(' ');"), []);
  assert.deepEqual(found("throw new Error('This never reaches a person');"), []);
  assert.deepEqual(found("if (['Enter', 'Home'].includes(ev.key)) box.className = 'tk-box is-open';"), []);
  assert.deepEqual(found("host.querySelector('button.tk-add, a[href]'); link.href = 'https://example.com/a b';"), []);
});

test('a variable that hides a word list is found where the list is asked for words', () => {
  const faults = (code) => {
    const rules = { sight: wordListInSight };
    return new Linter().verify(code, { plugins: { tk: { rules } }, rules: { 'tk/sight': 'error' } }).length;
  };
  const list = "const say = wordsFor('link', { copied: 'Copied' });";
  assert.equal(faults(`${list} function copy({ say }) { return say('copied'); }`), 1);
  assert.equal(
    faults(`${list} function copy() { const [say] = parts; try { go(); } catch { tell(say('copied')); } }`),
    1,
  );
  assert.equal(faults(`${list} function copy(parts) { const { say } = parts; return say; }`), 0);
  assert.equal(faults(`${list} const copy = () => say('copied');`), 0);
});

test('a key that is not in the list, and a gap with no value, are found', () => {
  const faults = (call) => {
    const code = `const say = wordsFor('size', { small: 'Shrunk to {part}%', n: { one: '{count} row', other: '{count} rows' } }); ${call};`;
    const rules = { filled: wordListFilled };
    return new Linter()
      .verify(code, { plugins: { tk: { rules } }, rules: { 'tk/filled': 'error' } })
      .map((one) => one.messageId);
  };
  assert.deepEqual(faults("say('small', { round: 5 })"), ['noValue']);
  assert.deepEqual(faults("say(a ? 'small' : 'large', { part: 5 })"), ['noKey']);
  assert.deepEqual(faults("say('n')"), ['noValue']);
  assert.deepEqual(
    faults("say('small', { part: 5 }); say('n', { count: 2 }); say('small', values); say(`${a}Title`)"),
    [],
  );
});
