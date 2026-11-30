#!/usr/bin/env node
// Makes the notation starter's page for the website from its one source, wiki/Notation-starter.md. The wiki publishes
// that file as it is (.github/workflows/wiki.yml). This script writes site/notation.html, a template that
// scripts/site.mjs fills with the home page's words and publishes (.github/workflows/pages.yml). Only the wiki page is
// ever edited. The layers' diagram is drawn here as inline SVG, from the page's own table of layers. So the page needs
// no script, no font and no network. How it looks is in site/notation.style.json and site/site.css.
//
//   node scripts/notation-page.mjs            write site/notation.html
//   node scripts/notation-page.mjs --check    stop if site/notation.html is not what the source gives
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml } from './site-pages.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = 'wiki/Notation-starter.md';
export const TARGET = 'site/notation.html';
const WIKI = 'https://github.com/rogerbucks/thoughtknot/wiki';

/** The page's parts, in order: headings, paragraphs, lists, tables, fenced examples and rules. A marker is kept on the next table. */
export function parseGuide(md) {
  const lines = md.split('\n');
  const out = [];
  let marker = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mark = /^<!-- notation:([a-z-]+) -->$/.exec(line);
    if (mark) marker = mark[1];
    else if (line.startsWith('<!--')) {
      // an HTML comment, on one line or over several: skipped to the line that ends it, by text and not by a pattern
      while (!lines[i].includes('-->') && i < lines.length - 1) i++;
    } else if (!line.trim()) continue;
    else if (line.startsWith('```')) {
      const info = line.slice(3).trim();
      const text = [];
      const at = i + 2;
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) text.push(lines[i]);
      out.push({ type: 'fence', info, text: text.join('\n'), line: at });
    } else if (/^#{1,3} /.test(line)) {
      const [, hashes, text] = /^(#+) (.*)$/.exec(line);
      out.push({ type: 'heading', level: hashes.length, text });
    } else if (line.startsWith('|')) {
      const rows = [];
      for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i]);
      i--;
      const cells = (r) =>
        r
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());
      out.push({ type: 'table', marker, head: cells(rows[0]), rows: rows.slice(2).map(cells) });
      marker = null;
    } else if (line.startsWith('- ')) {
      const items = [];
      for (; i < lines.length && /^(- |  \S)/.test(lines[i]); i++)
        lines[i].startsWith('- ') ? items.push(lines[i].slice(2)) : (items[items.length - 1] += ` ${lines[i].trim()}`);
      i--;
      out.push({ type: 'list', items });
    } else if (line === '---') out.push({ type: 'rule' });
    else {
      const text = [];
      for (; i < lines.length && lines[i].trim() && !/^(```|#|\||- |<!--)/.test(lines[i]); i++)
        text.push(lines[i].trim());
      i--;
      out.push({ type: 'para', text: text.join(' ') });
    }
  }
  return out;
}

/** The kind of a fenced example: notation (read), notation-wrong (gives a named problem), coming (not read yet) or none. */
const fenceKind = (p) => p.info.split(/\s+/)[0];
/** The block a notation fence is in: named after its kind, or in its own first line. */
const blockOf = (p) => p.info.split(/\s+/)[1] ?? /·\s*(\w+)\s*·/.exec(p.text)?.[1];

/** The examples of one kind: its block, its text as the reader gets it, its line, and the problem a wrong one names. */
function examplesOf(md, kind) {
  return parseGuide(md)
    .filter((p) => p.type === 'fence' && fenceKind(p) === kind)
    .map((p) => ({
      block: blockOf(p),
      line: p.line,
      code: p.info.split(/\s+/)[2],
      text: p.info.split(/\s+/)[1] ? `// graph: guide · ${blockOf(p)} · format 2\n${p.text}` : p.text,
    }));
}

/** Every example of the guide that is written in the notation and read today. */
export const guideExamples = (md) => examplesOf(md, 'notation');
/** Every example of a slip, with the problem the guide says the reader gives it. */
export const wrongExamples = (md) => examplesOf(md, 'notation-wrong');
/** Every example of a decided form the readers do not read yet. */
export const comingExamples = (md) => examplesOf(md, 'coming');

