// An outside host refuses to open a note in the vault's config folder or any hidden folder, with the reason. That is
// editor spec §77, host_opens_no_hidden_note. The MCP server serves a folder. It never opens a note in `.obsidian`,
// `.trash`, or any folder or file whose name starts with a dot. That holds as written, and once a link is settled. A
// plain note still opens.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PALETTES } from '@thoughtknot/core';
import { McpServer } from '../src/mcp-server.ts';

const NOTE =
  "---\nclassification: Public\n---\n# Reader\n\n```gql\n// graph: reader\n(question:Question {name: 'Which device?'})\n```\n";
const SETTINGS = {
  classifications: ['Public', 'Internal'],
  aiUnlabelled: 'Internal',
  aiModels: [{ name: 'Claude', purpose: '', ceiling: 'Public', endpoint: '', model: '', keyName: '' }],
};

/** A folder holding the same note at each of `paths`, and the server over it. */
async function served(paths) {
  const top = await realpath(mkdtempSync(join(tmpdir(), 'mcp-hidden-')));
  after(() => rmSync(top, { recursive: true, force: true }));
  for (const p of paths) {
    mkdirSync(dirname(join(top, p)), { recursive: true });
    writeFileSync(join(top, p), NOTE);
  }
  const server = new McpServer({
    folder: top,
    realPath: (p) => realpath(p),
    read: async (p) => readFileSync(p, 'utf8'),
    write: async (p, t) => writeFileSync(p, t),
    settings: async () => SETTINGS,
    lay: async (dots) => ({ svgs: dots.map(() => '<svg width="1" height="1"></svg>') }),
    palette: PALETTES.system,
    page: async () => '<!doctype html><p>page</p>',
    now: () => '2026-11-30T09:00:00Z',
    key: () => 'key-abcdefghijklmnopqrstuvwx',
  });
  let id = 0;
  const show = async (note) =>
    (
      await server.handle({
        jsonrpc: '2.0',
        id: ++id,
        method: 'tools/call',
        params: { name: 'show', arguments: { note } },
      })
    ).result;
  return { top, server, show };
}

const HIDDEN = ['.obsidian/x.md', '.trash/x.md', 'notes/.hidden/x.md', '.x.md', 'notes/../.obsidian/x.md'];

describe('the MCP server never opens a note in a hidden folder (host_opens_no_hidden_note)', () => {
  test('a note in the config folder, the trash, any hidden folder, or a hidden file, is refused with the reason', async () => {
    const { show, server } = await served(['.obsidian/x.md', '.trash/x.md', 'notes/.hidden/x.md', '.x.md']);
    for (const note of HIDDEN) {
      const r = await show(note);
      assert.equal(r.isError, true, note);
      assert.match(r.content[0].text, /hidden folder/, note);
      assert.doesNotMatch(r.content[0].text, /Which device/, `${note}: nothing of the note is said`);
      assert.ok('refuse' in (await server.inFolder(note)), note);
    }
  });

  test('a link that looks plain but leads into a hidden folder is refused too', async () => {
    const { top, show } = await served(['.obsidian/x.md']);
    symlinkSync(join(top, '.obsidian/x.md'), join(top, 'plain.md'));
    const r = await show('plain.md');
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /hidden folder/);
  });

  test('a plain note opens, and a folder with a dot inside its name is not hidden', async () => {
    const { show } = await served(['reader.md', 'v1.2/reader.md']);
    for (const note of ['reader.md', 'v1.2/reader.md', './reader.md']) {
      const r = await show(note);
      assert.equal(r.isError, undefined, `${note}: ${JSON.stringify(r)}`);
    }
  });
});
