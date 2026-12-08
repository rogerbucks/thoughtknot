// proves: prompt_pack_current, prompt_pack_instructions_cap, prompt_pack_examples_read.
//
// The prompt pack (editor spec §80) lets an assistant with no code access read and write graph blocks. Such an
// assistant is a Microsoft 365 Copilot agent, a Gemini Gem or a custom GPT. Two files are made from the format guide
// by one script:
// - they are current: making them again gives the files that are committed, each with its do-not-edit banner;
// - the instructions fit the smallest published limit and say what an assistant that cannot run code must be told;
// - every graph block in the knowledge file reads through the library with no problem;
// - nothing private is in the pack, and the docs page cites the limits it was sized to.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gqlBlocks, readNote } from '@thoughtknot/core';
import { build, GENERATOR, INSTRUCTIONS_CAP, OUTPUTS, PAGE, SOURCE } from '../scripts/prompt-pack.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const onDisk = (path) => readFileSync(join(ROOT, path), 'utf8');
const made = build();

describe('the pack is made from the guide and is current', () => {
  test('each file is what the script makes from the guide now', () => {
    for (const [name, path] of Object.entries(OUTPUTS)) {
      assert.equal(onDisk(path), made[name], `${path} is stale: run node ${GENERATOR} --write`);
    }
  });

  test('each file opens with a do-not-edit banner naming the source and the script', () => {
    for (const path of Object.values(OUTPUTS)) {
      const head = onDisk(path).split('\n').slice(0, 3).join('\n');
      assert.match(head, /do not edit/i, path);
      assert.ok(head.includes(SOURCE.split('/').pop()), `${path} names the source`);
      assert.ok(head.includes(GENERATOR), `${path} names the script`);
    }
  });
});

describe('the instructions fit the limit and say what the assistant needs', () => {
  const text = onDisk(OUTPUTS.instructions);

  test('they are within the cap, banner included', () => {
    assert.equal(INSTRUCTIONS_CAP, 8000);
    assert.ok(text.length <= INSTRUCTIONS_CAP, `${text.length} characters`);
    assert.ok(text.length > 3000, 'not a stub');
  });

  test('they cover reading, writing, common mistakes and proposals', () => {
    for (const phrase of [
      /graph block/i,
      /read(ing)? (it|a block) aloud/i,
      /common mistakes/i,
      /proposal/i,
      /never[^.]*silently/i,
      /cannot (check|run)/i,
      /flags? (any )?problem/i,
    ]) {
      assert.match(text, phrase);
    }
  });

  test('the docs page cites the published limits it was sized to', () => {
    const page = onDisk(PAGE);
    assert.match(page, /learn\.microsoft\.com/);
    assert.match(page, /8,000/);
    assert.match(page, /Gemini/);
    assert.match(page, /ChatGPT/);
    assert.match(page, /Cowork/);
  });
});

describe('every example in the knowledge file reads with no problem', () => {
  const text = onDisk(OUTPUTS.reference);
  const blocks = gqlBlocks(text).map((b) => b.text);

  test('there are six to ten worked examples and the file is small', () => {
    const headings = text.match(/^### Example \d+/gm) ?? [];
    assert.ok(headings.length >= 6 && headings.length <= 10, `${headings.length} examples`);
    assert.ok(text.length < 40000, `${text.length} characters`);
  });

  test('the graph blocks, read in order as one note, have no error or warning', () => {
    assert.ok(blocks.length >= 6);
    const reading = readNote(blocks);
    const bad = reading.problems.filter((p) => p.severity !== 'hint');
    assert.deepEqual(
      bad.map((p) => `block ${p.block} line ${p.line}: ${p.message}`),
      [],
    );
  });
});

describe('nothing private is in the pack', () => {
  test('no vault path, machine name or personal name', () => {
    const everything = [...Object.values(OUTPUTS), PAGE].map(onDisk).join('\n');
    for (const word of [/arbux/i, /zzSupport/, /mac14/i, /Roger/, /~\/Obsidian/, /engine:/]) {
      assert.doesNotMatch(everything, word);
    }
  });
});
