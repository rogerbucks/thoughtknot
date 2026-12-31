// Saves a table as a file that any spreadsheet opens (#3346). The file is made here, from what is on the screen, and only
// the user can ask for it: no AI tool can start it, and the server never hears of it.

import { Mistake, canHaveFields, isEmptyValue, readValue } from './field-values.js';
import { rawOf } from './note-fields-data.js';
import { filterOf, itemsIn } from './note-options.js';
import { CHECKED, NAME } from './note-rules.js';
import { barButton, mk } from './note-screen-menus.js';

/** Marks the text as UTF-8, or some spreadsheets show wrong letters. */
const UTF8 = '\uFEFF';
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Text that starts like this would be run as a formula by a spreadsheet, so it gets the mark that says it is text. */
const asText = (text) => (/^\s*[=+\-@]|^[\t\r]/.test(text) ? `'${text}` : text);
const quoted = (text) => (/[",;\r\n\t]/.test(text) || text.trim() !== text ? `"${text.replaceAll('"', '""')}"` : text);

function headOf({ name, kind, settings }) {
  if (kind === 'money') return `${name} (${settings.currency})`;
  if (kind === 'percent') return `${name} (%)`;
  if (kind === 'duration') return `${name} (days)`;
  return name;
}

/** The value itself and not how it is shown, so that a spreadsheet can go on working with it. */
export function cellText(node, col) {
  if (col === NAME) return asText(node.title || 'Untitled');
  if (col === CHECKED) return node.trust_status === 'official' ? 'Yes' : 'No';
  if (!canHaveFields(node)) return '';
  const raw = rawOf(node, col);
  if (raw instanceof Mistake || isEmptyValue(raw)) return '';
  const { fits, value } = readValue(col, raw);
  if (!fits) return asText(String(raw));
  if (col.kind === 'yesno') return value ? 'Yes' : 'No';
  if (col.kind === 'choice') return asText(col.choices.find((c) => c.id === value).name);
  return col.kind === 'text' ? asText(String(value)) : String(value);
}

export function tableText({ cols, nodes }) {
  const lines = [
    cols.map((col) => asText(headOf(col))),
    ...nodes.map((node) => cols.map((col) => cellText(node, col))),
  ];
  return `${UTF8}${lines.map((line) => line.map(quoted).join(',')).join('\r\n')}\r\n`;
}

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
    (isCut?.nodes || isCut?.placements) &&
      'rows that may be missing from the screen, because there are more notes than it can load',
    all > nodes.length && `${count(all - nodes.length, 'row')} that the filter hides`,
    hidden > 0 && `${count(hidden, 'field')} that ${hidden === 1 ? 'is' : 'are'} not a column here`,
    wrong.length > 0 && `the answers of formulas with a mistake, on ${count(wrong.length, 'row')}`,
    placements.some((p) => ids.has(p.parent_id)) && 'what is inside the items',
  ];
  return [...parts, 'the text of the items, pictures, drawings, links, totals and colours'].filter(Boolean);
}

export const fileName = (title, ending = 'csv', usual = 'Table') => {
  const name = (title || usual).replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  return `${name.slice(0, 80) || usual}.${ending}`;
};

/** Asks where to put the file, or hands it to the browser's downloads where it can't be asked. False when the user stopped. */
/** Saves a file where the user chooses. `make` can take a while, so the place is asked for first, while the press counts. */
export async function saveFile(ctx, name, make, { label = 'Table', type = 'text/csv' } = {}) {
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
    const text =
      'This note is private, and the file will not be protected. Anyone, or any assistant, who can read your files can read it. Keep it out of folders that an assistant works in.';
    const warn = mk(doc, 'p', 'tk-x-warn', text);
    warn.setAttribute('role', 'alert');
    body.append(warn);
  }
  if (left.length === 0) return;
  body.append(mk(doc, 'p', 'tk-nm-note', 'Not in the file:'));
  const list = mk(doc, 'ul', 'tk-x-left');
  list.append(...left.map((text) => mk(doc, 'li', '', text)));
  body.append(list);
}

function drawExport(ctx) {
  const { doc, local, screen } = ctx;
  const body = screen.body.export;
  body.textContent = '';
  const table = local.shownTable;
  if (!table || !ctx.userApi()) return void body.append(mk(doc, 'p', 'tk-nm-note', 'There is no table here now.'));
  const { note, cols, nodes } = table;
  const isPrivate = ctx.getZone() === 'private';
  const what = `${count(nodes.length, 'row')} and ${count(cols.length, 'column')}, in the order on the screen. Any spreadsheet opens it.`;
  body.append(mk(doc, 'p', 'tk-nm-note', what));
  warnAndList(ctx, body, leftOut(ctx, table));
  const run = async () => {
    try {
      const name = fileName(note.title);
      if (!(await saveFile(ctx, name, () => tableText(table)))) return;
      screen.panels.close();
      ctx.setStatus(`Saved ${name}.`);
    } catch (err) {
      ctx.setStatus(`The file was not saved. ${err.message}`);
    }
  };
  const text = isPrivate ? 'Save without protection' : 'Save the file';
  const row = mk(doc, 'div', 'tk-fx-do');
  row.append(barButton(doc, { key: 'export-save', label: text, text, cls: 'is-main', run: () => void run() }));
  body.append(row);
}

export function openExport(ctx, button) {
  const { screen } = ctx;
  screen.fill.export = () => drawExport(ctx);
  screen.panels.open('export', button);
}
