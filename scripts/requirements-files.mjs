// The editor's requirements, kept as one file per section (requirements_split_by_section). Every tool reads them through
// here, joined into the one graph note they always read. So a change touches only its own section's file, and two
// changes to different sections never clash.
//
// requirements/editor/ holds:
// - README.md, the words for people, read first;
// - NN-<title>.md, one per section: the section, its requirements, the tests it proves first, and their links;
// - questions.md, the open questions and what they block;
// - tests.md, any test that proves no requirement yet.
//
// Each part keeps its lines in a `gql-part` block. Every line of the block ends in a comma; the join drops the last.
//
// Usage: node scripts/requirements-files.mjs [--at REF]   prints the joined note, of the working tree or at a commit.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { LIMITS } = createRequire(import.meta.url)('../packages/graph-spec/src/reader/limits.js');

/** The folder the requirements are kept in, one file per section. */
export const REQUIREMENTS_DIR = 'requirements/editor';
/** The one note the requirements were kept in before the split. It must not come back (requirements_split_by_section). */
export const FORMER_NOTE = 'requirements/editor-requirements.md';
/** The graph file they were kept in before they became a note (19 Oct 2026). */
export const FORMER_GRAPH = 'requirements/editor-requirements.gql';
/** The two lines the joined graph opens on. */
export const BANNER = [
  '// graph: editor_requirements · SOURCE',
  "// The editor's requirements graph, the one source: edit it here, in a pull request. A test only moves forward.",
];
/**
 * The most characters one `gql` block of the joined note holds: nine tenths of what the graph reader reads in one block
 * (`block_chars`, GN601). Past it, the join goes on in another block that opens on the banner too. Every block is the
 * same graph. A link in a later block names a thing written in an earlier one by its id, as the reader allows.
 */
export const BLOCK_BUDGET = Math.floor(LIMITS.block_chars * 0.9);
/** The fence a part's lines sit in. It is not a whole graph, so it is not a `gql` block. */
export const PART_FENCE = '```gql-part';
/**
 * The kinds of line, in the order the joined graph holds them, each under its heading. A thing must be written before
 * a link uses it, so the links come last.
 */
export const KINDS = [
  ['Section', '// ── Sections ──'],
  ['Requirement', '// ── Requirements ──'],
  ['Test', '// ── Tests ──'],
  ['Question', '// ── Open questions ──'],
  ['Link', '// ── Links ──'],
];
/** The parts that are not sections, in the order they are joined after the sections. */
const LAST = ['questions.md', 'tests.md'];

/** The order the parts are joined in: the README, then the sections by number, then the questions and loose tests. */
export function partOrder(names) {
  const num = (n) => Number(/^(\d+)-/.exec(n)?.[1] ?? NaN);
  const sections = names.filter((n) => !Number.isNaN(num(n))).sort((a, b) => num(a) - num(b) || a.localeCompare(b));
  const last = LAST.filter((n) => names.includes(n));
  const known = new Set(['README.md', ...sections, ...last]);
  const other = names.filter((n) => !known.has(n));
  if (other.length) throw new Error(`${REQUIREMENTS_DIR} holds files that are not parts: ${other.join(', ')}`);
  return [...(names.includes('README.md') ? ['README.md'] : []), ...sections, ...last];
}

/** The graph lines of one part: those inside its `gql-part` block. */
export function partLines(text, name = 'a part') {
  const lines = text.split('\n');
  const open = lines.indexOf(PART_FENCE);
  if (open < 0) throw new Error(`${name} has no ${PART_FENCE} block`);
  const close = lines.indexOf('```', open + 1);
  if (close < 0) throw new Error(`${name}: its ${PART_FENCE} block is not closed`);
  return lines.slice(open + 1, close).filter((l) => l.trim());
}

/**
 * The one graph note the parts make, the form every reader has always read. It is the README's words, then the graph
 * in `gql` blocks that each open on the banner: one block, until the graph outgrows BLOCK_BUDGET. Together they hold
 * each kind of line under its heading, from every part in order (KINDS). parts is [{name, text}], in any order.
 */
