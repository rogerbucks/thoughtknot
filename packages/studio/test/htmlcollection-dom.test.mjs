// Requirements: storage_contract
// Regression tests for #3164: Stage 2-4 UI must never call Array methods directly on HTMLCollection (element.children).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureChildSlot, evaluateFocusFilter, renderFocusFilterRibbon } from '../web/focus-filter.js';
import { evaluateClientSearch, renderSearchFilterBar } from '../web/search-filter-ui.js';

/**
 * Builds a realistic non-Array HTMLCollection-like object backed by `items`:
 * has numeric indices, length, item(i), and [Symbol.iterator], and NO Array methods (.find, .indexOf, .splice, .forEach).
 */
function makeHTMLCollection(items) {
  const target = {
    get length() {
      return items.length;
    },
    item(index) {
      return index >= 0 && index < items.length ? items[index] : null;
    },
    [Symbol.iterator]() {
      return items[Symbol.iterator]();
    },
  };
  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        return items[Number(prop)];
      }
      return Reflect.get(obj, prop, receiver);
    },
  });
}

function makeBrowserEl(tag) {
  const items = [];
  const attrs = new Map();
  const children = makeHTMLCollection(items);
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    type: '',
    placeholder: '',
    title: '',
    id: '',
    parentNode: null,
    children,
    get lastChild() {
      return items.length > 0 ? items[items.length - 1] : null;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild?.(child);
      }
      child.parentNode = el;
      items.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) el.appendChild(n);
    },
    removeChild(child) {
      const idx = items.indexOf(child);
      if (idx >= 0) {
        items.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    replaceWith(next) {
      if (!el.parentNode) return;
      el.parentNode._replaceChildInternal(el, next);
    },
    _replaceChildInternal(oldChild, nextChild) {
      const idx = items.indexOf(oldChild);
      if (idx >= 0) {
        items.splice(idx, 1, nextChild);
        oldChild.parentNode = null;
        nextChild.parentNode = el;
      }
    },
    // Force children fallback paths in focus-filter.js and search-filter-ui.js.
    querySelector() {
      return null;
    },
  };
  assert.equal(Array.isArray(el.children), false);
  assert.equal(typeof el.children.find, 'undefined');
  assert.equal(typeof el.children.indexOf, 'undefined');
  assert.equal(typeof el.children.forEach, 'undefined');
  return el;
}

function makeArrayMockEl(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    type: '',
    placeholder: '',
    title: '',
    id: '',
    children: [],
    setAttribute() {},
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    append(...nodes) {
      el.children.push(...nodes);
    },
    querySelector() {
      return null;
    },
  };
  return el;
}

function makeDoc(factory = makeBrowserEl) {
  return {
    activeElement: null,
    createElement: (tag) => factory(tag),
  };
}

test('ensureChildSlot creates and reuses slots with non-Array HTMLCollection children', () => {
  const doc = makeDoc(makeBrowserEl);
  const parent = makeBrowserEl('div');

  // Add an SVG-like child whose className is an object (not a string).
  const svgLike = makeBrowserEl('svg');
  svgLike.className = { baseVal: 'tk-slot' };
  parent.appendChild(svgLike);

  const created = ensureChildSlot(doc, parent, 'tk-slot');
  assert.equal(created.className, 'tk-slot');
  assert.equal(parent.children.length, 2);

  // Add extra class token and ensure reuse matches class token boundaries.
  created.className = 'wrap tk-slot extra';
  const reused = ensureChildSlot(doc, parent, 'tk-slot');
  assert.equal(reused, created);
  assert.equal(parent.children.length, 2);

  // Partial substring must not match as an existing slot.
  const separate = ensureChildSlot(doc, parent, 'slot');
  assert.notEqual(separate, created);
  assert.equal(parent.children.length, 3);
});

