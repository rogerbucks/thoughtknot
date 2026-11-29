// A board drawn, and said (editor spec §45, board_view and board_keyboard). The core turns a board into one SVG picture
// in the host's colours. Each item is drawn at its place by its kind, lower layers first. Each connector is a line
// with an arrow and its label. Only what is in view is drawn, so a large board stays quick (board_speed). The host
// pans and zooms it as it does a drawing.
//
// Each item is also said in words: its kind, its text and what it joins. That is its title in the picture, for a
// screen reader, and a line of the outline, which lists the whole board as text.
//
// Host-free and pure. The colours are the palette's, and every word is escaped.
import { isolated } from './bidi.ts';
import type { Board, BoardItem, BoardKind, Connector } from './board.ts';
import { cardLines, cardOf, cardSaid } from './board-card.ts';
import { pluginKind } from './board-plugins.ts';
import { clashOf } from './board-clash.ts';
import { orderOn, seenBoard, shownOn } from './board-layers.ts';
import { glyphNamed } from './board-glyphs.ts';
import { DASHES, TEXT_SCALE, formatOf } from './board-format.ts';
import { inkSvg } from './board-ink.ts';
import { connectorRun, inTheWay } from './board-route.ts';
import { commentsSaid, openThreads } from './board-comments.ts';
import { tallyOf, tallySaid } from './board-vote.ts';
import { STYLE } from './layout.ts';
import type { Palette } from './palette.ts';
import { STYLE_HUES } from './style-graph.ts';
import { currentDirection, word } from './words.ts';

/** A place and size on the board. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One line of the outline: the item, how deep it sits inside frames, and what is said of it. */
export interface OutlineLine {
  id: string;
  depth: number;
  said: string;
}

// the size of each kind when its item gives none, and the hue it is drawn in when its style names none
const SIZES: Record<BoardKind, [number, number]> = {
  Sticky: [160, 160],
  Card: [200, 120],
  Text: [200, 40],
  Shape: [120, 80],
  Frame: [400, 300],
  Ink: [120, 80],
  Image: [200, 150],
  Glyph: [48, 48],
  View: [400, 300],
};
/** The page's colour where the host's own page shows through: its token, never a colour written as itself. */
export const PAGE = 'var(--background-primary)';

const HUES: Partial<Record<BoardKind, string>> = {
  Sticky: 'yellow',
  Card: 'blue',
  Shape: 'purple',
  Frame: 'cyan',
  Glyph: 'orange',
};

/** Text made safe to write inside an SVG element or attribute. */
const escaped = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
/** A number as SVG writes it, to two places. */
const num = (x: number) => String(Math.round(x * 100) / 100);

/** An item's box: its own size where written, else its kind's. */
export function itemBox(item: BoardItem): Box {
  const own = item.as ? pluginKind(item.as)?.size : undefined;
  const [w, h] = own ? [own.w, own.h] : SIZES[item.kind];
  return { x: item.x, y: item.y, w: item.w ?? w, h: item.h ?? h };
}

/** Whether two boxes overlap. */
const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether box `a` lies wholly inside box `b`. */
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** The kind of an item, in words: a plug-in's kind by the name it gave. */
const kindSaid = (kind: BoardKind, as?: string) =>
  (as && pluginKind(as)?.said) || word(`board.kind.${kind.toLowerCase() as Lowercase<BoardKind>}`);

/** An item named in words: its kind and text, or its kind alone. */
const glyphOf = (item: BoardItem) =>
  item.kind === 'Glyph' && typeof item.more.glyph === 'string' ? glyphNamed(item.more.glyph) : undefined;

/** What a View item shows, in words: its view type and its graph (board-views.ts). */
const viewSaid = (board: Board, item: BoardItem) =>
  typeof item.more.board === 'string' && item.more.board
    ? word('board.nest.said', { name: item.more.board })
    : word('board.view.said', {
        view: typeof item.more.view === 'string' ? item.more.view : 'force',
        graph: typeof item.more.of === 'string' ? item.more.of : (board.on ?? ''),
      });

const named = (item: BoardItem, board?: Board) => {
  if (item.kind === 'View' && board)
    return word('board.said', { kind: kindSaid(item.kind), text: viewSaid(board, item) });
  const text = item.kind === 'Card' ? cardSaid(cardOf(item)) : (glyphOf(item)?.said ?? item.text);
  return text ? word('board.said', { kind: kindSaid(item.kind, item.as), text }) : kindSaid(item.kind, item.as);
};

