#!/usr/bin/env node
// Builds a design doc's bundle from its Markdown source: two SVG diagrams and a self-contained HTML report.
//
//   node scripts/design-report.mjs docs/design/semantic-layers.md          writes the three files beside it.
//   node scripts/design-report.mjs docs/design/semantic-layers.md --check  writes nothing, and fails if one is stale.
//
// The source is the only file edited by hand. Colours and fonts come from the sidecar, `<stem>.style.json`.
// The diagrams are drawn from the table under the heading "The map". Its columns are Layer, Holds, Today, Lives in and
// State.
//
// Each name in backticks is checked. A spec rule, a Question or a graph-spec `req:` id must exist, and so must a path.
// Each becomes a link to its line on GitHub. One that does not exist stops the build with its name, so no link breaks.
//
// The report needs no network and no script. Its three views, Overview, Working and Full, are radio buttons and CSS.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapSvg, stackSvg, stateOf } from './design-report-svg.mjs';
import { REQUIREMENTS_DIR } from './requirements-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLOB = 'https://github.com/rogerbucks/thoughtknot/blob/main/';
const TREE = 'https://github.com/rogerbucks/thoughtknot/tree/main/';

// How far in each part shows: 1 in every view, 2 from Working on, 3 only in Full. A heading not listed takes 2.
const LEVEL_H2 = {
  'The short answer': 1,
  'The map': 1,
  'How the words are used elsewhere': 3,
  'Decisions for the owner': 1,
  'The words stage': 1,
  'Beside the stack: presentation': 1,
  'Examples by layer': 1,
  'One notation for every layer': 1,
  'Review against the original aims': 1,
  'This bundle': 1,
};
// Inside a layer's section. "Today" is what is done, so Working hides it (it shows what is left).
// A part whose every subsection shows wherever the part does.
const WHOLE_H2 = new Set(['Examples by layer', 'One notation for every layer']);
const LEVEL_H3 = {
  Definition: 1,
  Today: 3,
  Recommendation: 1,
  'The plain notation': 1,
  'How the layers make it simple': 1,
  'Four bands': 1,
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Every rule, Question, Section and Test of the editor spec, and every `req:` id of the graph spec, with its line. */
function specIndex() {
  const index = new Map();
  const add = (file, re) =>
    readFileSync(join(ROOT, file), 'utf8')
      .split('\n')
      .forEach((line, at) => {
        const m = re.exec(line);
        if (m && !index.has(m[1])) index.set(m[1], `${BLOB}${file}?plain=1#L${at + 1}`);
      });
  for (const name of readdirSync(join(ROOT, REQUIREMENTS_DIR)))
    add(`${REQUIREMENTS_DIR}/${name}`, /^\(([a-z0-9_]+):(?:Requirement|Question|Section|Test) /);
  add('requirements/graph-spec.gql', /\bid: '(req:[^']+)'/);
  return index;
}

const RULE_LIKE = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/;

/** A name in backticks as HTML: a link when it is a rule or a path, plain code otherwise. Unknown names are listed. */
function codeLink(name, index, unknown) {
  const code = `<code>${esc(name)}</code>`;
  if (name.startsWith('req:') || RULE_LIKE.test(name)) {
    const href = index.get(name);
    if (!href) unknown.add(name);
    return href ? `<a href="${href}">${code}</a>` : code;
  }
  if (/^[\w.-]+\/[\w./-]+$/.test(name)) {
    const full = join(ROOT, name);
    // this script's own outputs may not be written yet on the first run
    if (/\.(stack|map)\.svg$|\.report\.html$/.test(name)) return `<a href="${BLOB}${name}">${code}</a>`;
    if (!existsSync(full)) {
      unknown.add(name);
      return code;
    }
    return `<a href="${statSync(full).isDirectory() ? TREE : BLOB}${name}">${code}</a>`;
  }
  return code;
}

/** Inline Markdown: code, bold, italics and links. */
function inline(text, ctx) {
  const parts = text.split(/(`[^`]+`)/);
  return parts
    .map((part) => {
      if (part.startsWith('`') && part.endsWith('`') && part.length > 1)
        return codeLink(part.slice(1, -1), ctx.index, ctx.unknown);
      return esc(part)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
    })
    .join('');
}

/** The cells of a Markdown table row. */
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

/** The rows of the table under the heading "The map", as objects keyed by the header. */
function mapRows(md) {
  const at = md.indexOf('\n## The map');
  if (at < 0) throw new Error('no "## The map" heading');
  const lines = md
    .slice(at + 1)
    .split('\n')
    .slice(1);
  const table = [];
  for (const line of lines) {
    if (line.startsWith('## ')) break;
    if (line.trim().startsWith('|')) table.push(cells(line));
    else if (table.length) break;
  }
  const [head, , ...rows] = table;
  if (!head) throw new Error('"The map" has no table');
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** The Markdown body as HTML, each part wrapped with the views it shows in. */
function bodyHtml(md, ctx) {
  const lines = md.split('\n');
  const out = [];
  let h2 = 2,
    h2Text = '',
    h3 = 0,
    open = 0; // open sections: 0, 1 (in an h2) or 2 (in an h3 too)
  const close = (to) => {
    while (open > to) {
      out.push('</section>');
      open--;
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = /^(#{1,4}) (.+)$/.exec(line);
    if (h) {
      const depth = h[1].length,
        text = h[2];
      if (depth === 1) {
        out.push(`<h1>${inline(text, ctx)}</h1>`);
        continue;
      }
      if (depth === 2) {
        close(0);
        h2 = LEVEL_H2[text] ?? (text.startsWith('Layer ') ? 1 : 2);
        h2Text = text;
        out.push(`<section class="lvl-${h2}" id="${slug(text)}">`);
        open = 1;
      } else if (depth === 3) {
        close(1);
        h3 = WHOLE_H2.has(h2Text) ? h2 : Math.max(h2, LEVEL_H3[text] ?? 2);
        out.push(`<section class="lvl-${h3}">`);
        open = 2;
      }
      out.push(`<h${depth}>${inline(text, ctx)}</h${depth}>`);
      continue;
    }
    const img = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line.trim());
    if (img) {
      const svg = ctx.inlineSvg(img[2]);
      out.push(
        svg
          ? `<figure>${svg}<figcaption>${esc(img[1])}</figcaption></figure>`
          : `<img alt="${esc(img[1])}" src="${esc(img[2])}">`,
      );
      continue;
    }
    if (line.startsWith('```')) {
      // A fenced example is shown as it is typed: nothing in it is a link or a name to check.
      const code = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (line.trim().startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
      i--;
      const [head, , ...rest] = rows;
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c, ctx)}</th>`).join('')}</tr></thead><tbody>` +
          rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c, ctx)}</td>`).join('')}</tr>`).join('') +
          '</tbody></table>',
      );
      continue;
    }
    if (/^\s*- /.test(line)) {
      const items = [];
      while (i < lines.length && (/^\s*- /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const l = lines[i++];
        const m = /^(\s*)- (.*)$/.exec(l);
        if (m) items.push({ depth: m[1].length >= 2 ? 1 : 0, text: m[2] });
        else items[items.length - 1].text += ` ${l.trim()}`;
      }
      i--;
      let html = '<ul>',
        inner = false;
      for (const it of items) {
        if (it.depth && !inner) {
          html = html.replace(/<\/li>$/, '') + '<ul>';
          inner = true;
        } else if (!it.depth && inner) {
          html += '</ul></li>';
          inner = false;
        }
        html += `<li>${inline(it.text, ctx)}</li>`;
      }
      out.push(html + (inner ? '</ul></li>' : '') + '</ul>');
      continue;
    }
    if (!line.trim()) continue;
    const para = [line.trim()];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|\s*- |\||!\[)/.test(lines[i + 1]))
      para.push(lines[++i].trim());
    out.push(`<p>${inline(para.join(' '), ctx)}</p>`);
  }
  close(0);
  return out.join('\n');
}

