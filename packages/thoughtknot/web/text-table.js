// A table that is typed in the words of a note (#3456), as cells that can be joined and split. It is stored as a Markdown
// table: a joined cell keeps its words in its first place, and a sign stands in the other places it takes. An older version
// of the app, or another program, shows the signs as words and keeps them. How they are read is in mm-markdown.js.

const signs = () => globalThis.window?.__TK_MARKDOWN__?.tables;

const ends = ({ r, c, h, w }) => ({ bottom: r + h, side: c + w });
const inside = (a, b) => a.r < ends(b).bottom && b.r < ends(a).bottom && a.c < ends(b).side && b.c < ends(a).side;

/** The table in the words that starts at `at`: `{ from, to, table }`, or null when there is none now. */
export function findTable(words, at) {
  const read = signs();
  if (!read || at > words.length || (at > 0 && words[at - 1] !== '\n')) return null;
  const lines = words.slice(at).split('\n');
  if (!read.isTableStart(lines, 0)) return null;
  const its = read.tableLines(lines, 0);
  return { from: at, to: at + its.join('\n').length, table: readTable(its) };
}

/** A row can be longer than the headings. Its last cells don't show when the words are read, and here they do. */
function readTable([head, line, ...body]) {
  const { splitTableRow, parseTableAlignments, cellsOf } = signs();
  const rows = [head, ...body].map(splitTableRow);
  const width = Math.max(...rows.map((row) => row.length));
  return { height: rows.length, width, aligns: parseTableAlignments(line), cells: cellsOf(rows, width) };
}

const LINES = { left: '---', center: ':---:', right: '---:' };

/** The table as Markdown. A `plain` one has empty places instead of signs, for a program that does not know those. */
export function writeTable({ height, width, aligns, cells }, { plain = false } = {}) {
  const { BESIDE, ABOVE } = signs();
  const rows = Array.from({ length: height }, () => Array(width).fill(''));
  for (const { r, c, h, w, text } of cells) {
    if (!plain) for (let down = 0; down < h; down += 1) rows[r + down].fill(down > 0 ? ABOVE : BESIDE, c, c + w);
    // Only `\|` means something in a cell. Every other backslash is one that the user typed, and stays as it is.
    const words = text.replace(/\s*\n\s*/g, ' ').trim();
    rows[r][c] = words.split('|').join('\\|');
  }
  const line = (all) => `| ${all.join(' | ')} |`;
  const marks = Array.from({ length: width }, (_, c) => LINES[aligns[c]] ?? LINES.left);
  return [line(rows[0]), line(marks), ...rows.slice(1).map(line)].join('\n');
}

const inOrder = (cells) => cells.toSorted((a, b) => a.r - b.r || a.c - b.c);

/** The cell that takes a place in the table. */
export const cellAt = ({ cells }, r, c) => cells.find((one) => inside(one, { r, c, h: 1, w: 1 }));

/** Joins a cell with what is beside it or below it. The words of all of them stay, in reading order. */
export function join(table, cell, way) {
  const area = { ...cell, h: cell.h + (way === 'down' ? 1 : 0), w: cell.w + (way === 'across' ? 1 : 0) };
  if (ends(area).bottom > table.height || ends(area).side > table.width) return null;
  // A joined cell that is only partly in it comes in as a whole.
  for (let isMore = true; isMore;) {
    isMore = false;
    for (const one of table.cells.filter((it) => inside(it, area))) {
      const [r, c] = [Math.min(area.r, one.r), Math.min(area.c, one.c)];
      const h = Math.max(ends(area).bottom, ends(one).bottom) - r;
      const w = Math.max(ends(area).side, ends(one).side) - c;
      isMore ||= r !== area.r || c !== area.c || h !== area.h || w !== area.w;
      Object.assign(area, { r, c, h, w });
    }
  }
  const its = table.cells.filter((one) => inside(one, area));
  area.text = its
    .map(({ text }) => text.trim())
    .filter(Boolean)
    .join(' ');
  return { ...table, cells: inOrder([...table.cells.filter((one) => !its.includes(one)), area]) };
}

/** Empty cells in every place that no cell takes. */
function filled(table) {
  const taken = new Set();
  for (const { r, c, h, w } of table.cells)
    for (let down = 0; down < h; down += 1) for (let i = 0; i < w; i += 1) taken.add(`${r + down}|${c + i}`);
  const more = [];
  for (let r = 0; r < table.height; r += 1)
    for (let c = 0; c < table.width; c += 1) if (!taken.has(`${r}|${c}`)) more.push({ r, c, h: 1, w: 1, text: '' });
  return { ...table, cells: inOrder([...table.cells, ...more]) };
}

/** A joined cell becomes single ones again. Its words stay in the first. */
export const split = (table, cell) =>
  filled({ ...table, cells: table.cells.map((one) => (one === cell ? { ...one, h: 1, w: 1 } : one)) });

const SIDES = { row: ['r', 'h', 'height'], column: ['c', 'w', 'width'] };

/** Puts an empty row or column before place `at`. A joined cell that is on both sides of it grows. */
export function add(table, kind, at) {
  const [place, size, all] = SIDES[kind];
  const cells = table.cells.map((one) => {
    if (one[place] >= at) return { ...one, [place]: one[place] + 1 };
    return one[place] + one[size] > at ? { ...one, [size]: one[size] + 1 } : one;
  });
  const aligns = kind === 'column' ? table.aligns.toSpliced(at, 0, 'left') : table.aligns;
  return filled({ ...table, aligns, cells, [all]: table[all] + 1 });
}

/** Takes the row or column at `at` out. A joined cell that is also in another one stays, with its words. */
export function takeOut(table, kind, at) {
  const [place, size, all] = SIDES[kind];
  if (table[all] < 2) return null;
  const cells = table.cells.flatMap((one) => {
    if (one[place] > at) return [{ ...one, [place]: one[place] - 1 }];
    if (one[place] + one[size] <= at) return [one];
    return one[size] > 1 ? [{ ...one, [size]: one[size] - 1 }] : [];
  });
  const aligns = kind === 'column' ? table.aligns.toSpliced(at, 1) : table.aligns;
  return { ...table, aligns, cells, [all]: table[all] - 1 };
}

export const emptyTable = () => filled({ height: 3, width: 2, aligns: [], cells: [] });
export const isEmptyTable = ({ cells }) => cells.every(({ text }) => !text.trim());

/** Words to copy out of the app: each table with joined cells is an ordinary one there. */
export function plainTables(words) {
  const read = signs();
  if (!read || !(words.includes(read.BESIDE) || words.includes(read.ABOVE))) return words;
  const lines = words.split('\n');
  const out = [];
  let fence = null;
  for (let i = 0; i < lines.length;) {
    const [mark] = /^(?:`{3,}|~{3,})/.exec(lines[i]) ?? [];
    if (fence)
      fence = lines[i].trim() === fence[0].repeat(Math.max(fence.length, lines[i].trim().length)) ? null : fence;
    else if (mark) fence = mark;
    else if (read.isTableStart(lines, i)) {
      const its = read.tableLines(lines, i);
      const table = readTable(its);
      // One without joined cells is copied just as it was typed.
      out.push(...(table.cells.some(({ h, w }) => h * w > 1) ? writeTable(table, { plain: true }).split('\n') : its));
      i += its.length;
      continue;
    }
    out.push(lines[i]);
    i += 1;
  }
  return out.join('\n');
}