/** Inline marks of one piece of text: code, bold and links, with every other character kept as text. */
export function inline(text) {
  return text
    .split(/(`[^`]+`)/)
    .map((part) => {
      if (part.startsWith('`') && part.length > 2) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      return escapeHtml(part)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(
          /\[([^\]]+)\]\(([^)]+)\)/g,
          (_w, t, u) => `<a href="${/^[\w-]+$/.test(u) ? `${WIKI}/${u}` : u}">${t}</a>`,
        );
    })
    .join('');
}

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const colourOf = (style, block) => `var(${style.blocks[block]?.colour ?? '--l-pres'})`;

/** The layers' stack and the presentation's bands, as one inline SVG drawn from the page's two tables. */
export function stackSvg(layers, bands, style) {
  const { width, row, gap, bar } = style.stack;
  const y = (n) => 8 + n * (row + gap);
  const stack = layers.map(([number, block, layer, holds], n) => {
    const c = colourOf(style, block);
    return (
      `<g style="--c:${c}"><rect x="1" y="${y(n)}" width="${width - 2}" height="${row}" rx="8" class="box"/>` +
      `<rect x="1" y="${y(n)}" width="${bar}" height="${row}" rx="4" class="bar"/>` +
      `<text x="30" y="${y(n) + row / 2 + 7}" class="num">${escapeHtml(number)}</text>` +
      `<text x="56" y="${y(n) + 24}" class="name">${escapeHtml(block)} · ${escapeHtml(layer)}</text>` +
      `<text x="56" y="${y(n) + 44}" class="what">${escapeHtml(holds)}</text></g>`
    );
  });
  const top = y(layers.length) + 4;
  const half = (width - 2 - gap) / 2;
  const { columns, row: brow, gap: bgap } = style.bands;
  const cells = bands.map(([band, what], n) => {
    const x = 1 + (n % columns) * (half + bgap);
    const by = top + 34 + Math.floor(n / columns) * (brow + bgap);
    return (
      `<rect x="${x}" y="${by}" width="${half}" height="${brow}" rx="6" class="band"/>` +
      `<text x="${x + 10}" y="${by + 21}" class="what"><tspan class="name">${escapeHtml(band)}</tspan> · ${escapeHtml(what)}</text>`
    );
  });
  const height = top + 34 + Math.ceil(bands.length / columns) * (brow + bgap) + 4;
  const label =
    `The layers, from ${layers.at(-1)[1]} at the bottom to ${layers[0][1]} at the top: ` +
    `${layers.map((l) => l[1]).join(', ')}. Beside them, presentation: ${bands.map((b) => b[0]).join(', ')}.`;
  return (
    `<svg class="stack" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(label)}" xmlns="http://www.w3.org/2000/svg">` +
    stack.join('') +
    `<g style="--c:var(${style.bands.colour})"><rect x="1" y="${top}" width="${width - 2}" height="${height - top - 2}" rx="8" class="beside"/>` +
    `<text x="14" y="${top + 24}" class="name">Beside the stack: presentation</text>${cells.join('')}</g></svg>`
  );
}

const comments = (html) => html.replace(/(^|\s)(\/\/.*)$/gm, '$1<span class="c">$2</span>');

