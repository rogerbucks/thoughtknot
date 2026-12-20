// A host that cannot prove a person's own press writes a model's change only as a waiting proposal. It offers the
// person-only tools only to a client that shows the person's page (editor spec §77, outside_write_needs_press).
// - The MCP server lists `decide`, `answer` and `keep` only to a client that draws MCP Apps' pages. It says so at
//   initialize. Only it is handed a key. Any other is refused them with the reason (H-26).
// - The Cowork script writes an approved edit as a waiting proposal beside the graph, never into it. A note the gate
//   would ask about is refused, as no digest the model passes back is the person's yes (H-19).
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gqlBlocks, PALETTES, readNote, sha256 } from '@thoughtknot/core';
import { KEY_META, McpServer, PAGE_TYPE } from '../packages/claude-code/src/mcp-server.ts';
import { apply, clear, propose } from '../packages/cowork/src/cowork.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const COWORK = join(ROOT, 'packages/cowork/bin/thoughtknot.ts');
const READER = `// graph: reader
(question:Question {name: 'Which device?'}),
(large_reader:Option {name: 'Large reader'}),
(small_reader:Option {name: 'Small reader'}),
(large_reader)-[:ANSWERS]->(question),
(small_reader)-[:ANSWERS]->(question)`;
const noteAt = (level) => `---\nclassification: ${level}\n---\n# Reader\n\n\`\`\`gql\n${READER}\n\`\`\`\n`;
const SVG = '<svg width="10" height="10"><g id="node1" class="node"><ellipse/></g></svg>';
const SETTINGS = {
  classifications: ['Public', 'Internal', 'Confidential', 'Restricted'],
  aiUnlabelled: 'Restricted',
  aiModels: [{ name: 'Claude', purpose: '', ceiling: 'Internal', endpoint: '', model: '', keyName: '' }],
};
const ASK = {
  question: 'Which reader?',
  options: [
    { label: 'Large', things: ['large_reader'] },
    { label: 'Small', things: ['small_reader'] },
  ],
};
/** What a client that draws MCP Apps' pages declares at initialize. */
const SHOWS_PAGE = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [PAGE_TYPE] } } };

/** A folder with one note, and the server over it after `capabilities` were declared at initialize. */
async function served(capabilities) {
  const folder = mkdtempSync(join(tmpdir(), 'outside-press-'));
  after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'reader.md'), noteAt('Public'));
  const server = new McpServer({
    folder: await realpath(folder),
    realPath: (p) => realpath(p),
    read: async (p) => readFileSync(p, 'utf8'),
    write: async (p, t) => writeFileSync(p, t),
    settings: async () => SETTINGS,
    lay: async (dots) => ({ svgs: dots.map(() => SVG) }),
    palette: PALETTES.system,
    page: async () => '<!doctype html><p>page</p>',
    now: () => '2026-11-30T09:00:00Z',
    key: () => 'key-abcdefghijklmnopqrstuvwx',
  });
  let id = 0;
  const send = async (method, params) => (await server.handle({ jsonrpc: '2.0', id: ++id, method, params })).result;
  await send('initialize', { protocolVersion: '2025-06-18', ...(capabilities ? { capabilities } : {}) });
  const call = (name, args) => send('tools/call', { name, arguments: args });
  return { folder, send, call };
}

