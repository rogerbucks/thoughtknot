// proves: landing_page, user_guide_wiki, notation_taught_form.
//
// The notation starter guide (wiki/Notation-starter.md) stays true to the notation, and its page on the website is made
// from it, never edited:
// - Every example in the guide reads through the project's notation reader with no problem. When the grammar changes
//   and an example stops reading, the failure names the guide's line.
// - The cheat sheet is the grammar's table of taught forms, job by job, and the layers are the grammar's blocks.
// - site/notation.html is exactly what scripts/notation-page.mjs makes from the guide, as the section 77 proof page is
//   what scripts/spec-to-notation.mjs makes. It draws its diagram inline and loads nothing from the network.
// - The wiki and the home page both link to it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { read, readJSON } from './repository/repo.js';
import {
  comingExamples,
  guideExamples,
  makeNotationTemplate,
  parseGuide,
  SOURCE,
  TARGET,
  wrongExamples,
} from '../scripts/notation-page.mjs';
import { renderSite } from '../scripts/site.mjs';
import { renderWiki } from '../scripts/wiki.mjs';
import { readRequirements } from '../scripts/requirements-files.mjs';

const N = createRequire(import.meta.url)('../packages/graph-spec/src/reader/notation.js');
const GRAMMAR = readJSON('requirements/graph-spec-grammar.json').notation;
const guide = read(SOURCE);
const parts = parseGuide(guide);
const tables = parts.filter((p) => p.type === 'table');
const codes = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

describe('every example in the guide reads through the notation reader', () => {
  const examples = guideExamples(guide);

  test('the guide has its examples, among them the is a and with forms', () => {
    assert.ok(examples.length >= 20, `${examples.length} examples`);
    assert.ok(
      examples.some((e) => /\bis an? \w+ with \w+: /.test(e.text)),
      'a kind and details in words',
    );
    assert.ok(examples.some((e) => /\bis a Kind\b/.test(e.text)));
    for (const block of ['Things', 'Kinds', 'Lists', 'Numbers', 'Questions', 'Story', 'Screen', 'Layout', 'Looks'])
      assert.ok(
        examples.some((e) => e.block === block),
        `an example in ${block}`,
      );
  });

  test('each reads with no problem, and gives at least one thing', () => {
    const bad = examples.flatMap((e) => {
      const r = N.readNotation(e.text);
      const found = r.problems.map((p) => `${p.code} at line ${p.line}`);
      if (!r.things.length) found.push('no thing');
      if (r.block !== e.block) found.push(`read as block ${r.block}`);
      return found.length ? [`${SOURCE} line ${e.line} (${e.block}): ${found.join(', ')}`] : [];
    });
    assert.deepEqual(
      bad,
      [],
      'the notation changed: fix these examples in the guide, which the website page is made from',
    );
  });

  test('a planted fault is found, so a pass means the reader looked', () => {
    const r = N.readNotation('// graph: guide · Things · format 2\nSee https://example.org -> Acme');
    assert.ok(r.problems.length, 'a line that cannot be read gives a problem');
  });

  test('each example of a table of marks reads as a line of the Things block', () => {
    const marks = tables.filter((t) => t.head.at(-1) === 'Example');
    assert.ok(marks.length && marks[0].rows.length >= 6);
    for (const row of marks.flatMap((t) => t.rows))
      for (const code of codes(row.at(-1))) {
        const r = N.readNotation(`// graph: guide · Things · format 2\n${code}`);
        assert.deepEqual(r.problems, [], code);
        assert.ok(r.things.length, code);
      }
  });
});

describe('a slip the guide shows gives the problem it names, and a coming form is marked', () => {
  test('each slip reads to the problem named, and to nothing else', () => {
    const slips = wrongExamples(guide);
    assert.ok(slips.length >= 1, 'a comment straight after code is shown');
    for (const e of slips) {
      const r = N.readNotation(e.text);
      assert.deepEqual(
        r.problems.map((p) => p.code),
        [e.code],
        `${SOURCE} line ${e.line}`,
      );
    }
  });

  test('each decided form not read yet sits under a heading that says coming', () => {
    const coming = comingExamples(guide);
    assert.ok(coming.length >= 1, 'the crossover card is shown');
    let heading = '';
    const under = [];
    for (const p of parts) {
      if (p.type === 'heading') heading = p.text;
      if (p.type === 'fence' && p.info.startsWith('coming')) under.push(heading);
    }
    assert.equal(under.length, coming.length);
    for (const h of under) assert.match(h, /coming/i);
    for (const e of guideExamples(guide)) assert.ok(!coming.some((c) => c.text === e.text));
  });
});

describe('the guide is read as written', () => {
  test('an HTML comment is skipped whether it holds one line or several, and what follows is kept', () => {
    const md =
      '# T\n\n<!-- one line -->\n\n<!--\nover\nseveral lines\n-->\nAfter.\n\n<!-- a <b>tag</b> inside -->\n\nLast.';
    assert.deepEqual(
      parseGuide(md).map((p) => p.text),
      ['T', 'After.', 'Last.'],
    );
  });
});

