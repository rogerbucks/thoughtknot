#!/usr/bin/env node
// Writes one section of the editor spec in the plain notation of docs/design/semantic-layers.md. It proves the spec
// can be held in it in full.
//
//   node scripts/spec-to-notation.mjs --section 77 --out docs/design/semantic-layers.section-77.md
//   node scripts/spec-to-notation.mjs --section 77 --out docs/design/semantic-layers.section-77.md --check
//
// The spec is the source; the output is generated and never edited by hand. Every run reads the notation back with a
// small reader of its own. It stops if any thing, kind, property, value or link differs from the spec. That reader
// covers only the forms this script writes. It is not one of the two readers the design plans.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = 'requirements/editor-requirements.md';

/** The properties of one GQL-style node bracket, as {key: value}. Strings keep their text; numbers become numbers. */
export function parseProps(text) {
  const props = {};
  const re = /\s*([a-z_]+):\s*(?:'((?:[^'\\]|\\.)*)'|(-?\d+(?:\.\d+)?)|(true|false))\s*,?/gy;
  let m;
  while ((m = re.exec(text))) {
    if (m[2] !== undefined) props[m[1]] = m[2].replace(/\\(.)/g, '$1');
    else if (m[3] !== undefined) props[m[1]] = Number(m[3]);
    else props[m[1]] = m[4] === 'true';
    if (re.lastIndex >= text.length) break;
  }
  if (re.lastIndex < text.trim().length && Object.keys(props).length === 0 && text.trim()) {
    throw new Error(`spec-to-notation: cannot read properties: ${text.slice(0, 60)}`);
  }
  return props;
}

/** Every node and link of the spec. */
export function readSpec(text) {
  const nodes = new Map();
  const links = [];
  for (const line of text.split('\n')) {
    const node = /^\(([a-z0-9_]+):([A-Za-z]+) \{(.*)\}\),?$/.exec(line);
    if (node) {
      nodes.set(node[1], { id: node[1], kind: node[2], props: parseProps(node[3]) });
      continue;
    }
    const link = /^\(([a-z0-9_]+)\)-\[:([A-Z_]+)\]->\(([a-z0-9_]+)\),?$/.exec(line);
    if (link) links.push({ from: link[1], type: link[2], to: link[3] });
  }
  return { nodes, links };
}

/** One section: its Section node, its requirements, their tests, and the links between them. */
export function pickSection(spec, num) {
  const keep = new Map();
  const section = spec.nodes.get(`section_${num}`);
  if (!section) throw new Error(`spec-to-notation: no section ${num} in the spec`);
  keep.set(section.id, section);
  for (const n of spec.nodes.values()) {
    if (n.kind === 'Requirement' && n.props.section === String(num)) keep.set(n.id, n);
  }
  const links = spec.links.filter((l) => keep.has(l.from) && keep.get(l.from).kind === 'Requirement');
  for (const l of links) {
    const to = spec.nodes.get(l.to);
    if (to && to.kind === 'Test') keep.set(to.id, to);
  }
  return { nodes: keep, links: links.filter((l) => keep.has(l.to)) };
}

// Properties held as text even when they look like a number, declared in the Kinds block so they read back as text.
const TEXT_PROPS = { Requirement: ['section'], Section: ['num'] };
// Properties whose values form a list, so the Lists block names them.
const LIST_PROPS = { level: 'Level', status: 'Status', where: 'Where', layer: 'Layer' };

