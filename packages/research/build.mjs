// Builds app/index.html, the one-file Claude artifact, from src/. The files in src/js are joined in name order inside
// one closure, with the styles. The standard's text from standard/SKILL.md goes in as JSON, frontmatter dropped. So the app can never carry a standard other than the one in the repository.
// The app's own docs (SPEC.md, spec/, BACKLOG.md, DEVELOPING.md) go in the same way, for its App docs view.
// app/index.html is generated, never committed, so branches never conflict on it. Tests call ensureBuilt() first.
//   node build.mjs          write app/index.html
//   node build.mjs --check  fail if src/ does not build
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');
export const TARGET = join(HERE, 'app', 'index.html');
const SRC_JS = join(SRC, 'js');

/** The standard's text as a JSON string, safe inside a script tag. */
export function standardText() {
  let t = readFileSync(join(HERE, 'standard', 'SKILL.md'), 'utf8');
  if (t.startsWith('---')) t = t.slice(t.indexOf('\n---\n') + 5).replace(/^\n+/, '');
  return JSON.stringify(t).replaceAll('<', '\\u003c');
}

/** The document font for Word and slides, as a script tag: the primary font pdf-fonts.json names, if any. */
export function docFontTag() {
  const primary = JSON.parse(readFileSync(join(HERE, 'pdf-fonts.json'), 'utf8')).primary;
  const json = JSON.stringify({ name: primary?.name || '' }).replaceAll('<', '\\u003c');
  return `<script type="application/json" id="doc-font">${json}</script>`;
}

/** JSON as Python's json.dumps writes it (", " and ": ", non-ASCII escaped), safe inside a script tag. */
const pyJson = (v) =>
  JSON.stringify(v)
    .replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .replaceAll('<', '\\u003c');

/** The app's own spec, to-do list and developer notes, as JSON: [{path, text}] in a fixed order. */
export function appDocs() {
  const spec = readdirSync(join(HERE, 'spec'))
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => `spec/${f}`);
  const paths = ['SPEC.md', ...spec, 'BACKLOG.md', 'DEVELOPING.md'].filter((p) => existsSync(join(HERE, p)));
  const own = ownRequirements();
  const items = paths.map((p) => `{"path": ${pyJson(p)}, "text": ${pyJson(docText(p))}}`);
  if (own) items.splice(1, 0, `{"path": "REQUIREMENTS.md", "text": ${pyJson(own)}}`);
  return `[${items.join(', ')}]`;
}

/** A spec file's `covers` line, from its frontmatter. */
function covers(text) {
  const m = /^---\n(?:.*\n)*?covers: (".*")\n(?:.*\n)*?---\n/.exec(text);
  return m ? JSON.parse(m[1]) : '';
}

/** One doc's text as the app shows it. The spec index and the acceptance tests are built from one file per entry.
 * So parallel work adds a file instead of a row, and never conflicts on a shared table. */
export function docText(path) {
  const text = readFileSync(join(HERE, path), 'utf8');
  if (path === 'SPEC.md') return text.replace('<!-- spec-index -->', () => specIndex());
  if (path === 'spec/09-acceptance-tests.md') return text.replace('<!-- acceptance-tests -->', () => acceptanceTests());
  if (path === 'DEVELOPING.md') return text.replace('<!-- number-registry -->', () => numberRegistry());
  return text;
}

/** The spec index table: number, title and `covers` line of each area file. */
export function specIndex() {
  const rows = readdirSync(join(HERE, 'spec'))
    .filter((f) => /^\d\d-.*\.md$/.test(f))
    .sort()
    .map((f) => {
      const t = readFileSync(join(HERE, 'spec', f), 'utf8');
      const title = (/^# (.+)$/m.exec(t) || [, f])[1];
      return `| ${f.slice(0, 2)} | [${cell(title)}](spec/${f}) | ${cell(covers(t))} |`;
    });
  return ['| # | File | What it covers |', '| --- | --- | --- |', ...rows].join('\n');
}

/** The automated acceptance tests table: one row per file in spec/09-tests, named after its browser scenario. Each
 * file lists what the test proves, one short point per line. */
export function acceptanceTests() {
  const dir = join(HERE, 'spec', '09-tests');
  const rows = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const lines = readFileSync(join(dir, f), 'utf8').split('\n');
      const parts = lines.map((l) => l.replace(/^- /, '').trim()).filter(Boolean);
      return `| ${f.slice(0, -3)} | ${cell(parts.join('; '))} |`;
    });
  return ['| Test | Proves |', '| --- | --- |', ...rows].join('\n');
}

