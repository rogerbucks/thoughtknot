// Claude's pane, the MCP tool answers and the MCP page say which graph and layer they read (ES§77,
// view_says_layer; ES§49, claude_shows, claude_presents, claude_asks_decision). The words are the core's one label
// function, read from the table of views. An AI reading a tool answer gets them too.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PALETTES, viewLabel } from '@thoughtknot/core';
import { viewOf } from '../src/graph-view.ts';
import { pickedView, showThrough } from '../src/claude-present.ts';
import { APPS_EXTENSION, McpServer, PAGE_TYPE } from '../src/mcp-server.ts';
import { drawView } from '../page/mcp-page.ts';
import { Asking } from '../src/claude-decide.ts';
import { KEY_META } from '../src/mcp-server.ts';

const NOTE =
  "---\nclassification: Public\n---\n# Reader\n\n```gql\n// graph: reader\n(question:Question {name: 'Which device?'}),\n(large:Option {name: 'Large'}),\n(large)-[:ANSWERS]->(question)\n```\n";
const SETTINGS = {
  classifications: ['Public', 'Internal'],
  aiUnlabelled: 'Internal',
  aiModels: [{ name: 'Claude', purpose: '', ceiling: 'Public', endpoint: '', model: '', keyName: '' }],
};
const SVG = '<svg width="1" height="1"></svg>';
const lay = async (dots) => ({ svgs: dots.map(() => SVG) });

describe('the pane says which graph and layer a view reads (view_says_layer)', () => {
  // proves: view_says_layer
  test('the /graph pane view carries the label of the graph view, and a tool view the label of its tool', async () => {
    const plain = await viewOf(NOTE, lay, PALETTES.system);
    assert.equal(plain.label, viewLabel('graph', 'reader'));
    assert.equal(plain.label, 'Graph reader. Reads Things.');
    for (const id of ['claude-show', 'claude-present', 'claude-decide']) {
      const shown = await pickedView(NOTE, null, null, lay, PALETTES.system, id);
      assert.equal(shown.view.label, viewLabel(id, 'reader'), id);
      assert.equal(shown.view.label, 'Graph reader. Reads Questions.', id);
    }
  });

  // proves: view_says_layer
  test('a view of no graph names none, so says no layer', async () => {
    const none = await viewOf('# Just words\n', lay, PALETTES.system);
    assert.equal(none.label, undefined);
  });

  // proves: view_says_layer
  test('the answer to show says the label after the data fence, and the existing words are kept', async () => {
    const ports = { gate: async () => ({}), read: async () => NOTE, lay, palette: PALETTES.system };
    const shown = await showThrough(ports, { note: 'a.md' });
    assert.match(shown.text, /^Shown in the pane\. /);
    assert.ok(shown.text.endsWith('``` Graph reader. Reads Questions.'), 'the label is ours, outside the fence');
    assert.ok(shown.text.includes('reader: 2 things, 1 link'), 'what it shows is still said');
    assert.equal(shown.view.label, 'Graph reader. Reads Questions.');
  });
});

/** A folder holding the note, and the server over it; `page` says whether the client draws MCP Apps' pages. */
async function served(page) {
  const top = await realpath(mkdtempSync(join(tmpdir(), 'mcp-layer-')));
  after(() => rmSync(top, { recursive: true, force: true }));
  writeFileSync(join(top, 'reader.md'), NOTE);
  const server = new McpServer({
    folder: top,
    realPath: (p) => realpath(p),
    read: async (p) => readFileSync(p, 'utf8'),
    write: async (p, t) => writeFileSync(p, t),
    settings: async () => SETTINGS,
    lay,
    palette: PALETTES.system,
    page: async () => '<!doctype html><p>page</p>',
    now: () => '2026-12-02T09:00:00Z',
    key: () => 'key-abcdefghijklmnopqrstuvwx',
  });
  let id = 0;
  const rpc = async (method, params) => (await server.handle({ jsonrpc: '2.0', id: ++id, method, params })).result;
  const capabilities = page ? { extensions: { [APPS_EXTENSION]: { mimeTypes: [PAGE_TYPE] } } } : {};
  await rpc('initialize', { capabilities });
  const call = (name, args) => rpc('tools/call', { name, arguments: args });
  return { call };
}

