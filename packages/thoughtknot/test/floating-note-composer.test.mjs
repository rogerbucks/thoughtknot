// Tests for floating in-context Quick-Note Composer & unified bottom-right action stack (#3174).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { collectNodeTagMap } from '../src/core-repo-tags-focus.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { extractNodeTags } from '../web/tags-ui.js';
import { PAGE_WORDS } from './page-words.mjs';

const WEB_DIR = path.resolve(new URL('../web', import.meta.url).pathname);
const SRC_DIR = path.resolve(new URL('../src', import.meta.url).pathname);

function makeFakeDoc() {
  function makeEl(tag) {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      value: '',
      type: '',
      hidden: false,
      open: false,
      returnValue: '',
      dataset: {},
      style: {},
      attrs: {},
      children: [],
      parentNode: null,
      get textContent() {
        return el._text;
      },
      set textContent(v) {
        el._text = String(v ?? '');
        if (v === '') el.children = [];
      },
      setAttribute(k, v) {
        el.attrs[k] = String(v);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) {
        return el.attrs[k] ?? null;
      },
      removeAttribute(k) {
        delete el.attrs[k];
      },
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      prepend(child) {
        child.parentNode = el;
        el.children.unshift(child);
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      addEventListener(type, fn) {
        const list = listeners.get(type) || [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener() {},
      dispatchEvent(ev) {
        for (const fn of listeners.get(ev.type) || []) fn(ev);
      },
      showModal() {
        el.open = true;
      },
      close(val = '') {
        el.open = false;
        el.returnValue = val;
        el.dispatchEvent({ type: 'close' });
      },
      querySelector() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
      getBoundingClientRect: () => ({ left: 10, top: 10, right: 310, bottom: 210, width: 300, height: 200 }),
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
  }
  return {
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text), parentNode: null }),
    addEventListener() {},
    removeEventListener() {},
  };
}

function loadFloatingNoteModule(extraWin = {}) {
  const code = fs.readFileSync(path.join(WEB_DIR, 'floating-note-composer.js'), 'utf8');
  const doc = makeFakeDoc();
  const win = { ...PAGE_WORDS, ...extraWin };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    globalThis: { window: win, document: doc },
    Math,
    Date,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    Set,
    Map,
    decodeURIComponent,
  });
  new vm.Script(code, { filename: 'floating-note-composer.js' }).runInContext(ctx);
  return { mod: win.__TK_FLOATING_NOTE__, doc, win };
}

test('MCP shell removes top-bar Containers & Notes tab and Ink Review button, and unifies bottom-right floating stack', () => {
  const html = buildMcpAppHtml();

  const navStart = html.indexOf('<nav class="mm-nav-tabs"');
  const navEnd = html.indexOf('</nav>', navStart);
  assert.ok(navStart > 0 && navEnd > navStart);
  const navHtml = html.slice(navStart, navEnd);
  assert.ok(!navHtml.includes('id="lensCanvas"'), 'lensCanvas must be removed from .mm-nav-tabs');
  assert.ok(!navHtml.includes('Containers &amp; Notes'), 'Containers & Notes label must be removed from top nav');

  const headerStart = html.indexOf('<div class="mm-icon-group"');
  const headerEnd = html.indexOf('</header>', headerStart);
  assert.ok(headerStart > 0 && headerEnd > headerStart);
  const headerHtml = html.slice(headerStart, headerEnd);
  assert.ok(!headerHtml.includes('id="btnGlobalInk"'), 'btnGlobalInk must be removed from top header');

  const stackStart = html.indexOf('id="floatingActionStack"');
  assert.ok(stackStart > 0, 'Expected #floatingActionStack');
  const stackSlice = html.slice(stackStart, stackStart + 1400);
  const noteIdx = stackSlice.indexOf('id="btnFloatingNote"');
  const inkIdx = stackSlice.indexOf('id="btnFloatingInk"');
  const searchIdx = stackSlice.indexOf('id="floatingFilterBar"');
  assert.ok(inkIdx > 0 && noteIdx > inkIdx && searchIdx > noteIdx, 'the same order as in Notes: pen, new note, search');
  assert.ok(stackSlice.includes('data-global-ink-tool="true"'));
  assert.ok(stackSlice.includes('aria-pressed="false"'));
  assert.ok(stackSlice.includes('aria-label="New contextual note"'));
  assert.ok(stackSlice.includes('aria-label="Toggle Ink Review overlay"'));

  const css = fs.readFileSync(path.join(WEB_DIR, 'mm-chrome.css'), 'utf8');
  const buttons = fs.readFileSync(path.join(WEB_DIR, 'quick-buttons.css'), 'utf8');
  assert.ok(buttons.includes('.floating-action-stack'));
  assert.ok(
    buttons.includes('.fab-circle-btn') && buttons.includes('width: 46px;') && buttons.includes('height: 46px;'),
  );
  const printIdx = css.lastIndexOf('@media print');
  assert.ok(printIdx > 0);
  const printBlock = css.slice(printIdx);
  assert.ok(printBlock.includes('.floating-action-stack'), 'Floating stack must be hidden in @media print');
  assert.ok(printBlock.includes('.tk-note-composer-dialog'), 'Composer dialog must be hidden in @media print');
  assert.ok(printBlock.includes('.tk-notes-overlay-dialog'), 'Overlay dialog must be hidden in @media print');

  // Native <dialog> hygiene: aria-labelledby present, no manual role="dialog" / aria-modal
  for (const id of ['floatingNoteDialog', 'notesOverlayDialog']) {
    const start = html.indexOf(`<dialog id="${id}"`);
    assert.ok(start > 0, `Expected native <dialog id="${id}">`);
    const tag = html.slice(start, html.indexOf('>', start) + 1);
    assert.ok(tag.includes('aria-labelledby='), `${id} must have aria-labelledby`);
    assert.ok(!tag.includes('role="dialog"'), `${id} must not set manual role="dialog"`);
    assert.ok(!tag.includes('aria-modal'), `${id} must not set manual aria-modal`);
  }
  assert.ok(html.includes('id="canvasModeBar"') && html.includes('id="mcpStage2Wrap"') && html.includes('id="stage"'));
  assert.ok(
    html.indexOf('id="mcpStage2Wrap"') > html.indexOf('id="notesOverlayDialog"'),
    'Stage 2 workspace must live inside #notesOverlayDialog',
  );
});

