// Requirements: views_in_the_note
// The dependency map, when several items have the same title (#3347).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import '../web/known-names.js';

const code = fs.readFileSync(new URL('../web/mm-stage3.js', import.meta.url), 'utf8');

function makeNode(tag) {
  const attrs = {};
  return {
    ...{ tagName: String(tag).toUpperCase(), className: '', textContent: '', style: {}, children: [] },
    classList: { add() {}, remove() {} },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    },
    getAttribute: (k) => attrs[k],
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    querySelectorAll: () => [],
  };
}

/** Draws the map with two goals called "Hire a cook", and gives its links and what it asks. */
function open(dependencies, more = {}) {
  const document = { createElement: makeNode, createElementNS: (_ns, tag) => makeNode(tag) };
  const sandbox = { window: { __TK_WORDS__: globalThis.__TK_WORDS__ }, document };
  vm.runInNewContext(code, sandbox);
  const goals = [
    { id: 'g1', title: 'Hire a cook', owner: 'Ana' },
    { id: 'g2', title: 'Hire a cook', owner: 'Ben' },
    { id: 'g3', title: 'Open the shop' },
  ];
  const all = (el, out = []) => {
    out.push(el);
    for (const child of el.children) all(child, out);
    return out;
  };
  const draw = () => {
    const card = sandbox.window.__TK_STAGE3__.renderDepsGraphCard({
      ...{ goals, relations: [], derived: { lenses: { dependencies } } },
      ...more,
    });
    const els = all(card);
    const has = (cls) => els.filter((el) => el.className.split(' ').includes(cls));
    const [which] = has('dep-which');
    return {
      nodes: has('dep-node').length,
      links: has('dep-edge').length,
      asks: which ? all(which).filter((el) => el.tagName === 'BUTTON') : [],
      words: which ? all(which).map((el) => el.textContent) : [],
      trace: (name) =>
        has('dep-node')
          .find((el) => el.getAttribute('aria-label').includes(name))
          .onclick(),
      upstream: () => has('dep-chain-chip').filter((el) => el.className.includes('is-up')).map((el) => el.textContent), // prettier-ignore
    };
  };
  return draw;
}

test('a link by a title that two items have is asked about and not guessed', () => {
  const draw = open([{ id: 'g3', needs: ['hire a cook'] }]);
  const first = draw();
  assert.deepEqual([first.nodes, first.links, first.asks.length], [3, 0, 2]);
  assert.ok(first.words.includes('“Open the shop” needs “hire a cook”'));
  assert.deepEqual(
    first.asks.map((el) => el.textContent),
    ['Hire a cook · Goal · Ana · g1', 'Hire a cook · Goal · Ben · g2'],
  );
  first.asks[1].onclick();
  const then = draw();
  assert.deepEqual([then.links, then.asks.length], [1, 0]);
  then.trace('Open the shop');
  assert.deepEqual(draw().upstream(), ['Hire a cook']);
});

test('a link by id goes to that item, also when its title is not the only one', () => {
  const drawn = open([{ id: 'g3', needs: ['g1'], unlocks: ['goals/g2'] }])();
  assert.deepEqual([drawn.nodes, drawn.links, drawn.asks.length], [3, 2, 0]);
  const nowItems = [{ id: 'n1', title: 'Hire a cook' }];
  const later = open([{ id: 'g3', needs: ['n1'] }], { nowItems })();
  assert.deepEqual([later.nodes, later.links, later.asks.length], [4, 1, 0], 'an action is found by its id too');
});

test('an item whose links are kept under a title that two have is asked about, and no third one is made', () => {
  const draw = open([{ label: 'Hire a cook', unlocks: ['Open the shop'] }]);
  const first = draw();
  assert.deepEqual([first.nodes, first.links], [3, 0]);
  assert.ok(first.words.includes('The links of “Hire a cook”'));
  first.asks[0].onclick();
  assert.equal(draw().links, 1);
});

test('an item without an id is one of those with its name', () => {
  const goals = [{ title: 'Paint' }, { id: 'p2', title: 'Paint' }, { id: 'g3', title: 'Open the shop' }];
  const first = open([{ id: 'g3', needs: ['Paint'] }], { goals })();
  assert.deepEqual([first.links, first.asks.length], [0, 2]);
});

test('an action without an id is one of those with its name too, and is found when it is the only one', () => {
  const nowItems = [{ title: 'Hire a cook' }, { title: 'Open the shop' }, { title: 'Buy pans' }];
  const needs = (name) => open([{ id: 'g3', needs: [name] }], { nowItems })();
  const [shared, alone] = [needs('Hire a cook'), needs('Buy pans')];
  assert.deepEqual([shared.links, shared.asks.length], [0, 3]);
  assert.deepEqual([alone.links, alone.asks.length], [1, 0]);
});

test('an action with an id of its own counts by its title too, and is on the map once it is meant', () => {
  const nowItems = [
    { id: 'n1', title: 'Buy pans' },
    { id: 'n2', title: 'Buy pans' },
    { id: 'n3', title: 'Open the shop' },
    { id: 'n4', title: 'Sign the lease' },
  ];
  const draw = open([{ id: 'g3', needs: ['Buy pans'] }], { nowItems });
  const first = draw();
  assert.deepEqual([first.nodes, first.links, first.asks.length], [3, 0, 2], 'no third one is made');
  first.asks[1].onclick();
  const then = draw();
  assert.deepEqual([then.nodes, then.links, then.asks.length], [4, 1, 0]);
  const withGoal = open([{ id: 'g1', needs: ['Open the shop'] }], { nowItems })();
  assert.deepEqual([withGoal.links, withGoal.asks.length], [0, 2], 'a goal and an action with one title');
  const alone = open([{ id: 'g3', needs: ['Sign the lease'] }], { nowItems })();
  assert.deepEqual([alone.nodes, alone.links, alone.asks.length], [4, 1, 0]);
});