/** The numbers a claim covers: `84a` gives one, `73-75` and `89b-89c` give each number in the range. */
export function claimNumbers(id) {
  const [from, to] = id.split('-');
  if (!to) return [from];
  const [a, b] = [from, to].map((x) => /^(\d\d)([a-z]?)$/.exec(x));
  if (a[2])
    return Array.from(
      { length: b[2].charCodeAt(0) - a[2].charCodeAt(0) + 1 },
      (_, i) => a[1] + String.fromCharCode(a[2].charCodeAt(0) + i),
    );
  return Array.from({ length: Number(b[1]) - Number(a[1]) + 1 }, (_, i) => String(Number(a[1]) + i));
}

/** The number registry: one row per claim file in numbers/. A claim shows as merged once all its modules exist. */
/** Each module's own top-level names, and the names it takes over from other modules by assigning to them. */
export function moduleWraps() {
  const files = readdirSync(SRC_JS)
    .filter((f) => f.endsWith('.js'))
    .sort();
  const text = Object.fromEntries(files.map((f) => [f, readFileSync(join(SRC_JS, f), 'utf8')]));
  const owner = {};
  for (const f of files)
    for (const m of text[f].matchAll(/^(?:function\s+([\w$]+)\s*\(|var\s+([\w$]+)\s*=)/gm)) owner[m[1] || m[2]] ??= f;
  const wraps = {};
  for (const f of files) {
    const names = new Set();
    for (const m of text[f].matchAll(/(?<![\w$.]|var\s)([\w$]+)\s*=(?![=>])\s*(function\b)?/g)) {
      const n = m[1];
      const kept = new RegExp(`=\\s*${n.replaceAll('$', '\\$')}\\s*[;,]`).test(text[f]);
      if (owner[n] && owner[n] !== f && (m[2] || kept)) names.add(n);
    }
    wraps[f] = [...names].sort();
  }
  return wraps;
}

/** The module map: one row per claim file in numbers/, with its files, spec, status and the names it wraps. A claim
 * shows as merged once all its modules exist. */
export function numberRegistry() {
  const files = readdirSync(SRC_JS).filter((f) => f.endsWith('.js'));
  const numOf = (f) => /^(\d\d[a-z]{0,2})-/.exec(f)?.[1];
  const wraps = moduleWraps();
  const rows = readdirSync(join(HERE, 'numbers'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
    .sort((x, y) => x.localeCompare(y, 'en', { numeric: true }))
    .map((id) => {
      const t = readFileSync(join(HERE, 'numbers', `${id}.md`), 'utf8');
      const spec = (/^spec: "(\d\d)"$/m.exec(t) || [, ''])[1];
      const nums = claimNumbers(id);
      const mine = files.filter((f) => nums.includes(numOf(f))).sort();
      const status = mine.length === nums.length ? 'merged' : (/^status: (.+)$/m.exec(t) || [, 'claimed'])[1];
      const text = t
        .replace(/^---\n[\s\S]*?\n---\n/, '')
        .trim()
        .replace(/\.$/, '');
      const wrapped = [...new Set(mine.flatMap((f) => wraps[f]))].sort().join(', ');
      return `| ${id} | ${cell(text)} | ${spec} | ${status} | ${cell(wrapped)} |`;
    });
  const head = '| Number | Module | Spec file | Status | Takes over |';
  return [head, '| --- | --- | --- | --- | --- |', ...rows].join('\n');
}

const REQS = join(HERE, '..', '..', 'requirements', 'editor');
const EDIT = 'https://github.com/rogerbucks/thoughtknot/edit/main/requirements/editor/';
/** The requirement files' lines, every section's: a test of section 81 may sit with a section it proves first. */
const reqsText = () =>
  readdirSync(REQS)
    .filter((n) => n.endsWith('.md'))
    .sort()
    .map((n) => readFileSync(join(REQS, n), 'utf8'))
    .join('\n');
/** The file of section 81, where a change to the app's own requirements is proposed. */
const ownFile = () => readdirSync(REQS).find((n) => n.startsWith('81-'));
const cell = (t) => String(t).replaceAll('|', '\\|');

/** The fields of one GQL record line: {key: text}, with \' read as a quote. */
function fields(body) {
  const out = {};
  for (const m of body.matchAll(/(\w+): (?:'((?:[^'\\]|\\.)*)'|(\d+))/g))
    out[m[1]] = m[2] != null ? m[2].replace(/\\(.)/g, '$1') : m[3];
  return out;
}

/** The app's own requirements (spec section 81) with the tests that prove them and their status, as Markdown. */
export function ownRequirements() {
  if (!existsSync(REQS)) return null;
  const text = reqsText(),
    reqs = [],
    tests = {},
    proved = {};
  for (const m of text.matchAll(/^\((\w+):Requirement \{(.*)\}\),?$/gm)) {
    const f = fields(m[2]);
    if (f.section === '81') reqs.push({ id: m[1], ...f });
  }
  for (const m of text.matchAll(/^\((\w+):Test \{(.*)\}\),?$/gm)) tests[m[1]] = fields(m[2]);
  for (const m of text.matchAll(/^\((\w+)\)-\[:PROVED_BY\]->\((\w+)\),?$/gm)) (proved[m[1]] ||= []).push(m[2]);
  const rows = reqs.map((r) => {
    const ts = (proved[r.id] || []).filter((t) => tests[t]);
    const status = ts.length ? ts.map((t) => tests[t].status || 'unknown').join(', ') : 'no test yet';
    const by = ts.length ? ts.map((t) => `\`${t}\`: ${tests[t].proves}`).join('; ') : '';
    return `| \`${r.id}\` | ${r.level || ''} | ${cell(r.rule || '')} | ${cell(by)} | ${status} |`;
  });
  return [
    '# Requirements',
    '',
    "ThoughtKnot's own requirements for this app (spec section 81), each with the tests that prove it and their status.",
    `They come from the repository at build time. To change one, propose an edit on GitHub: [edit the requirements](${EDIT}${ownFile()}).`,
    '',
    '| Requirement | Level | Rule | Proved by | Status |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

/** The whole app page, as src/ builds it. */
/** The app's script: every file in src/js, joined in name order. They share one closure, so a name declared twice
 * silently replaces the first; the app tests lint this joined text to catch that. */
export function appScript() {
  const files = readdirSync(SRC_JS)
    .filter((f) => f.endsWith('.js'))
    .sort();
  return files.map((f) => readFileSync(join(SRC_JS, f), 'utf8').replace(/\n+$/, '')).join('\n');
}

/** The screen fonts in src/fonts/ as @font-face rules with the files inside, so the page loads no font from elsewhere.
 * ui-font-pack.mjs makes those files from the pins in ui-fonts.json. */
export function fontFaces() {
  const pins = JSON.parse(readFileSync(join(HERE, 'ui-fonts.json'), 'utf8'));
  return pins.fonts
    .flatMap((f) =>
      f.weights.map((w) => {
        const b64 = readFileSync(join(SRC, 'fonts', `${f.id}-${w}.ttf`)).toString('base64');
        return `@font-face{font-family:"${f.family}";font-weight:${w};font-style:normal;font-display:swap;src:url(data:font/ttf;base64,${b64}) format("truetype")}`;
      }),
    )
    .join('\n');
}

export function build() {
  const js = appScript();
  const shell = readFileSync(join(SRC, 'shell.html'), 'utf8');
  for (const mark of ['/*@CSS@*/', '<!--@STANDARD@-->', '<!--@DOCS@-->', '/*@JS@*/'])
    if (shell.split(mark).length !== 2) throw new Error(`shell.html must hold ${mark} once`);
  // Styles live in src/css, one file per area or module, joined in name order: the 00- base files first.
  const sheets = readdirSync(join(SRC, 'css'))
    .filter((f) => f.endsWith('.css'))
    .sort();
  const css = fontFaces() + '\n' + sheets.map((f) => readFileSync(join(SRC, 'css', f), 'utf8')).join('');
  const std = `<script type="application/json" id="standard-text">${standardText()}</script>${docFontTag()}`;
  return shell
    .replace('/*@CSS@*/', () => css)
    .replace('<!--@STANDARD@-->', () => std)
    .replace('<!--@DOCS@-->', () => `<script type="application/json" id="app-docs">${appDocs()}</script>`)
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
