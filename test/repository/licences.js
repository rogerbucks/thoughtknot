// Licence helpers for the licence tests. They hold the allow-list, a reader of SPDX
// licence expressions, and the bundled packages and build tools as the
// lockfile records them. Test code only.
import { readJSON } from './repo.js';

// Compatible with distributing the plugin under MPL-2.0 (spec §13, Licence).
const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'Zlib']);
// Allowed for one component each and no other. Graphviz: weak copyleft at the file level, distributed unmodified with
// its notice and a link to its source. SQLite: public domain, with its blessing in place of a licence (spec §20,
// Roger, 20 Oct 2026).
// The research app's accessible PDF (spec/33; Roger, 21 Dec 2026): the Noto fonts under the font licence, HarfBuzz under
// its Old MIT wording, and Emscripten's public-domain allocator. The app's screen fonts (Roger, 21 Dec 2026): Noto Sans
// and Bricolage Grotesque, built into the page so it loads no font from elsewhere. Arbux type (ES§44, arbux_type): Roger's
// own Arbux fonts, carried in the Obsidian plug-in's main.js.
const ALLOWED_FOR = {
  'EPL-2.0': new Set(['Graphviz']),
  blessing: new Set(['SQLite']),
  'OFL-1.1': new Set(['Noto fonts', 'Bricolage Grotesque', 'Arbux fonts']),
  'MIT-Modern-Variant': new Set(['HarfBuzz']),
  'CC0-1.0': new Set(['emscripten-dlmalloc']),
};
// Exceptions that only widen what a licence permits.
const PERMISSIVE_EXCEPTIONS = new Set(['LLVM-exception']);

/** Splits an SPDX expression into tokens: ids, AND, OR, WITH and brackets. */
const tokens = (expr) => expr.replace(/[()]/g, ' $& ').trim().split(/\s+/);

/**
 * True when an SPDX licence expression is on the allow-list. OR needs one
 * allowed side, AND needs both. `component` names what carries the licence,
 * for licences allowed for one component alone.
 */
export function licenceAllowed(expr, component) {
  if (typeof expr !== 'string' || !expr.trim()) return false;
  const ts = tokens(expr);
  let i = 0;
  const leaf = (id) => ALLOWED.has(id) || Boolean(component && ALLOWED_FOR[id]?.has(component));
  const primary = () => {
    if (ts[i] === '(') {
      i++;
      const v = or();
      i++; // ')'
      return v;
    }
    const id = ts[i++];
    if (ts[i] === 'WITH') {
      i++;
      return leaf(id) && PERMISSIVE_EXCEPTIONS.has(ts[i++]);
    }
    return leaf(id);
  };
  const and = () => {
    let v = primary();
    while (ts[i] === 'AND') {
      i++;
      v = primary() && v;
    }
    return v;
  };
  const or = () => {
    let v = and();
    while (ts[i] === 'OR') {
      i++;
      v = and() || v;
    }
    return v;
  };
  const result = or();
  return i === ts.length && result;
}

const WASM_MAGIC = Buffer.from([0, 0x61, 0x73, 0x6d]);
/** True when a file is WebAssembly, or carries it inlined as base64. */
export const carriesWasm = (name, content) =>
  name.endsWith('.wasm') || content.subarray(0, 4).equals(WASM_MAGIC) || content.includes('AGFzbQ');

const lockEntries = () =>
  Object.entries(readJSON('package-lock.json').packages)
    .filter(([key, v]) => key.includes('node_modules/') && !v.link)
    .map(([key, v]) => ({
      name: key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length),
      version: v.version,
      licence: v.license,
      dev: Boolean(v.dev),
    }));

/** Packages that can reach a release: everything the lockfile does not mark dev. */
export const bundledPackages = () => lockEntries().filter((p) => !p.dev);

/**
 * The record of bundled package `p` in `packages` (licences/bundled.json). It is the one for its exact version, or else
 * one for every version of its major release. That one is kept only for a package with nothing compiled inside it, and
 * names the licence file it ships (`licenceFile`). So a patch or minor bump lands while that file stays as recorded.
 */
export function recordOf(packages, p) {
  const exact = packages[`${p.name}@${p.version}`];
  if (exact) return exact;
  const major = packages[`${p.name}@${String(p.version).split('.')[0]}`];
  return major && major.inside.length === 0 && major.licenceFile ? major : undefined;
}

/** Packages used only to build, test and lint. */
export const buildTools = () => lockEntries().filter((p) => p.dev);

/** Every package the lockfile holds, dev or not: what can be in node_modules. */
export const lockedNames = () => lockEntries().map((p) => p.name);

