// The notation card a model is given is docs/design/semantic-layers.ai-card.md. It holds its JSON Schema exactly.
// Its example answer fits that schema and reads back as notation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBack } from '../scripts/spec-to-notation.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CARD = readFileSync(join(ROOT, 'docs/design/semantic-layers.ai-card.md'), 'utf8');
const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'docs/design/semantic-layers.ai-answer.schema.json'), 'utf8'));

/** Every ```json block on the card, parsed, in order. */
const jsonBlocks = () => [...CARD.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));

/** The problems an answer has against the schema's own rules, read from the schema, not copied here. */
function problems(answer) {
  const out = [];
  const allowed = Object.keys(SCHEMA.properties);
  for (const key of Object.keys(answer)) if (!allowed.includes(key)) out.push(`extra key ${key}`);
  for (const key of SCHEMA.required) if (!(key in answer)) out.push(`missing ${key}`);
  if (answer.format !== SCHEMA.properties.format.const) out.push('wrong format');
  const lines = SCHEMA.properties.lines;
  if (!Array.isArray(answer.lines) || answer.lines.length < lines.minItems || answer.lines.length > lines.maxItems) {
    out.push('lines is not a list of the allowed length');
    return out;
  }
  const item = lines.items.properties;
  const pattern = new RegExp(item.line.pattern);
  answer.lines.forEach((l, i) => {
    if (Object.keys(l).some((k) => !(k in item))) out.push(`line ${i}: extra key`);
    if (!item.block.enum.includes(l.block)) out.push(`line ${i}: unknown block ${l.block}`);
    if (typeof l.line !== 'string' || l.line.length < item.line.minLength || !pattern.test(l.line)) {
      out.push(`line ${i}: not one line of text`);
    }
    if (/\/\/ by AI:/.test(l.line)) out.push(`line ${i}: carries the AI mark`);
  });
  return out;
}

test('notation_ai_output > the card holds the JSON Schema exactly as its file does', () => {
  const blocks = jsonBlocks();
  assert.equal(blocks.length, 2, 'an example answer and the schema');
  assert.deepEqual(blocks[1], SCHEMA);
});

test('notation_ai_output > the schema names the nine blocks and format 1', () => {
  assert.deepEqual(SCHEMA.properties.lines.items.properties.block.enum, [
    'Things',
    'Kinds',
    'Lists',
    'Numbers',
    'Questions',
    'Story',
    'Screen',
    'Layout',
    'Looks',
  ]);
  assert.equal(SCHEMA.properties.format.const, 1);
});

test('notation_ai_output > the example answer fits the schema and reads back as notation', () => {
  const answer = jsonBlocks()[0];
  assert.deepEqual(problems(answer), []);
  const pick = (block) => answer.lines.filter((l) => l.block === block).map((l) => l.line);
  const back = readBack({ kinds: pick('Kinds'), things: pick('Things') });
  assert.deepEqual(back.nodes.get('alice').props, { city: 'Leeds' });
  assert.equal(back.nodes.get('alice').kind, 'Person');
  assert.ok(back.links.some((l) => l.from === 'alice' && l.to === 'acme' && l.type === 'WORKS_AT'));
});

test('notation_ai_output > an answer with prose, a line break, an unknown block or the AI mark is refused', () => {
  const ok = { format: 1, lines: [{ block: 'Things', line: 'a -> b' }] };
  assert.deepEqual(problems(ok), []);
  assert.notDeepEqual(problems({ ...ok, note: 'Here is your graph' }), []);
  assert.notDeepEqual(problems({ format: 1, lines: [{ block: 'Things', line: 'a -> b\nb -> c' }] }), []);
  assert.notDeepEqual(problems({ format: 1, lines: [{ block: 'Graph', line: 'a -> b' }] }), []);
  assert.notDeepEqual(
    problems({ format: 1, lines: [{ block: 'Things', line: 'a -> b // by AI: x, 1 Dec 2026' }] }),
    [],
  );
  assert.notDeepEqual(problems({ format: 2, lines: ok.lines }), []);
  assert.notDeepEqual(problems({ format: 1, lines: [] }), []);
});
