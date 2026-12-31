// More rows than one request can carry (#3542). They go to a holding place in parts, and none of them counts until all are
// in. Then one request uses them, so it is one step of Undo. Sending a part twice is safe.

import { askRows } from './data-table-model.js';
import { send } from './data-table-save.js';

export const LIMITS = Object.freeze({ rows: 200_000, cells: 5_000_000, columns: 128, cell: 10_000, bytes: 100 * 1024 * 1024 }); // prettier-ignore
const PART_ROWS = 5000;
/** The server takes 2 MB. A sign can take three bytes, so the size is counted in bytes. */
const PART_BYTES = 1_900_000;
let encoder = null;
const sizeOf = (row) => (encoder ??= new TextEncoder()).encode(JSON.stringify(row)).length + 1;

/** Cuts rows into parts that the server takes, each as a first place and the one after the last. */
export function partsOf(rows) {
  const parts = [];
  let from = 0;
  let size = 0;
  for (const [i, row] of rows.entries()) {
    const own = sizeOf(row);
    if (i > from && (i - from === PART_ROWS || size + own > PART_BYTES)) {
      parts.push([from, i]);
      [from, size] = [i, 0];
    }
    size += own;
  }
  if (rows.length > from) parts.push([from, rows.length]);
  return parts;
}

/**
 * Rows on their way, for one or more requests. `hold` sends the parts, and after a failure it goes on from the one that did
 * not arrive. It is no step of Undo, because nothing shows yet. `use` is the change itself.
 */
export function bigSend(ctx, base, { rows, about, onPart = () => {} }) {
  const parts = partsOf(rows);
  const isSmall = parts.length <= 1 && sizeOf(rows) < PART_BYTES;
  const [paste, id] = [ctx.newStep(), ctx.newStep()];
  let sent = 0;
  let asked = null;
  return {
    async hold() {
      for (; !isSmall && sent < parts.length; sent += 1) {
        onPart(sent, parts.length);
        const body = { paste, part: sent + 1, parts: parts.length, about, rows: rows.slice(...parts[sent]) };
        await ctx.ask(`${base}/data/pastes/hold`, body);
      }
      onPart(parts.length, parts.length);
    },
    /** The requests stay the ones of the first try, because they go with the same number. */
    use(requests) {
      asked ??= requests(isSmall ? { rows } : { paste: { id: paste, parts: parts.length } });
      return send(ctx, base, asked, id);
    },
    drop: () => (sent > 0 ? ctx.ask(`${base}/data/pastes/drop`, { paste }) : Promise.resolve()),
  };
}

/** Every value of one column, with its row, whatever the filter is. */
export async function valuesOf(ctx, model, field) {
  const all = [];
  for (let after = null; ;) {
    const { rows } = await askRows(ctx, model, { columns: [field.id], limit: 1000, ...(after ? { after } : {}) });
    all.push(...rows);
    if (rows.length < 1000) return all;
    after = rows.at(-1).row;
  }
}