/** A board's items by id, and the connectors at each item in the order written: found once for all (board_speed). */
export interface Joins {
  byId: Map<string, BoardItem>;
  at: Map<string, Connector[]>;
}

/** The joins of `board`: so what is said of each of its items is found without going through the whole board again. */
export function joinsOf(board: Board): Joins {
  const at = new Map<string, Connector[]>();
  const add = (id: string, c: Connector) => (at.get(id) ?? at.set(id, []).get(id))?.push(c);
  for (const c of board.connectors) {
    add(c.from, c);
    if (c.to !== c.from) add(c.to, c);
  }
  return { byId: new Map(board.items.map((i) => [i.id, i])), at };
}

/**
 * What is said of an item: its kind, its text, and each item it leads to or comes from, with the connector's label.
 * Saying it of every item of a board takes the board's `joins`, found once.
 */
export function itemSaid(board: Board, item: BoardItem, index: Joins = joinsOf(board)): string {
  const { byId } = index;
  const joins: string[] = [];
  for (const c of index.at.get(item.id) ?? []) {
    const out = c.from === item.id,
      other = byId.get(out ? c.to : c.from);
    if (!other) continue;
    const key = out ? 'board.leads-to' : 'board.comes-from';
    const said = named(other, board);
    joins.push(c.label ? word(`${key}-as`, { other: said, label: c.label }) : word(key, { other: said }));
  }
  const votes = tallySaid(item, (people, list) => word('board.vote.said', { people, list }));
  const talk = commentsSaid(item, (open, done) => word('board.comment.said', { open, done }));
  const clash = clashOf(item);
  const flagged = clash ? word('board.clash.said', { other: clash }) : '';
  return [
    named(item, board),
    ...joins,
    ...(votes ? [votes] : []),
    ...(talk ? [talk] : []),
    ...(flagged ? [flagged] : []),
  ].join('. ');
}

/** The outline: every item once, top to bottom then left to right, with what each frame holds under it. */
export function boardOutline(all: Board): OutlineLine[] {
  const board = seenBoard(all); // a hidden layer's items are not on the board to be read or reached
  const boxes = new Map(board.items.map((i) => [i.id, itemBox(i)]));
  const order = [...board.items].sort((a, b) => a.y - b.y || a.x - b.x);
  const frames = order.filter((i) => i.kind === 'Frame');
  // each item's frame: the smallest frame it lies wholly inside, other than itself
  const parent = new Map<string, string | null>();
  for (const item of order) {
    const box = boxes.get(item.id) as Box;
    const holders = frames.filter((f) => f.id !== item.id && inside(box, boxes.get(f.id) as Box));
    const area = (f: BoardItem) => (boxes.get(f.id) as Box).w * (boxes.get(f.id) as Box).h;
    holders.sort((a, b) => area(a) - area(b));
    parent.set(item.id, holders[0]?.id ?? null);
  }
  const lines: OutlineLine[] = [];
  const joins = joinsOf(board);
  const add = (holder: string | null, depth: number) => {
    for (const item of order)
      if (parent.get(item.id) === holder) {
        lines.push({ id: item.id, depth, said: itemSaid(board, item, joins) });
        if (item.kind === 'Frame') add(item.id, depth + 1);
      }
  };
  add(null, 0);
  return lines;
}

/** An item's text broken into lines that fit its width, at about six tenths of the font size a character. */
function linesOf(text: string, width: number, size: number): string[] {
  const most = Math.max(4, Math.floor(width / (0.6 * size)));
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      if (line && line.length + 1 + w.length > most) {
        lines.push(line);
        line = w;
      } else line = line ? `${line} ${w}` : w;
    }
    lines.push(line);
  }
  return lines;
}

