// The headings between the rows of a grouped data table (#3840). Each is as high as a row, so the place of every line can
// still be worked out without drawing the others. The server says which groups there are and where each one starts.

import { totalsFor } from './note-totals.js';
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { waysOf } from './data-table-model.js';
import { isNumber } from './data-table-save.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataGroups', {
  group: { one: '{name}, {count} row', other: '{name}, {count} rows' },
  total: '{total}: {text}',
});

/** How many lines there are: the rows, and a heading for each group. */
export const linesIn = ({ count, groups }) => count + groups.length;

/** The line that a row is on. */
export const lineOf = ({ groups }, i) => i + groups.findLastIndex(({ from }) => from <= i) + 1;

/** What is on a line: `i` is the row, or under a heading the first row of its `group`. */
export function onLine({ groups }, line) {
  const at = groups.findLastIndex(({ from }, n) => from + n <= line);
  const group = groups[at];
  return group && group.from + at === line ? { i: group.from, group } : { i: line - at - 1, group: null };
}

export const groupAt = ({ groups }, i) => groups.findLast(({ from }) => from <= i) ?? null;

/** What a screen reader says when the user comes to another group. */
export const groupWords = ({ name, count }) => say('group', { name, count });

/** One heading: the name of the group, how many rows it has, and what they come to under each column. */
export function groupLine({ ctx, model, isFixed }, group, line) {
  const { doc } = ctx;
  const { totals: kinds } = waysOf(ctx, model);
  const tr = mk(doc, 'tr', 'tk-g-row tk-dt-group');
  tr.setAttribute('aria-rowindex', String(line + 2));
  tr.append(mk(doc, 'td', 'tk-dt-n'));
  for (const [x, field] of model.fields.entries()) {
    const cell = mk(doc, x === 0 ? 'th' : 'td', x === 0 ? 'is-name' : isNumber(field) ? 'is-number' : '');
    if (x === 0) {
      cell.setAttribute('scope', 'rowgroup');
      cell.setAttribute('aria-label', groupWords(group));
      const words = mk(doc, 'span', 'tk-dt-group-name');
      words.append(
        mk(doc, 'span', 'tk-g-name', group.name),
        mk(doc, 'span', 'tk-g-count', region().number(group.count)),
      );
      cell.title = groupWords(group);
      cell.append(words);
    }
    const total = kinds[field.id] && group.totals.find(({ column }) => column === field.id);
    if (total) {
      const text = say('total', { total: totalsFor(field)[total.total], text: total.text });
      const el = mk(doc, 'span', 'tk-dt-group-sum', total.text);
      el.title = text;
      (x === 0 ? cell.firstChild : cell).append(el);
      if (x === 0) cell.setAttribute('aria-label', `${groupWords(group)}, ${text}`);
    }
    tr.append(cell);
  }
  // The line goes on under the button that adds a column.
  if (!isFixed) tr.append(mk(doc, 'td', 'tk-dt-add'));
  return tr;
}
