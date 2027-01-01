// New screens are put together from shared parts (#3854). The rule and the parts: docs/design/ui-standard.md, section 3.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isRisky } from '../../../scripts/review-gate.mjs';
import { createWindow, windowButton } from '../web/window-parts.js';
import { makeFakeDoc } from './fake-dom.mjs';

const WEB = path.join(import.meta.dirname, '../web');
const LONGEST = 385;
/** The files of 2 January 2027. Nothing is added here: a new file uses the shared parts. */
const OLDER = new Set(
  fs
    .readFileSync(path.join(import.meta.dirname, 'older-screen-files.txt'), 'utf8')
    .split('\n')
    .filter(Boolean),
);
/** A file name, and the issue in which Roger said yes. */
const EXCEPTIONS = {};

const standard = fs.readFileSync(path.join(import.meta.dirname, '../../../docs/design/ui-standard.md'), 'utf8');
const table = standard.slice(
  standard.indexOf('**Where each part is.**'),
  standard.indexOf('`test/shared-parts.test.mjs`'),
);
const rows = [...table.matchAll(/^\| ([^|]+?) +\| `web\/([\w-]+\.js)` +\|/gm)].map(([, part, file]) => ({
  part,
  file,
}));
const PARTS = new Set(rows.map(({ file }) => file));

/** A call that makes the tag, under whatever name. Looking for one, as `closest` does, is fine. */
const makes = (tag) =>
  new RegExp(
    `(?<![\\w$.?])(?![\\w$.?]*\\b(?:closest|matches|querySelector|querySelectorAll|includes|has)\\()` +
      `[\\w$.?]+\\(\\s*(?:[\\w$.?]+,\\s*)?(['"\`])${tag}\\1`,
  );
const RULES = [
  {
    is: [makes('button')],
    use: 'its own button. Use windowButton (web/window-parts.js) or barButton (web/note-screen-menus.js)',
  },
  {
    is: [makes('dialog'), /\bshowModal\s*\(/, /(['"`])role\1\s*,\s*(['"`])(?:alert)?dialog\2/],
    use: 'its own window. Use createWindow (web/window-parts.js), or createPanels for a panel (web/note-screen-menus.js)',
  },
  {
    is: [makes('menu'), /\bshowPopover\s*\(/, /(['"`])role\1\s*,\s*(['"`])menu(?:bar)?\2/],
    use: 'its own menu. Use createPanels and menuRow (web/note-screen-menus.js)',
  },
];

const withoutNotes = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** What is wrong with a new file, in words that say what to use. */
function faultsIn(file, code) {
  if (OLDER.has(file) || EXCEPTIONS[file]) return [];
  const faults = [];
  if (!PARTS.has(file)) {
    const read = withoutNotes(code);
    for (const { is, use } of RULES) {
      if (is.some((one) => one.test(read))) faults.push(`web/${file} makes ${use}.`);
    }
  }
  const lines = code.trimEnd().split('\n').length;
  if (lines > LONGEST) faults.push(`web/${file} has ${lines} lines. A new file has at most ${LONGEST}, so split it.`);
  return faults;
}

test('a new screen file makes no button, menu or window of its own, and is not too long', () => {
  const faults = fs
    .readdirSync(WEB)
    .filter((file) => file.endsWith('.js'))
    .flatMap((file) => faultsIn(file, fs.readFileSync(path.join(WEB, file), 'utf8')));
  assert.deepEqual(faults, [], `${faults.join('\n')}\nSee docs/design/ui-standard.md, section 3.`);
});

test('the check finds each way to make one, and leaves older files and fair use alone', () => {
  const home = {
    button: [
      "document.createElement('button')",
      "mk(doc, 'button', 'x')",
      "mk(ctx.doc, 'button', 'x')",
      "mk('button')",
      'el(`button`)',
    ],
    window: [
      "doc.createElement('dialog')",
      "mk(doc, 'dialog', 'x')",
      'box.showModal()',
      "a.setAttribute('role', 'dialog')",
    ],
    menu: ["a.setAttribute('role', 'menu')", "mk(doc, 'menu')", 'box.showPopover()'],
  };
  for (const [what, all] of Object.entries(home)) {
    for (const code of all) assert.match(faultsIn('made-up.js', code).join(), new RegExp(`its own ${what}`), code);
  }
  assert.match(faultsIn('made-up.js', 'x;\n'.repeat(386)).join(), /386 lines/);
  const fair =
    "// mk(doc, 'button')\nconst b = barButton(doc, { key: 'a' });\nif (el.closest('button')) windowButton(doc, 'Go');";
  assert.deepEqual(faultsIn('made-up.js', fair), []);
  // A small fix in an older screen passes, however long the file is.
  assert.deepEqual(faultsIn('app.js', `mk(doc, 'button');\n${'x;\n'.repeat(5000)}`), []);
});

test('each part is in the standard once, is there, and waits for a review when it changes', () => {
  assert.ok(rows.length >= 12, 'the table is read');
  assert.equal(new Set(rows.map(({ part }) => part)).size, rows.length);
  for (const file of PARTS) {
    assert.ok(fs.existsSync(path.join(WEB, file)), file);
    assert.ok(isRisky([`packages/thoughtknot/web/${file}`]), `${file} is in scripts/review-gate.mjs`);
  }
});

function docWithWindows() {
  const doc = makeFakeDoc();
  const make = doc.createElement;
  doc.body = make('body');
  doc.createElement = (tag) => {
    const el = make(tag);
    if (tag !== 'dialog') return el;
    return Object.assign(el, {
      showModal: () => (el.open = true),
      close: () => {
        el.open = false;
        el.dispatch('close', {});
      },
    });
  };
  return doc;
}
const press = (dialog, type, more = {}) => {
  const ev = { target: dialog, defaultPrevented: false, stopPropagation() {}, ...more };
  ev.preventDefault = () => (ev.defaultPrevented = true);
  dialog.dispatch(type, ev);
  return ev.defaultPrevented;
};

test('a window closes by its button and beside it, and gives the focus back', () => {
  const doc = docWithWindows();
  const opener = windowButton(doc, 'Open', () => {});
  doc.body.append(opener);
  const win = createWindow({ doc, name: 'Work', closeWord: 'Close' });
  win.dialog.append(win.shut, win.title('Work'));
  for (const close of [() => win.shut.onclick(), () => press(win.dialog, 'click')]) {
    opener.focus();
    win.open();
    assert.equal(win.isOpen(), true);
    win.shut.focus();
    close();
    assert.deepEqual([win.isOpen(), doc.activeElement === opener], [false, true]);
  }
  win.open();
  press(win.dialog, 'click', { target: win.shut });
  assert.equal(win.isOpen(), true, 'a press inside it does not close it');
});

test('a window that stays hears each way to close it once, and a file box is not one of them', () => {
  const doc = docWithWindows();
  const heard = [];
  const win = createWindow({ doc, closeWord: 'Close', stays: (by) => heard.push(by) > 0 });
  win.open();
  win.shut.onclick();
  press(win.dialog, 'click');
  assert.equal(press(win.dialog, 'keydown', { key: 'Escape' }), true);
  assert.equal(press(win.dialog, 'cancel'), true);
  assert.equal(press(win.dialog, 'cancel', { target: win.shut }), false);
  assert.equal(press(win.dialog, 'keydown', { key: 'Escape', isComposing: true }), false);
  assert.deepEqual(heard, ['close', 'outside', 'escape', 'escape']);
  assert.equal(win.isOpen(), true);
});
