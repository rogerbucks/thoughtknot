#!/usr/bin/env node
// Makes the prompt pack from the format guide (editor spec §80, prompt_pack_current). The pack is for an assistant that
// cannot run code: a Microsoft 365 Copilot agent, a Gemini Gem or a custom GPT. It is two files:
// - packages/prompt-pack/instructions.md: pasted into the assistant's instructions box. At most 8,000 characters, the
//   smallest published limit (wiki/Prompt-pack-for-assistants.md names the sources).
// - packages/prompt-pack/reference.md: attached as a knowledge file. The format rules and worked examples.
//
// The one source of the format is the guide, python/graph_spec/conformance/Standards/How to write a graph note.md.
// From it this script takes the writing rules, the common failures and the example graph blocks. The framing words are
// in packages/prompt-pack/templates/. Only the guide and the templates are edited. The two files are made, never
// hand-edited, and each opens with a banner that says so.
//
//   node scripts/prompt-pack.mjs            write the two files
//   node scripts/prompt-pack.mjs --check    stop if either file is not what the guide and templates give
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = 'python/graph_spec/conformance/Standards/How to write a graph note.md';
export const GENERATOR = 'scripts/prompt-pack.mjs';
export const OUTPUTS = {
  instructions: 'packages/prompt-pack/instructions.md',
  reference: 'packages/prompt-pack/reference.md',
};
export const TEMPLATES = {
  instructions: 'packages/prompt-pack/templates/instructions.template.md',
  reference: 'packages/prompt-pack/templates/reference.template.md',
};
export const PAGE = 'wiki/Prompt-pack-for-assistants.md';
/** The smallest published instruction limit: Microsoft 365 Copilot agents and custom GPTs both allow 8,000 characters. */
export const INSTRUCTIONS_CAP = 8000;

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/** The guide's gql blocks, in order, each as its text without the fence. */
export function guideBlocks(guide) {
  const out = [];
  const re = /^```gql\n([\s\S]*?)\n```$/gm;
  for (let m = re.exec(guide); m; m = re.exec(guide)) out.push(m[1]);
  return out;
}

/** The writing rules of the guide's first prompt, by number. The one on locking is left out: a pack writes drafts. */
export function guideRules(guide) {
  const start = guide.indexOf('### Prompt 1');
  const open = guide.indexOf('```text\n', start);
  const body = guide.slice(open + 8, guide.indexOf('\n```', open));
  const items = body.split(/\n(?=\d+\. )/).filter((s) => /^\d+\. /.test(s));
  const want = new Map();
  // each rule on one line, then put into plainer words: no Latin abbreviations, no sentence over 25 words
  const plainer = [
    ['e.g. ', 'for example '],
    ['naming its graph: // graph: <name> · SOURCE The', 'naming its graph, `// graph: <name> · SOURCE`. The'],
    [
      'easily: lines under 70 characters; one short thing or link per line; a long thing split over lines; a',
      'easily. Keep lines under 70 characters. Put one short thing or link on each line. Split a long thing over lines. Put a',
    ],
  ];
  for (const item of items) {
    let rule = item.replace(/\s*\n\s*/g, ' ').trim();
    for (const [from, to] of plainer) rule = rule.replace(from, to);
    want.set(Number(/^(\d+)\./.exec(item)[1]), rule);
  }
  const pick = [1, 2, 3, 4, 6].map((n) => {
    if (!want.has(n)) throw new Error(`prompt-pack: the guide's Prompt 1 has no rule ${n}`);
    return want.get(n);
  });
  // renumbered 1 to 5, as they are shown
  return pick.map((r, i) => r.replace(/^\d+\./, `${i + 1}.`)).join('\n');
}

/** The guide's three habits, and its common failures that a pack can meet, each as a bullet. */
export function guideMistakes(guide) {
  const habits = /\*\*Three habits keep a graph honest:\*\*[^\n]*/.exec(guide);
  if (!habits) throw new Error("prompt-pack: the guide's three habits are missing");
  const from = guide.indexOf('**The common failures, and their fixes:**');
  if (from < 0) throw new Error("prompt-pack: the guide's common failures are missing");
  const rest = guide.slice(from);
  const section = rest.slice(0, rest.indexOf('\n## '));
  const bullets = section.split('\n').filter((l) => l.startsWith('- '));
  const keep = ['no thing called', 'names no graph', 'is not one word', 'used before it is written', 'cannot read'];
  const chosen = keep.map((k) => {
    const hit = bullets.find((b) => b.includes(k));
    if (!hit) throw new Error(`prompt-pack: the guide no longer lists the failure "${k}"`);
    return hit;
  });
  return {
    habit: habits[0].replace(/\*\*/g, '').replace(/^Three habits keep a graph honest:\s*/, ''),
    failures: chosen.join('\n'),
  };
}

/** The banner every made file opens with. It names the guide, its digest and this script. */
export function banner(guide) {
  const sha = createHash('sha256').update(guide).digest('hex').slice(0, 12);
  const name = SOURCE.split('/').pop();
  return `<!-- Do not edit: made by ${GENERATOR} from "${name}" (digest ${sha}). Change the guide or packages/prompt-pack/templates/, then run: node ${GENERATOR} -->`;
}

/** The two files, made from the guide and the templates. */
export function build() {
  const guide = read(SOURCE);
  const blocks = guideBlocks(guide);
  const rules = guideRules(guide);
  const { habit, failures } = guideMistakes(guide);
  const fill = (template) =>
    template
      .replace(/\{\{block:(\d)\}\}/g, (_, n) => {
        const text = blocks[Number(n) - 1];
        if (!text) throw new Error(`prompt-pack: the guide has no gql block ${n}`);
        return '```gql\n' + text + '\n```';
      })
      .replace('{{rules}}', rules)
      .replace('{{habit}}', habit)
      .replace('{{failures}}', failures);
  const out = {};
  for (const name of Object.keys(OUTPUTS)) {
    const text = `${banner(guide)}\n\n${fill(read(TEMPLATES[name]).trim())}\n`;
    const left = /\{\{[^}]*\}\}/.exec(text);
    if (left) throw new Error(`prompt-pack: ${TEMPLATES[name]} leaves ${left[0]} unfilled`);
    out[name] = text;
  }
  if (out.instructions.length > INSTRUCTIONS_CAP)
    throw new Error(
      `prompt-pack: the instructions are ${out.instructions.length} characters, over ${INSTRUCTIONS_CAP}`,
    );
  return out;
}

/** The files that differ from what the guide and templates give. */
export function stale() {
  const made = build();
  return Object.entries(OUTPUTS)
    .filter(([name, path]) => !existsSync(join(ROOT, path)) || read(path) !== made[name])
    .map(([, path]) => path);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const old = stale();
    if (old.length) {
      console.error(`prompt-pack: stale: ${old.join(', ')}. Run: node ${GENERATOR}`);
      process.exit(1);
    }
    console.log('prompt-pack: current');
  } else {
    const made = build();
    for (const [name, path] of Object.entries(OUTPUTS)) writeFileSync(join(ROOT, path), made[name]);
    console.log(`prompt-pack: wrote ${Object.values(OUTPUTS).join(' and ')}`);
  }
}
