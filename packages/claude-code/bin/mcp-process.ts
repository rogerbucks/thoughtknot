// The local MCP server's process (editor spec §49, mcp_app_local): `node mcp.mjs <folder>`. It reads JSON-RPC messages,
// one a line, from standard input and writes each answer as one line on standard output. Nothing else is written there.
// - Notes are read only inside the folder named. The person's settings are this device's: settings.json in the mod's
//   data folder, as the mod reads it. A file inside the folder served is never read (gate_settings_per_device). With
//   none, the strictest defaults hold.
// - Writes go to a file beside the note, then move into place.
// - It opens no port and makes no network call. The layout is the core's own Graphviz engine.
import { randomBytes } from 'node:crypto';
import { readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadEngine, PALETTES, word } from '@thoughtknot/core';
import { McpServer } from '../src/mcp-server.ts';
import { safeRead } from '../server/mcp-read.ts';
import { dataFolderFrom, deviceSettingsFile, readDeviceSettings } from '../src/device-settings.ts';

const given = process.argv[2];
if (!given) {
  console.error('Name the folder of notes: node mcp.mjs <folder>');
  process.exit(2);
}
const folder = await realpath(given);
const here = dirname(fileURLToPath(import.meta.url));
const settingsFile = deviceSettingsFile(dataFolderFrom(process.env.CLAUDE_PLUGIN_DATA || undefined, homedir()));
const engine = await loadEngine();

const server = new McpServer({
  folder,
  realPath: (p) => realpath(p),
  // a note is read only if the open file is the one the folder check found (server/mcp-read.ts)
  read: safeRead,
  write: async (p, text) => {
    const temp = `${p}.thoughtknot-${process.pid}`;
    await writeFile(temp, text);
    await rename(temp, p);
  },
  // the device's own settings, never a file in the folder served: a vault cannot set its own gate (device-settings.ts)
  settings: () =>
    readDeviceSettings(settingsFile, folder, { realPath: (p) => realpath(p), read: (p) => readFile(p, 'utf8') }),
  lay: async (dots) => ({ svgs: dots.map((d) => engine.render(d)) }),
  palette: PALETTES.system,
  page: () => readFile(join(here, 'mcp-page.html'), 'utf8'),
  now: () => new Date().toISOString(),
  key: () => randomBytes(24).toString('base64url'),
});

// one answer at a time, in the order the messages came
let turn = Promise.resolve();
createInterface({ input: process.stdin }).on('line', (line) => {
  turn = turn.then(async () => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    // a failure says a reason from the catalogue, never the error's own words, which can hold a real path
    const answer = await server.handle(message).catch(() => ({
      jsonrpc: '2.0',
      id: (message as { id?: unknown }).id ?? null,
      error: { code: -32603, message: word('mcp.failed') },
    }));
    if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
  });
});
