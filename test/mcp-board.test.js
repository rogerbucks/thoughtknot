// The MCP App's board tool (editor spec §49, mcp_app_board). A whiteboard kept in a note is drawn in Claude's chat.
// Every item sits where it was put. It passes the same gate as every note, writes nothing, and what reaches the model is
// the board's outline fenced as data. The note here is the one the research app's Export writes.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { PALETTES } from '@thoughtknot/core';
import { McpServer, PAGE_TYPE } from '../packages/claude-code/src/mcp-server.ts';

const BOARD = `// graph: Main_board · BOARD
(i1:Card {x: 100, y: 100, w: 190, h: 56, text: 'NIST CSF\\nframework · not checked', style: 'orange', status: 'not checked'}),
(i2:Card {x: 400, y: 100, w: 220, h: 56, text: 'CSF \\'Govern\\'\\nframework · official', style: 'green', status: 'official'}),
(n3:Sticky {x: 600, y: 400, w: 190, h: 60, text: 'Ask about\\nscope', style: 'cyan', by: 'claude'}),
(i1)-[:CONNECTS {label: 'maps to'}]->(i2),
(i1)-[:CONNECTS {label: 'see'}]->(n3)`;
const SECOND = `// graph: Risks · BOARD
(r1:Sticky {x: 0, y: 0, text: 'Supplier risk'})`;
const noteAt = (level, blocks = [BOARD, SECOND]) =>
  `---\nclassification: ${level}\ntk-workspace: "Test topic"\n---\n# Test topic\n\n` +
  blocks.map((b) => `\`\`\`gql\n${b}\n\`\`\`\n`).join('\n');
const SETTINGS = {
  classifications: ['Public', 'Internal', 'Confidential', 'Restricted'],
  aiUnlabelled: 'Restricted',
  aiModels: [{ name: 'Claude', purpose: '', ceiling: 'Internal', endpoint: '', model: '', keyName: '' }],
};

async function served(caps = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [PAGE_TYPE] } } }) {
  const folder = mkdtempSync(join(tmpdir(), 'mcp-board-'));
  after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'board.md'), noteAt('Internal'));
  writeFileSync(join(folder, 'secret.md'), noteAt('Confidential'));
  writeFileSync(join(folder, 'unlabelled.md'), `# Loose\n\n\`\`\`gql\n${BOARD}\n\`\`\`\n`);
  writeFileSync(join(folder, 'graph.md'), '---\nclassification: Public\n---\n```gql\n// graph: g\n(a:Thing)\n```\n');
  mkdirSync(join(folder, '.trash'));
  writeFileSync(join(folder, '.trash', 'old.md'), noteAt('Public'));
  const writes = [];
  const server = new McpServer({
    folder: await realpath(folder),
    realPath: (p) => realpath(p),
    read: async (p) => readFileSync(p, 'utf8'),
    write: async (p, t) => writes.push([p, t]),
    settings: async () => SETTINGS,
    lay: async (dots) => ({ svgs: dots.map(() => '<svg/>') }),
    palette: PALETTES.system,
    page: async () => '<!doctype html><p>page</p>',
    now: () => '2026-12-20T09:00:00Z',
    key: () => 'key-abcdefghijklmnop',
  });
  let id = 0;
  await server.handle({ jsonrpc: '2.0', id: ++id, method: 'initialize', params: { capabilities: caps } });
  const call = async (name, args) =>
    (await server.handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })).result;
  const list = async () => (await server.handle({ jsonrpc: '2.0', id: ++id, method: 'tools/list' })).result.tools;
  return { folder, call, list, writes };
}

describe('mcp_app_board: a note’s board drawn in the chat as it was laid out', () => {
  test('the board tool is offered for the model, linked to the page, to a client with or without a page', async () => {
    for (const caps of [{}, { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [PAGE_TYPE] } } }]) {
      const { list } = await served(caps);
      const board = (await list()).find((t) => t.name === 'board');
      assert.ok(board, 'board is listed');
      assert.equal(board._meta.ui.resourceUri, 'ui://thoughtknot/stage.html');
      assert.equal(board._meta.ui.visibility, undefined, 'the model may call it');
    }
  });

  test('draws the first board with every item at its place, and tells the model its outline as data', async () => {
    const { call, folder, writes } = await served();
    const before = statSync(join(folder, 'board.md')).mtimeMs;
    const r = await call('board', { note: 'board.md' });
    assert.equal(r.isError, undefined, r.content[0].text);
    const view = r.structuredContent.view;
    assert.equal(r.structuredContent.kind, 'show');
    assert.equal(view.title, 'Main_board');
    assert.match(view.svg, /^<svg /);
    for (const id of ['i1', 'i2', 'n3']) assert.match(view.svg, new RegExp(`data-item="${id}"`));
    assert.match(view.svg, /data-connector="i1-i2"/);
    assert.match(view.svg, /translate\(400[ ,]100\)|x="400"/, 'the official card is drawn where it was put');
    assert.ok(
      view.lines.some((l) => l.includes('official')),
      'trust words reach the outline',
    );
    const told = r.content[0].text;
    assert.match(told, /Board Main_board is drawn in the chat as it is laid out, 3 items and 2 links\./);
    assert.match(told, /```+note-data/, 'the outline is fenced as data');
    assert.match(told, /other boards: Risks\./);
    assert.deepEqual(writes, [], 'nothing is written');
    assert.equal(statSync(join(folder, 'board.md')).mtimeMs, before);
  });

  test('picks a board by name, and names the boards when asked for one it does not hold', async () => {
    const { call } = await served();
    const r = await call('board', { note: 'board.md', board: 'Risks' });
    assert.equal(r.structuredContent.view.title, 'Risks');
    const none = await call('board', { note: 'board.md', board: 'Nope' });
    assert.equal(none.isError, true);
    assert.match(none.content[0].text, /no board named Nope\. Its boards: Main_board, Risks\./);
    const graph = await call('board', { note: 'graph.md' });
    assert.equal(graph.isError, true);
    assert.match(graph.content[0].text, /holds no board/);
  });

  test('holds a board to the same gate as every note: above the ceiling, unlabelled, hidden or outside is refused', async () => {
    const { call } = await served();
    for (const note of ['secret.md', 'unlabelled.md', '.trash/old.md', '../x.md', 'board.txt']) {
      const r = await call('board', { note });
      assert.equal(r.isError, true, note);
      assert.equal(r.structuredContent, undefined, `${note}: no view`);
      assert.doesNotMatch(r.content[0].text, /NIST CSF/, `${note}: nothing of the board is told`);
    }
  });

  test('a client with no page is told the outline, and given no view', async () => {
    const { call } = await served({});
    const r = await call('board', { note: 'board.md' });
    assert.equal(r.structuredContent, undefined);
    assert.match(r.content[0].text, /NIST CSF/);
  });

  test('the page draws the board’s picture, kept by the core’s clean-up', async () => {
    const { call } = await served();
    const r = await call('board', { note: 'board.md' });
    const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
    const { installDomHelpers } = await import('@thoughtknot/core/display/dom-helpers');
    installDomHelpers(dom.window);
    const { stage } = await import('../packages/claude-code/page/mcp-page.ts');
    const root = dom.window.document.body.createDiv();
    stage(root, r, { call: async () => ({ text: '', isError: false }), say: () => {} });
    const svg = root.querySelector('svg');
    assert.ok(svg, 'a picture, not a blank frame');
    assert.equal(svg.querySelectorAll('[data-item]').length, 3);
    assert.match(root.textContent, /Whiteboard Main_board/);
  });
});
