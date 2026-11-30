// The plug-ins from outside on the browser page (spec §54, plugin_outside_page; API-10). The page turns none on. It runs
// only the ones the person turned on on this device, and only while each file is the one they turned on:
// - which are on comes from the device's own settings, which the mod hands the server. Each is a file's name and its
//   SHA-256 when it was turned on (device-settings.ts, gate_settings_per_device). A list in the vault,
//   in any hidden folder, turns none on: a vault is shared, synced and cloned;
// - each file is read from the vault folder `ThoughtKnot plug-ins` and checked as Obsidian checks it. A file that
//   changed since, or that the core refuses, is left out, and the page says why;
// - each is served at `/plugins/<its SHA-256>.js`: the start that seals the worker, then the file. The page starts a
//   worker from it. Its policy allows no connection and no other script, so the browser holds it off the network too.
// All of it is read once, as the server starts, and kept in memory, as the page's own files are.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { outsideBody, outsideProblem, word } from '@thoughtknot/core';
import type { ApiHandler } from './start-server.ts';
import type { PageFile } from './page-assets.ts';

/** The vault folder plug-in files are kept in, as the Obsidian host names it. */
export const OUTSIDE_FOLDER = 'ThoughtKnot plug-ins';

/** Where the Obsidian plugin keeps its settings, from Obsidian's configuration folder in the vault. */
export const PLUGIN_DATA = join('plugins', 'thoughtknot', 'data.json');

/** A plug-in worker's policy: its own script and nothing else. No connection, no image, no other script. */
export const PLUGIN_CSP = "default-src 'none'; script-src 'self'";

/** A plug-in the page runs: its file's name and its SHA-256, which is its path. Or one left out, and why. */
export type PagePlugin = { name: string; sha: string } | { name: string; why: string };

/** What the server serves of the plug-ins: the list the page is told, and the files by their paths. */
export interface PagePlugins {
  list: PagePlugin[];
  files: Map<string, PageFile>;
}

/** The path a plug-in is served at. */
export const pluginPath = (sha: string): string => `/plugins/${sha}.js`;

/**
 * The plug-ins turned on on this device (`onHere`, from the device's settings) whose files are in the vault at `vault`.
 * Each is served after `start`, the sealing start the build made. With no start, none is served. A name that is not a
 * plain file name in the folder is never read. Nothing in the vault turns one on, so its settings are not read here.
 */
export async function pagePlugins(
  vault: string,
  start: string | null,
  onHere: readonly [string, string][] = [],
): Promise<PagePlugins> {
  const list: PagePlugin[] = [];
  const files = new Map<string, PageFile>();
  for (const [name, sha] of onHere) {
    if (!/^[\w][\w.-]*\.js$/.test(name)) {
      list.push({ name, why: word('server.plugin-name') });
      continue;
    }
    const code = await readFile(join(vault, OUTSIDE_FOLDER, name), 'utf8').catch(() => null);
    const problem = code === null ? word('server.plugin-gone') : outsideProblem(code);
    if (problem || code === null) {
      list.push({ name, why: problem ?? '' });
      continue;
    }
    if (createHash('sha256').update(code).digest('hex') !== sha) {
      list.push({ name, why: word('server.plugin-changed') });
      continue;
    }
    if (start === null) {
      list.push({ name, why: word('server.plugin-no-start') });
      continue;
    }
    list.push({ name, sha });
    const body = Buffer.from(`const thoughtknotServe = (${start})(self);\n${outsideBody(code)}`);
    files.set(pluginPath(sha), { type: 'text/javascript; charset=utf-8', body, csp: PLUGIN_CSP });
  }
  return { list, files };
}

/** `inner`, with `plugins` answered here, read only: the plug-ins the page runs, and those left out. */
export function withPlugins(list: readonly PagePlugin[], inner: ApiHandler): ApiHandler {
  return (request) => {
    if (request.path !== 'plugins') return inner(request);
    if (request.method !== 'GET') return { status: 405, text: word('server.plugins-read-only') };
    return {
      status: 200,
      text: JSON.stringify({ plugins: list }),
      headers: { 'content-type': 'application/json; charset=utf-8' },
    };
  };
}
