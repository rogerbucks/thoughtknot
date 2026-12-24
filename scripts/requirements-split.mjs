#!/usr/bin/env node
// Splits the editor's requirements into one file per section (requirements_split_by_section). It runs again cleanly:
// it reads the one note, or the parts already there, and writes every part afresh. So a branch that still edits the
// one note is mended by splitting that note again, never by merging parts by hand.
//
// Usage:
//   node scripts/requirements-split.mjs              re-split the parts in requirements/editor/.
//   node scripts/requirements-split.mjs --from FILE  split a whole note, such as an older copy of the one note.
//
// Each requirement goes with its section, and so do its links. A test goes with the lowest section of the requirements it proves. A
// question and what it blocks go to questions.md. A comment goes with the line after it.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANNER, FORMER_NOTE, KINDS, PART_FENCE, REQUIREMENTS_DIR, readRequirements } from './requirements-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The README the split writes: the words for people that open the joined note. */
export const README = `# Editor requirements

This is the one source of what ThoughtKnot's editor must do. It is a graph kept as one file per section. Every tool
joins the files, in order, into one graph note with one \`gql\` block. The words around the blocks are for people.

- **Change it here**, in a pull request. Add a requirement to its section's file as soon as it is agreed.
- **A test moves forward**, from planned to partial to written. It moves back only when its rule's words change. Each
  written test of the old words is then marked partial in the same change (test_record_follows_rule).
- **Every tool reads these files** through \`scripts/requirements-files.mjs\`. The checks, the slice board, the wiki
  and the GitHub mirror all read the joined graph. Run \`node scripts/check-requirements.mjs\` to check it.
- **A new section** gets its own file, named by its number and title. A test goes in the file of the first requirement
  it proves.
- **Every graph line ends in a comma**, the last one too. The join drops the last.
- **To mend a clash**, run \`node scripts/requirements-split.mjs\`. It writes every file afresh from the joined graph.
`;

// The comments that only head a kind of line in the joined graph. Parts group lines by section, so these are dropped.
const KIND_HEADS = new Set(KINDS.map(([, head]) => head));

/** A file name from a section's number and title: 07-views-and-paths.md. */
export function partName(num, title) {
  const words = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 6)
    .join('-');
  return `${String(num).padStart(2, '0')}-${words}.md`;
}

/** The graph lines of a whole note: those of its blocks, in order, every banner line taken off (the join writes them). */
function noteLines(text) {
  const lines = text.split('\n');
  const body = [];
  let read = 0;
  for (let open = lines.indexOf('```gql'); open >= 0; open = lines.indexOf('```gql', open + 1)) {
    const close = lines.indexOf('```', open + 1);
    if (close < 0) break;
    body.push(...lines.slice(open + 1, close).filter((l) => !BANNER.includes(l)));
    read++;
    open = close;
  }
  if (!read) throw new Error('the note has no closed gql block');
  return body.filter((l) => l.trim() && !KIND_HEADS.has(l.trim()));
}