test('renderFocusFilterRibbon mounts and replaces ribbon with non-Array HTMLCollection children', () => {
  const doc = makeDoc(makeBrowserEl);
  const host = makeBrowserEl('div');
  const otherChild = makeBrowserEl('div');
  otherChild.className = 'tk-unrelated';
  host.appendChild(otherChild);

  const evalInactive = evaluateFocusFilter({ nodes: [{ id: 'n1', kind: 'note', title: 'Alpha' }], filter: null });
  const firstRibbon = renderFocusFilterRibbon({
    doc,
    targetEl: host,
    evaluation: evalInactive,
    topics: ['work'],
  });
  assert.ok(firstRibbon);
  assert.equal(host.children.length, 2);
  assert.equal(host.children[1], firstRibbon);

  // Second render must replace the existing ribbon in place via HTMLCollection iteration.
  const evalActive = evaluateFocusFilter({
    nodes: [{ id: 'n1', kind: 'note', title: 'Alpha', topic: 'work' }],
    filter: { topic: 'work', tags: ['urgent'], hops: 1 },
  });
  const secondRibbon = renderFocusFilterRibbon({
    doc,
    targetEl: host,
    evaluation: evalActive,
    topics: ['work'],
  });
  assert.ok(secondRibbon);
  assert.notEqual(secondRibbon, firstRibbon);
  assert.equal(host.children.length, 2);
  assert.equal(host.children[0], otherChild);
  assert.equal(host.children[1], secondRibbon);
  assert.match(secondRibbon.className, /is-active/);
});

test('renderFocusFilterRibbon still supports plain Array children mocks without replaceWith', () => {
  const doc = makeDoc(makeArrayMockEl);
  const host = makeArrayMockEl('div');
  const evaluation = evaluateFocusFilter({ nodes: [{ id: 'n1', kind: 'note', title: 'Alpha' }], filter: null });

  const first = renderFocusFilterRibbon({ doc, targetEl: host, evaluation, topics: ['home'] });
  const second = renderFocusFilterRibbon({ doc, targetEl: host, evaluation, topics: ['home'] });
  assert.equal(host.children.length, 1);
  assert.notEqual(second, first);
  assert.equal(host.children[0], second);
});

test('renderSearchFilterBar renders and reuses nodes via findByClass with non-Array HTMLCollection children', () => {
  const doc = makeDoc(makeBrowserEl);
  const host = makeBrowserEl('div');
  const sibling = makeBrowserEl('div');
  sibling.className = 'tk-sibling';
  host.appendChild(sibling);

  const nodes = [
    { id: 'n1', kind: 'note', title: 'Alpha plan', properties_json: '{}' },
    { id: 'n2', kind: 'risk', title: 'Beta risk', properties_json: '{}' },
  ];
  const initialEval = evaluateClientSearch({ nodes, params: { q: '' } });
  const wrap1 = renderSearchFilterBar({
    doc,
    targetEl: host,
    params: { q: '' },
    evaluation: initialEval,
  });
  assert.ok(wrap1);
  assert.equal(host.children.length, 2);
  const row1 = wrap1.children[0];
  const input1 = row1.children[0];
  assert.equal(row1.className, 'tk-search-row');
  assert.equal(input1.className, 'tk-search-input');

  // Re-render with active search query and expanded panel — must find & reuse wrap/row/input cleanly.
  const activeParams = { q: 'Alpha', expanded: true };
  const activeEval = evaluateClientSearch({ nodes, params: activeParams });
  const wrap2 = renderSearchFilterBar({
    doc,
    targetEl: host,
    params: activeParams,
    evaluation: activeEval,
    activeGrouping: { id: 'g1', title: 'Sprint' },
  });
  assert.equal(wrap2, wrap1);
  assert.equal(host.children.length, 2);
  assert.equal(wrap2.children[0], row1);
  assert.equal(row1.children[0], input1);
  assert.equal(input1.value, 'Alpha');
  assert.equal(input1.placeholder, 'Search in "Sprint"…');
  assert.match(wrap2.className, /is-active/);
  assert.ok(Array.from(wrap2.children).some((c) => c.className === 'tk-search-pills'));
  assert.ok(Array.from(wrap2.children).some((c) => c.className === 'tk-search-hits'));

  // Re-render clearing query and collapsing panel — dynamic panels must be trimmed cleanly.
  const clearedEval = evaluateClientSearch({ nodes, params: { q: '', expanded: false } });
  const wrap3 = renderSearchFilterBar({
    doc,
    targetEl: host,
    params: { q: '', expanded: false },
    evaluation: clearedEval,
  });
  assert.equal(wrap3, wrap1);
  assert.equal(wrap3.children.length, 1);
  assert.equal(wrap3.children[0], row1);
  assert.equal(row1.children[0], input1);
  assert.equal(input1.value, '');
});
