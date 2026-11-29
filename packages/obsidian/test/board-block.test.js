// A whiteboard opened in Obsidian (editor spec §45):
// - A board block opens as a board, drawn in a viewport, offline: nothing is fetched (board_view).
// - It pans and zooms with a drawing's gestures (board_view). These are the wheel with Ctrl, a drag once zoomed in, a
//   pinch, a double tap, and the keys + - 0 and the arrows.
// - Every item is reached, made, moved, sized, joined and taken out by keyboard (board_keyboard). Each step is said in
//   a live region, and the outline lists the board. A mouse drag moves an item too.
// - Every edit is written to the board block in the note, and the view and every other item stay where they were.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { build, load, settled, until } from './host/load-plugin.js';
import { show } from './host/view-notes.js';
import { fence } from './host/notes.js';
import { mouse, touch } from './host/drag-steps.js';

before(() => build());

const PATH = 'Some note.md';
const BOARD = `// graph: ideas · BOARD
(a:Sticky {x: 10, y: 20, text: 'Go by train'}),
(b:Card {x: 300, y: 20, w: 160, h: 90, text: 'Paris'}),
(c:Sticky {x: 1600, y: 1200, text: 'Far'}),
(a)-[:CONNECTS]->(b)`;
const NOTE = `# Trip\n\n${fence(BOARD)}\n`;

/** The board shown as Obsidian shows the block, with its parts and a way to press keys on it. */
async function board(note = NOTE, n = 0) {
  const env = await load({ files: { [PATH]: note } });
  // offline: anything the board asked of the network would be counted here
  const fetched = [],
    realFetch = globalThis.fetch;
  globalThis.fetch = (url) => (fetched.push(String(url)), Promise.reject(new Error('offline')));
  const uninstall = env.uninstall;
  env.uninstall = () => ((globalThis.fetch = realFetch), uninstall());
  const { el } = await show(env, note, n);
  const vp = el.querySelector('.thoughtknot-board .thoughtknot-viewport');
  const press = (key, more = {}) => vp.dispatch('keydown', { key, target: vp, ...more });
  const said = () => el.querySelector('.thoughtknot-board-said').text;
  const place = () => ({
    x: parseFloat(vp.cssProps['--thoughtknot-x']),
    y: parseFloat(vp.cssProps['--thoughtknot-y']),
    w: Number(el.querySelector('svg.thoughtknot-svg').getAttribute('width')),
  });
  const noteNow = () => env.state.files.get(PATH);
  return { env, el, vp, press, said, place, noteNow, fetched };
}

describe('a board opened in a note', () => {
  test('is drawn as one picture in a viewport, named as a whiteboard, with its outline', async () => {
    const { env, el, vp, fetched } = await board();
    try {
      assert.deepEqual(fetched, [], 'nothing fetched: it opens offline');
      assert.ok(vp, 'a viewport');
      assert.equal(vp.getAttribute('aria-roledescription'), 'whiteboard');
      assert.equal(vp.getAttribute('tabindex'), '0');
      const svg = el.querySelector('svg.thoughtknot-svg');
      for (const id of ['a', 'b', 'c']) assert.ok(svg.querySelector(`[data-item="${id}"]`), `item ${id} drawn`);
      const lines = el.querySelectorAll('.thoughtknot-board-outline li').map((li) => li.text);
      assert.equal(lines.length, 3);
      assert.match(lines[0], /Sticky note: Go by train. leads to Card: Paris/);
      assert.equal(el.querySelector('pre'), null, 'not shown as code');
    } finally {
      env.uninstall();
    }
  });
});

