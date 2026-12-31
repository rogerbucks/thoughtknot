// Note Context & Provenance card verification (#3244).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { useRegion } from '../web/region.js';
import { PAGE_WORDS } from './page-words.mjs';

const WEB_DIR = path.resolve(import.meta.dirname, '../web');
const SRC_DIR = path.resolve(import.meta.dirname, '../src');

function makeMockDocument() {
  const createNode = (tag) => {
    const attrs = {};
    const node = {
      tagName: String(tag).toUpperCase(),
      className: '',
      style: {},
      children: [],
      childNodes: [],
      _text: '',
      attrs,
      type: '',
      title: '',
      href: '',
      onclick: null,
      classList: {
        add(...cls) {
          const set = new Set(
            String(node.className || '')
              .split(/\s+/)
              .filter(Boolean),
          );
          for (const c of cls) set.add(c);
          node.className = Array.from(set).join(' ');
        },
      },
      get textContent() {
        if (node.childNodes.length === 0) return node._text;
        return node.childNodes.map((c) => c.textContent ?? '').join('');
      },
      set textContent(v) {
        node._text = String(v ?? '');
        node.children = [];
        node.childNodes = [];
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'href') node.href = String(v);
        if (k === 'class') node.className = String(v);
      },
      getAttribute(k) {
        return attrs[k] ?? null;
      },
      appendChild(child) {
        node.childNodes.push(child);
        if (child && child.nodeType !== 3) node.children.push(child);
        return child;
      },
    };
    return node;
  };
  return {
    createElement: createNode,
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text ?? '') };
    },
  };
}

function walk(root, acc = []) {
  if (!root || root.nodeType === 3) return acc;
  acc.push(root);
  for (const child of root.children || []) walk(child, acc);
  return acc;
}

function findAll(root, pred) {
  return walk(root).filter(pred);
}

function loadContextSandbox({ withReviewInbox = false } = {}) {
  const ctxSrc = fs.readFileSync(path.join(WEB_DIR, 'mm-note-context.js'), 'utf8');
  const document = makeMockDocument();
  const sandbox = { window: { ...PAGE_WORDS }, document, URL };
  vm.runInNewContext(ctxSrc, sandbox, { filename: 'mm-note-context.js' });
  if (withReviewInbox) {
    const inboxSrc = fs.readFileSync(path.join(WEB_DIR, 'mm-review-inbox.js'), 'utf8');
    vm.runInNewContext(inboxSrc, sandbox, { filename: 'mm-review-inbox.js' });
  }
  return {
    api: sandbox.window.__TK_NOTE_CONTEXT__,
    inboxApi: sandbox.window.__TK_REVIEW_INBOX__ || null,
    src: ctxSrc,
  };
}

test('mm-note-context.js exposes expected API with zero unsafe HTML sinks', () => {
  const { api, src } = loadContextSandbox();
  for (const forbidden of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
    assert.equal(src.includes(forbidden), false, `mm-note-context.js must not contain ${forbidden}`);
  }
  assert.equal(typeof api.computeNoteContext, 'function');
  assert.equal(typeof api.renderNoteContextCard, 'function');
  assert.equal(typeof api.renderCompactContextChips, 'function');
});

