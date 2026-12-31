// Container and Publish views render note bodies as safe, formatted Markdown (#3281).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { stage2JsModules } from '../src/mcp-stage2-bundle.mjs';
import { placeSpatialSlot, renderLeafElement, sizeSpatialFrame } from '../web/container-render-views.js';
import { isBodyControlClick, renderMarkdownBody } from '../web/markdown-body.js';
import { renderUnifiedMultimediaBody } from '../web/multimedia-block-view.js';
import { renderPublisherPage } from '../web/publisher-view.js';
import { PAGE_WORDS } from './page-words.mjs';

const WEB_DIR = path.resolve(import.meta.dirname, '../web');
const NOTE = [
  '# Finding',
  '',
  'Some **bold** and *soft* text with `code`.',
  '',
  '- first',
  '- second',
  '',
  '| A | B |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '> quoted',
  '',
  '<img src=x onerror=alert(1)> [bad](javascript:alert(1)) [good](https://example.com)',
].join('\n');
const FORMATTED_TAGS = ['H3', 'STRONG', 'EM', 'CODE', 'UL', 'TABLE', 'BLOCKQUOTE'];

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    className: '',
    dataset: {},
    style: {},
    childNodes: [],
    listeners: {},
    _text: '',
    get textContent() {
      return el.childNodes.length ? el.childNodes.map((c) => c.textContent).join('') : el._text;
    },
    set textContent(v) {
      el._text = String(v ?? '');
      el.childNodes = [];
    },
    setAttribute(k, v) {
      el[k] = String(v);
    },
    appendChild(c) {
      el.childNodes.push(c);
      return c;
    },
    addEventListener(type, fn) {
      el.listeners[type] = fn;
    },
  };
  return el;
}

const doc = {
  createElement: makeEl,
  createElementNS: (_ns, tag) => makeEl(tag),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
};

function walk(root, out = []) {
  for (const c of root.childNodes || []) {
    out.push(c);
    walk(c, out);
  }
  return out;
}

const tagsIn = (root) => new Set(walk(root).map((n) => n.tagName));

/** Runs fn with the real renderer loaded, or with none, and always restores the globals. */
function withRenderer(loaded, fn) {
  const prev = { window: globalThis.window, document: globalThis.document };
  const sandbox = { window: { ...PAGE_WORDS }, URL };
  if (loaded) vm.runInNewContext(fs.readFileSync(path.join(WEB_DIR, 'mm-markdown.js'), 'utf8'), sandbox);
  globalThis.window = sandbox.window;
  globalThis.document = doc;
  try {
    fn();
  } finally {
    globalThis.window = prev.window;
    globalThis.document = prev.document;
  }
}

const leaf = (kind, content, onSelect = () => {}) =>
  renderLeafElement(
    doc,
    { id: 'n1', kind, title: 'Note', content_json: JSON.stringify(content) },
    { readOnly: true, callbacks: { onSelect } },
  );

function publish(body, { summary = '', onSelectRecord = null } = {}) {
  const host = makeEl('div');
  const block = { id: 'b1', kind: 'element', store: 'items', record: { id: 'n1' }, title: 'Note', body };
  const model = { isCurated: true, title: 'Page', summary, preset: { preset_id: 'tufte-doc', name: 'Tufte' } };
  renderPublisherPage(host, { ...model, blocks: [block] }, { onSelectRecord });
  return host;
}

function assertFormattedAndSafe(root, label) {
  const tags = tagsIn(root);
  for (const tag of FORMATTED_TAGS) assert.ok(tags.has(tag), `${label}: expected <${tag}>`);
  assert.equal(tags.has('IMG'), false, `${label}: raw HTML must stay text`);
  assert.ok(root.textContent.includes('<img src=x onerror=alert(1)>'), `${label}: raw HTML stays visible`);
  const links = walk(root).filter((n) => n.tagName === 'A');
  assert.deepEqual(
    links.map((a) => a.href),
    ['https://example.com/'],
    `${label}: only the https link is live`,
  );
}