describe('pan and zoom, as a drawing', () => {
  /** How big the board's text is on screen, in pixels, and where a spot of the board is across the viewport. */
  const textPx = (el, place) =>
    (Number(el.querySelector('[data-item="a"] text').getAttribute('font-size')) * place().w) /
    Number(el.querySelector('svg.thoughtknot-svg').getAttribute('viewBox').split(' ')[2]);
  const across = (el, place, at) => {
    const [fx, , fw] = el.querySelector('svg.thoughtknot-svg').getAttribute('viewBox').split(' ').map(Number);
    return place().x + ((at - fx) * place().w) / fw;
  };

  test('a board too big to read when fitted opens with readable text on its first item; a small one opens fitted', async () => {
    const { env, el, press, place } = await board();
    try {
      assert.ok(textPx(el, place) >= 11 - 1e-6, `text is ${textPx(el, place)} px at open`);
      const a = across(el, place, 10);
      assert.ok(a >= 0 && a < 600, 'the first item is in view');
      const open = place().w;
      press('0');
      assert.ok(place().w < open && place().w <= 600, '0 still fits the whole board');
    } finally {
      env.uninstall();
    }
    const small = await board(NOTE.replace('x: 1600, y: 1200', 'x: 300, y: 200'));
    try {
      const open = small.place();
      small.press('0');
      assert.deepEqual(small.place(), open, 'it was fitted already');
    } finally {
      small.env.uninstall();
    }
  });

  test('a big board with frames opens on the top left of its first frame', async () => {
    const framed = NOTE.replace('(a)-[', "(f:Frame {x: 900, y: 700, w: 900, h: 700, text: 'Plan'}),\n(a)-[");
    const { env, el, place } = await board(framed);
    try {
      assert.ok(textPx(el, place) >= 11 - 1e-6);
      const x = across(el, place, 900);
      assert.ok(x >= 0 && x < 300, `the frame's left edge is in the left half of the view, at ${x}`);
    } finally {
      env.uninstall();
    }
  });

  test('the keys + and - zoom in and out, and 0 fits the whole board again', async () => {
    const { env, press, place } = await board();
    try {
      press('0'); // a board this big opens zoomed in to be read
      const fit = place().w;
      press('+');
      assert.ok(place().w > fit, 'zoomed in');
      press('-');
      press('-');
      press('0');
      assert.equal(place().w, fit, 'fitted again');
    } finally {
      env.uninstall();
    }
  });

  test('the wheel zooms about the pointer, alone or with Ctrl; a trackpad drag or Alt leaves the note to scroll', async () => {
    const { env, vp, place } = await board();
    try {
      const fit = place().w;
      for (const leave of [{ deltaY: -3 }, { deltaY: -100, altKey: true }]) {
        const plain = vp.dispatch('wheel', { clientX: 100, clientY: 100, deltaX: 0, deltaMode: 0, ...leave });
        assert.equal(plain.defaultPrevented, false);
        assert.equal(place().w, fit);
      }
      assert.ok(
        vp.dispatch('wheel', { clientX: 100, clientY: 100, deltaY: -100, deltaX: 0, deltaMode: 0 }).defaultPrevented,
      );
      assert.ok(place().w > fit, 'a mouse wheel notch zooms in (note_still_scrolls)');
      const zoomed = vp.dispatch('wheel', { clientX: 100, clientY: 100, deltaY: -200, deltaMode: 0, ctrlKey: true });
      assert.ok(zoomed.defaultPrevented);
      assert.ok(place().w > fit);
    } finally {
      env.uninstall();
    }
  });

  test('once zoomed in, a drag on empty room pans, and the arrow keys pan with nothing in focus', async () => {
    const { env, vp, press, place } = await board();
    try {
      press('+');
      press('+');
      const before = place();
      vp.dispatch('pointerdown', mouse(1, vp, { clientX: 300, clientY: 300 }));
      vp.dispatch('pointermove', mouse(1, vp, { clientX: 260, clientY: 280 }));
      vp.dispatch('pointerup', mouse(1, vp, { clientX: 260, clientY: 280 }));
      const dragged = place();
      assert.deepEqual([dragged.x - before.x, dragged.y - before.y], [-40, -20]);
      press('ArrowRight');
      assert.ok(place().x < dragged.x, 'the board moves left, as a drag to the left would take it');
    } finally {
      env.uninstall();
    }
  });

  test('a pan or a zoom moves the picture and never draws the board again, so a frame costs the same on any board', async () => {
    const { env, vp, press, place } = await board();
    try {
      const picture = vp.querySelector('svg');
      const before = place();
      // compared as a yes or no: a failed comparison of two pictures would print the whole page
      const kept = [];
      press('+');
      kept.push(['+', vp.querySelector('svg') === picture]);
      vp.dispatch('wheel', { clientX: 100, clientY: 100, deltaY: -200, deltaMode: 0, ctrlKey: true });
      kept.push(['wheel', vp.querySelector('svg') === picture]);
      vp.dispatch('pointerdown', mouse(1, vp, { clientX: 300, clientY: 300 }));
      vp.dispatch('pointermove', mouse(1, vp, { clientX: 260, clientY: 280 }));
      vp.dispatch('pointerup', mouse(1, vp, { clientX: 260, clientY: 280 }));
      kept.push(['drag', vp.querySelector('svg') === picture]);
      press('ArrowRight');
      kept.push(['arrow', vp.querySelector('svg') === picture]);
      assert.notDeepEqual(place(), before, 'the view moved');
      assert.deepEqual(kept, [
        ['+', true],
        ['wheel', true],
        ['drag', true],
        ['arrow', true],
      ]);
    } finally {
      env.uninstall();
    }
  });

  test('two fingers pinch to zoom, and a double tap zooms in', async () => {
    const { env, vp, place } = await board();
    try {
      const fit = place().w;
      vp.dispatch('pointerdown', touch(1, vp, { clientX: 200, clientY: 200 }));
      vp.dispatch('pointerdown', touch(2, vp, { clientX: 300, clientY: 200 }));
      vp.dispatch('pointermove', touch(2, vp, { clientX: 400, clientY: 200 }));
      vp.dispatch('pointerup', touch(2, vp, { clientX: 400, clientY: 200 }));
      vp.dispatch('pointerup', touch(1, vp, { clientX: 200, clientY: 200 }));
      const pinched = place().w;
      assert.ok(pinched > fit, 'pinched open');
      vp.dispatch('pointerdown', touch(3, vp, { clientX: 50, clientY: 380 }));
      vp.dispatch('pointerup', touch(3, vp, { clientX: 50, clientY: 380, timeStamp: 1000 }));
      vp.dispatch('pointerdown', touch(4, vp, { clientX: 50, clientY: 380 }));
      vp.dispatch('pointerup', touch(4, vp, { clientX: 50, clientY: 380, timeStamp: 1100 }));
      assert.ok(place().w > pinched, 'a double tap zooms in');
    } finally {
      env.uninstall();
    }
  });
});

