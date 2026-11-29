// The card's drawing tools (editor spec ES§70, sketch_drawn). Draw opens the tools: the pen, a box, an ellipse, a line,
// an arrow and a note. A drag on the card with each draws its kind of drawing. Let go, it is written to the graph's
// drawings block through the card's host, and drawn on the card. A note takes its words from the strip.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { sketchEdit, sketchInNote } from '../src/sketch-edit.ts';
import { PALETTES } from '../src/palette.ts';
import { installHost } from '../src/display/host.ts';
import { SketchTool } from '../src/display/graph-view/sketch-tool.ts';

const NOTE = `# Trip

\`\`\`gql
// graph: trip
(ann:Person), (bob:Person), (ann)-[:KNOWS]->(bob)
\`\`\`
`;

const VIEW = { x: 0, y: 0, width: 400, height: 200 };
/** Node's own globals, put back after each test: a card's page lends its own for the drawing's events. */
const NODE = {
  DOMParser: globalThis.DOMParser,
  CustomEvent: globalThis.CustomEvent,
  activeDocument: globalThis.activeDocument,
};

/** A card in a page with the DOM helpers Obsidian adds, its drawings written to `done.note` as a host writes them. */
function card() {
  const { window } = new JSDOM('<body><div class="thoughtknot-viewport"><div id="tools"></div></div></body>');
  const P = window.Element.prototype;
  P.createEl = function (tag, o = {}) {
    const el = this.ownerDocument.createElement(tag);
    if (o.text) el.textContent = o.text;
    if (o.cls) el.className = [o.cls].flat().join(' ');
    for (const [k, v] of Object.entries(o.attr ?? {})) el.setAttribute(k, v);
    this.append(el);
    return el;
  };
  P.createDiv = function (o) {
    return this.createEl('div', o);
  };
  P.createSpan = function (o) {
    return this.createEl('span', o);
  };
  P.setPointerCapture = function () {}; // a browser keeps the pointer to the viewport; jsdom has no pointers
  P.empty = function () {
    this.replaceChildren();
  };
  for (const name of ['DOMParser', 'CustomEvent']) globalThis[name] = window[name];
  globalThis.activeDocument = window.document;
  const page = window.document;
  const svg = page.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 400 200');
  page.querySelector('.thoughtknot-viewport').append(svg);
  const done = { note: NOTE, writes: [] };
  const tool = new SketchTool(page.getElementById('tools'), {
    sketching: {
      sketch: null,
      palette: PALETTES.light,
      write: async (change) => {
        done.writes.push(change);
        const r = sketchEdit(done.note, 'trip', change);
        if ('refused' in r) return r;
        done.note = r.note;
        return { sketch: sketchInNote(r.note, 'trip').sketch };
      },
    },
    svg: () => svg,
    drawn: () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"></svg>' }),
    boxes: () => [],
    taps: { toDrawing: (p) => p },
    zoom: () => ({ view: () => VIEW }),
    readOnly: () => false,
    details: () => ({ selectedKey: () => null }),
  });
  const press = (label) => [...page.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
  return { page, svg, tool, done, press };
}

/** A pointer at `x, y` on the card, as the viewport hands it to the tool. */
const pointer = { button: 0, pointerId: 1, target: null, preventDefault() {} };

/** Draws a drag from `from` to `to` through `via`, and waits for the write. */
async function drag(tool, from, to, via = []) {
  assert.equal(tool.down(pointer, from), true, 'the tool takes the press');
  for (const p of [...via, to]) tool.move(pointer, p);
  assert.equal(tool.up(pointer, to), true, 'and the let go');
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => installHost({ icon: () => {}, isPhone: () => false, notice: () => {}, menu: () => {} }));
afterEach(() => {
  Object.assign(globalThis, NODE);
});

describe('the card’s drawing tools', () => {
  // proves: sketch_drawn
  test('Draw opens the pen, a box, an ellipse, a line, an arrow and a note, and Done drawing puts them away', () => {
    const { press, svg, page } = card();
    press('Draw').click();
    for (const name of ['Pen', 'Box', 'Ellipse', 'Line', 'Arrow', 'Note']) assert.ok(press(name), name);
    assert.equal(press('Pen').getAttribute('aria-pressed'), 'true', 'the pen first');
    assert.ok(svg.classList.contains('is-sketching'), 'a drag draws rather than pans');
    press('Done drawing').click();
    assert.equal(press('Pen'), undefined);
    assert.ok(!svg.classList.contains('is-sketching'));
    assert.ok(page.querySelector('[aria-label="Draw"]'));
  });

  test('the pen draws a stroke through where it went, written to the drawings block', async () => {
    const { press, tool, done } = card();
    press('Draw').click();
    await drag(tool, { x: 10, y: 10 }, { x: 110, y: 10 }, [{ x: 60, y: 60 }]);
    assert.deepEqual(done.writes, [
      {
        add: {
          kind: 'Ink',
          x: 10,
          y: 10,
          points: [
            [0, 0],
            [50, 50],
            [100, 0],
          ],
        },
      },
    ]);
    assert.match(done.note, /\/\/ graph: trip_ink · SKETCH ON trip\n\(d1:Ink \{x: 10, y: 10, points: /);
  });

  for (const [name, shape] of [
    ['Box', 'box'],
    ['Ellipse', 'ellipse'],
  ])
    test(`the ${name} tool draws its shape over the drag, written to the drawings block`, async () => {
      const { press, tool, done } = card();
      press('Draw').click();
      press(name).click();
      await drag(tool, { x: 120, y: 90 }, { x: 20, y: 30 });
      assert.deepEqual(done.writes, [{ add: { kind: 'Shape', shape, x: 20, y: 30, w: 100, h: 60 } }]);
      assert.match(done.note, new RegExp(`\\(d1:Shape \\{x: 20, y: 30, w: 100, h: 60, shape: '${shape}'`));
    });

  for (const [name, shape] of [
    ['Line', 'line'],
    ['Arrow', 'arrow'],
  ])
    test(`the ${name} tool draws from where the drag began to where it ended`, async () => {
      const { press, tool, done } = card();
      press('Draw').click();
      press(name).click();
      await drag(tool, { x: 20, y: 30 }, { x: 120, y: 90 }, [{ x: 300, y: 10 }]);
      assert.deepEqual(done.writes, [
        {
          add: {
            kind: 'Shape',
            shape,
            x: 20,
            y: 30,
            points: [
              [0, 0],
              [100, 60],
            ],
          },
        },
      ]);
      assert.match(done.note, new RegExp(`\\(d1:Shape \\{x: 20, y: 30, shape: '${shape}'`));
    });

  test('a note goes where the card is tapped, with the words of the strip, and none without words', async () => {
    const { press, tool, done, page } = card();
    press('Draw').click();
    press('Note').click();
    await drag(tool, { x: 40, y: 50 }, { x: 40, y: 50 });
    assert.deepEqual(done.writes, [], 'no words, no note');
    page.querySelector('input[aria-label="Note text"]').value = 'Ask Bob';
    await drag(tool, { x: 40, y: 50 }, { x: 40, y: 50 });
    assert.deepEqual(done.writes, [{ add: { kind: 'Text', x: 40, y: 50, text: 'Ask Bob' } }]);
    assert.match(done.note, /\(d1:Text \{x: 40, y: 50, text: 'Ask Bob'\}\)/);
  });

  test('each drawing written is drawn on the card, and a tap with the pen draws nothing', async () => {
    const { press, tool, done, svg } = card();
    press('Draw').click();
    await drag(tool, { x: 10, y: 10 }, { x: 10, y: 10 });
    assert.deepEqual(done.writes, [], 'a tap is not a stroke');
    press('Box').click();
    await drag(tool, { x: 20, y: 30 }, { x: 120, y: 90 });
    assert.ok(svg.querySelector('g.tk-sketch [data-sketch="d1"]'), 'the box drawn on the card');
  });
});