describe('each MCP tool answer says which graph and layer it reads (view_says_layer)', () => {
  const LABEL = 'Graph reader. Reads Questions.';

  // proves: view_says_layer
  test('show says it in its text, and in its structured content for a client that draws the page', async () => {
    const { call } = await served(true);
    const r = await call('show', { note: 'reader.md' });
    assert.ok(r.content[0].text.includes(LABEL));
    assert.equal(r.structuredContent.view.label, LABEL);
  });

  // proves: view_says_layer
  test('show says it in its text to a client with no page, which is given no view', async () => {
    const { call } = await served(false);
    const r = await call('show', { note: 'reader.md' });
    assert.ok(r.content[0].text.includes(LABEL));
    assert.equal(r.structuredContent, undefined);
  });

  // proves: view_says_layer
  test('present says it in its text and its structured content, after the step it started on', async () => {
    const { call } = await served(true);
    const r = await call('present', { note: 'reader.md', steps: [{ things: ['question'], caption: 'The question' }] });
    assert.match(r.content[0].text, /^Step 1 of 1: The question /);
    assert.ok(r.content[0].text.endsWith(LABEL));
    assert.equal(r.structuredContent.view.label, LABEL);
  });

  // proves: view_says_layer
  test('decide says it in its text and its structured content', async () => {
    const { call } = await served(true);
    const r = await call('decide', {
      note: 'reader.md',
      question: 'Which?',
      options: [
        { label: 'Large', things: ['large'] },
        { label: 'Question', things: ['question'] },
      ],
    });
    assert.ok(r.content[0].text.startsWith('The question is in front of the person.'));
    assert.ok(r.content[0].text.endsWith(LABEL));
    assert.equal(r.structuredContent.view.label, LABEL);
  });
});

describe('the answer to decide, once the person has picked, says which graph and layer it read (view_says_layer)', () => {
  const LABEL = 'Graph reader. Reads Questions.';
  const ASK = {
    question: 'Which?',
    options: [
      { label: 'Large', things: ['large'] },
      { label: 'Question', things: ['question'] },
    ],
  };

  // proves: view_says_layer
  test('the MCP answer ends with the label and carries it in its structured content', async () => {
    const { call } = await served(true);
    const asked = await call('decide', { note: 'reader.md', ...ASK });
    const r = await call('answer', { key: asked._meta[KEY_META], picked: 0 });
    assert.ok(r.content[0].text.startsWith('You picked Large.'));
    assert.ok(r.content[0].text.endsWith(LABEL));
    assert.equal(r.structuredContent.label, LABEL);
  });

  // proves: view_says_layer
  test('the pane answer is the pick, what was kept and the label, in that order', () => {
    const q = new Asking(ASK, { graph: 'reader', note: 'reader.md' }, () => {});
    assert.equal(q.told({ picked: 1 }, 'Kept.'), `You picked Question. Kept. ${LABEL}`);
  });
});

/** A bare stand-in for the page's element, which records what is made in it. */
function fake() {
  return {
    kids: [],
    attrs: {},
    ownerDocument: { defaultView: undefined, importNode: (n) => n },
    createDiv(o) {
      return this.make('div', o);
    },
    createEl(tag, o) {
      return this.make(tag, o);
    },
    make(tag, o = {}) {
      const kid = Object.assign(fake(), { tag, text: o.text, cls: o.cls });
      this.kids.push(kid);
      return kid;
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    append() {},
  };
}

describe('the MCP page shows the label with the view (view_says_layer)', () => {
  // proves: view_says_layer
  test('a drawn view shows its label first', () => {
    const root = fake();
    drawView(root, { title: 't', alt: 'reader: 2 things', lines: ['x'], label: 'Graph reader. Reads Questions.' });
    const [box] = root.kids;
    assert.equal(box.kids[0].text, 'Graph reader. Reads Questions.');
    assert.equal(box.kids[0].cls, 'thoughtknot-mcp-label');
  });

  // proves: view_says_layer
  test('a view shown as text keeps its label and its reason', () => {
    const root = fake();
    drawView(root, { title: 't', alt: 'a', lines: ['line'], why: 'too big', label: 'Graph g. Reads Things.' });
    const texts = root.kids[0].kids.map((k) => k.text);
    assert.deepEqual(texts, ['Graph g. Reads Things.', '⚠ too big', 'line']);
  });
});
