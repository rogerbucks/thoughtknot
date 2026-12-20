// Builds app/index.html, the one-file Claude artifact, from src/. The files in src/js are joined in name order inside
// one closure, with the styles. The standard's text from standard/SKILL.md goes in as JSON, frontmatter dropped. So the app can never carry a standard other than the one in the repository.
// app/index.html is generated, never committed, so branches never conflict on it. Tests call ensureBuilt() first.
//   node build.mjs          write app/index.html
//   node build.mjs --check  fail if src/ does not build
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');
export const TARGET = join(HERE, 'app', 'index.html');

/** The standard's text as a JSON string, safe inside a script tag. */
export function standardText() {
  let t = readFileSync(join(HERE, 'standard', 'SKILL.md'), 'utf8');
  if (t.startsWith('---')) t = t.slice(t.indexOf('\n---\n') + 5).replace(/^\n+/, '');
  return JSON.stringify(t).replaceAll('<', '\\u003c');
}

/** The whole app page, as src/ builds it. */
export function build() {
  const dir = join(SRC, 'js');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .sort();
  const js = files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\n+$/, '')).join('\n');
  const shell = readFileSync(join(SRC, 'shell.html'), 'utf8');
  for (const mark of ['/*@CSS@*/', '<!--@STANDARD@-->', '/*@JS@*/'])
    if (shell.split(mark).length !== 2) throw new Error(`shell.html must hold ${mark} once`);
  const css = readFileSync(join(SRC, 'styles.css'), 'utf8');
  const std = `<script type="application/json" id="standard-text">${standardText()}</script>`;
  return shell
    .replace('/*@CSS@*/', () => css)
    .replace('<!--@STANDARD@-->', () => std)
    .replace('/*@JS@*/', () => js);
}

/** Writes app/index.html when it is missing or stale, and returns its path. The write goes through a temporary file
 * and a rename, so a test in another process never reads half a page. */
export function ensureBuilt() {
  const out = build();
  if (existsSync(TARGET) && readFileSync(TARGET, 'utf8') === out) return TARGET;
  mkdirSync(dirname(TARGET), { recursive: true });
  const tmp = `${TARGET}.${process.pid}.tmp`;
  writeFileSync(tmp, out);
  renameSync(tmp, TARGET);
  return TARGET;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    console.log(`src/ builds (${Buffer.byteLength(build())} bytes)`);
  } else {
    ensureBuilt();
    console.log(`wrote app/index.html (${Buffer.byteLength(readFileSync(TARGET))} bytes)`);
  }
}
