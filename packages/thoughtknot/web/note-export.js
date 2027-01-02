// Saves a table as a file that any spreadsheet opens (#3346). The file is made here, from what is on the screen, and only
// the user can ask for it: no AI tool can start it, and the server never hears of it.

import { Mistake, canHaveFields, isEmptyValue } from './field-values.js';
import { rawOf } from './note-fields-data.js';
import { filterOf, itemsIn } from './note-options.js';
import { NAME } from './note-rules.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { aboutData, dataAsCsv } from './data-table-export.js';
import { region } from './region.js';
import { tableText } from './table-text.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteExport', {
  notLoaded: 'rows that may be missing from the screen, because there are more notes than it can load',
  filterHides: { one: '{count} row that the filter hides', other: '{count} rows that the filter hides' },
  notColumns: { one: '{count} field that is not a column here', other: '{count} fields that are not a column here' },
  mistakes: {
    one: 'the answers of formulas with a mistake, on {count} row',
    other: 'the answers of formulas with a mistake, on {count} rows',
  },
  insideItems: 'what is inside the items',
  neverIn: 'the text of the items, pictures, drawings, links, totals and colours',
  table: 'Table',
  then: 'The table as it was on {when}.',
  notProtected:
    'This note is private, and the file will not be protected. Anyone, or any assistant, who can read your files can read it. Keep it out of folders that an assistant works in.',
  notInFile: 'Not in the file:',
  noTable: 'There is no table here now.',
  inOrder: '{rows} and {columns}, in the order on the screen. Any spreadsheet opens it.',
  rows: { one: '{count} row', other: '{count} rows' },
  columns: { one: '{count} column', other: '{count} columns' },
  saved: 'Saved {name}.',
  fileNotSaved: 'The file was not saved. {message}',
  saveWithoutProtection: 'Save without protection',
  saveFile: 'Save the file',
  saveTable: 'Save the table as a file',
});

/** What is not in the file, in words. */
export function leftOut(ctx, { note, cols, nodes, own }) {
  const { fields, placements, isCut } = ctx.local;
  const all = filterOf(ctx, note.id).rules.length > 0 ? new Set(itemsIn(ctx, note.id)).size : nodes.length;
  const ids = new Set(nodes.map((n) => n.id));
  const hidden = fields.filter((f) => !cols.includes(f) && own.some((node) => !isEmptyValue(rawOf(node, f)))).length;
  const wrong = nodes.filter(
    (n) => canHaveFields(n) && cols.some((c) => !c.isFixed && c !== NAME && rawOf(n, c) instanceof Mistake),
  );
  const parts = [
    (isCut?.nodes || isCut?.placements) && say('notLoaded'),
    all > nodes.length && say('filterHides', { count: all - nodes.length }),
    hidden > 0 && say('notColumns', { count: hidden }),
    wrong.length > 0 && say('mistakes', { count: wrong.length }),
    placements.some((p) => ids.has(p.parent_id)) && say('insideItems'),
  ];
  return [...parts, say('neverIn')].filter(Boolean);
}

export const fileName = (title, ending = 'csv', usual = say('table')) => {
  const name = (title || usual).replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  return `${name.slice(0, 80) || usual}.${ending}`;
};

