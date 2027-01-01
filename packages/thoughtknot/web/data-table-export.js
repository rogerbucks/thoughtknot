// One data table as a file that any spreadsheet opens (#3542): the rows that the filter leaves, in the order on the screen.
// The file is made here, and only the user can ask for it.

import { askRows, asField, modelOf, queryOf, readHead } from './data-table-model.js';
import { asText, csvText, headOf, wordsOf } from './table-text.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataFile', {
  what: '{rows} and {columns}, in the order on the screen. Any spreadsheet opens it.',
  rows: { one: '{count} row', other: '{count} rows' },
  columns: { one: '{count} column', other: '{count} columns' },
  hidden: {
    one: '{count} row that the filter or the search hides',
    other: '{count} rows that the filter or the search hides',
  },
  rest: 'totals, and what is in the Bin',
  reading: 'Reading the rows: {done} of {all}.',
  changing: 'The table is being changed. Try again in a moment.',
});

const AT_ONCE = 1000;
const TRIES = 3;

/** What will be in the file, and what will not, in words. */
export async function aboutData(ctx, id, kept = null) {
  const model = modelOf(ctx, id, kept);
  await readHead(ctx, model);
  if (model.why) throw new Error(model.why);
  const { fields, count, all } = model;
  const what = say('what', { rows: say('rows', { count }), columns: say('columns', { count: fields.length }) });
  return {
    what,
    frozenAt: model.frozenAt ?? null,
    left: [all > count && say('hidden', { count: all - count }), say('rest')].filter(Boolean),
  };
}

/** Every row that the filter leaves, or null when somebody changed the table while it was read. */
async function readAll(ctx, model) {
  const { totals: _none, ...query } = queryOf(ctx, model);
  const rows = [];
  let first = null;
  for (;;) {
    const out = await askRows(ctx, model, { ...query, from: rows.length, limit: AT_ONCE });
    first ??= out;
    if (out.as_at !== first.as_at) return null;
    rows.push(...out.rows);
    if (rows.length >= first.count || out.rows.length === 0)
      return { fields: first.columns.map((one) => asField(one, model.links)), rows };
    ctx.setStatus(say('reading', { done: rows.length, all: first.count }));
  }
}

export async function dataAsCsv(ctx, id, kept = null) {
  const model = modelOf(ctx, id, kept);
  for (let n = 0; n < TRIES; n += 1) {
    const found = await readAll(ctx, model);
    if (!found) {
      // A column can be gone since, and what is asked of it is refused.
      model.fields = null;
      await readHead(ctx, model);
      continue;
    }
    const textOf = (field, raw) => {
      const { text = '', isWords } = wordsOf(field, raw) ?? {};
      return isWords ? asText(text) : text;
    };
    const { fields, rows } = found;
    return csvText([
      fields.map((field) => asText(headOf(field))),
      ...rows.map((row) => fields.map((field) => textOf(field, row[field.id]))),
    ]);
  }
  throw new Error(say('changing'));
}