test('computeNoteContext resolves origin, references, safe https URLs, working trust, and expiry cue', () => {
  const { api } = loadContextSandbox();
  const srcRec = {
    id: 'src-1',
    name: 'Official Spec',
    url: 'https://example.com/spec',
    trust_status: 'official',
  };
  const derivedRec = {
    id: 'item-orig',
    name: 'Earlier Draft',
  };
  const state = {
    allSources: [srcRec],
    items: [derivedRec],
  };
  const rec = {
    id: 'note-1',
    name: 'Summary Note',
    control: { source: 'watcher_artefact' },
    source_id: 'sources/src-1',
    derived_from: ['item-orig'],
    properties: {
      reference: {
        title: 'Advisory Doc',
        url: 'https://example.com/advisory?a=1&b=2',
      },
    },
    trust_status: 'working',
    expires_at: '2027-01-30T00:00:00.000Z',
  };

  const ctx = api.computeNoteContext('items', rec, state);
  assert.equal(ctx.origin.actor, 'Watcher');
  assert.equal(ctx.origin.trust.raw, 'working');
  assert.equal(ctx.origin.trust.label, 'Working · Trusted');
  assert.equal(ctx.origin.expiresCue, 'expires 2027-01-30');
  assert.equal(ctx.origin.url, 'https://example.com/advisory?a=1&b=2');
  assert.equal(ctx.origin.references.length, 3);
  assert.equal(ctx.origin.references[0].rec, srcRec);
  assert.equal(ctx.origin.references[1].rec, derivedRec);
  assert.equal(ctx.origin.references[2].url, 'https://example.com/advisory?a=1&b=2');

  // Verify unsafe URL schemes are strictly blocked from hrefs
  for (const badUrl of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://example.com/insecure',
    'vbscript:msgbox(1)',
    'https://example.com/<bad>',
  ]) {
    const unsafeCtx = api.computeNoteContext(
      'items',
      { id: 'bad-url', name: 'Bad', url: badUrl, properties: { reference: { title: 'Ref', url: badUrl } } },
      {},
    );
    assert.equal(unsafeCtx.origin.url, '', `must block unsafe url: ${badUrl}`);
    const card = api.renderNoteContextCard({
      collection: 'items',
      rec: { id: 'bad-url', name: 'Bad', url: badUrl, properties: { reference: { title: 'Ref', url: badUrl } } },
      state: {},
    });
    assert.equal(findAll(card, (n) => n.tagName === 'A').length, 0, `must not render <a> for ${badUrl}`);
  }
});

test('computeNoteContext resolves incoming and outgoing relations/edges with rationale and titles', () => {
  const { api } = loadContextSandbox();
  const targetOut = { id: 'item-b', name: 'Target Note B' };
  const sourceIn = { id: 'item-a', name: 'Source Note A' };
  const nodeC = { id: 'node-c', title: 'Core Node C' };
  const rec = { id: 'item-mid', name: 'Middle Note' };
  const state = {
    items: [sourceIn, rec, targetOut],
    nodes: [nodeC],
    allRelations: [
      {
        id: 'rel-out',
        from: 'items/item-mid',
        to: 'items/item-b',
        label: 'supports',
        why: 'Direct measurement backs B',
      },
      {
        id: 'rel-in',
        from: 'item-a',
        to: 'item-mid',
        label: 'cites',
        why: 'A summarises this finding',
      },
    ],
    edges: [
      {
        id: 'edge-1',
        from_id: 'item-mid',
        to_id: 'node-c',
        kind: 'references',
        rationale: 'Shared background',
      },
    ],
  };

  const ctx = api.computeNoteContext('items', rec, state);
  assert.equal(ctx.links.length, 3);
  assert.deepEqual(
    Array.from(ctx.links, (l) => [l.direction, l.arrow, l.label, l.targetTitle, l.why]),
    [
      ['out', '→', 'supports', 'Target Note B', 'Direct measurement backs B'],
      ['in', '←', 'cites', 'Source Note A', 'A summarises this finding'],
      ['out', '→', 'references', 'Core Node C', 'Shared background'],
    ],
  );
});

