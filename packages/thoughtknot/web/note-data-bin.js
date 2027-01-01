// The rows and columns of data tables in the Bin, and what a step of the history did to them (#3542).

import { DATA_KINDS } from './field-values.js';
import { asField, linksOf } from './data-table-model.js';
import { readCell, send } from './data-table-save.js';
import { barButton, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { drawTracked } from './track-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { linkWords } from './row-links.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataBin', {
  rows: { one: '{count} row of {table}', other: '{count} rows of {table}' },
  named: '{name}, a row of {table}',
  namedMore: { one: '{name} and {count} more row of {table}', other: '{name} and {count} more rows of {table}' },
  withNotes: { one: '{what}, with a note', other: '{what}, with {count} notes' },
  column: 'The column {name} of {table}',
  removed: 'Removed {day}.',
  removedByAi: 'Removed {day} by an AI tool.',
  putBack: 'Put back',
  putBackThis: 'Put back: {what}',
  isBack: 'Put back: {what}.',
  failed: 'That could not be put back: {why}',
  emptying: 'Still clearing what was removed for good. It goes on by itself.',
  someRows: { one: '{count} row', other: '{count} rows' },
  someColumns: { one: '{count} column', other: '{count} columns' },
  kept: {
    one: '{count} table changed since you opened the Bin, so its removed rows and columns stayed. Look again, and then empty it.',
    other:
      '{count} tables changed since you opened the Bin, so their removed rows and columns stayed. Look again, and then empty it.',
  },
  linked: {
    one: '{count} link points to a row in the Bin. It will only say that the row was removed for good.',
    other: '{count} links point to rows in the Bin. They will only say that the row was removed for good.',
  },
  going: 'The large ones are being cleared now.',
  cellOf: '{row}, {column}',
  row: 'Row {n}',
  nameOf: 'Name of a column',
  kindOf: 'Kind of {column}',
  currencyOf: 'Currency of {column}',
  choiceOf: 'Choice of {column}',
  tableOf: 'Table that {column} points to',
  namesOf: '{column} names the rows',
  severalIn: '{column} allows several links in a cell',
  yes: 'Yes',
  no: 'No',
  linksOf: '{title}, {field}',
  renamed: 'Name of a field that links here',
  moreCells: { one: 'And {count} more cell.', other: 'And {count} more cells.' },
  moreTables: { one: 'And {count} more table.', other: 'And {count} more tables.' },
  reading: 'Getting what changed.',
});

const whatOf = (part) => {
  const table = part.title || untitled();
  if (part.kind !== 'rows') return say('column', { name: part.name, table });
  const { count, name, notes } = part;
  const rows = !name
    ? say('rows', { count, table })
    : count === 1
      ? say('named', { name, table })
      : say('namedMore', { name, count: count - 1, table });
  return notes > 0 ? say('withNotes', { what: rows, count: notes }) : rows;
};

/** One entry in the Bin: all rows that one change removed, or a column. */
export function partRow(ctx, part, { row, again }) {
  const { doc, hostEl } = ctx;
  const what = whatOf(part);
  const press = async () => {
    const { table, removed_by: by, column } = part;
    const request = part.kind === 'rows' ? { op: 'put_back_rows', table, removed_by: by } : { op: 'put_back_column', table, column }; // prettier-ignore
    try {
      await ctx.asStep(() => send(ctx, ctx.coreBase(), [request]));
      await ctx.loadStage();
      showUndoToast({ doc, hostEl, message: say('isBack', { what }), durationMs: 10_000 });
    } catch (err) {
      ctx.setStatus(say('failed', { why: err.message }));
    }
    await again();
  };
  const key = `back-${part.table}-${part.kind === 'rows' ? part.removed_by : part.column}`;
  const button = barButton(doc, { key, label: say('putBackThis', { what }), text: say('putBack'), run: () => void press() }); // prettier-ignore
  const day = part.removed_at ? region().dayOfInstant(part.removed_at) : '';
  return row(doc, {
    title: what,
    hint: day && say(part.actor_kind === 'ai' ? 'removedByAi' : 'removed', { day }),
    button,
  });
}