/** Each line of a whole note given a part: [{name, title, lines}], in the order the join reads them. */
export function splitNote(text) {
  const lines = noteLines(text).map((l) => (l.startsWith('//') || /,\s*$/.test(l) ? l : `${l},`));
  const sections = new Map(); // num -> {name, title}
  const sectionOf = new Map(); // requirement id -> num
  const testOf = new Map(); // test id -> num
  for (const l of lines) {
    const s = /^\((\w+):Section \{num: '(\d+)', title: '((?:[^'\\]|\\.)*)'/.exec(l);
    if (s) sections.set(s[2], { name: partName(s[2], s[3].replace(/\\'/g, "'")), title: s[3].replace(/\\'/g, "'") });
    const r = /^\((\w+):Requirement \{section: '(\d+)'/.exec(l);
    if (r) sectionOf.set(r[1], r[2]);
  }
  for (const l of lines) {
    const p = /^\((\w+)\)-\[:PROVED_BY\]->\((\w+)\)/.exec(l);
    const n = p && sectionOf.get(p[1]);
    if (n && (!testOf.has(p[2]) || Number(n) < Number(testOf.get(p[2])))) testOf.set(p[2], n);
  }
  const partFor = (l) => {
    const node = /^\((\w+):(\w+) \{(?:num|section): '(\d+)'/.exec(l);
    if (node && node[2] === 'Section') return node[3];
    if (node && node[2] === 'Requirement') return node[3];
    const test = /^\((\w+):Test \{/.exec(l);
    if (test) return testOf.get(test[1]) ?? 'tests';
    if (/^\((\w+):Question \{/.test(l) || /-\[:BLOCKS\]->/.test(l)) return 'questions';
    const link = /^\((\w+)\)-\[:(?:PART_OF|PROVED_BY)\]->/.exec(l);
    if (link && sectionOf.has(link[1])) return sectionOf.get(link[1]);
    throw new Error(`no part for this line: ${l.slice(0, 120)}`);
  };
  // each part holds its lines by kind, as the join reads them, so splitting the joined graph again changes nothing
  const rank = (l) => {
    const kind = /^\(\w+\)-\[/.test(l) ? 'Link' : /^\(\w+:(\w+) /.exec(l)?.[1];
    const at = KINDS.findIndex(([k]) => k === kind);
    return at < 0 ? KINDS.length - 1 : at;
  };
  const entries = new Map();
  let comments = [];
  for (const l of lines) {
    if (l.startsWith('//')) {
      comments.push(l);
      continue;
    }
    const key = partFor(l);
    if (!entries.has(key)) entries.set(key, []);
    entries.get(key).push({ rank: rank(l), lines: [...comments, l] });
    comments = [];
  }
  if (comments.length) {
    if (!entries.has('questions')) entries.set('questions', []);
    entries.get('questions').push({ rank: KINDS.length - 1, lines: comments });
  }
  const parts = new Map(
    [...entries].map(([key, list]) => [key, list.sort((a, b) => a.rank - b.rank).flatMap((e) => e.lines)]),
  );
  const missing = [...parts.keys()].filter((k) => /^\d+$/.test(k) && !sections.has(k));
  if (missing.length) throw new Error(`requirements name sections that are not there: ${missing.join(', ')}`);
  const out = [...sections].map(([num, s]) => ({
    name: s.name,
    title: `Section ${num}: ${s.title}`,
    lines: parts.get(num) ?? [],
  }));
  if (parts.has('questions'))
    out.push({ name: 'questions.md', title: 'Open questions', lines: parts.get('questions') });
  if (parts.has('tests'))
    out.push({ name: 'tests.md', title: 'Tests that prove no requirement yet', lines: parts.get('tests') });
  return out;
}

/** The text of one part's file. */
export function partText({ title, lines }) {
  return `# ${title}\n\nPart of the editor requirements: [README.md](README.md) says how they are kept.\n\n${PART_FENCE}\n${lines.join('\n')}\n\`\`\`\n`;
}

/** Every file of the folder, from a whole note: {name: text}, the README first. */
export function splitFiles(note) {
  return Object.fromEntries([['README.md', README], ...splitNote(note).map((p) => [p.name, partText(p)])]);
}

function main(args) {
  const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;
  const note = from
    ? readFileSync(from, 'utf8')
    : existsSync(join(ROOT, REQUIREMENTS_DIR))
      ? readRequirements(ROOT)
      : readFileSync(join(ROOT, FORMER_NOTE), 'utf8');
  const files = splitFiles(note);
  const dir = join(ROOT, REQUIREMENTS_DIR);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  if (existsSync(join(ROOT, FORMER_NOTE))) rmSync(join(ROOT, FORMER_NOTE));
  console.log(`${REQUIREMENTS_DIR}: ${Object.keys(files).length} files written`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