test('computeNoteContext resolves bigger-picture anchors and clickable navigation callbacks', () => {
  const { api } = loadContextSandbox();
  const goalRec = { id: 'g-1', title: 'Ship Release v2' };
  const areaRec = { id: 'a-1', name: 'Reliability' };
  const parentRec = { id: 'c-1', title: 'Architecture Notes' };
  const placedRec = { id: 'c-2', title: 'Sprint Board' };
  const topicRec = { id: 't-main', name: 'Core Platform' };
  const decRec = { id: 'd-1', title: 'Use Safe DOM', depends_on: ['item-1'] };
  const linkTarget = { id: 'item-2', name: 'Linked Follow-up' };
  const refRec = { id: 'src-9', name: 'Design Memo' };

  const state = {
    goals: [goalRec],
    areas: [areaRec],
    containers: [parentRec, placedRec],
    topics: [topicRec],
    decisions: [decRec],
    items: [linkTarget],
    sources: [refRec],
    placements: [{ parent_id: 'c-2', child_id: 'item-1' }],
    relations: [{ id: 'r-1', from: 'item-1', to: 'item-2', label: 'relates to', why: 'Next step' }],
  };
  const rec = {
    id: 'item-1',
    name: 'Note One',
    source_id: 'src-9',
    area_id: 'a-1',
    goal_id: 'g-1',
    parent_id: 'c-1',
    topic: 't-main',
    trust_status: 'my link',
  };

  const ctx = api.computeNoteContext('items', rec, state);
  const rolesAndTitles = ctx.biggerPicture.map((a) => `${a.roleLabel}: ${a.title}`);
  assert.ok(rolesAndTitles.includes('Goal: Ship Release v2'));
  assert.ok(rolesAndTitles.includes('Topic: Reliability'));
  assert.ok(rolesAndTitles.includes('Parent: Architecture Notes'));
  assert.ok(rolesAndTitles.includes('Container: Sprint Board'));
  assert.ok(rolesAndTitles.includes('Decision: Use Safe DOM'));
  assert.ok(rolesAndTitles.includes('Topic: Core Platform'));

  const navCalls = [];
  const card = api.renderNoteContextCard({
    collection: 'items',
    rec,
    state,
    onNavigate: (store, target) => navCalls.push(`${store}/${target.id}`),
  });

  const buttons = findAll(card, (n) => n.tagName === 'BUTTON');
  const clickLabel = (text) => {
    const btn = buttons.find((b) => b.textContent === text);
    assert.ok(btn, `Expected clickable button "${text}"`);
    btn.onclick({ stopPropagation() {} });
  };

  clickLabel('Design Memo');
  clickLabel('Linked Follow-up');
  clickLabel('Goal: Ship Release v2');
  clickLabel('Topic: Reliability');
  clickLabel('Container: Sprint Board');
  assert.deepEqual(navCalls, ['sources/src-9', 'items/item-2', 'goals/g-1', 'areas/a-1', 'containers/c-2']);

  const httpsLinks = findAll(
    api.renderNoteContextCard({
      collection: 'items',
      rec: { id: 'item-url', name: 'URL Note', url: 'https://example.org/doc' },
      state: {},
    }),
    (n) => n.tagName === 'A',
  );
  assert.equal(httpsLinks.length, 1);
  assert.equal(httpsLinks[0].getAttribute('href'), 'https://example.org/doc');
  assert.equal(httpsLinks[0].getAttribute('rel'), 'noopener noreferrer');
});

test('renderNoteContextCard handles empty and null records gracefully', () => {
  const { api } = loadContextSandbox();
  const nullCard = api.renderNoteContextCard({ collection: 'items', rec: null, state: {} });
  assert.ok(nullCard.textContent.includes('No origin, related links, or parent anchors linked yet.'));

  const bareCard = api.renderNoteContextCard({ collection: 'items', rec: { id: 'bare-1', name: 'Bare' }, state: {} });
  assert.ok(bareCard.textContent.includes('No origin, related links, or parent anchors linked yet.'));

  assert.equal(api.renderCompactContextChips({ collection: 'items', rec: { id: 'bare-1' }, state: {} }), null);
});