export const nameOf = (id) => id.replace(/_/g, ' ');
const typeWords = (type) => type.toLowerCase().replace(/_/g, ' ');
// A name with a word of the notation in it (is a, with, use) or a mark of it is quoted. Then it reads as a name.
const NAME_NEEDS_QUOTES = /\b(is an?|with)\b|^use\b|->|<-| - |[:,]|^\/\//;
/** A thing's name in the taught forms. It is bare when it can be, and in double quotes when a word of the notation is in it. */
export const wordsName = (id) => (NAME_NEEDS_QUOTES.test(nameOf(id)) ? `"${nameOf(id)}"` : nameOf(id));
const unquote = (s) => (/^".*"$/.test(s) ? s.slice(1, -1) : s);
const NEEDS_QUOTES = /[,;:{}()[\]"]|->|=>|<-|\/\/|^\s|\s$|^-?\d+(\.\d+)?$|^(yes|no|true|false)$|^\d{4}-\d\d-\d\d$/;

/** A value as the notation writes it: bare when it can be, quoted with inner quotes doubled when it must be. */
export function valueText(value, keepText) {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (keepText && /^-?\d+$/.test(value)) return value;
  return NEEDS_QUOTES.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const article = (kind) => (/^[aeiou]/i.test(kind) ? 'an' : 'a');

/**
 * One thing as a line. `form` is 'brackets', `Alice {Person, city: Leeds}`, which the section 77 page keeps, or
 * 'words', the taught form, `Alice is a Person with city: Leeds`. In words a text value that looks like a number is
 * quoted, so it reads back as text with no declaration.
 */
export function thingLine(node, form = 'brackets') {
  const textProps = form === 'words' ? [] : (TEXT_PROPS[node.kind] ?? []);
  const props = Object.entries(node.props).map(([k, v]) => `${k}: ${valueText(v, textProps.includes(k))}`);
  if (form === 'words') {
    return `${wordsName(node.id)} is ${article(node.kind)} ${node.kind}${props.length ? ` with ${props.join(', ')}` : ''}`;
  }
  return `${nameOf(node.id)} {${[node.kind, ...props].join(', ')}}`;
}

/** The section in the plain notation: a Kinds, a Lists, a Questions and a Things block. The lists come from `all`. */
export function toNotation(part, num, all = part) {
  const kinds = [...new Set([...part.nodes.values()].map((n) => n.kind))];
  const linkTypes = [...new Set(part.links.map((l) => l.type))];
  const lists = {};
  for (const n of all.nodes.values()) {
    if (!kinds.includes(n.kind)) continue;
    for (const [k, v] of Object.entries(n.props)) {
      if (LIST_PROPS[k]) (lists[LIST_PROPS[k]] ??= new Set()).add(v);
    }
  }
  const kindLines = [
    '// graph: spec · Kinds · format 1',
    layerLine('Kinds'),
    ...kinds.map((k) => `${k} {Kind}`),
    ...linkTypes.map((t) => {
      const l = part.links.find((x) => x.type === t);
      const from = part.nodes.get(l.from).kind;
      const to = part.nodes.get(l.to).kind;
      return `${typeWords(t)} {LinkType, from: ${from}, to: ${to}, required: yes}`;
    }),
    ...Object.entries(TEXT_PROPS)
      .filter(([kind]) => kinds.includes(kind))
      .flatMap(([kind, keys]) => keys.map((key) => `${key} {Property, of: ${kind}, type: text}`)),
    ...Object.entries(LIST_PROPS)
      .filter(([, list]) => lists[list])
      .map(([key, list]) => `${key} {Property, values: ${list}}`),
  ];
  const listLines = [
    '// graph: spec · Lists · format 1',
    layerLine('Lists'),
    ...Object.entries(lists).map(([name, set]) => `${name}: ${[...set].map((v) => valueText(v)).join(', ')}`),
  ];
  const questionLines = [
    '// graph: spec · Questions · format 1',
    layerLine('Questions'),
    'planned tests {Lens, show: Test, where: status is planned}',
    `section rules {Lens, show: Requirement, where: section is ${num}}`,
  ];
  const things = ['// graph: spec · format 1', layerLine('Things')];
  const byKind = (kind) => [...part.nodes.values()].filter((n) => n.kind === kind);
  things.push(...byKind('Section').map((n) => thingLine(n)), '');
  for (const req of byKind('Requirement')) {
    things.push(thingLine(req));
    for (const l of part.links.filter((x) => x.from === req.id)) {
      things.push(`${nameOf(l.from)} -> ${nameOf(l.to)} : ${typeWords(l.type)}`);
    }
    things.push('');
  }
  things.push('// the tests that prove them', ...byKind('Test').map((n) => thingLine(n)));
  return { kinds: kindLines, lists: listLines, questions: questionLines, things };
}

/** Name identity, as the design defines it: NFC, trimmed, case folded, runs of spaces and underscores as one space. */
/**
 * Each block's layer and job. The second line of a block says them in a comment, so a person or a model reading the
 * block knows what it holds. Readers drop comments, so the line adds nothing to the graph.
 */
export const BLOCK_LAYERS = {
  Things: { layer: 'knowledge graph', job: 'the things and the links between them' },
  Kinds: { layer: 'ontology', job: 'the kinds of thing, the link types and the properties' },
  Lists: { layer: 'taxonomy', job: 'lists of values, and entries under entries' },
  Numbers: { layer: 'semantic model', job: 'measures, metrics, units and dimensions' },
  Questions: { layer: 'semantic layer', job: 'lenses, which are saved views and filters' },
  Story: { layer: 'presentation', job: 'steps that walk a person through the graph' },
  Screen: { layer: 'presentation', job: 'how the graph is shown, as a board, graph or table' },
  Layout: { layer: 'presentation', job: 'where things sit' },
  Looks: { layer: 'presentation', job: 'colours, shapes and lines' },
};

/** A block header: `// graph: <name> · <Block> · format 1`, or with no block name for Things. */
const HEADER = /^\/\/ graph: [^·|]+?(?: [·|] (\w+))? [·|] format (\d+)$/;

/**
 * Reads a model's plain notation answer into the lines of the JSON form, each `{block, line}`. One fence round the
 * whole answer is taken away. Header and layer lines are not kept, and blank lines are dropped.
 */
export function readAnswer(text) {
  let rows = text.replace(/\r\n?/g, '\n').trim().split('\n');
  if (rows.length > 1 && /^```\w*$/.test(rows[0]) && rows.at(-1) === '```') rows = rows.slice(1, -1);
  const names = Object.keys(BLOCK_LAYERS);
  const lines = [];
  const problems = [];
  let block = null;
  for (const row of rows) {
    const head = HEADER.exec(row);
    if (head) {
      const name = head[1] ? names.find((n) => n.toLowerCase() === head[1].toLowerCase()) : 'Things';
      if (!name) problems.push(`not_notation: unknown block ${head[1]}`);
      else if (head[2] !== '1') problems.push(`not_notation: format ${head[2]}`);
      block = name ?? null;
    } else if (!row.trim() || (block && row === layerLine(block))) continue;
    else if (!block) problems.push('no_block_header');
    else lines.push({ block, line: row });
  }
  return { lines, problems: [...new Set(problems)] };
}

/** The sentence that names a block's layer and its job. */
export const layerSentence = (block) => {
  const { layer, job } = BLOCK_LAYERS[block];
  return `${block} is ${layer === 'presentation' ? 'part of the presentation' : `the ${layer}`}: ${job}.`;
};

/** The comment that names a block's layer, as the block's second line. */
export const layerLine = (block) => `// ${layerSentence(block)}`;

export const sameName = (s) =>
  s
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ' ');

/** Reads back the forms this script writes. Values in quotes are text; bare ones are read by shape and declared type. */
export function readBack(blocks) {
  const textProps = new Set();
  for (const line of blocks.kinds) {
    const m = /^(\w+)(?: \{Property, of: \w+, type: text\}| is a Property with of: \w+, type: text)$/.exec(line);
    if (m) textProps.add(m[1]);
  }
  const nodes = new Map();
  const links = [];
  for (const line of blocks.things) {
    if (!line || line.startsWith('//')) continue;
    const link = /^(.+?) -> (.+?) : ([a-z ]+)$/.exec(line);
    if (link) {
      links.push({
        from: sameName(unquote(link[1])),
        type: link[3].toUpperCase().replace(/ /g, '_'),
        to: sameName(unquote(link[2])),
      });
      continue;
    }
    // the bracket form this script writes, or the taught form, Alice is a Person with city: Leeds
    const thing = /^(.+?) \{(\w+)(.*)\}$/.exec(line);
    if (thing) {
      nodes.set(sameName(thing[1]), { kind: thing[2], props: readItems(thing[3], textProps) });
      continue;
    }
    const words = /^("[^"]+"|[^{"]+?) is an? (\w+)(?: with (.*))?$/.exec(line);
    if (!words) throw new Error(`spec-to-notation: cannot read back: ${line}`);
    nodes.set(sameName(unquote(words[1])), {
      kind: words[2],
      props: readItems(words[3] ? `, ${words[3]}` : '', textProps),
    });
  }
  return { nodes, links };
}