/** One item drawn: its shape in its hue, its text inside it, and what is said of it as its title. */
function itemSvg(board: Board, item: BoardItem, palette: Palette, joins: Joins, direction: 'ltr' | 'rtl'): string {
  const box = itemBox(item);
  // right to left, words start at the item's right edge and its marks swap sides; the item keeps its place
  const rtl = direction === 'rtl';
  const own = item.style && STYLE_HUES.includes(item.style) ? item.style : undefined;
  const hue = own ?? (item.as ? pluginKind(item.as)?.hue : undefined) ?? HUES[item.kind];
  const fill = item.kind === 'Frame' || !hue ? 'none' : palette.fill(hue);
  const stroke = hue ? palette.blend(hue, STYLE.line_mix) : palette.edge;
  const look = formatOf(item);
  // its own line where it has one; else a frame, and a stroke with no points, are dashed
  const dashes = look.line ? DASHES[look.line] : item.kind === 'Frame' || item.kind === 'Ink' ? DASHES.dashed : '';
  const inkLine = look.line ? DASHES[look.line] : '';
  const ink =
    item.kind === 'Ink' ? inkSvg(item, hue ? palette.blend(hue, STYLE.line_mix) : palette.text, inkLine) : null;
  const dash = dashes ? ` stroke-dasharray="${dashes}"` : '';
  const corner =
    item.kind === 'Card' || item.kind === 'Frame' || item.kind === 'View' ? 8 : item.kind === 'Shape' ? box.h / 2 : 2;
  const shape =
    ink ??
    (item.kind === 'Text'
      ? ''
      : `<rect x="${num(box.x)}" y="${num(box.y)}" width="${num(box.w)}" height="${num(box.h)}" rx="${num(corner)}" fill="${fill}" stroke="${stroke}"${dash}/>`);
  const quiet = item.kind === 'Frame' || item.kind === 'View';
  const size = (quiet ? STYLE.kind_font_size : STYLE.font_size) * TEXT_SCALE[look.size];
  const pad = 8;
  const rows =
    item.kind === 'Card'
      ? cardLines(cardOf(item)).flatMap((l) => linesOf(l.text, box.w - 2 * pad, size).map((t) => ({ ...l, text: t })))
      : item.kind === 'View'
        ? [{ text: viewSaid(board, item), role: 'body' as const }]
        : item.text
          ? linesOf(item.text, box.w - 2 * pad, size).map((t) => ({ text: t, role: 'body' as const }))
          : [];
  const start = rtl ? box.x + box.w - pad : box.x + pad;
  const end = rtl ? box.x + pad : box.x + box.w - pad;
  const anchor = (at: 'start' | 'end') => ((at === 'end') !== rtl ? ' text-anchor="end"' : '');
  const text = rows
    .map(
      (l, i) =>
        `<tspan x="${num(start)}" y="${num(box.y + pad + size * (1 + i * STYLE.line_height))}"${l.role === 'title' ? ' font-weight="bold"' : ''}${l.role === 'row' ? ` fill="${palette.muted}"` : ''}>${isolated(escaped(l.text))}</tspan>`,
    )
    .join('');
  const glyph = glyphOf(item);
  const mark = glyph
    ? `<text x="${num(box.x + box.w / 2)}" y="${num(box.y + box.h / 2)}" font-size="${num(Math.min(box.w, box.h) * 0.7)}" text-anchor="middle" dominant-baseline="central" aria-hidden="true">${glyph.char}</text>`
    : '';
  const words = text
    ? `<text font-family="${STYLE.font}" font-size="${num(size)}"${anchor('start')}${look.bold ? ' font-weight="bold"' : ''} fill="${quiet ? palette.muted : palette.text}" aria-hidden="true">${text}</text>`
    : '';
  const open = openThreads(item);
  const talk = open
    ? `<text x="${num(start)}" y="${num(box.y + box.h - pad)}" font-family="${STYLE.font}" font-size="${num(STYLE.kind_font_size)}"${anchor('start')} fill="${palette.muted}" aria-hidden="true" data-comments="${open}">${isolated(escaped(word('board.comment.badge', { open })))}</text>`
    : '';
  const tally = tallyOf(item);
  const votes = tally.total
    ? `<text x="${num(end)}" y="${num(box.y + box.h - pad)}" font-family="${STYLE.font}" font-size="${num(STYLE.kind_font_size)}"${anchor('end')} fill="${palette.muted}" aria-hidden="true" data-votes="${tally.total}">${isolated(escaped(tally.reactions.map((r) => `${r.reaction} ${r.count}`).join('  ')))}</text>`
    : '';
  const flagAt = rtl ? box.x + 4 : box.x + box.w - 18;
  const flag = clashOf(item)
    ? `<g aria-hidden="true" data-clash="${escaped(clashOf(item) ?? '')}"><path d="M${num(flagAt)} ${num(box.y + 4)}h14l-7 12z" fill="${palette.text}"/><text x="${num(flagAt + 7)}" y="${num(box.y + 14)}" font-size="9" text-anchor="middle" fill="${palette.page ?? PAGE}">!</text></g>`
    : '';
  const slot =
    item.kind === 'View' || item.kind === 'Image' ? ` data-${item.kind.toLowerCase()}="${escaped(item.id)}"` : '';
  return `<g data-item="${escaped(item.id)}"${slot} role="img"><title>${escaped(itemSaid(board, item, joins))}</title>${shape}${mark}${words}${votes}${talk}${flag}</g>`;
}

