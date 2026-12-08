// Undo and redo every edit (editor spec §68, move_undo; §72, edit_undo): move-undo.ts. Each edit written offers its
// undo in a toast, and by Ctrl+Z or Cmd+Z, last first. The history outlives the card, so the card drawn again offers it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// proves: move_undo
test('a move offers its undo by toast and Ctrl+Z, once, and in the card drawn again', async () => {
  const { fakeDocument, installGlobals } = await import('../../obsidian/test/host/fake-dom.js');
  const doc = fakeDocument(800),
    uninstall = installGlobals(doc);
  try {
    const { MoveUndo, UNDO_MS } = await import('../src/display/graph-view/move-undo.ts');
    const vp = doc.createElement('div');
    const first = new MoveUndo(vp, 'team');
    assert.equal(vp.querySelector('.thoughtknot-undo-toast'), null, 'no toast before a move');
    let undone = 0;
    first.offer('Moved: Put Ann beside Cy', () => undone++);
    const toast = vp.querySelector('.thoughtknot-undo-toast');
    assert.equal(toast.getAttribute('role'), 'status');
    assert.ok(!toast.classList.contains('is-hidden'));
    assert.equal(toast.querySelector('.thoughtknot-undo-said').textContent, 'Moved: Put Ann beside Cy');
    first.onunload();
    // the note written, the card is drawn again: the new one offers the same undo
    const vp2 = doc.createElement('div');
    const again = new MoveUndo(vp2, 'team');
    const toast2 = vp2.querySelector('.thoughtknot-undo-toast');
    assert.ok(!toast2.classList.contains('is-hidden'), 'still offered after the redraw');
    assert.equal(new MoveUndo(doc.createElement('div'), 'other').undo(), false, 'not in another graph');
    assert.equal(again.key({ key: 'z', ctrlKey: true, shiftKey: false }), true);
    assert.equal(undone, 1);
    assert.ok(toast2.classList.contains('is-hidden'), 'gone once used');
    assert.equal(again.key({ key: 'z', metaKey: true }), false, 'only once');
    // the button does the same; Shift+Ctrl+Z redoes, and this move gave no redo
    again.offer('Moved: Ann', () => undone++);
    assert.equal(again.key({ key: 'Z', ctrlKey: true, shiftKey: true }), false);
    toast2.querySelector('button').click();
    assert.equal(undone, 2);
    assert.equal(toast2.querySelector('button').getAttribute('aria-label'), 'Undo the last edit');
    again.forget();
  } finally {
    uninstall();
  }
});

// proves: edit_undo
test('every edit undoes in turn, last first, long after the toast; redo does it again; one toast per drawing', async () => {
  const { fakeDocument, installGlobals } = await import('../../obsidian/test/host/fake-dom.js');
  const doc = fakeDocument(800),
    uninstall = installGlobals(doc);
  try {
    const { MoveUndo, UNDO_MS, UNDO_MOST } = await import('../src/display/graph-view/move-undo.ts');
    const vp = doc.createElement('div');
    const u = new MoveUndo(vp, 'steps');
    const log = [];
    const edit = (name) =>
      u.offer(
        name,
        () => log.push(`undo ${name}`),
        () => log.push(`redo ${name}`),
      );
    edit('Renamed to Plan');
    edit('Added Risk');
    edit('Linked to Goal');
    const now = Date.now;
    Date.now = () => now() + UNDO_MS * 10;
    try {
      assert.equal(u.key({ key: 'z', ctrlKey: true }), true, 'Ctrl+Z works after the toast has gone');
      await Promise.resolve();
      assert.equal(u.key({ key: 'z', metaKey: true }), true);
      await Promise.resolve();
      assert.deepEqual(log, ['undo Linked to Goal', 'undo Added Risk']);
      const toast = vp.querySelector('.thoughtknot-undo-toast');
      assert.equal(toast.querySelector('.thoughtknot-undo-said').textContent, 'Undone: Added Risk');
      const redo = toast.querySelector('.thoughtknot-redo');
      assert.ok(!redo.classList.contains('is-hidden'), 'Redo is offered once something is undone');
      assert.equal(u.key({ key: 'z', ctrlKey: true, shiftKey: true }), true, 'Ctrl+Shift+Z redoes');
      await Promise.resolve();
      assert.equal(u.key({ key: 'y', ctrlKey: true }), true, 'and Ctrl+Y');
      await Promise.resolve();
      assert.deepEqual(log.slice(2), ['redo Added Risk', 'redo Linked to Goal']);
      assert.equal(u.redo(), false, 'nothing more to redo');
      // a new edit clears what could be redone
      u.undo();
      edit('Deleted Risk');
      assert.equal(u.redo(), false);
      // a second undo of the same drawing shares its toast
      new MoveUndo(vp, 'steps').offer('Moved: Plan', () => {});
      assert.equal(vp.querySelectorAll('.thoughtknot-undo-toast').length, 1);
    } finally {
      Date.now = now;
    }
    // an undo the note no longer allows says why, and is let go
    const w = new MoveUndo(doc.createElement('div'), 'stale');
    w.offer('Renamed to Plan', () => 'The block changed in the note');
    w.undo();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(w.undo(), false, 'let go');
    // the history keeps the last edits only
    const many = new MoveUndo(doc.createElement('div'), 'many');
    let undone = 0;
    for (let i = 0; i < UNDO_MOST + 5; i++) many.offer(`Edit ${i}`, () => undone++);
    while (many.undo());
    assert.equal(undone, UNDO_MOST);
    many.forget();
    u.forget();
    w.forget();
  } finally {
    uninstall();
  }
});