test('smart auto-context pill resolves open drawer record, screen+topic, manual override, and detach', () => {
  const { mod } = loadFloatingNoteModule();
  const topics = [
    { id: 'workspace-main', name: 'General' },
    { id: 'fin-q4', name: 'Finance' },
  ];
  const containers = [
    { id: 'cont-fin', role: 'container', kind: 'page', topic: 'fin-q4' },
    { id: 'grp-fin', role: 'container', kind: 'grouping', topic: 'fin-q4' },
  ];

  // 1. Open drawer record takes precedence
  const recCtx = mod.resolveNoteContext({
    selected: { collection: 'risks', rec: { id: 'risk-1', title: 'Vendor Renewal Risk', topic: 'fin-q4' } },
    lens: 'governance',
    activeTopic: 'workspace-main',
    topics,
    containers,
  });
  assert.equal(recCtx.mode, 'record');
  assert.equal(recCtx.targetId, 'risk-1');
  assert.equal(recCtx.targetCollection, 'risks');
  assert.equal(recCtx.containerId, 'cont-fin');
  assert.equal(mod.formatContextChipLabel(recCtx), '📍 Vendor Renewal Risk');

  // 2. Falls back to screen + active topic
  const scrCtx = mod.resolveNoteContext({
    selected: null,
    lens: 'finance',
    activeTopic: 'fin-q4',
    topics,
    containers,
  });
  assert.equal(scrCtx.mode, 'screen');
  assert.equal(scrCtx.lens, 'finance');
  assert.equal(scrCtx.topic, 'fin-q4');
  assert.equal(scrCtx.targetId, null);
  assert.equal(scrCtx.containerId, 'cont-fin');
  assert.equal(mod.formatContextChipLabel(scrCtx), '📍 Finance · Finance');

  // 3. General workspace-main uses lens label
  const genCtx = mod.resolveNoteContext({
    selected: null,
    lens: 'dashboard',
    activeTopic: 'workspace-main',
    topics,
    containers,
  });
  assert.equal(mod.formatContextChipLabel(genCtx), '📍 Dashboard');

  // 4. Manual override & detach
  const manual = mod.resolveNoteContext({
    selected: { collection: 'goals', rec: { id: 'g-1', title: 'Ignored' } },
    override: { mode: 'manual', topic: 'fin-q4', lens: 'plan' },
    topics,
    containers,
  });
  assert.equal(manual.mode, 'screen');
  assert.equal(manual.lens, 'plan');
  assert.equal(manual.topic, 'fin-q4');
  assert.equal(manual.targetId, null);

  const detached = mod.resolveNoteContext({
    selected: { collection: 'goals', rec: { id: 'g-1', title: 'Ignored' } },
    override: { mode: 'detached' },
    topics,
    containers,
  });
  assert.equal(detached.mode, 'detached');
  assert.equal(detached.containerId, null);
  assert.equal(mod.formatContextChipLabel(detached), '📍 Unattached');
});

