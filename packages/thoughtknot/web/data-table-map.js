// Data tables and their links on a map (#3542). Each column that points to another table is a line between the two. The lines
// come from the columns as they are now, so a map never says something else than the data.

import { askLinks } from './data-table-pick.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataMap', {
  field: {
    one: 'The field {column} of {from} links to {count} row of {to}',
    other: 'The field {column} of {from} links to {count} rows of {to}',
  },
  column: {
    one: 'The column {column} of {from} points to {to}, in {count} cell',
    other: 'The column {column} of {from} points to {to}, in {count} cells',
  },
});

/** A column as a link between two items. It is as sure as the table, so it is never a dashed line. */
const asLink = ({ from, to, column, name, count }) => ({
  ...{ id: `column:${from}:${column}`, from_id: from, to_id: to, kind: name, column: name, count },
  ...{ direction_mode: 'directed', trust_status: 'official' },
});

/** What a line that comes from a column says about itself. */
export const columnWords = ({ column, count, isField = false }, from, to) =>
  say(isField ? 'field' : 'column', { column, count, from, to });

/**
 * Reads the links between the tables that are on this screen, once for each time that the notes are read. What was there
 * stays until then, and the screen is drawn again only when something is different.
 */
export async function readTableLinks(ctx, { again = false } = {}) {
  const { local } = ctx;
  if (!ctx.userApi()) return;
  const base = ctx.coreBase();
  const known = local.tableLinks?.base === base ? local.tableLinks : { base, shown: null, links: [] };
  local.tableLinks = known;
  if (known.shown === ctx.shown && !again) return;
  known.shown = ctx.shown;
  const turn = (known.turn = {});
  const tables = local.nodes.filter((node) => node.kind === 'dataset' && !node.deleted_at).map(({ id }) => id);
  // One table can only point to itself, and that is no line.
  const { links } = tables.length > 1 ? await askLinks(ctx, 'between', { tables }).catch(() => ({ links: null })) : { links: [] }; // prettier-ignore
  if (!links || known.turn !== turn || local.tableLinks !== known) return;
  const next = links.filter(({ from, to }) => from !== to).map(asLink);
  if (JSON.stringify(next) === JSON.stringify(known.links)) return;
  known.links = next;
  ctx.renderStage();
}