// proves: undo_button
test('once the toast has gone, Undo and Redo stay on a drawing that can be written, 44 points on touch', async () => {
  const { readFileSync } = await import('node:fs');
  const { fakeDocument, installGlobals } = await import('../../obsidian/test/host/fake-dom.js');
  const doc = fakeDocument(800),
    uninstall = installGlobals(doc);
  const now = Date.now;
  try {
    const { MoveUndo, UNDO_MS } = await import('../src/display/graph-view/move-undo.ts');
    const vp = doc.createElement('div');
    let writable = true;
    const u = new MoveUndo(vp, 'kept', () => writable);
    const toastOf = (el) => el.querySelector('.thoughtknot-undo-toast');
    const shown = (el, q) => !el.querySelector(q).classList.contains('is-hidden');
    assert.equal(toastOf(vp), null, 'nothing to undo, no buttons');
    let undone = 0,
      redone = 0;
    u.offer(
      'Added Risk',
      () => undone++,
      () => redone++,
    );
    u.forget(); // the toast's time is up
    const toast = toastOf(vp);
    assert.ok(!toast.classList.contains('is-hidden'), 'the buttons stay after the toast');
    assert.ok(toast.classList.contains('is-quiet'), 'without its words');
    assert.ok(shown(vp, '.thoughtknot-undo'), 'Undo is offered');
    assert.ok(!shown(vp, '.thoughtknot-redo'), 'no Redo before an undo');
    toast.querySelector('.thoughtknot-undo').click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(undone, 1, 'a tap undoes, with no keyboard');
    u.forget();
    assert.ok(!toastOf(vp).classList.contains('is-hidden'));
    assert.ok(!shown(vp, '.thoughtknot-undo'), 'nothing left to undo');
    assert.ok(shown(vp, '.thoughtknot-redo'), 'Redo is offered');
    toastOf(vp).querySelector('.thoughtknot-redo').click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(redone, 1);
    // the card drawn again, long after: its buttons are there from the start
    Date.now = () => now() + UNDO_MS * 10;
    const vp2 = doc.createElement('div');
    new MoveUndo(vp2, 'kept', () => true);
    assert.ok(toastOf(vp2).classList.contains('is-quiet'));
    assert.ok(!toastOf(vp2).classList.contains('is-hidden'), 'in the card drawn again');
    // a card only read shows none, nor does a graph with nothing done
    const read = doc.createElement('div');
    new MoveUndo(read, 'kept', () => false);
    assert.equal(toastOf(read), null, 'none where the card is only read');
    writable = false;
    u.forget();
    assert.ok(toastOf(vp).classList.contains('is-hidden'), 'gone once the card can no longer be written');
    const none = doc.createElement('div');
    new MoveUndo(none, 'untouched', () => true);
    assert.equal(toastOf(none), null);
    u.forget();
    // on a touch screen each button is 44 points or more
    const css = readFileSync(new URL('../../../styles.css', import.meta.url), 'utf8');
    const touch = css.match(/@media \(pointer: coarse\) \{\s*\.thoughtknot-undo-toast > button \{([^}]*)\}/);
    assert.ok(touch, 'styles.css sizes the undo buttons for touch');
    assert.match(touch[1], /min-width: 44px/);
    assert.match(touch[1], /min-height: 44px/);
  } finally {
    Date.now = now;
    uninstall();
  }
});

// proves: undo_groups_moves
test('moves of one thing a moment apart are one step; other edits, or later ones, are steps of their own', async () => {
  const { fakeDocument, installGlobals } = await import('../../obsidian/test/host/fake-dom.js');
  const doc = fakeDocument(800),
    uninstall = installGlobals(doc);
  const now = Date.now;
  try {
    const { MoveUndo, UNDO_GROUP_MS } = await import('../src/display/graph-view/move-undo.ts');
    const u = new MoveUndo(doc.createElement('div'), 'burst');
    // the block's text, written by each edit and put back exactly by its undo
    const first = "(ann:Person {name: 'Ann'})";
    let text = first,
      t = now();
    Date.now = () => t;
    const edit = (to, group, after = 300) => {
      t += after;
      const was = text;
      text = to;
      u.offer(
        `Moved: ${to}`,
        async () => {
          await Promise.resolve();
          text = was;
        },
        async () => {
          await Promise.resolve();
          text = to;
        },
        group,
      );
    };
    const settle = async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    edit('A1', 'move ann');
    edit('A2', 'move ann');
    edit('A3', 'move ann');
    edit('B1', 'move bob');
    edit('B2', 'move bob', UNDO_GROUP_MS + 1);
    edit('R1');
    edit('R2');
    assert.equal(u.undo(), true);
    await settle();
    assert.equal(text, 'R1', 'an edit with no group is a step of its own');
    u.undo();
    await settle();
    assert.equal(text, 'B2');
    u.undo();
    await settle();
    assert.equal(text, 'B1', 'a move long after the last is a step of its own');
    u.undo();
    await settle();
    assert.equal(text, 'A3', 'a move of another thing is a step of its own');
    u.undo();
    await settle();
    assert.equal(text, first, 'one Undo takes back the burst of moves of one thing, to the text exactly');
    assert.equal(u.undo(), false, 'nothing more');
    u.redo();
    await settle();
    assert.equal(text, 'A3', 'one Redo does the burst again');
    u.redo();
    await settle();
    assert.equal(text, 'B1');
    // an undone step is never joined by a move after it
    u.undo();
    await settle();
    edit('A4', 'move ann', 10);
    u.undo();
    await settle();
    assert.equal(text, 'A3');
    u.forget();
  } finally {
    Date.now = now;
    uninstall();
  }
});