/** Cards made from the map and the sections: each layer's state, and how many rules and gaps its section names. */
function cardsHtml(md, rows, style) {
  const sections = md.split('\n## ');
  const card = (r) => {
    const s = style.states[stateOf(r, style)];
    const sec = sections.find((x) => new RegExp(`^(Layer \\d: the |Beside the stack: )${r.Layer}`, 'i').test(x)) ?? '';
    const rules = new Set([...sec.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+|req:[^`]+)`/g)].map((m) => m[1])).size;
    const gaps = /### Gaps\n([\s\S]*?)(\n### |$)/.exec(sec);
    const gapCount = gaps ? (gaps[1].match(/^- /gm) ?? []).length : 0;
    return (
      `<a class="card" href="#${slug(sec.split('\n')[0] || r.Layer)}" style="border-color:${s.edge};background:${s.fill}">` +
      `<strong>${esc(r.Layer)}</strong><span class="badge" style="color:${s.edge}">${esc(r.State)}</span>` +
      `<span>${rules} rules cited</span><span>${gapCount} gaps</span></a>`
    );
  };
  const count = (section, bullet = /^- /gm) => {
    const m = new RegExp(`\\n## ${section}\\n([\\s\\S]*?)(\\n## |$)`).exec(md);
    return m ? (m[1].match(bullet) ?? []).length : 0;
  };
  return (
    `<div class="cards">${rows.map(card).join('')}</div>` +
    `<p class="counts"><strong>${count('Decisions for the owner', /^- \*\*Open/gm)}</strong> decisions open · ` +
    `<strong>${count('Spec changes it would need')}</strong> spec changes listed, none applied</p>`
  );
}

