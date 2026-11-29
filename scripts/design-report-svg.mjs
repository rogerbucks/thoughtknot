// The two diagrams of a design doc's bundle, drawn as SVG from the rows of its map (scripts/design-report.mjs).
// The stack draws the layers bottom to top. The map draws each layer with the rules and files that serve it, as links.
// Colours and fonts come from the bundle's sidecar. Nothing here reads a file.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Words of `text` cut into lines of at most `width` characters. */
export function wrap(text, width) {
  const out = [];
  let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + w.length > width) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

export const plain = (s) => s.replace(/`/g, '').replace(/\*\*/g, '');
export const stateOf = (row, style) => {
  const s = row.State.toLowerCase();
  if (!style.states[s]) throw new Error(`layer "${row.Layer}" has state "${row.State}", not one the sidecar knows`);
  return s;
};

/** The legend of states, at (x, y), as SVG. Each state shows its colour, its line and its word. */
function legend(style, x, y) {
  return Object.entries(style.states)
    .map(([, s], i) => {
      const yy = y + i * 22;
      return (
        `<rect x="${x}" y="${yy}" width="26" height="14" rx="3" fill="${s.fill}" stroke="${s.edge}" stroke-width="2"` +
        `${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>` +
        `<text x="${x + 34}" y="${yy + 11}" font-size="12" fill="${style.ink}">${esc(s.label)}</text>`
      );
    })
    .join('');
}

/** The stack: the five layers bottom to top, presentation beside them, and the rule that each names only below. */
export function stackSvg(rows, style, link) {
  const stack = rows.filter((r) => r.Layer !== 'Presentation');
  const beside = rows.find((r) => r.Layer === 'Presentation');
  const H = 74,
    GAP = 10,
    TOP = 50,
    X = 70,
    W = 560;
  const height = TOP + stack.length * (H + GAP) + 90;
  const boxes = stack
    .map((r, i) => {
      const s = style.states[stateOf(r, style)];
      const y = TOP + i * (H + GAP);
      const holds = wrap(plain(r.Holds), 70)
        .map((l, j) => `<tspan x="${X + 16}" dy="${j ? 15 : 0}">${esc(l)}</tspan>`)
        .join('');
      return (
        `<a href="${link(r.Layer)}"><g><title>${esc(r.Layer)}: ${esc(r.State)}</title>` +
        `<rect x="${X}" y="${y}" width="${W}" height="${H}" rx="8" fill="${s.fill}" stroke="${s.edge}" stroke-width="2"` +
        `${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>` +
        `<text x="${X + 16}" y="${y + 24}" font-size="16" font-weight="700" fill="${style.ink}">${stack.length - i}. ${esc(r.Layer)}</text>` +
        `<text x="${X + W - 16}" y="${y + 24}" font-size="12" font-weight="700" text-anchor="end" fill="${s.edge}">${esc(r.State.toUpperCase())}</text>` +
        `<text y="${y + 46}" font-size="12" fill="${style.muted}">${holds}</text></g></a>`
      );
    })
    .join('');
  const bottom = TOP + stack.length * (H + GAP) - GAP;
  const arrow =
    `<line x1="36" y1="${TOP + 6}" x2="36" y2="${bottom - 6}" stroke="${style.muted}" stroke-width="2" marker-end="url(#down)"/>` +
    `<text x="26" y="${(TOP + bottom) / 2}" font-size="12" fill="${style.muted}" text-anchor="middle" transform="rotate(-90 26 ${(TOP + bottom) / 2})">each layer names only the layers below it</text>`;
  let side = '';
  if (beside) {
    const b = style.beside;
    const bx = X + W + 30;
    side =
      `<a href="${link(beside.Layer)}"><g><title>Presentation: beside the stack</title>` +
      `<rect x="${bx}" y="${TOP}" width="210" height="${bottom - TOP}" rx="8" fill="${b.fill}" stroke="${b.edge}" stroke-width="2" stroke-dasharray="${b.dash}"/>` +
      `<text x="${bx + 105}" y="${TOP + 26}" font-size="16" font-weight="700" text-anchor="middle" fill="${style.ink}">Presentation</text>` +
      `<text x="${bx + 105}" y="${TOP + 46}" font-size="12" text-anchor="middle" fill="${style.muted}">beside the stack, not in it</text>` +
      wrap(plain(beside.Holds), 26)
        .map(
          (l, j) =>
            `<text x="${bx + 105}" y="${TOP + 80 + j * 16}" font-size="12" text-anchor="middle" fill="${style.ink}">${esc(l)}</text>`,
        )
        .join('') +
      `<text x="${bx + 105}" y="${bottom - 20}" font-size="12" text-anchor="middle" fill="${style.muted}">reads every layer;</text>` +
      `<text x="${bx + 105}" y="${bottom - 5}" font-size="12" text-anchor="middle" fill="${style.muted}">nothing reads it</text></g></a>`;
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 ${height}" width="900" height="${height}" role="img" aria-labelledby="stack-title" font-family="${esc(style.font)}">` +
    `<title id="stack-title">The five semantic layers, bottom to top, and presentation beside them</title>` +
    `<defs><marker id="down" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${style.muted}"/></marker></defs>` +
    `<rect width="900" height="${height}" fill="${style.paper}"/>` +
    `<text x="${X}" y="30" font-size="18" font-weight="700" fill="${style.ink}">The stack: what each layer holds, and how far ThoughtKnot has it</text>` +
    boxes +
    arrow +
    side +
    legend(style, X, bottom + 24) +
    `</svg>\n`
  );
}

/** The map: one row a layer, with each rule and file it has today as its own link. */
export function mapSvg(rows, style, ctx) {
  const cols = [
    { key: 'Layer', x: 16, w: 150 },
    { key: 'Today', x: 170, w: 340 },
    { key: 'Lives in', x: 515, w: 270 },
    { key: 'State', x: 790, w: 94 },
  ];
  const LINE = 16;
  let y = 76;
  const body = rows
    .map((r) => {
      const state = stateOf(r, style);
      const s = style.states[state];
      const today = r.Today.split(/,\s*|\.\s+/)
        .map((t) => t.trim())
        .filter(Boolean);
      // Words first, then each name in backticks on a line of its own, as a link.
      const items = today.flatMap((t) => {
        const words = t
          .replace(/`[^`]+`/g, '')
          .replace(/\(\s*\)/g, '')
          .replace(/\s+(and|,)?\s*$/, '')
          .trim();
        const names = [...t.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
        return [
          ...(words ? wrap(plain(words), 46).map((l) => ({ text: l })) : []),
          ...names.map((n) => {
            ctx.codeLink(n);
            return { text: n, href: ctx.index.get(n) ?? `${ctx.blob}${n}`, code: true };
          }),
        ];
      });
      const lives = wrap(plain(r['Lives in']), 38);
      const n = Math.max(items.length, lives.length, 2);
      const h = n * LINE + 18;
      const top = y;
      y += h;
      const todayText = items
        .map((it, i) => {
          const t = `<text x="${cols[1].x}" y="${top + 20 + i * LINE}" font-size="12"${it.code ? ` font-family="${esc(style.mono)}"` : ''} fill="${it.href ? style.link : style.ink}">${esc(it.text)}</text>`;
          return it.href ? `<a href="${esc(it.href)}">${t}</a>` : t;
        })
        .join('');
      const livesText = lives
        .map(
          (l, i) =>
            `<text x="${cols[2].x}" y="${top + 20 + i * LINE}" font-size="12" fill="${style.ink}">${esc(l)}</text>`,
        )
        .join('');
      return (
        `<rect x="8" y="${top}" width="884" height="${h}" fill="${state === 'built' ? style.paper : s.fill}" opacity="0.6"/>` +
        `<line x1="8" y1="${top + h}" x2="892" y2="${top + h}" stroke="${style.rule}"/>` +
        `<a href="${ctx.link(r.Layer)}"><text x="${cols[0].x}" y="${top + 20}" font-size="13" font-weight="700" fill="${style.ink}">${esc(r.Layer)}</text></a>` +
        todayText +
        livesText +
        `<rect x="${cols[3].x}" y="${top + 8}" width="${cols[3].w}" height="20" rx="10" fill="${s.fill}" stroke="${s.edge}" stroke-width="1.5"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>` +
        `<text x="${cols[3].x + cols[3].w / 2}" y="${top + 22}" font-size="12" font-weight="700" text-anchor="middle" fill="${s.edge}">${esc(r.State)}</text>`
      );
    })
    .join('');
  const height = y + 24;
  const head = cols
    .map(
      (c) =>
        `<text x="${c.x}" y="64" font-size="12" font-weight="700" fill="${style.muted}">${esc(c.key === 'Today' ? 'Today in ThoughtKnot (each links to its rule or file)' : c.key)}</text>`,
    )
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 ${height}" width="900" height="${height}" role="img" aria-labelledby="map-title" font-family="${esc(style.font)}">` +
    `<title id="map-title">Each layer mapped to the rules and files ThoughtKnot has for it today, and where it lives</title>` +
    `<rect width="900" height="${height}" fill="${style.paper}"/>` +
    `<text x="16" y="30" font-size="18" font-weight="700" fill="${style.ink}">The map: each layer, what serves it today, and where it lives</text>` +
    `<line x1="8" y1="70" x2="892" y2="70" stroke="${style.ink}"/>` +
    head +
    body +
    `</svg>\n`
  );
}
