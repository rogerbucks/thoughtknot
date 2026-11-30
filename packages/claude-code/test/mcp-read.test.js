// The MCP server reads a note only where its check found it (editor spec §77, host_opens_no_hidden_note). The check
// settles the note's links and finds it inside the folder. A folder on the way could then be swapped for a link to
// somewhere else before the read. The process's read opens the file first. Then it makes sure the open file is the
// one at that path, with no link on the way. So a swap between the check and the read is refused, never read.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PALETTES } from '@thoughtknot/core';
import { McpServer } from '../src/mcp-server.ts';
import { safeRead } from '../server/mcp-read.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const NOTE = (name) =>
  `---\nclassification: Public\n---\n# Reader\n\n\`\`\`gql\n// graph: reader\n(question:Question {name: '${name}'})\n\`\`\`\n`;
const SETTINGS = {
  classifications: ['Public', 'Internal'],
  aiUnlabelled: 'Internal',
  aiModels: [{ name: 'Claude', purpose: '', ceiling: 'Public', endpoint: '', model: '', keyName: '' }],
};

/** A served folder with `notes/n.md`, and a folder outside it holding a note of the same name. */
async function setUp() {
  const base = await realpath(mkdtempSync(join(tmpdir(), 'mcp-read-')));
  after(() => rmSync(base, { recursive: true, force: true }));
  const top = join(base, 'served');
  mkdirSync(join(top, 'notes'), { recursive: true });
  mkdirSync(join(base, 'away'));
  writeFileSync(join(top, 'notes', 'n.md'), NOTE('Inside'));
  writeFileSync(join(base, 'away', 'n.md'), NOTE('Outside'));
  /** Swaps the served `notes` folder for a link to the folder outside. */
  const swap = () => {
    renameSync(join(top, 'notes'), join(base, 'kept'));
    symlinkSync(join(base, 'away'), join(top, 'notes'));
  };
  return { top, swap };
}

describe('a swap between the check and the read does not escape the folder (host_opens_no_hidden_note)', () => {
  test('a folder swapped for a link after its path was settled is refused, never read', async () => {
    const { top, swap } = await setUp();
    const settled = await realpath(join(top, 'notes', 'n.md'));
    assert.match(await safeRead(settled), /Inside/);
    swap();
    await assert.rejects(() => safeRead(settled));
  });

  test('through the server, the race reads nothing from outside', async () => {
    const { top, swap } = await setUp();
    const server = new McpServer({
      folder: top,
      // the check settles the path, then the swap lands before the read
      realPath: async (p) => {
        const real = await realpath(p);
        swap();
        return real;
      },
      read: safeRead,
      write: async (p, t) => writeFileSync(p, t),
      settings: async () => SETTINGS,
      lay: async (dots) => ({ svgs: dots.map(() => '<svg width="1" height="1"></svg>') }),
      palette: PALETTES.system,
      page: async () => '<!doctype html><p>page</p>',
      now: () => '2026-12-01T09:00:00Z',
      key: () => 'key-abcdefghijklmnopqrstuvwx',
    });
    const answer = await server
      .handle({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'show', arguments: { note: 'notes/n.md' } },
      })
      .catch((err) => ({ failed: String(err) }));
    assert.doesNotMatch(JSON.stringify(answer), /Outside/);
  });

  test('the MCP process reads through it', () => {
    const process = readFileSync(join(HERE, '..', 'bin', 'mcp-process.ts'), 'utf8');
    assert.match(process, /read: safeRead/);
  });
});