/** The part of the board drawn: from the origin, or further up and left, to the furthest item. */
export function boardFrame(board: Board): Box {
  const boxes = board.items.map(itemBox);
  const x = Math.min(0, ...boxes.map((b) => b.x)),
    y = Math.min(0, ...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(1, ...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(1, ...boxes.map((b) => b.y + b.h)) - y,
  };
}

/**
 * The board as one SVG picture in `palette`'s colours. With `view`, only the items that meet it are drawn, and only the
 * connectors with an end among them. Lower layers come first, then the order written.
 * A hidden layer's items are not drawn, and the frame stays as it was, so nothing jumps (board_layers).
 */
export function boardSvg(
  board: Board,
  palette: Palette,
  view?: Box,
  direction: 'ltr' | 'rtl' = currentDirection(),
): string {
  const boxes = new Map(board.items.map((i) => [i.id, itemBox(i)]));
  const order = (item: BoardItem) => orderOn(board, item);
  const shown = board.items
    .map((item, at) => ({ item, at }))
    .filter(({ item }) => shownOn(board, item) && (!view || meets(boxes.get(item.id) as Box, view)))
    .sort((a, b) => order(a.item) - order(b.item) || (a.item.layer ?? 0) - (b.item.layer ?? 0) || a.at - b.at)
    .map(({ item }) => item);
  const near = new Set(shown.map((i) => i.id));
  const joins = joinsOf(board);
  // what a connector goes round: every item but a frame, which holds others, and a stroke
  const inWay = inTheWay(
    seenBoard(board)
      .items.filter((i) => i.kind !== 'Frame' && i.kind !== 'Ink')
      .map((i) => boxes.get(i.id) as Box),
  );
  const lines = seenBoard(board).connectors.flatMap((c) => {
    const a = boxes.get(c.from),
      b = boxes.get(c.to);
    if (!a || !b || (!near.has(c.from) && !near.has(c.to))) return [];
    const run = connectorRun(c, a, b, inWay(a, b));
    const label = c.label
      ? `<text x="${num(run.mid[0])}" y="${num(run.mid[1] - 4)}" font-family="${STYLE.font}" font-size="${num(STYLE.kind_font_size)}" text-anchor="middle" fill="${palette.muted}">${isolated(escaped(c.label))}</text>`
      : '';
    const tips =
      (c.tips === 'none' ? '' : ' marker-end="url(#board-arrow)"') +
      (c.tips === 'both' ? ' marker-start="url(#board-arrow)"' : '');
    const shape = run.line
      ? `<line x1="${num(run.line[0][0])}" y1="${num(run.line[0][1])}" x2="${num(run.line[1][0])}" y2="${num(run.line[1][1])}" stroke="${palette.edge}"${tips}/>`
      : `<path d="${run.path}" fill="none" stroke="${palette.edge}"${tips}/>`;
    return [`<g data-connector="${escaped(`${c.from}-${c.to}`)}">${shape}${label}</g>`];
  });
  const frame = view ?? boardFrame(board);
  const box = `${num(frame.x)} ${num(frame.y)} ${num(frame.w)} ${num(frame.h)}`;
  const page = palette.page ? ` style="background:${palette.page}"` : '';
  const sheet = palette.style ? `<style>${palette.style}</style>` : '';
  const arrow = `<defs><marker id="board-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${palette.edge}"/></marker></defs>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${num(frame.w)}" height="${num(frame.h)}" role="img"${page}>` +
    `${sheet}<title>${escaped(word('board.title', { name: board.name }))}</title>${arrow}` +
    `${shown.map((i) => itemSvg(board, i, palette, joins, direction)).join('')}${lines.join('')}</svg>`
  );
}