export const stillEmptying = (doc) => mk(doc, 'p', 'tk-nm-note', say('emptying'));

/** How many rows and columns, for the question before they go and for what is said after. */
export function countParts({ rows = 0, columns = 0 }) {
  return [rows > 0 && say('someRows', { count: rows }), columns > 0 && say('someColumns', { count: columns })].filter(
    Boolean,
  );
}
export const sizeOfParts = (parts) => ({
  rows: parts.reduce((sum, { kind, count }) => sum + (kind === 'rows' ? count : 0), 0),
  columns: parts.filter(({ kind }) => kind === 'column').length,
});

export const linksLost = (count) => say('linked', { count });

export const saidAfterEmptying = ({ tables_kept: kept = 0, emptying = false }) =>
  [kept > 0 && say('kept', { count: kept }), emptying && say('going')].filter(Boolean);

const WHAT = {
  name: 'nameOf',
  kind: 'kindOf',
  currency: 'currencyOf',
  choice: 'choiceOf',
  table: 'tableOf',
  names: 'namesOf',
  several: 'severalIn',
};
const settingIn = (what, one) =>
  what === 'names' || what === 'several'
    ? say(one ? 'yes' : 'no')
    : what === 'kind'
      ? (DATA_KINDS[one] ?? one ?? '')
      : (one ?? '');

function drawTable(doc, { title, columns, first, cells, settings, counts, links, notes = [] }, isOne) {
  const out = isOne ? [] : [mk(doc, 'h3', 'tk-nm-head', title || untitled())];
  const known = linksOf(links);
  const fields = new Map(columns.map((column) => [column.id, asField(column, known)]));
  const inWords = (field, value) => readCell(field, value).text;
  for (const { column, what, was, now } of settings) {
    const name = fields.get(column)?.name ?? '';
    const shown = [was, now].map((one) => settingIn(what, one));
    out.push(mk(doc, 'h3', 'tk-nm-head', say(WHAT[what], { column: name })), drawTracked(doc, ...shown));
  }
  for (const { row, name, column, was, now } of cells) {
    const field = fields.get(column);
    const named = name && inWords(fields.get(first), name);
    const heading = say('cellOf', { row: named || say('row', { n: row }), column: field.name });
    out.push(mk(doc, 'h3', 'tk-nm-head', heading), drawTracked(doc, inWords(field, was), inWords(field, now)));
  }
  for (const { title: note, name, was, now, isName } of notes) {
    const heading = isName ? say('renamed') : say('linksOf', { title: note || untitled(), field: name });
    const shown = [was, now].map((one) => (isName ? one : one ? linkWords(known, one) : ''));
    out.push(mk(doc, 'h3', 'tk-nm-head', heading), drawTracked(doc, ...shown));
  }
  const left = (counts.cells ?? 0) - cells.length;
  if (left > 0) out.push(mk(doc, 'p', 'tk-nm-note', say('moreCells', { count: left })));
  return out;
}

/** The cells of a change in the history. They are asked for when it is opened, because there can be thousands. */
export function drawDataOf(ctx, step) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-hist-data');
  box.append(mk(doc, 'p', 'tk-nm-note', say('reading')));
  const show = (...parts) => {
    box.textContent = '';
    box.append(...parts);
  };
  void ctx
    .userApi()(`${ctx.coreBase()}/history/tables?step=${encodeURIComponent(step)}`)
    .then(
      ({ tables, more }) => {
        const parts = tables.flatMap((one) => drawTable(doc, one, tables.length === 1));
        if (more > 0) parts.push(mk(doc, 'p', 'tk-nm-note', say('moreTables', { count: more })));
        show(...parts);
      },
      (err) => show(mk(doc, 'p', 'tk-nm-note', err.message)),
    );
  return box;
}