describe('the MCP server offers the person-only tools only to a client that shows the page (H-26)', () => {
  test('a client that shows no page is listed show, present and board only', async () => {
    for (const caps of [undefined, {}, { extensions: {} }, { extensions: { 'io.modelcontextprotocol/ui': {} } }]) {
      const { send } = await served(caps);
      const { tools } = await send('tools/list', {});
      assert.deepEqual(
        tools.map((t) => t.name),
        ['show', 'present', 'board'],
        JSON.stringify(caps),
      );
    }
  });

  test('to such a client, decide, answer and keep are refused with the reason, and nothing is written', async () => {
    const { call, folder } = await served(undefined);
    const before = readFileSync(join(folder, 'reader.md'), 'utf8');
    for (const [name, args] of [
      ['decide', { note: 'reader.md', ...ASK }],
      ['answer', { key: 'key-abcdefghijklmnopqrstuvwx', picked: 0 }],
      ['keep', { key: 'key-abcdefghijklmnopqrstuvwx' }],
    ]) {
      const r = await call(name, args);
      assert.equal(r.isError, true, name);
      assert.match(r.content[0].text, /page/, name);
    }
    const p = await call('present', { note: 'reader.md', steps: [{ things: ['question'], caption: 'Q' }] });
    assert.equal(p.isError, undefined);
    assert.equal(p._meta?.[KEY_META], undefined, 'no key is handed to a client with no page');
    assert.equal(readFileSync(join(folder, 'reader.md'), 'utf8'), before);
  });

  test('a client that shows the page is offered all six, and its page may answer', async () => {
    const { send, call } = await served(SHOWS_PAGE);
    const { tools } = await send('tools/list', {});
    assert.deepEqual(
      tools.map((t) => t.name),
      ['show', 'present', 'decide', 'board', 'answer', 'keep'],
    );
    const d = await call('decide', { note: 'reader.md', ...ASK });
    assert.equal(typeof d._meta[KEY_META], 'string');
    assert.equal((await call('answer', { key: d._meta[KEY_META], picked: 0 })).isError, undefined);
  });
});

describe('the Cowork script writes an approved edit only as a waiting proposal (H-19)', () => {
  const open = noteAt('Public');
  const ask = { do: 'rename', thing: 'large_reader', text: 'Big e-ink reader' };

  test('apply leaves the graph as it was and writes a change set beside it, from the script', () => {
    const made = propose(open, ask);
    const done = apply(open, ask, made.approve);
    assert.ok('write' in done, JSON.stringify(done));
    const blocks = gqlBlocks(done.write).map((b) => b.text);
    assert.equal(blocks[0], READER, 'the graph is unchanged');
    const set = blocks.find((b) => /CHANGE SET/.test(b.split('\n')[0]));
    assert.ok(set, `a change set is written: ${blocks.join('\n---\n')}`);
    assert.match(set, /Big e-ink reader/);
    assert.match(set, /Cowork/, 'who proposed it is the script, never a name the model sent');
    assert.match(done.said, /waiting proposal/);
    assert.equal(readNote(blocks).world.reader.nodes.get('large_reader')[1].name, 'Large reader');
  });

  test('the command line writes the proposal, never the edit, into the note', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cowork-press-'));
    try {
      const file = join(dir, 'note.md');
      writeFileSync(file, open);
      const run = (...args) =>
        JSON.parse(execFileSync(process.execPath, [COWORK, args[0], file, ...args.slice(1)], { encoding: 'utf8' }));
      const proposed = run('propose', '--edit', JSON.stringify(ask));
      const done = run('apply', '--edit', JSON.stringify(ask), '--approve', proposed.approve);
      assert.equal(done.written, true);
      const now = readFileSync(file, 'utf8');
      assert.notEqual(now, proposed.after ?? propose(open, ask).after, 'the edit is not written into the graph');
      assert.equal(gqlBlocks(now)[0].text, READER);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a note the gate would ask about is refused, and no yes the model passes back opens it', () => {
    const note = noteAt('Internal');
    const got = clear(note);
    assert.equal(got.open, false);
    assert.ok('refuse' in got && !('digest' in got), JSON.stringify(got));
    assert.equal(clear(note, {}, sha256(note)).open, false, 'a digest handed back is no yes');
    const dir = mkdtempSync(join(tmpdir(), 'cowork-confirm-'));
    try {
      writeFileSync(join(dir, 'note.md'), note);
      let said = '';
      try {
        execFileSync(process.execPath, [COWORK, 'read', join(dir, 'note.md'), '--confirm', sha256(note)], {
          encoding: 'utf8',
          stdio: 'pipe',
        });
      } catch (err) {
        said = err.stdout;
      }
      assert.match(JSON.parse(said).error, /--confirm/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