function readItems(text, textProps) {
  const props = {};
  const re = /, ([a-z_]+): ("(?:[^"]|"")*"|[^,]*)/gy;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[2];
    if (raw.startsWith('"')) props[m[1]] = raw.slice(1, -1).replace(/""/g, '"');
    else if (!textProps.has(m[1]) && /^-?\d+(\.\d+)?$/.test(raw)) props[m[1]] = Number(raw);
    else if (raw === 'true' || raw === 'false') props[m[1]] = raw === 'true';
    else props[m[1]] = raw;
  }
  if (re.lastIndex !== 0 && re.lastIndex < text.length) throw new Error(`spec-to-notation: stray text: ${text}`);
  return props;
}

/** Every difference between the spec part and what the notation reads back as. None means nothing was lost. */
export function differences(part, back) {
  const out = [];
  for (const n of part.nodes.values()) {
    const got = back.nodes.get(sameName(n.id));
    if (!got) out.push(`missing thing ${n.id}`);
    else if (got.kind !== n.kind) out.push(`${n.id}: kind ${got.kind}, not ${n.kind}`);
    else if (JSON.stringify(got.props) !== JSON.stringify(n.props)) out.push(`${n.id}: properties differ`);
  }
  if (back.nodes.size !== part.nodes.size) out.push(`${back.nodes.size} things read back, not ${part.nodes.size}`);
  const key = (l) => `${sameName(l.from)} ${l.type} ${sameName(l.to)}`;
  const want = new Set(part.links.map(key));
  const got = new Set(back.links.map(key));
  for (const k of want) if (!got.has(k)) out.push(`missing link ${k}`);
  for (const k of got) if (!want.has(k)) out.push(`extra link ${k}`);
  return out;
}

