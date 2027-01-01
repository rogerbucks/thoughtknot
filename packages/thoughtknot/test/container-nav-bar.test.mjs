// Requirements: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import {
  attachContainerNav,
  clampZoom,
  computeContainerFitScale,
  createContainerNavBar,
  stepZoom,
} from '../web/container-nav-bar.js';
import { renderContainerTree } from '../web/container-renderer.js';
import { useRegion } from '../web/region.js';
import { wordsFor } from '../web/words.js';

const WEB_DIR = path.resolve(new URL('../web', import.meta.url).pathname);

function makeFakeDoc() {
  const docListeners = new Map();
  const makeEl = (tag) => {
    const listeners = new Map();
    const attrs = {};
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      _text: '',
      type: '',
      title: '',
      hidden: false,
      open: false,
      tabIndex: 0,
      scrollLeft: 0,
      scrollTop: 0,
      scrollWidth: 0,
      scrollHeight: 0,
      dataset: {},
      style: {},
      attrs,
      children: [],
      parentNode: null,
      focused: false,
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v === '') el.children = [];
      },
      get firstElementChild() {
        return el.children[0] || null;
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'class') el.className = String(v);
        if (k === 'id') el.id = String(v);
      },
      getAttribute(k) {
        return k in attrs ? attrs[k] : null;
      },
      appendChild(child) {
        if (child.parentNode) {
          const i = child.parentNode.children.indexOf(child);
          if (i >= 0) child.parentNode.children.splice(i, 1);
        }
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      insertBefore(newChild, refChild) {
        if (newChild.parentNode) {
          const i = newChild.parentNode.children.indexOf(newChild);
          if (i >= 0) newChild.parentNode.children.splice(i, 1);
        }
        newChild.parentNode = el;
        const idx = el.children.indexOf(refChild);
        if (idx >= 0) el.children.splice(idx, 0, newChild);
        else el.children.push(newChild);
        return newChild;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentNode) {
          const i = el.parentNode.children.indexOf(el);
          if (i >= 0) el.parentNode.children.splice(i, 1);
          el.parentNode = null;
        }
      },
      contains(target) {
        if (target === el) return true;
        return el.children.some((c) => c.contains?.(target));
      },
      addEventListener(name, fn) {
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(fn);
      },
      removeEventListener(name, fn) {
        const list = listeners.get(name) || [];
        listeners.set(
          name,
          list.filter((f) => f !== fn),
        );
      },
      dispatch(name, ev = {}) {
        const event = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of listeners.get(name) || []) fn(event);
      },
      focus() {
        el.focused = true;
      },
      querySelector(sel) {
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          for (const c of el.children) {
            if (c.classList.contains(cls)) return c;
            const nested = c.querySelector?.(sel);
            if (nested) return nested;
          }
          return null;
        }
        const tagU = sel.toUpperCase();
        for (const c of el.children) {
          if (c.tagName === tagU) return c;
          const nested = c.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      },
      querySelectorAll() {
        return [];
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300 }),
    };
    el.classList = {
      add: (...names) => {
        const s = new Set((el.className || '').split(/\s+/).filter(Boolean));
        for (const n of names) if (n) s.add(n);
        el.className = [...s].join(' ');
      },
      remove: (...names) => {
        const s = new Set((el.className || '').split(/\s+/).filter(Boolean));
        for (const n of names) s.delete(n);
        el.className = [...s].join(' ');
      },
      contains: (name) => (el.className || '').split(/\s+/).includes(name),
      toggle: (name, force) => {
        const s = new Set((el.className || '').split(/\s+/).filter(Boolean));
        const next = typeof force === 'boolean' ? force : !s.has(name);
        if (next) s.add(name);
        else s.delete(name);
        el.className = [...s].join(' ');
        return next;
      },
    };
    return el;
  };
  const body = makeEl('body');
  return {
    body,
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    addEventListener(name, fn) {
      if (!docListeners.has(name)) docListeners.set(name, []);
      docListeners.get(name).push(fn);
    },
    removeEventListener(name, fn) {
      const list = docListeners.get(name) || [];
      docListeners.set(
        name,
        list.filter((f) => f !== fn),
      );
    },
    dispatch(name, ev = {}) {
      for (const fn of docListeners.get(name) || []) fn(ev);
    },
  };
}