function css(style) {
  return `
:root{color-scheme:light dark;--ink:${style.ink};--muted:${style.muted};--paper:${style.paper};--rule:${style.rule};--link:${style.link}}
@media (prefers-color-scheme:dark){:root{--ink:#e6edf3;--muted:#9da7b3;--paper:#0d1117;--rule:#30363d;--link:#58a6ff}}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 ${style.font};color:var(--ink);background:var(--paper)}
main{max-width:960px;margin:0 auto;padding:0 20px 60px}a{color:var(--link)}code{font:0.88em ${style.mono}}
pre{background:color-mix(in srgb,var(--ink) 6%,transparent);border:1px solid var(--rule);border-radius:6px;padding:10px 14px;overflow-x:auto}
.banner{background:${style.banner.fill};color:#3b2300;border-bottom:2px solid ${style.banner.edge};padding:8px 20px;font-size:14px}
.views{position:sticky;top:0;background:var(--paper);border-bottom:1px solid var(--rule);padding:10px 20px;display:flex;gap:8px;z-index:2}
body>input[type=radio]{position:absolute;opacity:0;width:1px;height:1px}.views label{padding:4px 12px;border:1px solid var(--rule);border-radius:16px;cursor:pointer}
#v1:checked~.views label[for=v1],#v2:checked~.views label[for=v2],#v3:checked~.views label[for=v3]{background:var(--ink);color:var(--paper)}
#v1:focus-visible~.views label[for=v1],#v2:focus-visible~.views label[for=v2],#v3:focus-visible~.views label[for=v3]{outline:2px solid var(--link)}
#v1:checked~main .lvl-2,#v1:checked~main .lvl-3,#v2:checked~main .lvl-3{display:none}
.hint{color:var(--muted);font-size:14px;margin:12px 0 0}
figure{margin:16px 0;overflow-x:auto}figure svg{max-width:100%;height:auto;border:1px solid var(--rule);border-radius:8px}
figcaption{color:var(--muted);font-size:13px}
table{border-collapse:collapse;width:100%;font-size:14px;margin:12px 0}th,td{border:1px solid var(--rule);padding:6px 8px;text-align:left;vertical-align:top}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin:16px 0}
.card{display:flex;flex-direction:column;gap:2px;padding:10px;border:2px solid;border-radius:8px;color:#1f2328;text-decoration:none;font-size:14px}
.badge{font-weight:700;text-transform:uppercase;font-size:12px}.counts{font-size:15px}
h2{border-bottom:1px solid var(--rule);padding-bottom:4px;margin-top:36px}
@media print{.views{display:none}}
`;
}