test('buildMixedMediaNotePayload captures text, attachments, ink strokes, fields, tags, blocks Tier 1 private media, and never promotes root', () => {
  const { mod } = loadFloatingNoteModule();
  const payload = mod.buildMixedMediaNotePayload({
    id: 'note-test-1',
    title: 'Quarterly Check',
    body: 'Verify renewal clause before Friday.',
    tags: '#Finance, renewal, finance, Risk',
    fields: [
      { key: 'Vendor', value: 'Acme Corp' },
      { key: '', value: 'ignored' },
      { key: 'Cap', value: '12000' },
    ],
    attachments: [
      { name: 'quote.png', mime: 'image/png', size: 2048, src: 'data:image/png;base64,AA==' },
      { name: 'private-id.pdf', mime: 'application/pdf', size: 512, path: 'vault/private/id.pdf' },
      { name: 'secret.png', mime: 'image/png', size: 1024, privacy_tier: 'tier1_private', src: '/safe.png' },
    ],
    inkStrokes: [
      [
        [10, 12],
        [45, 38],
      ],
      [[5, 5]], // single-point stroke filtered out
    ],
    context: {
      mode: 'record',
      lens: 'finance',
      topic: 'fin-q4',
      targetCollection: 'contracts',
      targetId: 'ctr-7',
      targetLabel: 'Acme Contract',
      containerId: 'cont-fin',
    },
    activeZone: 'research',
  });

  assert.equal(payload.hasContent, true);
  assert.equal(payload.blockedCount, 2, 'Both Tier 1 private attachments must be blocked');
  assert.deepEqual([...payload.tags], ['finance', 'renewal', 'risk']);
  assert.deepEqual({ ...payload.fields }, { Vendor: 'Acme Corp', Cap: '12000' });
  assert.equal(payload.inkStrokes.length, 1);
  assert.equal(payload.blocks.length, 3, 'Expected rich_text + 1 allowed image + data');
  assert.ok(!payload.blocks.some((b) => String(b.filename || '').includes('private-id')));
  assert.ok(!payload.blocks.some((b) => b.privacy_tier === 'tier1_private'));

  // Never promotes an element note as root (#3169 coordination)
  assert.equal(payload.itemRecord.role, 'element');
  assert.equal(payload.itemRecord.kind, 'note');
  assert.equal(payload.itemRecord.trust_status, 'not checked');
  assert.equal(payload.itemRecord.context_target_id, 'ctr-7');

  // Empty note guard
  const empty = mod.buildMixedMediaNotePayload({ title: '  ', body: '' });
  assert.equal(empty.hasContent, false);
});

test('filterContextualNotes and renderInlineNotesSection render record & screen notes cleanly without innerHTML', () => {
  const { mod, doc } = loadFloatingNoteModule();
  const items = [
    {
      id: 'n-rec',
      kind: 'note',
      name: 'Risk note',
      note: 'Attached to risk-1',
      topic: 'fin-q4',
      context_mode: 'record',
      context_lens: 'governance',
      context_target_collection: 'risks',
      context_target_id: 'risk-1',
      tags: ['risk'],
      blocks: [{ type: 'rich_text', text: 'Attached to risk-1' }],
      fields: { Owner: 'Roger' },
      ink_strokes: [
        [
          [0, 0],
          [10, 10],
        ],
      ],
      updated_at: '2026-12-29T10:00:00Z',
    },
    {
      id: 'n-scr',
      kind: 'note',
      name: 'Finance note',
      note: 'Screen-level note',
      topic: 'fin-q4',
      context_mode: 'screen',
      context_lens: 'finance',
      blocks: [{ type: 'file', filename: 'summary.pdf', size: 1024 }],
      updated_at: '2026-12-29T11:00:00Z',
    },
    {
      id: 'n-det',
      kind: 'note',
      name: 'Detached note',
      topic: 'fin-q4',
      context_mode: 'detached',
      context_lens: 'finance',
    },
    {
      id: 'n-priv',
      kind: 'note',
      name: '',
      note: '',
      topic: 'fin-q4',
      context_lens: 'finance',
      blocks: [{ type: 'image', privacy_tier: 'tier1_private', src: '/private/x.png' }],
    },
  ];

  const recNotes = mod.filterContextualNotes({ items, targetId: 'risk-1', targetCollection: 'risks' });
  assert.deepEqual(
    recNotes.map((n) => n.id),
    ['n-rec'],
  );

  const scrNotes = mod.filterContextualNotes({ items, lens: 'finance', topic: 'fin-q4', activeZone: 'research' });
  assert.deepEqual(
    scrNotes.map((n) => n.id),
    ['n-scr'],
  );

  let opened = null;
  const section = mod.renderInlineNotesSection({
    doc,
    notes: recNotes,
    title: 'Attached Notes',
    compact: true,
    onOpenNote: (n) => {
      opened = n.id;
    },
  });
  const text = (n) => [n.textContent, ...(n.children || []).map(text)].filter(Boolean).join(' ');
  const rendered = text(section);
  assert.ok(rendered.includes('Attached Notes (1)'));
  assert.ok(rendered.includes('Risk note'));
  assert.ok(rendered.includes('#risk'));
  assert.ok(rendered.includes('✒ 1'));
  assert.ok(rendered.includes('{} 1'));
  section.children[1].children[0].onclick();
  assert.equal(opened, 'n-rec');
});