describe('a host that draws the board afresh as soon as the note is written', () => {
  /** Where a spot of the board is on screen, from the view and the picture drawn in `el`. */
  const onScreen = (el, at) => {
    const vp = el.querySelector('.thoughtknot-board .thoughtknot-viewport');
    const svg = el.querySelector('svg.thoughtknot-svg');
    const [fx, , fw] = svg.getAttribute('viewBox').split(' ').map(Number);
    return parseFloat(vp.cssProps['--thoughtknot-x']) + ((at - fx) * Number(svg.getAttribute('width'))) / fw;
  };

  test('every other item stays where it was, the keyboard stays on the board, and what was said is kept', async () => {
    const { env, el, vp, press, noteNow } = await board();
    try {
      // as Obsidian does: the block is drawn again, in a new element, before the write comes back
      let fresh = null;
      const { vault } = env.plugin.app,
        process = vault.process;
      vault.process = async (...args) => {
        const r = await process.apply(vault, args);
        (fresh ?? el).remove();
        fresh = (await show(env, noteNow())).el;
        return r;
      };
      vp.focus();
      press('0'); // the whole board in view, so the view has no cause to follow the item moved
      press('Tab');
      const was = onScreen(el, 300);
      press('ArrowLeft', { shiftKey: true }); // a goes left of the board's corner, so the corner moves
      await until(() => /\(a:Sticky \{x: -40, y: 20/.test(noteNow()) && fresh);
      await settled();
      assert.ok(Math.abs(onScreen(fresh, 300) - was) < 0.01, 'b is on the same spot of the screen');
      const now = fresh.querySelector('.thoughtknot-board .thoughtknot-viewport');
      assert.equal(env.doc.activeElement, now, 'the keyboard is on the new board');
      assert.ok(fresh.querySelector('[data-item="a"]').classList.contains('is-focused'), 'on the same item');
      assert.match(fresh.querySelector('.thoughtknot-board-said').text, /Moved to -40, 20/);
      // and the next key works: the board drawn before is dead, and does not take the keyboard away again
      const first = fresh;
      now.dispatch('keydown', { key: 'ArrowLeft', target: now, shiftKey: true });
      await until(() => /\(a:Sticky \{x: -90, y: 20/.test(noteNow()) && fresh !== first);
      await settled();
      assert.ok(Math.abs(onScreen(fresh, 300) - was) < 0.01, 'b is still on the same spot');
      assert.equal(env.doc.activeElement, fresh.querySelector('.thoughtknot-board .thoughtknot-viewport'));
    } finally {
      env.uninstall();
    }
  });

  test('Ctrl and Z still takes back a change made before the board was drawn afresh', async () => {
    const { env, el, vp, press, noteNow } = await board();
    try {
      let fresh = null;
      const { vault } = env.plugin.app,
        process = vault.process;
      vault.process = async (...args) => {
        const r = await process.apply(vault, args);
        (fresh ?? el).remove();
        fresh = (await show(env, noteNow())).el;
        return r;
      };
      vp.focus();
      press('Tab');
      press('ArrowDown', { shiftKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 70/.test(noteNow()) && fresh);
      await settled();
      const now = fresh.querySelector('.thoughtknot-board .thoughtknot-viewport');
      now.dispatch('keydown', { key: 'z', target: now, ctrlKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      assert.match(fresh.querySelector('.thoughtknot-board-said').text, /Undone/);
    } finally {
      env.uninstall();
    }
  });

  test('the items chosen stay chosen on a board drawn afresh, and Esc on the new board lets them go', async () => {
    const { env, el, vp, press, noteNow } = await board();
    try {
      let fresh = null;
      const { vault } = env.plugin.app,
        process = vault.process;
      vault.process = async (...args) => {
        const r = await process.apply(vault, args);
        (fresh ?? el).remove();
        fresh = (await show(env, noteNow())).el;
        return r;
      };
      vp.focus();
      const b = el.querySelector('[data-item="b"]');
      vp.dispatch('pointerdown', mouse(1, b, { clientX: 300, clientY: 300, shiftKey: true }));
      assert.ok(el.querySelector('[data-item="b"]').classList.contains('is-chosen'));
      press('Tab'); // a
      press('ArrowDown', { shiftKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 70/.test(noteNow()) && fresh);
      await settled();
      assert.ok(fresh.querySelector('[data-item="b"]').classList.contains('is-chosen'), 'b is still ringed');
      assert.ok(!fresh.querySelector('[data-item="a"]').classList.contains('is-chosen'));
      const now = fresh.querySelector('.thoughtknot-board .thoughtknot-viewport');
      now.dispatch('keydown', { key: 'Escape', target: now });
      assert.ok(!fresh.querySelector('[data-item="b"]').classList.contains('is-chosen'), 'Esc lets it go');
    } finally {
      env.uninstall();
    }
  });

  test('ideas are caught one after another: the field opens again on the board drawn afresh, with the keyboard in it', async () => {
    const { env, el, vp, press, noteNow } = await board();
    try {
      let fresh = null;
      const { vault } = env.plugin.app,
        process = vault.process;
      vault.process = async (...args) => {
        const r = await process.apply(vault, args);
        (fresh ?? el).remove();
        fresh = (await show(env, noteNow())).el;
        return r;
      };
      vp.focus();
      press('q'); // a letter on an empty spot starts catching ideas
      const first = el.querySelector('.thoughtknot-board-edit textarea');
      first.value = 'First idea';
      first.dispatch('keydown', { key: 'Enter' });
      await until(() => /First idea/.test(noteNow()) && fresh);
      await settled();
      const next = fresh.querySelector('.thoughtknot-board-edit textarea');
      assert.ok(next, 'the field is open on the board now on screen');
      assert.equal(fresh.querySelector('.thoughtknot-board-edit').hidden, false);
      assert.equal(env.doc.activeElement, next, 'and the keyboard is in it');
      const before = fresh;
      next.value = 'Second idea';
      next.dispatch('keydown', { key: 'Enter' });
      await until(() => /Second idea/.test(noteNow()) && fresh !== before);
      await settled();
      assert.equal(env.doc.activeElement, fresh.querySelector('.thoughtknot-board-edit textarea'));
    } finally {
      env.uninstall();
    }
  });
});

describe('a board with a line that cannot be read', () => {
  test('lists what is wrong under the board, as its refusal of an edit says it does', async () => {
    const { env, el, press, said, noteNow } = await board(NOTE.replace('(a)-[:CONNECTS]->(b)', '(a)-[:LEADS_TO]->(b)'));
    try {
      const listed = el.querySelectorAll('.thoughtknot-problems li').map((li) => li.text);
      assert.equal(listed.length, 1);
      assert.match(listed[0], /Line 5: .*CONNECTS only, not LEADS_TO.*Write it as -\[:CONNECTS\]->/);
      press('n');
      await settled();
      assert.match(said(), /Fix the problems listed under the board first/);
      assert.ok(!/sticky1/.test(noteNow()), 'nothing was written');
    } finally {
      env.uninstall();
    }
  });

  test('lists an item linked to a thing its graph no longer holds, read from the note, and still draws it', async () => {
    const trip = `// graph: trip\n(paris:Place {name: 'Paris'})`;
    const block = `// graph: ideas · BOARD ON trip\n(a:Sticky {x: 10, y: 20, text: 'Rome', graph: 'rome'})`;
    const note = `# Trip\n\n${fence(trip)}\n\n${fence(block)}\n`;
    const { env, el } = await board(note, 1);
    try {
      await until(() => el.querySelectorAll('.thoughtknot-problems li').length > 0);
      const listed = el.querySelectorAll('.thoughtknot-problems li').map((li) => li.text);
      assert.equal(listed.length, 1);
      assert.match(listed[0], /Line 2: .*rome.*trip/);
      assert.ok(el.querySelector('svg.thoughtknot-svg [data-item="a"]'), 'the item is still drawn');
    } finally {
      env.uninstall();
    }
  });
});

describe('editing by keyboard, written to the note', () => {
  test('Tab reaches an item and says it; an arrow moves it, and only its line changes', async () => {
    const { env, el, press, said, noteNow, place } = await board();
    try {
      press('Tab');
      assert.match(said(), /Sticky note: Go by train/);
      assert.ok(el.querySelector('[data-item="a"]').classList.contains('is-focused'));
      const view = place();
      press('ArrowRight', { shiftKey: true });
      await until(() => /\(a:Sticky \{x: 60, y: 20/.test(noteNow()));
      await settled();
      assert.match(said(), /Moved to 60, 20/);
      assert.ok(noteNow().includes("(b:Card {x: 300, y: 20, w: 160, h: 90, text: 'Paris'})"), 'b stays put');
      assert.deepEqual([place().x, place().y], [view.x, view.y], 'the view stays where it was');
      assert.ok(el.querySelector('[data-item="a"]').classList.contains('is-focused'), 'focus kept');
    } finally {
      env.uninstall();
    }
  });

  test('Alt and an arrow size the item; N makes a note beside it and its text is typed in', async () => {
    const { env, el, press, said, noteNow } = await board();
    try {
      press('Tab');
      press('Tab');
      press('ArrowDown', { altKey: true });
      await until(() => /\(b:Card \{x: 300, y: 20, w: 160, h: 100/.test(noteNow()));
      press('n');
      await until(() => /sticky1:Sticky/.test(noteNow()));
      await settled();
      const field = el.querySelector('.thoughtknot-board-edit textarea');
      assert.ok(field, 'its text is opened');
      assert.match(field.getAttribute('aria-label'), /Text of Sticky note/);
      field.value = 'Book seats';
      field.dispatch('keydown', { key: 'Enter' });
      await until(() => /sticky1:Sticky \{x: \d+, y: \d+, text: 'Book seats'\}/.test(noteNow()));
      await settled();
      assert.match(
        el
          .querySelectorAll('.thoughtknot-board-outline li')
          .map((l) => l.text)
          .join('\n'),
        /Book seats/,
      );
      assert.ok(said());
    } finally {
      env.uninstall();
    }
  });

  test('C joins two items, and Delete takes one out with its connectors', async () => {
    const { env, press, said, noteNow } = await board();
    try {
      press('Tab'); // a
      press('Tab'); // b
      press('c');
      assert.match(said(), /Joining from Card: Paris/);
      press('Tab'); // c
      press('c');
      await until(() => /\(b\)-\[:CONNECTS\]->\(c\)/.test(noteNow()));
      await settled();
      assert.match(said(), /Card: Paris now leads to Sticky note: Far/);
      press('Tab', { shiftKey: true }); // b
      press('Delete');
      await until(() => !/\(b:Card/.test(noteNow()));
      assert.doesNotMatch(noteNow(), /CONNECTS\]->\(b\)|\(b\)-\[/);
      await settled();
      assert.match(said(), /Took out Card: Paris/);
      const after = noteNow();
      press('Delete'); // no item is in focus now, so nothing else goes
      await settled();
      assert.equal(noteNow(), after);
    } finally {
      env.uninstall();
    }
  });

  test('Ctrl or Cmd and Z takes back the last change made on the board, and says so', async () => {
    const { env, press, said, noteNow } = await board();
    try {
      press('Tab'); // a
      press('ArrowRight', { shiftKey: true });
      await until(() => /\(a:Sticky \{x: 60, y: 20/.test(noteNow()));
      await settled();
      press('z', { ctrlKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      assert.match(said(), /Undone/);
      // an item taken out comes back with its connectors
      press('Delete');
      await until(() => !/\(a:Sticky/.test(noteNow()));
      await settled();
      press('Z', { metaKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      assert.match(noteNow(), /\(a\)-\[:CONNECTS[^\]]*\]->\(b\)/);
      assert.match(said(), /Undone/);
    } finally {
      env.uninstall();
    }
  });

  test('Ctrl or Cmd, Shift and Z makes again the change just undone, and a new change ends that', async () => {
    const { env, press, said, noteNow } = await board();
    try {
      press('Z', { ctrlKey: true, shiftKey: true });
      await settled();
      assert.match(said(), /nothing to redo/);
      press('Tab'); // a
      press('ArrowRight', { shiftKey: true });
      await until(() => /\(a:Sticky \{x: 60, y: 20/.test(noteNow()));
      await settled();
      press('z', { ctrlKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      press('Z', { ctrlKey: true, shiftKey: true });
      await until(() => /\(a:Sticky \{x: 60, y: 20/.test(noteNow()));
      await settled();
      assert.match(said(), /Redone/);
      // what was made again can be undone again, and Ctrl with Y redoes too
      press('z', { metaKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      press('y', { ctrlKey: true });
      await until(() => /\(a:Sticky \{x: 60, y: 20/.test(noteNow()));
      await settled();
      // a new change after an undo leaves nothing to redo
      press('z', { ctrlKey: true });
      await until(() => /\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      press('ArrowDown', { shiftKey: true });
      await until(() => !/\(a:Sticky \{x: 10, y: 20/.test(noteNow()));
      await settled();
      const after = noteNow();
      press('Z', { ctrlKey: true, shiftKey: true });
      await settled();
      assert.equal(noteNow(), after);
      assert.match(said(), /nothing to redo/);
    } finally {
      env.uninstall();
    }
  });

  test('copy, paste and duplicate say how many items, one as "1 item", and the count is what stays said', async () => {
    const { env, press, said, noteNow } = await board();
    try {
      press('Tab'); // a
      press('c', { ctrlKey: true });
      assert.equal(said(), 'Copied 1 item.');
      press('v', { ctrlKey: true });
      await until(() => (noteNow().match(/Go by train/g) ?? []).length === 2);
      await settled();
      assert.equal(said(), 'Pasted 1 item in the middle of the view.');
      press('d', { ctrlKey: true });
      await until(() => (noteNow().match(/Go by train/g) ?? []).length === 3);
      await settled();
      assert.equal(said(), 'Duplicated 1 item, just to the right.');
    } finally {
      env.uninstall();
    }
  });

  test('a mouse drag moves an item, and a tap on one puts the keyboard on it', async () => {
    const { env, el, vp, said, noteNow, place } = await board();
    try {
      const s = place().w / 1760; // the drawing's width at this zoom over the board's
      const item = el.querySelector('[data-item="a"]');
      vp.dispatch('pointerdown', mouse(1, item, { clientX: place().x + 50 * s, clientY: place().y + 50 * s }));
      vp.dispatch('pointerup', mouse(1, item, { clientX: place().x + 50 * s, clientY: place().y + 50 * s }));
      assert.match(said(), /Sticky note: Go by train/);
      const again = el.querySelector('[data-item="a"]');
      vp.dispatch('pointerdown', mouse(2, again, { clientX: 100, clientY: 100 }));
      vp.dispatch('pointermove', mouse(2, again, { clientX: 100 + 30 * s, clientY: 100 }));
      vp.dispatch('pointerup', mouse(2, again, { clientX: 100 + 30 * s, clientY: 100 }));
      await until(() => /\(a:Sticky \{x: 40, y: 20/.test(noteNow()));
    } finally {
      env.uninstall();
    }
  });
});