/** Asks where to put the file, or hands it to the browser's downloads where it can't be asked. False when the user stopped. */
/** Saves a file where the user chooses. `make` can take a while, so the place is asked for first, while the press counts. */
export async function saveFile(ctx, name, make, { label = say('table'), type = 'text/csv' } = {}) {
  const view = ctx.doc.defaultView ?? globalThis;
  if (view.showSaveFilePicker && view.self === view.top) {
    try {
      const types = [{ description: label, accept: { [type]: [name.slice(name.lastIndexOf('.'))] } }];
      const place = await view.showSaveFilePicker({ suggestedName: name, types });
      try {
        const data = await make();
        const out = await place.createWritable();
        await out.write(data);
        await out.close();
      } catch (err) {
        // The browser made an empty file when the place was chosen.
        if ((await place.getFile?.())?.size === 0) await place.remove?.();
        throw err;
      }
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      throw err;
    }
  }
  const data = await make();
  const url = view.URL.createObjectURL(
    new view.Blob([data], { type: type.startsWith('text/') ? `${type};charset=utf-8` : type }),
  );
  const link = mk(ctx.doc, 'a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads it a moment later.
  setTimeout(() => view.URL.revokeObjectURL(url), 10_000);
  return true;
}

/** Says that the copy of a private note is not protected, and what is not in the copy. */
export function warnAndList(ctx, body, left) {
  const { doc } = ctx;
  if (ctx.getZone() === 'private') {
    const text = say('notProtected');
    const warn = mk(doc, 'p', 'tk-x-warn', text);
    warn.setAttribute('role', 'alert');
    body.append(warn);
  }
  if (left.length === 0) return;
  body.append(mk(doc, 'p', 'tk-nm-note', say('notInFile')));
  const list = mk(doc, 'ul', 'tk-x-left');
  list.append(...left.map((text) => mk(doc, 'li', '', text)));
  body.append(list);
}

/** The table that shows, as this screen has it. */
function shownFile(ctx) {
  const table = ctx.local.shownTable;
  if (!table) return null;
  const { note, cols, nodes } = table;
  const what = say('inOrder', {
    rows: say('rows', { count: nodes.length }),
    columns: say('columns', { count: cols.length }),
  });
  return { title: note.title, what, left: leftOut(ctx, table), make: () => tableText(table) };
}

/** The day here, as on the screen, in figures that sort. */
function dayIn(at) {
  const day = new Date(at);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** `kept` names the dated copy that a frozen place shows. */
async function dataFile(ctx, node, kept) {
  const { frozenAt, ...about } = await aboutData(ctx, node.id, kept);
  const file = { ...about, title: node.title, make: () => dataAsCsv(ctx, node.id, kept) };
  if (!frozenAt) return file;
  const what = `${say('then', { when: region().dayOfInstant(frozenAt) })} ${about.what}`;
  return { ...file, what, title: `${node.title}, ${dayIn(frozenAt)}` };
}

function drawExport(ctx, file) {
  const { doc, screen } = ctx;
  const body = screen.body.export;
  body.textContent = '';
  if (!file || !ctx.userApi()) return void body.append(mk(doc, 'p', 'tk-nm-note', say('noTable')));
  const isPrivate = ctx.getZone() === 'private';
  body.append(mk(doc, 'p', 'tk-nm-note', file.what));
  warnAndList(ctx, body, file.left);
  let isBusy = false;
  const run = async () => {
    if (isBusy) return;
    isBusy = true;
    try {
      const name = fileName(file.title);
      if (!(await saveFile(ctx, name, file.make))) return;
      screen.panels.close();
      ctx.setStatus(say('saved', { name }));
    } catch (err) {
      ctx.setStatus(say('fileNotSaved', { message: err.message }));
    } finally {
      isBusy = false;
    }
  };
  const text = isPrivate ? say('saveWithoutProtection') : say('saveFile');
  const row = mk(doc, 'div', 'tk-fx-do');
  row.append(barButton(doc, { key: 'export-save', label: text, text, cls: 'is-main', run: () => void run() }));
  body.append(row);
}

export function openExport(ctx, button) {
  const { screen } = ctx;
  screen.fill.export = () => drawExport(ctx, shownFile(ctx));
  screen.panels.open('export', button);
}

/** The same for a data table (#3542), whose rows are read when the file is made. */
export async function openDataExport(ctx, node, button, kept = null) {
  const { screen } = ctx;
  try {
    const file = await dataFile(ctx, node, kept);
    screen.fill.export = () => drawExport(ctx, file);
    screen.panels.open('export', button);
  } catch (err) {
    ctx.setStatus(err.message);
  }
}

export function dataExportRow(ctx, body, { node, key, button, kept = null }) {
  if (node.kind !== 'dataset' || !ctx.userApi()) return;
  const run = () => void openDataExport(ctx, node, button(), kept);
  body.append(menuRow(ctx.doc, { key, label: say('saveTable'), hint: 'CSV', run }));
}

/** Saves the table that the open note is, or shows, as a file. */
export function tableFileRow(ctx, body, { activeNode, layoutMode }) {
  dataExportRow(ctx, body, { node: activeNode, key: 'more-export', button: ctx.screen.moreButton });
  if (!ctx.userApi() || layoutMode !== 'table' || ctx.local.shownTable?.note.id !== activeNode.id) return;
  const open = () => openExport(ctx, ctx.screen.moreButton());
  body.appendChild(menuRow(ctx.doc, { key: 'more-export', label: say('saveTable'), hint: 'CSV', run: open }));
}
