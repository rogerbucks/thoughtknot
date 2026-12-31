// The tool with which an assistant makes a table in one step (#3541): its columns and its rows, all saved or none, and
// taken back with one Undo. It hears of a table like it only when it can read that one.
import { isAlike } from '../web/new-table-data.js';
import { FIELD_KINDS } from '../web/field-values.js';
import { MOST_COLUMNS, MOST_ROWS, makeTable } from './core-repo-tables.mjs';
import { assertNoOfficial, resolveLiveNode } from './mcp-container-tools-helpers.mjs';
import { nodeRefInScope } from './mcp-scope-helpers.mjs';
import { Refusal } from './schema.mjs';

const AI = Object.freeze({ actorKind: 'ai', actorId: 'mcp', source: 'mcp' });
const MOST_ALIKE = 5;

export const TABLE_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_make_table',
    title: 'Make a Table',
    description:
      'Make a table of notes in one step, with its columns and rows. Use it when the user asks for a table, or to turn a list or a document into one. Each row is a note. When there is a table with a name like it, nothing is made and you get that table instead: add to it, or ask the user, and set another to true only when a second one is wanted. A column uses the field of that name when there is one. The table and its rows are new for the user to check, and one Undo takes all of it back.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', description: 'Name of the table.' },
        columns: {
          type: 'array',
          maxItems: MOST_COLUMNS,
          description: 'The columns after the name, which is always there and always first.',
          items: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string', description: 'Heading of the column.' },
              kind: {
                type: 'string',
                enum: Object.keys(FIELD_KINDS),
                description: 'Left out, it follows from the values.',
              },
              choices: { type: 'array', items: { type: 'string' }, description: 'For the kind choice.' },
              currency: { type: 'string', description: 'For the kind money, such as AUD.' },
            },
          },
        },
        rows: {
          type: 'array',
          maxItems: MOST_ROWS,
          description:
            'Each row is a list: its name, then a value for each column in order. Dates as 2026-12-31, numbers as numbers, and null for an empty cell.',
          items: { type: 'array', items: { type: ['string', 'number', 'boolean', 'null'] } },
        },
        into: { type: 'string', description: 'Id of a note that holds others, to put the table in.' },
        topic: { type: 'string', description: 'Research area, when it goes in no note.' },
        another: { type: 'boolean', description: 'Make it although there is a table with a name like it.' },
      },
    },
  },
]);

/** The tables with a name like this one that this assistant can read. */
function tablesLike(db, title, { scope, store }) {
  const all = db
    .prepare(
      `SELECT id, title FROM nodes WHERE deleted_at IS NULL AND role = 'container' AND default_layout = 'table'
       ORDER BY updated_at DESC, id`,
    )
    .all();
  return all.filter((one) => isAlike(one.title, title) && nodeRefInScope(one.id, scope, store)).slice(0, MOST_ALIKE);
}

export function handleTableToolCall(id, toolName, args, { coordinator, appAddress, scope = null, store }) {
  if (toolName !== 'thoughtknot_make_table') return null;
  const { researchDb, researchRepo } = coordinator ?? {};
  if (!researchDb?.isOpen?.()) throw new Refusal('unavailable', 'The notes are not open.');
  assertNoOfficial(args, 'A table');
  const linkTo = (node) => (appAddress ? { link: `${appAddress}/app?note=${encodeURIComponent(node.id)}` } : {});
  const answer = (text, structuredContent) => ({
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text }], structuredContent },
  });
  const alike = args.another === true ? [] : tablesLike(researchDb.db, args.title, { scope, store });
  if (alike.length > 0) {
    const names = alike.map((one) => `"${one.title}" (${one.id})`).join(', ');
    const tables = alike.map((one) => ({ ...one, ...linkTo(one) }));
    return answer(`Nothing was made. There is a table like it: ${names}.`, { made: false, tables });
  }
  const { into, topic, title, columns, rows } = args;
  const parent = into === undefined ? null : resolveLiveNode(researchDb.db, String(into));
  if (into !== undefined && parent?.role !== 'container') {
    throw new Refusal('not_found', 'There is no such note that holds others. Leave into out, or pass another.');
  }
  const made = makeTable(researchRepo, { title, columns, rows, topic, parent_id: parent?.id ?? null }, AI);
  const { table, fields } = made;
  const said = `Made the table "${table.title}" (${table.id}) with ${made.rows.length} rows. It is new for the user to check.`;
  return answer(said, {
    made: true,
    id: table.id,
    title: table.title,
    ...linkTo(table),
    columns: fields.map((f) => ({ id: f.id, name: f.name, kind: f.kind })),
    rows: made.rows,
    trust_status: table.trust_status,
  });
}