const fence = (lines) => ['```text', ...lines, '```'].join('\n');

/** The generated page: a banner, a short note, the four blocks and the result of the read-back check. */
export function page(num, part, blocks) {
  const reqs = [...part.nodes.values()].filter((n) => n.kind === 'Requirement').length;
  const tests = [...part.nodes.values()].filter((n) => n.kind === 'Test').length;
  return `---
bundle: semantic-layers
bundle_role: proof
---

<!-- Generated by scripts/spec-to-notation.mjs from ${SPEC}. Do not edit by hand: change the spec and run it again. -->

# Proof: ES§${num} in the plain notation

This is section ${num} of the editor spec, written in the plain notation of
[semantic-layers.md](semantic-layers.md). It holds ${reqs} rules, ${tests} tests and ${part.links.length} links.

The script reads it back and compares it with the spec, thing by thing and link by link. Nothing differs: no thing,
kind, property, value or link is lost. Its reader covers only these forms. It is not one of the two planned readers.

## What each block does

Each block's second line is a comment that names its layer, so a reader, or a model, knows what it holds. Readers
drop comments, so it adds nothing to the graph.

- **Kinds** declares the three kinds and the two link types, and says every rule needs both links.
- **Lists** holds every value a level, a status, a place and a layer take anywhere in the spec.
- **Questions** keeps two lenses, as an example of the semantic layer.
- **Things** holds the rules and tests, each with its links under it.

## Kinds

${fence(blocks.kinds)}

## Lists

${fence(blocks.lists)}

## Questions

${fence(blocks.questions)}

## Things

${fence(blocks.things)}
`;
}

export function build(specText, num) {
  const spec = readSpec(specText);
  const part = pickSection(spec, num);
  const blocks = toNotation(part, num, spec);
  const diffs = differences(part, readBack(blocks));
  return { part, blocks, diffs, text: page(num, part, blocks) };
}

// ── The whole spec ──────────────────────────────────────────────────────────────────────────────────────────────────
// `--all` writes every section, rule, test, open question and link. One file would be about 900 KB. That is too large
// to read or for GitHub to show. So it is a folder. It has an index page with the counts, the contents and the shared
// blocks. Each section has a page, and so does what no section holds. It uses the taught forms: `is a`, `is an` and `with`.