test('container cards and Publish format Markdown and keep raw HTML and unsafe links as text', () => {
  withRenderer(true, () => {
    assertFormattedAndSafe(leaf('items', { note: NOTE }), 'items card');
    assertFormattedAndSafe(leaf('note', { note: NOTE }), 'note card');
    const blocks = [{ type: 'rich_text', text: NOTE }];
    assertFormattedAndSafe(leaf('comment', { blocks }), 'rich_text block');
    const data = { id: 'd', kind: 'data', content_json: { blocks: [{ type: 'data', text: NOTE }] } };
    assertFormattedAndSafe(renderUnifiedMultimediaBody({ doc, node: data }), 'data block text');
    assertFormattedAndSafe(publish(NOTE), 'Publish card');
    assert.ok(tagsIn(publish('', { summary: 'A **key** point' })).has('STRONG'), 'Publish summary');
  });
});

test('every view falls back to plain text when the renderer is not loaded', () => {
  withRenderer(false, () => {
    for (const root of [leaf('items', { note: NOTE }), leaf('note', { note: NOTE }), publish(NOTE)]) {
      const p = walk(root).find((n) => n.tagName === 'P');
      assert.equal(p.textContent, NOTE);
      assert.equal(tagsIn(root).has('STRONG'), false);
    }
    assert.equal(renderMarkdownBody(doc, null, 'x').textContent, '');
  });
});

test('a private block stays locked and its text is never rendered', () => {
  withRenderer(true, () => {
    const blocks = [{ type: 'rich_text', text: '# Hidden', privacy_tier: 'tier1_private' }];
    const el = leaf('note', { blocks });
    assert.equal(el.textContent.includes('Hidden'), false);
    assert.ok(walk(el).some((n) => n['data-privacy-blocked'] === 'true'));
  });
});

test('a click on a link or Copy inside a note does not select the card', () => {
  const onControl = { target: { closest: () => ({}) }, stopPropagation() {} };
  const onCard = { target: { closest: () => null }, stopPropagation() {} };
  assert.equal(isBodyControlClick(onControl), true);
  assert.equal(isBodyControlClick(undefined), false);
  withRenderer(true, () => {
    const picked = [];
    const el = leaf('items', { note: NOTE }, (id) => picked.push(id));
    el.onclick(onControl);
    el.onclick(onCard);
    assert.deepEqual(picked, ['n1']);

    const opened = [];
    const host = publish(NOTE, { onSelectRecord: (_store, rec) => opened.push(rec.id) });
    const card = walk(host).find((n) => n.className?.includes('tk-pub-card'));
    card.listeners.click(onControl);
    card.listeners.click(onCard);
    assert.deepEqual(opened, ['n1']);
  });
});

test('Map cards keep to their own box and the frame grows to hold them', () => {
  const slot = makeEl('div');
  slot.style.setProperty = (k, v) => (slot.style[k] = v);
  placeSpatialSlot(slot, { x: 300, y: 40, w: 230, h: 110 });
  assert.equal(slot.style.width, '230px');
  assert.equal(slot.style['--tk-slot-h'], '110px');
  const frame = makeEl('section');
  const body = makeEl('div');
  sizeSpatialFrame(frame, body, [{ x: 820, y: 600, w: 230, h: 110 }]);
  assert.equal(frame.style.minWidth, '1090px');
  assert.equal(body.style.minHeight, '750px');
  sizeSpatialFrame(frame, body, []);
  assert.equal(body.style.minHeight, '360px');
  const css = fs.readFileSync(path.join(WEB_DIR, 'stage2.css'), 'utf8');
  assert.match(css, /\.layout-body-spatial > \.tk-slot \{[^}]*max-height: var\(--tk-slot-h/);
});

test('the shared body module ships in the Antigravity app and has no unsafe DOM sink', () => {
  assert.ok(stage2JsModules(WEB_DIR).includes('markdown-body.js'));
  assert.ok(buildMcpAppHtml().includes('__m["./markdown-body.js"]'));
  const src = fs.readFileSync(path.join(WEB_DIR, 'markdown-body.js'), 'utf8');
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|window\.prompt/);
});