export function joinParts(parts, budget = BLOCK_BUDGET) {
  const byName = new Map(parts.map((p) => [p.name, p.text]));
  const order = partOrder([...byName.keys()]);
  const words = order[0] === 'README.md' ? byName.get('README.md').trimEnd() : '# Editor requirements';
  const kinds = Object.fromEntries(KINDS.map(([kind]) => [kind, []]));
  const kindOf = (l) => (/^\(\w+\)-\[/.test(l) ? 'Link' : (/^\(\w+:(\w+) /.exec(l)?.[1] ?? 'Link'));
  for (const n of order.filter((x) => x !== 'README.md')) {
    let comments = [];
    for (const l of partLines(byName.get(n), n)) {
      if (l.startsWith('//')) comments.push(l);
      else {
        (kinds[kindOf(l)] ?? kinds.Link).push(...comments, l);
        comments = [];
      }
    }
    kinds.Link.push(...comments);
  }
  const lines = KINDS.flatMap(([kind, head]) => (kinds[kind].length ? [head, ...kinds[kind]] : []));
  return `${words}\n\n${toBlocks(lines, budget)
    .map((block) => `\`\`\`gql\n${block.join('\n')}\n\`\`\``)
    .join('\n\n')}\n`;
}

/**
 * The graph's lines in blocks of at most budget characters, each opening on the banner and ending without a comma. A
 * line goes with the comments just above it, so no block opens on a thing cut off from what is said of it.
 */
function toBlocks(lines, budget) {
  const units = [];
  let unit = [];
  for (const l of lines) {
    unit.push(l);
    if (!l.startsWith('//')) {
      units.push(unit);
      unit = [];
    }
  }
  if (unit.length) units.push(unit);
  const size = (ls) => ls.reduce((n, l) => n + l.length + 1, 0);
  const blocks = [];
  let block = [...BANNER];
  for (const u of units) {
    if (block.length > BANNER.length && size(block) + size(u) > budget) {
      blocks.push(block);
      block = [...BANNER];
    }
    block.push(...u);
  }
  blocks.push(block);
  for (const b of blocks) {
    const last = b.findLastIndex((l) => !l.startsWith('//'));
    if (last >= 0) b[last] = b[last].replace(/,\s*$/, '');
  }
  return blocks;
}

/** The parts as kept in a folder of the working tree: [{name, text}]. */
export function readParts(root = ROOT) {
  const dir = join(root, REQUIREMENTS_DIR);
  return readdirSync(dir)
    .filter((n) => n.endsWith('.md'))
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}

/** The requirements as one note, read from the working tree. */
export function readRequirements(root = ROOT) {
  return joinParts(readParts(root));
}

/**
 * The requirements as one note at a commit, or null when it holds none. git(...args) runs git and gives its output; it
 * throws when git fails. A commit from before the split holds the one note, and one from before that the graph file.
 * blobs caches each file's text by its blob, so reading many commits in a row reads each changed file once.
 */
export function requirementsAt(git, ref, blobs = new Map()) {
  let listed = '';
  try {
    listed = git('ls-tree', `${ref}:${REQUIREMENTS_DIR}`);
  } catch {
    listed = '';
  }
  const files = listed
    .split('\n')
    .map((l) => /^\d+ blob ([0-9a-f]+)\t(.+\.md)$/.exec(l))
    .filter(Boolean);
  if (files.length)
    return joinParts(
      files.map(([, blob, name]) => {
        if (!blobs.has(blob)) blobs.set(blob, git('cat-file', 'blob', blob));
        return { name, text: blobs.get(blob) };
      }),
    );
  for (const file of [FORMER_NOTE, FORMER_GRAPH])
    if (git('ls-tree', '--name-only', ref, '--', file).trim()) return git('show', `${ref}:${file}`);
  return null;
}

/** Whether a working tree holds the requirements, in any of their forms. */
export function hasRequirements(root = ROOT) {
  return [REQUIREMENTS_DIR, FORMER_NOTE, FORMER_GRAPH].some((p) => existsSync(join(root, p)));
}

function main(args) {
  const ref = args.includes('--at') ? args[args.indexOf('--at') + 1] : null;
  const git = (...a) =>
    execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
  const text = ref ? requirementsAt(git, ref) : readRequirements(ROOT);
  if (text === null) {
    console.error(`no requirements at ${ref}`);
    return 1;
  }
  process.stdout.write(text);
  return 0;
}

// the exit code is set, not forced, so a long note is written out whole to a pipe
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