const PHRASE = 'Draft for review and reference — generated from the spec, do not edit by hand';
const BANNER = `<!-- Generated by scripts/spec-to-notation.mjs from ${SPEC}. Do not edit by hand: change the spec and run it again. -->`;
const FRONT = '---\nbundle: editor-requirements\nbundle_role: notation\n---';
export const ALL_DIR = 'docs/design/editor-requirements.notation';
const TASTE = 'format 2';

const sectionFile = (num) => `section-${/^\d+$/.test(num) ? num.padStart(2, '0') : num}.md`;
const OTHER_FILE = 'other.md';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const countOf = (nodes, kind) => nodes.filter((n) => n.kind === kind).length;

/** Where every thing goes: sections hold their rules and the tests those rules first name; the rest goes to other. */
export function placeAll(spec) {
  const all = [...spec.nodes.values()];
  const sections = all.filter((n) => n.kind === 'Section');
  const home = new Map(); // node id -> section id
  for (const s of sections) home.set(s.id, s.id);
  for (const n of all)
    if (n.kind === 'Requirement' && spec.nodes.has(`section_${n.props.section}`))
      home.set(n.id, `section_${n.props.section}`);
  for (const l of spec.links) {
    const from = spec.nodes.get(l.from);
    if (from?.kind === 'Requirement' && spec.nodes.get(l.to)?.kind === 'Test' && home.has(l.from) && !home.has(l.to)) {
      home.set(l.to, home.get(l.from));
    }
  }
  const pages = sections.map((s) => ({ id: s.id, section: s, nodes: all.filter((n) => home.get(n.id) === s.id) }));
  return { pages, other: all.filter((n) => !home.has(n.id)) };
}

/** The kinds, link types, properties and lists of the whole spec, and its lenses, as the three shared blocks. */
export function sharedBlocks(spec) {
  const nodes = [...spec.nodes.values()];
  const kinds = [...new Set(nodes.map((n) => n.kind))];
  const linkTypes = [...new Set(spec.links.map((l) => l.type))];
  const lists = {};
  for (const n of nodes) {
    for (const [k, v] of Object.entries(n.props)) if (LIST_PROPS[k]) (lists[LIST_PROPS[k]] ??= new Set()).add(v);
  }
  const head = (block) => [`// graph: spec · ${block} · ${TASTE}`, layerLine(block)];
  const decl = (name, kind, props) => {
    const items = Object.entries(props).map(([k, v]) => `${k}: ${v}`);
    return `${name} is ${article(kind)} ${kind}${items.length ? ` with ${items.join(', ')}` : ''}`;
  };
  const kindLines = [
    ...head('Kinds'),
    ...kinds.map((k) => decl(k, 'Kind', {})),
    ...linkTypes.map((t) => {
      const l = spec.links.find((x) => x.type === t);
      const from = spec.nodes.get(l.from).kind;
      const needs = nodes
        .filter((n) => n.kind === from)
        .every((n) => spec.links.some((x) => x.from === n.id && x.type === t));
      return decl(typeWords(t), 'LinkType', {
        from,
        to: spec.nodes.get(l.to).kind,
        ...(needs ? { required: 'yes' } : {}),
      });
    }),
    ...Object.entries(TEXT_PROPS)
      .filter(([kind]) => kinds.includes(kind))
      .flatMap(([kind, keys]) => keys.map((key) => decl(key, 'Property', { of: kind, type: 'text' }))),
    ...Object.entries(LIST_PROPS)
      .filter(([, list]) => lists[list])
      .map(([key, list]) => decl(key, 'Property', { values: list })),
  ];
  const listLines = [
    ...head('Lists'),
    ...Object.entries(lists).map(([name, set]) => `${name}: ${[...set].map((v) => valueText(v)).join(', ')}`),
  ];
  const questionLines = [
    ...head('Questions'),
    decl('planned tests', 'Lens', { show: 'Test', where: 'status is planned' }),
  ];
  return { kinds: kindLines, lists: listLines, questions: questionLines };
}