function findByClass(root, cls) {
  const out = [];
  const walk = (n) => {
    if (!n) return;
    if (
      String(n.className || '')
        .split(/\s+/)
        .includes(cls)
    )
      out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

test('pure zoom and fit math clamp, step, and scale accurately', () => {
  assert.equal(clampZoom(0.05), 0.25);
  assert.equal(clampZoom(10), 3);
  assert.equal(clampZoom(Number.NaN), 1);
  assert.equal(clampZoom(1.23456), 1.235);

  assert.equal(stepZoom(1, 'in'), 1.15);
  assert.equal(stepZoom(1.15, 'out'), 1);
  assert.equal(stepZoom(3, 'in'), 3);
  assert.equal(stepZoom(0.25, 'out'), 0.25);

  // Content fits cleanly inside viewport -> stays at 1
  assert.equal(
    computeContainerFitScale({ viewportWidth: 800, viewportHeight: 600, contentWidth: 400, contentHeight: 300 }),
    1,
  );
  // Wide content scales down to fit horizontally
  const fit = computeContainerFitScale({
    viewportWidth: 424,
    viewportHeight: 400,
    contentWidth: 800,
    contentHeight: 200,
    pad: 12,
  });
  assert.equal(fit, 0.5);
  // Zero dimensions safely return 1
  assert.equal(
    computeContainerFitScale({ viewportWidth: 0, viewportHeight: 0, contentWidth: 500, contentHeight: 500 }),
    1,
  );
});

test('createContainerNavBar renders accessible toolbar semantics, popover key, and roving tabindex', () => {
  const doc = makeFakeDoc();
  const nav = createContainerNavBar({
    doc,
    label: 'Diagram',
    legend: [{ kind: 'dot', color: '#10b981', label: 'Outcomes', detail: 'primary' }],
  });

  assert.equal(nav.el.getAttribute('role'), 'toolbar');
  assert.equal(nav.el.getAttribute('aria-label'), 'Diagram navigation');
  assert.equal(nav.el.getAttribute('focusgroup'), 'toolbar wrap');
  assert.equal(nav.buttons.fullscreen.getAttribute('aria-label'), 'Full screen');
  assert.equal(nav.buttons.fullscreen.getAttribute('aria-pressed'), 'false');
  assert.equal(nav.buttons.info.getAttribute('aria-expanded'), 'false');
  assert.equal(nav.buttons.info.getAttribute('popovertarget'), nav.popoverEl.id);
  assert.equal(nav.popoverEl.getAttribute('popover'), 'auto');
  assert.equal(nav.buttons.zoomPct.textContent, '100%');

  const sep = findByClass(nav.el, 'tk-cnav-sep')[0];
  assert.equal(sep.getAttribute('role'), 'separator');
  assert.equal(sep.getAttribute('aria-orientation'), 'vertical');

  // Roving tabindex fallback moves horizontally with ArrowRight / ArrowLeft / Home / End
  const btns = Object.values(nav.buttons);
  assert.equal(btns[0].tabIndex, 0);
  assert.ok(btns.slice(1).every((b) => b.tabIndex === -1));

  nav.el.dispatch('keydown', { key: 'ArrowRight', target: btns[0] });
  assert.equal(btns[1].tabIndex, 0);
  assert.equal(btns[0].tabIndex, -1);

  nav.el.dispatch('keydown', { key: 'End', target: btns[1] });
  assert.equal(btns[5].tabIndex, 0);

  nav.el.dispatch('keydown', { key: 'Home', target: btns[5] });
  assert.equal(btns[0].tabIndex, 0);

  // Vertical toolbar flips arrow keys to ArrowDown / ArrowUp and separator to horizontal
  const vNav = createContainerNavBar({ doc, label: 'Palette', orientation: 'vertical' });
  assert.equal(vNav.el.getAttribute('aria-orientation'), 'vertical');
  assert.equal(vNav.el.getAttribute('focusgroup'), 'toolbar wrap block');
  assert.equal(findByClass(vNav.el, 'tk-cnav-sep')[0].getAttribute('aria-orientation'), 'horizontal');
  vNav.el.dispatch('keydown', { key: 'ArrowDown', target: vNav.buttons.zoomOut });
  assert.equal(vNav.buttons.zoomPct.tabIndex, 0);

  nav.destroy();
  vNav.destroy();
});

test('attachContainerNav wires zoom, reset %, fit, dialog fullscreen reparenting, fallback fullscreen, and key popover', () => {
  const doc = makeFakeDoc();
  const root = doc.createElement('div');
  const box = doc.createElement('div');
  const content = doc.createElement('div');
  content.scrollWidth = 800;
  content.scrollHeight = 400;
  box.appendChild(content);
  root.appendChild(box);
  doc.body.appendChild(root);

  const nav = attachContainerNav(box, {
    doc,
    label: 'Board',
    contentEl: content,
    legend: [{ kind: 'line', color: '#38bdf8', label: 'Link' }],
  });

  // Zoom in -> 115%, reset % -> 100% and clears transform
  nav.buttons.zoomIn.onclick({ stopPropagation() {} });
  assert.equal(nav.buttons.zoomPct.textContent, '115%');
  assert.equal(content.style.transform, 'scale(1.15)');
  assert.equal(nav.el.classList.contains('is-zoomed'), true);

  nav.buttons.zoomPct.onclick({ stopPropagation() {} });
  assert.equal(nav.buttons.zoomPct.textContent, '100%');
  assert.equal(content.style.transform, '');
  assert.equal(nav.el.classList.contains('is-zoomed'), false);

  // Fit scales 800px content into 400px (minus 24px pad) -> 0.47
  box.scrollLeft = 40;
  box.scrollTop = 25;
  nav.buttons.fit.onclick({ stopPropagation() {} });
  assert.equal(box.scrollLeft, 0);
  assert.equal(box.scrollTop, 0);
  assert.equal(content.style.transform, 'scale(0.47)');
  assert.equal(nav.buttons.zoomPct.textContent, '47%');

  // Key (i) popover opens & closes in fallback mode
  nav.buttons.info.onclick({ stopPropagation() {} });
  assert.equal(nav.buttons.info.getAttribute('aria-expanded'), 'true');
  assert.equal(nav.popoverEl.dataset.fallbackOpen, 'true');
  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(nav.buttons.info.getAttribute('aria-expanded'), 'false');
  assert.equal(nav.popoverEl.dataset.fallbackOpen, 'false');

  // Fallback fullscreen (no showModal on fake dialog)
  nav.buttons.fullscreen.onclick({ stopPropagation() {} });
  assert.equal(nav.buttons.fullscreen.getAttribute('aria-pressed'), 'true');
  assert.equal(box.classList.contains('is-cnav-fullscreen-fallback'), true);
  nav.buttons.fullscreen.onclick({ stopPropagation() {} });
  assert.equal(nav.buttons.fullscreen.getAttribute('aria-pressed'), 'false');
  assert.equal(box.classList.contains('is-cnav-fullscreen-fallback'), false);

  // Native <dialog>.showModal() reparenting and exact restoration on close
  const origCreate = doc.createElement;
  let createdDlg = null;
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === 'dialog') {
      createdDlg = el;
      el.showModal = () => {
        el.open = true;
      };
      el.close = () => {
        el.open = false;
        el.dispatch('close');
      };
    }
    return el;
  };
  nav.buttons.fullscreen.onclick({ stopPropagation() {} });
  assert.ok(createdDlg?.open, 'dialog should open via showModal');
  assert.equal(box.classList.contains('is-cnav-fullscreen'), true);
  assert.notEqual(box.parentNode, root, 'box should be reparented inside dialog while fullscreen');
  createdDlg.close();
  assert.equal(box.parentNode, root, 'box must restore to original parent after dialog closes');
  assert.equal(box.classList.contains('is-cnav-fullscreen'), false);
  doc.createElement = origCreate;

  nav.destroy();
});