test('Notes overlay dialog preserves scroll position on open/close and guards stay clean', () => {
  const hostCode = fs.readFileSync(path.join(WEB_DIR, 'mcp-stage2-host.js'), 'utf8');
  const doc = makeFakeDoc();
  const overlayDialog = doc.createElement('dialog');
  let scrollCalls = [];
  const win = {
    ...PAGE_WORDS,
    scrollX: 0,
    scrollY: 420,
    scrollTo(x, y) {
      scrollCalls.push([x, y]);
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    globalThis: { window: win, document: doc },
    Math,
    Date,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    Set,
    Map,
  });
  new vm.Script(hostCode, { filename: 'mcp-stage2-host.js' }).runInContext(ctx);
  const host = win.__TK_MCP_STAGE2_HOST__.createUnifiedStage2Host({
    doc,
    callTool: async () => ({ structuredContent: { ok: true, data: {} } }),
    getLens: () => 'dashboard',
    getTopic: () => 'workspace-main',
    setStatus: () => {},
    els: {
      notesOverlayDialog: overlayDialog,
      canvasModeBar: doc.createElement('div'),
      stage2Wrap: doc.createElement('div'),
      stage2Main: doc.createElement('div'),
      stage2Inspector: doc.createElement('aside'),
      canvasToolbar: doc.createElement('div'),
      stage: doc.createElement('div'),
      globalInkOverlay: doc.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      globalInkBar: doc.createElement('div'),
      btnGlobalInk: doc.createElement('button'),
    },
  });

  assert.equal(host.isOverlayOpen(), false);
  host.openNotesOverlay();
  assert.equal(host.isOverlayOpen(), true);
  // Simulate scroll drift while overlay is open
  win.scrollY = 0;
  host.closeNotesOverlay();
  assert.equal(host.isOverlayOpen(), false);
  assert.deepEqual(scrollCalls, [[0, 420]], 'Closing overlay must restore underlying scroll position');

  // Guard checks on new/modified files: no innerHTML, outerHTML, insertAdjacentHTML, eval
  for (const fp of [
    path.join(WEB_DIR, 'floating-note-composer.js'),
    path.join(WEB_DIR, 'mcp-stage2-host.js'),
    path.join(SRC_DIR, 'mcp-html.mjs'),
  ]) {
    const src = fs.readFileSync(fp, 'utf8');
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(src), false, `${fp} uses unsafe sink`);
  }
  // Ensure no user-visible "Studio" branding introduced in floating-note-composer.js
  const fnSrc = fs.readFileSync(path.join(WEB_DIR, 'floating-note-composer.js'), 'utf8');
  const lines = fnSrc.trimEnd().split('\n').length;
  assert.ok(lines > 100, 'Expected substantial floating-note-composer implementation');
  assert.equal(/\bStudio\b/.test(fnSrc), false, 'No new Studio branding allowed');
});