/** The Things block for some nodes: each thing, then its links under it. Links to things on other pages read by name. */
function thingsBlock(spec, nodes, tail) {
  const lines = [`// graph: spec · ${TASTE}`, layerLine('Things')];
  const order = ['Section', 'Requirement', 'Test'];
  const kindsHere = [...new Set(nodes.map((n) => n.kind))];
  const sorted = [...order.filter((k) => kindsHere.includes(k)), ...kindsHere.filter((k) => !order.includes(k))];
  for (const kind of sorted) {
    if (kind === 'Test') lines.push(`// ${tail}`);
    for (const n of nodes.filter((x) => x.kind === kind)) {
      lines.push(thingLine(n, 'words'));
      for (const l of spec.links.filter((x) => x.from === n.id)) {
        lines.push(`${wordsName(l.from)} -> ${wordsName(l.to)} : ${typeWords(l.type)}`);
      }
      if (kind !== 'Test' && kind !== 'Section') lines.push('');
    }
    if (kind === 'Section') lines.push('');
  }
  while (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Every page of the whole-spec notation, as {file, text}, with the counts it states. */
export function allPages(spec) {
  const { pages, other } = placeAll(spec);
  const nodes = [...spec.nodes.values()];
  const shared = sharedBlocks(spec);
  const count = (kind) => countOf(nodes, kind);
  const counts = {
    sections: count('Section'),
    rules: count('Requirement'),
    tests: count('Test'),
    links: spec.links.length,
    questions: count('Question'),
  };
  const linksFrom = (list) => spec.links.filter((l) => list.some((n) => n.id === l.from)).length;
  const files = [];

  const sectionRows = pages.map((p) => {
    const rules = countOf(p.nodes, 'Requirement');
    const tests = countOf(p.nodes, 'Test');
    return `- [ES§${p.section.props.num} ${p.section.props.title}](${sectionFile(p.section.props.num)}): ${plural(rules, 'rule')}, ${plural(tests, 'test')}`;
  });
  const hasOther = other.length > 0;
  // twenty to a heading, so the list can be scanned
  const groups = [];
  for (let i = 0; i < pages.length; i += 20) {
    const part = pages.slice(i, i + 20);
    groups.push(
      `### ES§${part[0].section.props.num} to ES§${part.at(-1).section.props.num}\n\n${sectionRows.slice(i, i + 20).join('\n')}`,
    );
  }
  if (hasOther)
    groups.push(`### Other\n\n- [Other things](${OTHER_FILE}): ${plural(other.length, 'thing')} no section holds`);
  const contents = groups.join('\n\n');
  files.push({
    file: 'README.md',
    text: `${FRONT}

${BANNER}

# ${PHRASE}

This is the whole editor spec, [${SPEC}](../../../${SPEC}), written in the plain notation of
[semantic-layers.md](../semantic-layers.md). The spec is the source. Change the spec, then run
\`npm run prepare-pr\`, which writes these pages again.

It is a folder, not one file. One file would be close to a megabyte: too large to read, or for GitHub to show.

## What it holds

- **${counts.sections} sections**, one page each.
- **${counts.rules} rules**, each with its level, section, slice and words.
- **${counts.tests} tests**, each with its file, place and status.
- **${counts.links} links**, written under the thing they leave.${counts.questions ? `\n- **${counts.questions} open questions**, on the [other things](${OTHER_FILE}) page.` : ''}

## The forms used

- \`Bob is a Person with age: 42\` for a thing, its kind and its properties. \`is an\` before a vowel.
- \`a -> b : proved by\` for a link, written under the thing it leaves.
- \`Level: must, should, may\` for a list.
- A value with a comma, a colon, a bracket, a quote or an arrow is in double quotes. A number held as text is quoted too.

## Proof that nothing is lost

The script reads these pages back, as written, with its own small reader. It compares every thing, kind, property,
value and link with the spec, and stops if one differs. That reader covers only these forms.

## Contents

${contents}

## Kinds

${fence(shared.kinds)}

## Lists

${fence(shared.lists)}

## Questions

${fence(shared.questions)}
`,
  });

  for (const p of pages) {
    const rules = countOf(p.nodes, 'Requirement');
    const tests = countOf(p.nodes, 'Test');
    files.push({
      file: sectionFile(p.section.props.num),
      text: `${FRONT}

${BANNER}

# ES§${p.section.props.num} ${p.section.props.title}

${PHRASE}. Back to the [contents](README.md).

This section holds ${rules} rules and ${tests} tests, with ${linksFrom(p.nodes)} links. A test shared by two sections is listed
in the first.

${fence(thingsBlock(spec, p.nodes, 'the tests that prove them'))}
`,
    });
  }
  if (hasOther) {
    files.push({
      file: OTHER_FILE,
      text: `${FRONT}

${BANNER}

# Other things

${PHRASE}. Back to the [contents](README.md).

These are the things no section holds: ${other.length} in all, with ${linksFrom(other)} links.

${fence(thingsBlock(spec, other, 'the tests no rule names'))}
`,
    });
  }
  return { files, counts };
}

/** The fenced blocks of a page, in order, as arrays of lines. */
export function fencedBlocks(text) {
  const out = [];
  const re = /```text\n([\s\S]*?)\n```/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1].split('\n'));
  return out;
}