test('renderContainerTree puts no zoom bar inside notes: the screen has one for the open note', () => {
  const doc = makeFakeDoc();
  const host = doc.createElement('div');
  const nodesById = new Map([
    ['root', { id: 'root', role: 'container', kind: 'page', title: 'Root Page', default_layout: 'flow' }],
    ['child', { id: 'child', role: 'container', kind: 'page', title: 'Child Section', default_layout: 'columns' }],
  ]);
  const placementsByParent = new Map([['root', [{ id: 'p1', parent_id: 'root', child_id: 'child', order_idx: 1 }]]]);

  renderContainerTree({
    doc,
    targetEl: host,
    rootNodeId: 'root',
    nodesById,
    placementsByParent,
  });

  const bars = findByClass(host, 'tk-cnav-bar');
  assert.equal(bars.length, 0);
});

test('buildMcpAppHtml and index.html ship container nav bar assets and guards pass', () => {
  const html = buildMcpAppHtml();
  assert.ok(html.includes('/* container-nav-bar.css */'), 'MCP bundle must inline container-nav-bar.css');
  assert.ok(html.includes('./container-nav-bar-core.js'), 'MCP bundle must inline container-nav-bar-core.js');
  assert.ok(html.includes('./container-nav-bar.js'), 'MCP bundle must inline container-nav-bar.js');
  assert.ok(html.includes('__TK_CONTAINER_NAV__'), 'MCP bundle must expose window.__TK_CONTAINER_NAV__');

  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('href="/container-nav-bar.css"'), 'index.html must link /container-nav-bar.css');

  for (const file of ['container-nav-bar-core.js', 'container-nav-bar.js', 'container-renderer.js']) {
    const text = fs.readFileSync(path.join(WEB_DIR, file), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${file} has ${lines} lines (> 390)`);
    assert.equal(
      /\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text),
      false,
      `${file} uses unsafe sink`,
    );
  }
});

test('a section is a heading over the same items, and a layout this app does not know still shows everything', () => {
  const draw = (kind, default_layout) => {
    const doc = makeFakeDoc();
    const targetEl = doc.createElement('div');
    const element = (id) => [id, { id, role: 'element', kind: 'note', title: `Note ${id}`, content_json: '{}' }];
    renderContainerTree({
      doc,
      targetEl,
      rootNodeId: 'page',
      nodesById: new Map([
        ['page', { id: 'page', role: 'container', kind: 'page', title: 'Page', default_layout: 'flow' }],
        ['group', { id: 'group', role: 'container', kind, title: 'Group', default_layout }],
        element('a'),
        element('b'),
      ]),
      placementsByParent: new Map([
        ['page', [{ id: 'p1', parent_id: 'page', child_id: 'group', order_idx: 1 }]],
        [
          'group',
          [
            { id: 'p2', parent_id: 'group', child_id: 'a', order_idx: 1 },
            { id: 'p3', parent_id: 'group', child_id: 'b', order_idx: 2 },
          ],
        ],
      ]),
      chunkBudgetMs: 10_000,
    });
    const outline = (el) => [el.tagName, el.className, el.textContent, el.children.map(outline)];
    const bodyOf = (el) => el.children.find((c) => /tk-container-body/.test(c.className));
    const inside = bodyOf(bodyOf(targetEl.children[0]).children[0].children[0]);
    return { inside: JSON.stringify(outline(inside)), outline: JSON.stringify(outline(targetEl)) };
  };
  const plain = draw('container', 'flow');
  assert.equal(draw('section', 'flow').inside, plain.inside);
  assert.match(draw('section', 'flow').outline, /is-group.*"H3","tk-container-title","Group"/);
  assert.match(plain.outline, /Group.*Note a.*Note b/);
  assert.match(draw('section', 'mindmap').outline, /Group.*Note a.*Note b/);
});

test('a bar that stays gets its names, its legend and its hints again when the language changes', (t) => {
  t.after(() => useRegion({}));
  useRegion({ language: 'en-AU' });
  const say = wordsFor('navRenameTest', { board: 'Board', select: 'Select', pan: 'Drag to move' });
  const nav = createContainerNavBar({
    doc: makeFakeDoc(),
    initialZoom: 1.5,
    isFullscreen: true,
    words: () => ({ label: say('board'), legend: [{ symbol: 'x', label: say('select') }], hints: [say('pan')] }),
  });
  const { zoomIn, zoomPct, fit, fullscreen } = nav.buttons;
  const texts = (el) => [el.textContent, ...el.children.flatMap(texts)].join(' ');
  assert.equal(nav.el.getAttribute('aria-label'), 'Board navigation');
  assert.equal(fit.textContent, 'Fit');
  assert.equal(fullscreen.title, 'Exit full screen');
  assert.equal(nav.rename(), false, 'nothing changed');

  useRegion({ language: 'en-XA' });
  assert.equal(nav.rename(), true);
  assert.match(nav.el.getAttribute('aria-label'), /Bóárd.*ñávígátíóñ/);
  for (const button of [zoomIn, zoomPct, fit, fullscreen]) assert.match(button.getAttribute('aria-label'), /^\[/);
  assert.match(fit.textContent, /^\[Fít/);
  assert.match(fullscreen.title, /^\[Éxít/);
  assert.match(zoomPct.textContent, /150/);
  assert.match(texts(nav.popoverEl), /Šéléçt[\s\S]*Drág tó móvé/);
  assert.doesNotMatch(texts(nav.popoverEl), /Select|Drag to move/);
});

test('the wheel zooms at the pointer, and a canvas that asks for it is moved with the right button', () => {
  const doc = makeFakeDoc();
  const box = doc.createElement('div');
  const content = doc.createElement('div');
  box.appendChild(content);
  doc.body.appendChild(box);
  const heard = {};
  box.addEventListener = (name, fn) => (heard[name] ??= []).push(fn);
  attachContainerNav(box, { doc, contentEl: content, pan: true });
  assert.ok(heard.contextmenu, 'moving is bound');
  Object.assign(box, { scrollLeft: 100, scrollTop: 50 });
  box.getBoundingClientRect = () => ({ left: 0, top: 0 });
  const wheel = { ctrlKey: true, deltaY: -1, clientX: 200, clientY: 100, preventDefault() {}, stopPropagation() {} };
  for (const fn of heard.wheel) fn(wheel);
  assert.deepEqual([box.scrollLeft, box.scrollTop].map(Math.round), [130, 65]);
});