/**
 * What is wrong with the allowance for GPL tools that run in CI alone (spec §13, build_tool_licences), in `record`
 * (licences/bundled.json). Each must be a GPL tool, with where its licence is stated, how it is installed, the jobs
 * that install it and why. None may be:
 * - a package the lockfile holds (`locked`: so nothing in node_modules, dev or not);
 * - a bundled package;
 * - anything a bundled package carries inside it.
 * Names are compared in any case.
 */
export function ciOnlyProblems(record, locked) {
  const lower = (s) => String(s).toLowerCase();
  const shipped = new Set(
    Object.entries(record.packages ?? {})
      .flatMap(([key, p]) => [key.slice(0, key.lastIndexOf('@')), ...(p.inside ?? []).map((c) => c.name)])
      .map(lower),
  );
  const installed = new Set(locked.map(lower));
  return Object.entries(record.ciOnlyTools?.tools ?? {}).flatMap(([name, t]) => {
    const found = [];
    if (!/^(?:A|L)?GPL-/.test(t.licence ?? '')) found.push(`${name}: the allowance is for GPL tools, not ${t.licence}`);
    if (!/^https:\/\//.test(t.licenceSource ?? '')) found.push(`${name}: where its licence is stated`);
    if (!t.reason?.trim()) found.push(`${name}: why it is needed`);
    const installedInCi = /apt-get install/.test(t.installedBy ?? '') && t.jobs?.length > 0;
    if (!installedInCi) found.push(`${name}: how and where CI installs it`);
    if (installed.has(lower(name))) found.push(`${name}: in the lockfile, so in node_modules, never CI alone`);
    if (shipped.has(lower(name))) found.push(`${name}: bundled, or inside what is bundled, so shipped`);
    return found;
  });
}

/**
 * What is wrong with the allowance for the desktop app's Linux libraries (`desktopBuildLibraries`), as a list of faults:
 * - a library with no licence, a GPL licence, or no source for it;
 * - one with no reason;
 * - the allowance naming no job, or a job of ordinary CI or of a release;
 * - one the lockfile holds, or one that is bundled or inside what is bundled.
 */
export function desktopLibraryProblems(record, locked) {
  const allowance = record.desktopBuildLibraries;
  if (!allowance) return [];
  const lower = (s) => String(s).toLowerCase();
  const shipped = new Set(
    Object.entries(record.packages ?? {})
      .flatMap(([key, p]) => [key.slice(0, key.lastIndexOf('@')), ...(p.inside ?? []).map((c) => c.name)])
      .map(lower),
  );
  const installed = new Set(locked.map(lower));
  const found = [];
  if (!/^desktop-app\.yml \S+$/.test(allowance.job ?? ''))
    found.push(`the allowance names a job of desktop-app.yml alone`);
  for (const [name, l] of Object.entries(allowance.libraries ?? {})) {
    if (!l.licence || /^(?:A)?GPL-/.test(l.licence)) found.push(`${name}: a GPL licence, or none: ${l.licence}`);
    if (!/^https:\/\//.test(l.licenceSource ?? '')) found.push(`${name}: where its licence is stated`);
    if (!l.reason?.trim()) found.push(`${name}: why it is needed`);
    if (installed.has(lower(name))) found.push(`${name}: in the lockfile, so in node_modules`);
    if (shipped.has(lower(name))) found.push(`${name}: bundled, or inside what is bundled, so shipped`);
  }
  return found;
}

/**
 * Each package a workflow's job installs with apt or apt-get. It is keyed as `<file> <job>`, against the package's
 * name and whether its line asks for no recommended packages. It reads `apt install x`, `apt-get -y install a b`, and
 * flags anywhere among the names.
 */
export function aptInstalls(file, jobLines) {
  const out = [];
  for (const [job, lines] of Object.entries(jobLines))
    for (const m of lines.join('\n').matchAll(/\bapt(?:-get)?((?:\s+-\S+)*)\s+install\b([^\n&|;]*)/g)) {
      const words = `${m[1]} ${m[2]}`.trim().split(/\s+/);
      const bare = words.includes('--no-install-recommends');
      // a package, pinned to a version or not (`valgrind=1:3.24.0-3`); a line's continuation (`\`) is no package
      const packages = m[2].trim().split(/\s+/);
      for (const word of packages.filter((w) => /^[a-z0-9][a-z0-9.+-]*(=\S+)?$/.test(w)))
        out.push({ job: `${file} ${job}`, name: word.split('=')[0], bare });
    }
  return out;
}