function renderPart(p, style, tables) {
  if (p.type === 'para')
    return `<p>${/^_.*_$/.test(p.text) ? `<em>${inline(p.text.slice(1, -1))}</em>` : inline(p.text)}</p>`;
  if (p.type === 'list') return `<ul class="said">${p.items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`;
  if (p.type === 'rule') return '';
  if (p.type === 'fence') {
    const block = blockOf(p);
    const code = comments(escapeHtml(p.text));
    const caption = {
      notation: block ?? 'Notation',
      'notation-wrong': `${block}: a problem, ${p.info.split(/\s+/)[2]}`,
      coming: `Coming, not read yet: ${block}`,
    }[fenceKind(p)];
    return caption
      ? `<figure class="example" style="--c:${colourOf(style, block)}"><figcaption>${escapeHtml(caption)}</figcaption><pre><code>${code}</code></pre></figure>`
      : `<pre><code>${code}</code></pre>`;
  }
  const rows = p.rows.map(
    (r) => `<tr>${r.map((c) => `<td>${c.split('<br>').map(inline).join('<br>')}</td>`).join('')}</tr>`,
  );
  const table =
    `<div class="tbl" role="region" tabindex="0" aria-label="${escapeHtml(tables.label)}"><table>` +
    `<thead><tr>${p.head.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  return table;
}

/** The page's template: the source's parts as HTML inside the home page's chrome, with the home page's words left as {{keys}}. */
export function renderNotationTemplate(md, style) {
  const parts = parseGuide(md);
  const tableOf = (name) => parts.find((p) => p.type === 'table' && p.marker === name);
  const title = parts.find((p) => p.type === 'heading' && p.level === 1).text;
  const first = parts.find((p) => p.type === 'para').text;
  const description = first.slice(0, first.indexOf('.') + 1).replace(/`/g, '');
  const body = ['<section class="hero">'];
  let heading = '';
  for (const p of parts) {
    if (p.type === 'heading') {
      heading = p.text;
      const id = slug(p.text);
      if (p.level === 2) body.push('</section><section aria-labelledby="' + id + '">');
      body.push(
        p.level === 1
          ? `<h1 id="${id}">${inline(p.text)}</h1>`
          : `<h${p.level} id="${id}">${inline(p.text)}</h${p.level}>`,
      );
    } else if (p.type === 'table' && p.marker === 'bands')
      body.push(renderPart(p, style, { label: 'The presentation bands' }));
    else {
      if (p.type === 'table' && p.marker === 'layers')
        body.push(`<div class="figure">${stackSvg(p.rows, tableOf('bands').rows, style)}</div>`);
      body.push(renderPart(p, style, { label: heading }));
    }
  }
  const main = `${body.join('\n        ')}\n      </section>`;
  return `<!doctype html>
<!-- Generated by scripts/notation-page.mjs from ${SOURCE}. Do not edit by hand: change the wiki page and run the script again. -->
<html lang="{{@lang}}" dir="{{@dir}}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}: ThoughtKnot</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="{{@url}}notation.html" />
    <link rel="icon" href="icon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="site.css" />
    <meta name="color-scheme" content="light dark" />
  </head>
  <body class="notation-page">
    <a class="skip" href="#content">{{page.skip}}</a>
    <header class="top">
      <a class="brand" href="{{@url}}"><img src="icon.svg" alt="" width="28" height="28" />ThoughtKnot</a>
      <nav aria-label="{{nav.label}}">
        <ul>
          <li><a href="{{@wiki}}">{{nav.guide}}</a></li>
          <li><a href="{{@repo}}/releases">{{nav.releases}}</a></li>
          <li><a href="{{@repo}}">{{nav.source}}</a></li>
        </ul>
      </nav>
    </header>
    <main id="content">
        ${main}
    </main>
    <footer class="bottom">
      <p>{{footer.trademark}}</p>
      <p class="made">This page is made from <a href="{{@wiki}}/Notation-starter">the wiki page of the same name</a>.</p>
    </footer>
  </body>
</html>
`;
}

export const makeNotationTemplate = (root = ROOT) =>
  renderNotationTemplate(
    readFileSync(join(root, SOURCE), 'utf8'),
    JSON.parse(readFileSync(join(root, 'site/notation.style.json'), 'utf8')),
  );

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const made = makeNotationTemplate();
  const file = join(ROOT, TARGET);
  if (process.argv.includes('--check')) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== made) {
      console.error(`${TARGET} is not what ${SOURCE} gives: run node scripts/notation-page.mjs`);
      process.exit(1);
    }
  } else writeFileSync(file, made);
}
