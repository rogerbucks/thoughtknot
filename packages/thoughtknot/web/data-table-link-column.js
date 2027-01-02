// Making a column of a data table point to the rows of a table (#3542): which table, and what happens to the words that are in
// it already. Nothing changes until the user has seen how many of them have a row.

import { askLinks } from './data-table-pick.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataLinkColumn', {
  which: 'Rows of which table?',
  own: 'this table itself',
  size: { one: '{count} row', other: '{count} rows' },
  back: 'Back',
  reading: 'Getting the tables.',
  failed: 'That could not be read. {why}',
  notListed: 'Is a table missing? Only data tables are listed. A table in the words of a note has no rows to link to.',
  match: { one: '{count} cell matches a row of {table}.', other: '{count} cells match a row of {table}.' },
  none: {
    one: '{count} cell has no row there, such as "{first}". It stays as it is, and is marked.',
    other: '{count} cells have no row there, such as "{first}". They stay as they are, and are marked.',
  },
  unclear: {
    one: '{count} cell could be more than one row, such as "{first}". It stays as it is, and is marked.',
    other: '{count} cells could be more than one row, such as "{first}". They stay as they are, and are marked.',
  },
  go: 'Make it a link',
});

/** Asks in the panel which table, and gives it to `pick`. `back` draws what was there before. */
export async function askTable(ctx, model, body, { pick, back }) {
  const { doc } = ctx;
  const draw = (...parts) => {
    body.textContent = '';
    body.append(menuHeading(doc, say('which')), ...parts);
    body.append(menuRow(doc, { key: 'data-link-back', label: say('back'), run: back }));
    body.querySelector('button')?.focus();
  };
  const note = (text) => mk(doc, 'p', 'tk-nm-note', text);
  // Nothing draws the panel over the question.
  model.refill = null;
  draw(note(say('reading')));
  try {
    const { tables } = await askLinks(ctx, 'tables', {});
    if (!body.isConnected) return;
    const rows = tables.map(({ id, title, rows: count }) => {
      const hint = id === model.id ? say('own') : say('size', { count });
      const run = () => pick({ table: id, title: title || untitled() });
      return menuRow(doc, { key: `data-link-to-${id}`, label: title || untitled(), hint, run });
    });
    draw(...rows, note(say('notListed')));
  } catch (err) {
    draw(note(say('failed', { why: err.message })));
  }
}

/** Says how many of the words in a column have a row in that table, before it is made a link. */
export async function askMatch(ctx, model, body, { field, to, go, back }) {
  const { doc } = ctx;
  const lines = [];
  try {
    const found = await askLinks(ctx, 'match', { table: model.id, column: field.id, to: to.table });
    const { match, none, unclear } = found;
    if (none + unclear === 0) return void go();
    lines.push(say('match', { count: match, table: to.title }));
    if (none > 0) lines.push(say('none', { count: none, first: found.first_none }));
    if (unclear > 0) lines.push(say('unclear', { count: unclear, first: found.first_unclear }));
  } catch (err) {
    lines.push(say('failed', { why: err.message }));
  }
  if (!body.isConnected) return;
  body.textContent = '';
  const goes = menuRow(doc, { key: 'data-link-go', label: say('go'), run: go });
  // The focus goes to the button, so it is what tells a screen reader what is above it.
  goes.setAttribute('aria-describedby', 'tk-dt-match');
  const said = mk(doc, 'div', '');
  said.id = 'tk-dt-match';
  said.append(...lines.map((text) => mk(doc, 'p', 'tk-nm-note', text)));
  body.append(said, goes, menuRow(doc, { key: 'data-link-back', label: say('back'), run: back }));
  body.querySelector('button')?.focus();
}