test('one save makes one note, with everything in it, in the note it was made for (#3518)', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-one-note-'));
  const vaultRoot = path.join(root, 'vault');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, keyHex: 'ab'.repeat(32) });
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0 });
  const mcp = createStudioMcpHandler({ vaultRoot, coordinator, store, configPath: path.join(root, 'config.json') });
  t.after(() => {
    mcp.close();
    coordinator.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let isUser = true;
  const callTool = async (name, args) => {
    const params = { name, arguments: args };
    const res = await mcp.handleRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params },
      { isSignedIn: isUser },
    );
    if (res.error) throw new Error(res.error.message);
    return res.result;
  };
  const { mod } = loadFloatingNoteModule();
  const { db } = coordinator.researchDb;
  const notes = (title) =>
    db.prepare("SELECT * FROM nodes WHERE title = ? AND kind <> 'journal' AND deleted_at IS NULL").all(title);
  const places = (title) =>
    db
      .prepare('SELECT parent_id FROM placements WHERE child_id = ?')
      .all(notes(title)[0].id)
      .map((p) => p.parent_id);
  const write = (title, containerId) => {
    const payload = mod.buildMixedMediaNotePayload({
      title,
      body: 'Green paint',
      tags: ['garden'],
      fields: [{ key: 'Cost', value: '40' }],
      attachments: [{ filename: 'fence.png', mime: 'image/png', size: 4, dataUrl: 'data:image/png;base64,AAAA' }],
      inkStrokes: [
        [
          [1, 2],
          [3, 4],
        ],
      ],
      context: { mode: 'manual', topic: 'workspace-main', containerId },
    });
    return mod.saveNewNote(payload, callTool);
  };

  await write('Paint the fence', null);
  assert.equal(notes('Paint the fence').length, 1, 'one save makes one note');
  const kept = JSON.parse(notes('Paint the fence')[0].content_json);
  assert.equal(kept.note, 'Green paint');
  assert.deepEqual(kept.tags, ['garden']);
  const [fence] = notes('Paint the fence');
  assert.deepEqual(extractNodeTags(fence), ['garden'], 'the note screen shows the tag');
  assert.deepEqual([...collectNodeTagMap(coordinator.researchDb, [fence]).get(fence.id)], ['garden']);
  assert.equal(kept.fields.Cost, '40');
  assert.deepEqual(
    kept.blocks.map((b) => b.type),
    ['rich_text', 'image', 'data'],
  );
  assert.equal(kept.ink_strokes.length, 1);
  assert.deepEqual(places('Paint the fence'), ['workspace-main']);

  const shed = coordinator.researchRepo.createNode(
    { role: 'container', kind: 'note', title: 'Shed', topic: 'shed' },
    {},
  );
  await write('Fix the door', shed.id);
  assert.equal(notes('Fix the door').length, 1);
  assert.deepEqual(places('Fix the door'), [shed.id]);

  // The user's own note opens up when something is put in it. An assistant can't do that.
  const { id: fenceId } = notes('Paint the fence')[0];
  assert.equal((await write('Buy a brush', fenceId)).isInArea, false);
  assert.deepEqual(places('Buy a brush'), [fenceId]);
  assert.equal(notes('Paint the fence')[0].role, 'container');
  assert.equal(notes('Paint the fence')[0].default_layout, 'flow');
  isUser = false;
  const { id: brushId } = notes('Buy a brush')[0];
  await write('From an assistant', brushId);
  assert.deepEqual(places('From an assistant'), ['workspace-main']);
  assert.equal(notes('Buy a brush')[0].role, 'element');
  isUser = true;

  const swept = await write('Sweep the floor', 'gone');
  assert.equal(swept.isInArea, true);
  assert.equal(notes('Sweep the floor').length, 1);
  assert.deepEqual(places('Sweep the floor'), ['workspace-main'], 'kept in its area when its note is gone');

  // The answer to a save was lost, and the words were changed before the next try (#3497).
  const draft = (body, more) => ({
    itemRecord: { ...mod.buildMixedMediaNotePayload({ id: 'note-lost', title: 'Lost', body }).itemRecord, ...more },
  });
  const stored = () => notes('Lost').map((one) => JSON.parse(one.content_json).note);
  await mod.saveNewNote(draft('First words'), callTool);
  const second = draft('First words, and more');
  await mod.saveNewNote(second, callTool);
  assert.deepEqual(stored(), ['First words, and more'], 'one note, with the words as they are now');
  await mod.saveNewNote(draft('A third time', { rev: second.itemRecord.rev }), callTool);
  assert.deepEqual(stored(), ['A third time']);
  const [lost] = notes('Lost');
  const own = { ...JSON.parse(lost.content_json), note: 'Changed by someone else' };
  coordinator.researchRepo.updateNode(lost.id, lost.rev, { content_json: own }, {});
  await mod.saveNewNote(draft('My words', { rev: 1 }), callTool);
  assert.deepEqual(stored().sort(), ['Changed by someone else', 'My words'], 'neither replaces the other');

  const refused = async () => ({ isError: true, content: [{ type: 'text', text: 'Locked' }] });
  await assert.rejects(mod.saveNewNote({ itemRecord: { id: 'n' } }, refused), /Locked/);
});