function build(mdPath) {
  const md = readFileSync(mdPath, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  const dir = dirname(mdPath),
    stem = basename(mdPath, '.md');
  const style = JSON.parse(readFileSync(join(dir, `${stem}.style.json`), 'utf8'));
  const rows = mapRows(md);
  const index = specIndex(),
    unknown = new Set();
  const anchorOf = (layer) => {
    const h = md.split('\n').find((l) => new RegExp(`^## (Layer \\d: the |Beside the stack: )${layer}`, 'i').test(l));
    return h ? slug(h.slice(3)) : 'the-map';
  };
  const files = {
    [`${stem}.stack.svg`]: stackSvg(rows, style, (l) => `${stem}.report.html#${anchorOf(l)}`),
    [`${stem}.map.svg`]: mapSvg(rows, style, {
      index,
      codeLink: (n) => codeLink(n, index, unknown),
      blob: BLOB,
      link: (l) => `${stem}.report.html#${anchorOf(l)}`,
    }),
  };
  const inlineSvgs = {
    [`${stem}.stack.svg`]: stackSvg(rows, style, (l) => `#${anchorOf(l)}`),
    [`${stem}.map.svg`]: mapSvg(rows, style, {
      index,
      codeLink: (n) => codeLink(n, index, unknown),
      blob: BLOB,
      link: (l) => `#${anchorOf(l)}`,
    }),
  };
  const ctx = { index, unknown, inlineSvg: (src) => inlineSvgs[src]?.replace(/<\?xml[^>]*>/, '') };
  const body = bodyHtml(md, ctx);
  const source = relative(ROOT, mdPath);
  const title = /^# (.+)$/m.exec(md)?.[1] ?? stem;
  files[`${stem}.report.html`] =
    `<!doctype html>\n<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="generator" content="scripts/design-report.mjs"><title>${esc(title)}</title><style>${css(style)}</style></head><body>\n` +
    `<div class="banner"><strong>Generated — do not edit.</strong> Made from <code>${esc(source)}</code> by ` +
    `<code>node scripts/design-report.mjs ${esc(source)}</code>. Edit the source and run it again.</div>\n` +
    `<input type="radio" name="view" id="v1" checked><input type="radio" name="view" id="v2"><input type="radio" name="view" id="v3">\n` +
    `<nav class="views" aria-label="How much to show"><label for="v1">Overview</label><label for="v2">Working</label><label for="v3">Full</label>` +
    `<span class="hint">Overview: where it stands · Working: what is left · Full: the working</span></nav>\n` +
    `<main>\n${cardsHtml(md, rows, style)}\n${body}\n</main></body></html>\n`;
  if (unknown.size)
    throw new Error(`names in backticks that the spec or the repository does not have: ${[...unknown].join(', ')}`);
  return { dir, files };
}

const args = process.argv.slice(2);
const mdPath = args.find((a) => !a.startsWith('--'));
if (!mdPath) {
  console.error('usage: node scripts/design-report.mjs <doc.md> [--check]');
  process.exit(2);
}
try {
  const { dir, files } = build(join(process.cwd(), mdPath));
  const stale = [];
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    if (args.includes('--check')) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== text) stale.push(name);
    } else writeFileSync(path, text);
  }
  if (stale.length) {
    console.error(`design-report: stale, run it again without --check: ${stale.join(', ')}`);
    process.exit(1);
  }
  console.log(`design-report: ${args.includes('--check') ? 'up to date' : 'wrote'} ${Object.keys(files).join(', ')}`);
} catch (e) {
  console.error(`design-report: ${e.message}`);
  process.exit(1);
}