describe('the guide says what the grammar says', () => {
  const flat = (text) => text.replace(/\s+/g, ' ');
  const design = flat(read('docs/design/semantic-layers.md'));

  test('its words are the design’s own, as the design words them', () => {
    let heading = '';
    const said = [];
    for (const p of parts) {
      if (p.type === 'heading') heading = p.text;
      if (p.type === 'list' && /^(One word for one meaning|Words used in this guide)$/.test(heading))
        said.push(...p.items);
    }
    assert.ok(said.length >= 10, `${said.length} words`);
    assert.deepEqual(
      said.filter((item) => !design.includes(flat(item))),
      [],
      'the design changed these words: bring the guide in line',
    );
  });

  test('the cheat sheet is the grammar’s table of taught forms, a row for each job', () => {
    const sheet = tables.find((t) => t.head.join() === 'Block,Job,Taught form').rows;
    assert.deepEqual(
      sheet.map(([block, job, form]) => ({ block, job, form: codes(form) })),
      GRAMMAR.taught.rows.map((r) => ({
        block: r.block,
        job: r.job,
        form: r.form.split('\n').map((l) => l.trim()),
      })),
    );
  });

  test('the layers are the grammar’s blocks, and the bands are its presentation blocks', () => {
    const layers = tables.find((t) => t.marker === 'layers').rows;
    const bands = tables.find((t) => t.marker === 'bands').rows;
    const of = (names) => GRAMMAR.blocks.filter((b) => names(b)).map((b) => [b.name, b.layer]);
    assert.deepEqual(
      layers.map(([, block, layer]) => [block, layer.toLowerCase()]).sort(),
      of((b) => b.layer !== 'presentation').sort(),
    );
    assert.deepEqual(
      bands.map(([band]) => band).sort(),
      of((b) => b.layer === 'presentation')
        .map(([name]) => name)
        .sort(),
    );
  });
});

describe('the website page is made from the guide', () => {
  const page = read(TARGET);

  test('is what the script makes from the guide: change the guide, then run node scripts/notation-page.mjs', () => {
    assert.equal(page, makeNotationTemplate());
  });

  test('opens with a note not to edit it by hand, and names its source', () => {
    assert.match(
      page,
      /^<!doctype html>\n<!-- Generated by scripts\/notation-page\.mjs from wiki\/Notation-starter\.md\. Do not edit by hand/,
    );
  });

  test('draws its diagram inline, with no script, no Mermaid source and nothing loaded from the network', () => {
    assert.match(page, /<svg class="stack"[^>]*role="img" aria-label="The layers, from Kinds/);
    assert.doesNotMatch(page, /<script|mermaid|@import|<iframe|<img[^>]+src="https?:/i);
    const loaded = [...page.matchAll(/<(?:link|img|source)[^>]+(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(
      loaded.filter((u) => /^(https?:)?\/\//.test(u)),
      [],
    );
  });

  test('is published with the site, at its own address, in the sitemap and in llms.txt', () => {
    const files = renderSite({
      template: read('site/index.html'),
      privacy: read('site/privacy.html'),
      demo: read('site/demo.html'),
      notation: page,
      catalogue: readJSON('site/words.json'),
      version: '0.6.0',
      sha: 'abc1234',
      today: '2026-11-30',
      minApp: readJSON('manifest.json').minAppVersion,
    });
    const html = files['notation.html'];
    assert.doesNotMatch(html, /\{\{|\}\}/);
    assert.match(html, /<link rel="canonical" href="https:\/\/thoughtknot\.app\/notation\.html" \/>/);
    assert.match(files['sitemap.xml'], /<loc>https:\/\/thoughtknot\.app\/notation\.html<\/loc>/);
    assert.match(files['llms.txt'], /\(https:\/\/thoughtknot\.app\/notation\.html\)/);
    assert.match(files['index.html'], /<a href="notation\.html">The notation starter/);
  });
});

describe('the wiki links to the guide', () => {
  test('Home and the sidebar name it', () => {
    assert.match(read('wiki/Home.md'), /\[Notation starter\]\(Notation-starter\)/);
    const made = renderWiki({
      requirementsText: readRequirements(),
      waves: readJSON('requirements/waves.json').waves,
      workstreams: readJSON('requirements/workstreams.json'),
      baseline: readJSON('quality/baseline.json'),
      versions: readJSON('versions.json'),
      releases: [],
      options: [],
      pages: { 'Home.md': 'x', 'Notation-starter.md': guide },
      sha: '0123456789abcdef',
      today: '2026-11-30',
    });
    assert.match(made['_Sidebar.md'], /\[Notation starter\]\(Notation-starter\)/);
    assert.equal(made['Notation-starter.md'], guide);
  });
});