test('renderCompactContextChips renders concise triage chips and integrates into Review Inbox cards', () => {
  const { api, inboxApi } = loadContextSandbox({ withReviewInbox: true });
  const goalRec = { id: 'g-42', title: 'Audit Readiness' };
  const rec = {
    id: 'art-1',
    name: 'Advisory Note',
    trust_status: 'not checked',
    control: { source: 'watcher_artefact' },
    goal_id: 'g-42',
    topic: 'main',
    expires_at: '2027-02-01T00:00:00.000Z',
  };
  const state = {
    goals: [goalRec],
    items: [rec, { id: 'item-2', name: 'Related Item' }],
    relations: [{ id: 'r-1', from: 'items/art-1', to: 'items/item-2', label: 'supports', why: 'Check impact' }],
  };

  const navCalls = [];
  const strip = api.renderCompactContextChips({
    collection: 'items',
    rec,
    state,
    onNavigate: (col, target) => navCalls.push(`${col}/${target.id}`),
  });
  assert.ok(strip);
  assert.ok(strip.textContent.includes('From: Watcher'));
  assert.ok(strip.textContent.includes('expires 2027-02-01'));
  assert.ok(strip.textContent.includes('Goal: Audit Readiness'));
  assert.ok(strip.textContent.includes('1 link'));

  const goalChip = findAll(strip, (n) => n.tagName === 'BUTTON' && n.textContent === 'Goal: Audit Readiness')[0];
  assert.ok(goalChip);
  goalChip.onclick({ stopPropagation() {} });
  assert.deepEqual(navCalls, ['goals/g-42']);

  // Verify Review Inbox renders Note Context & Provenance info on Needs Check card (anchor + Preview card)
  const inboxTree = inboxApi.renderReviewInbox({
    items: state.items,
    relations: state.relations,
    contextState: state,
    onOpenRecord: (col, target) => navCalls.push(`inbox:${col}/${target.id}`),
  });
  assert.ok(inboxTree.textContent.includes('Watcher'));
  assert.ok(inboxTree.textContent.includes('Goal: Audit Readiness'));
  assert.ok(inboxTree.textContent.includes('Links (1)'));
});

test('mm-note-context is wired into both /app and / with dark/auto CSS and mcp-html line budget', () => {
  const mcpHtmlSrc = fs.readFileSync(path.join(SRC_DIR, 'mcp-html.mjs'), 'utf8');
  const shellHtml = fs.readFileSync(path.join(WEB_DIR, 'mcp-shell.html'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const mcpAppJs = fs.readFileSync(path.join(WEB_DIR, 'mcp-app.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(WEB_DIR, 'app.js'), 'utf8');
  const mmChromeCss = fs.readFileSync(path.join(WEB_DIR, 'mm-chrome.css'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(WEB_DIR, 'styles.css'), 'utf8');

  const mcpHtmlLines = mcpHtmlSrc.split('\n').length;
  assert.ok(mcpHtmlLines <= 385, `mcp-html.mjs must be <= 385 lines (got ${mcpHtmlLines})`);

  assert.ok(mcpHtmlSrc.includes("['{{MM_NOTE_CONTEXT_JS}}', 'mm-note-context.js']"));
  assert.ok(shellHtml.includes('{{MM_NOTE_CONTEXT_JS}}'));
  assert.ok(shellHtml.indexOf('{{MM_NOTE_CONTEXT_JS}}') < shellHtml.indexOf('{{APP_JS}}'));

  assert.ok(indexHtml.includes('src="/mm-note-context.js"'));
  assert.ok(indexHtml.indexOf('src="/mm-note-context.js"') < indexHtml.indexOf('src="/app.js"'));

  assert.ok(mcpAppJs.includes('renderNoteContextCard'));
  assert.ok(mcpAppJs.includes('contextState: state'));
  assert.ok(appJs.includes('renderNoteContextCard'));

  for (const css of [mmChromeCss, stylesCss]) {
    assert.ok(css.includes('.tk-note-ctx'));
    assert.ok(css.includes("html[data-theme='dark'] .tk-note-ctx-chip.is-link"));
    assert.ok(css.includes('@media (prefers-color-scheme: dark)'));
  }

  const assembled = buildMcpAppHtml({ mcpBridgeJs: '' });
  assert.equal(assembled.includes('{{MM_NOTE_CONTEXT_JS}}'), false);
  assert.ok(assembled.includes('window.__TK_NOTE_CONTEXT__'));
});

test('a topic is known in every language, and not by its English name', (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  useRegion({}, { languages: ['en-XA'] });
  const { api } = loadContextSandbox();
  const state = { goals: [{ id: 'g-1', title: 'Ship it' }], topics: [{ id: 't-main', name: 'Garden' }] };
  const { biggerPicture } = api.computeNoteContext('items', { id: 'i-1', goal_id: 'g-1', topic: 't-main' }, state);
  assert.deepEqual(
    Array.from(biggerPicture, ({ title, isTopic }) => [title, isTopic]),
    [
      ['Ship it', false],
      ['Garden', true],
    ],
  );
  assert.notEqual(biggerPicture[1].roleLabel, 'Topic');
});