/** Reads the written pages back, and says every difference from the spec. The pages are read as written. */
export function proveAll(spec, files) {
  const blocks = { kinds: [], things: [] };
  for (const f of files) {
    for (const b of fencedBlocks(f.text)) {
      if (b[0].includes('· Kinds ·')) blocks.kinds.push(...b);
      else if (!/· (Lists|Questions) ·/.test(b[0])) blocks.things.push(...b);
    }
  }
  return differences(spec, readBack(blocks));
}

export function buildAll(specText) {
  const spec = readSpec(specText);
  const { files, counts } = allPages(spec);
  return { spec, files, counts, diffs: proveAll(spec, files) };
}

/** The files in `dir` that the pages do not name, and the pages that are missing or differ. */
function folderState(dir, files) {
  const state = [];
  for (const f of files) {
    const p = join(dir, f.file);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== f.text) state.push(f.file);
  }
  const named = new Set(files.map((f) => f.file));
  const extra = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md') && !named.has(f)) : [];
  return { state, extra };
}

function mainAll(argv) {
  const at = (flag) => argv[argv.indexOf(flag) + 1];
  const { files, counts, diffs } = buildAll(readFileSync(join(ROOT, SPEC), 'utf8'));
  if (diffs.length) {
    console.error(`spec-to-notation: the notation lost ${diffs.length} things:\n  ${diffs.slice(0, 40).join('\n  ')}`);
    return 1;
  }
  const summary = `${counts.sections} sections, ${counts.rules} rules, ${counts.tests} tests, ${counts.links} links`;
  if (!argv.includes('--out')) {
    console.log(`spec-to-notation: the whole spec reads back with no difference (${summary})`);
    return 0;
  }
  const dir = join(ROOT, at('--out'));
  const { state, extra } = folderState(dir, files);
  if (argv.includes('--check')) {
    if (state.length || extra.length) {
      console.error(`spec-to-notation: ${at('--out')} is stale; run it again without --check`);
      return 1;
    }
    console.log(`spec-to-notation: up to date ${at('--out')}`);
    return 0;
  }
  mkdirSync(dir, { recursive: true });
  for (const f of files) writeFileSync(join(dir, f.file), f.text);
  for (const f of extra) rmSync(join(dir, f));
  console.log(
    `spec-to-notation: wrote ${at('--out')}, ${files.length} pages (${summary}), read back with no difference`,
  );
  return 0;
}

function main(argv) {
  const at = (flag) => argv[argv.indexOf(flag) + 1];
  if (argv.includes('--all')) return mainAll(argv);
  if (!argv.includes('--section') || !argv.includes('--out')) {
    console.error(
      'usage: node scripts/spec-to-notation.mjs --section <num> --out <file> [--check]\n' +
        '       node scripts/spec-to-notation.mjs --all [--out <folder> [--check]]',
    );
    return 2;
  }
  const out = join(ROOT, at('--out'));
  const { diffs, text } = build(readFileSync(join(ROOT, SPEC), 'utf8'), at('--section'));
  if (diffs.length) {
    console.error(`spec-to-notation: the notation lost ${diffs.length} things:\n  ${diffs.join('\n  ')}`);
    return 1;
  }
  if (argv.includes('--check')) {
    if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
      console.error(`spec-to-notation: ${at('--out')} is stale; run it again without --check`);
      return 1;
    }
    console.log(`spec-to-notation: up to date ${at('--out')}`);
    return 0;
  }
  writeFileSync(out, text);
  console.log(`spec-to-notation: wrote ${at('--out')}, read back with no difference`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
