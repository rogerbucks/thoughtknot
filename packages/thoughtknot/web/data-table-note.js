// The note of a row of a data table (#3542): made and opened from the panel of the row. The note shows the values of its row
// above its own words. They stay in the table, so they are the same in both places.

import { asField, linksOf } from './data-table-model.js';
import { askLinks, goToRow, nameOfLink } from './data-table-pick.js';
import { change, readCell, sayDone, undoable } from './data-table-save.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { untitled } from './common-words.js';
import { readRef, refsIn } from './row-links.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataNote', {
  give: 'Give this row a note',
  giveHint: 'for words, comments and files',
  open: 'Open its note',
  made: 'Made a note for the row.',
  row: 'A row of {table}',
  openTable: 'Open the table {table}',
  openRow: 'Open {name}',
  reading: 'Getting the values of its row.',
  gone: 'No row has this note now. Its row was removed, or it has another note.',
  failed: 'The values of its row could not be read. {why}',
  blank: { one: '{count} column is empty.', other: '{count} columns are empty.' },
  asWell:
    'The note "{title}" is also shown in "{place}". It goes to the Bin with its row, so it is gone from there too.',
  asWellMore: {
    one: 'The note "{title}" is also shown in "{place}", and so is {count} more. They go to the Bin too, so they are gone from there.',
    other:
      'The note "{title}" is also shown in "{place}", and {count} more are in other notes. They go to the Bin too, so they are gone from there.',
  },
  keep: 'Keep it all',
  anyway: 'Remove it all',
  holds: {
    one: '{count} item from the note stays in your notes.',
    other: '{count} items from the note stay in your notes.',
  },
  used: {
    one: '{count} cell in {tables} points to it. It will say that the row is in the Bin.',
    other: '{count} cells in {tables} point to it. They will say that the row is in the Bin.',
  },
  usedMany: {
    one: '{count} cell in {tables} points to these. It will say that the row is in the Bin.',
    other: '{count} cells in {tables} point to these. They will say that the row is in the Bin.',
  },
  usedTable: {
    one: '{count} cell in {tables} points to a row of this table. It will say that the row is in the Bin.',
    other: '{count} cells in {tables} point to rows of this table. They will say that the row is in the Bin.',
  },
  linked: {
    one: '{count} note links to it, and will say that the row is in the Bin.',
    other: '{count} notes link to it, and will say that the row is in the Bin.',
  },
  linkedMany: {
    one: '{count} note links to these, and will say that the row is in the Bin.',
    other: '{count} notes link to these, and will say that the row is in the Bin.',
  },
  linkedTable: {
    one: '{count} note has a field that links to this table. The field goes with it, and comes back when the table does.',
    other:
      '{count} notes have a field that links to this table. The field goes with it, and comes back when the table does.',
  },
  openIt: 'Open',
  making: 'Making the note.',
});

/** The button in the panel of a row. */
export function noteButton(view, row) {
  const { ctx, model } = view;
  const { doc } = ctx;
  const open = (id) => {
    ctx.screen.panels.close({ refocus: false });
    ctx.openNote(id);
  };
  if (row.note) return menuRow(doc, { key: 'data-row-note', label: say('open'), run: () => open(row.note) });
  if (view.isFixed) return null;
  const give = async () => {
    button.disabled = true;
    const panel = ctx.local.dataPanel;
    ctx.setStatus(say('making'));
    const out = await change(ctx, model, [{ op: 'note_for_row', table: model.id, row: row.row }], null);
    if (!out) return void (button.disabled = false);
    ctx.setStatus('');
    const { note } = out.answers[0];
    // The user can have gone on with something else meanwhile.
    const isHere = ctx.screen.panels.current() === 'data-row' && ctx.local.dataPanel === panel;
    await ctx.loadStage();
    const more = isHere ? [] : [{ label: say('openIt'), run: () => ctx.openNote(note) }];
    sayDone(ctx, say('made'), undoable(out), more);
    if (isHere) open(note);
  };
  const button = menuRow(doc, {
    key: 'data-row-note',
    label: say('give'),
    hint: say('giveHint'),
    run: () => void give(),
  });
  return button;
}

/** Which cells of other tables point to what goes, or nothing. */
function usedWords(used, rows) {
  if (used.length === 0) return '';
  const count = used.reduce((sum, one) => sum + one.count, 0);
  const tables = region().list([...new Set(used.map(({ title }) => `"${title || untitled()}"`))]);
  return say(rows === null ? 'usedTable' : isOneRow(rows) ? 'used' : 'usedMany', { count, tables });
}

const isOneRow = (rows) => rows?.length === 1 && rows[0][0] === rows[0][1];
/** How many notes link to what goes, or nothing. A note with two such fields counts for each. */
function linkedWords(notes, rows) {
  const count = notes.reduce((sum, one) => sum + one.count, 0);
  return count > 0 ? say(rows === null ? 'linkedTable' : isOneRow(rows) ? 'linked' : 'linkedMany', { count }) : '';
}

/** What goes with rows, or with a whole table, when they are removed. `said` is for the message afterwards. */
export async function whatGoes(ctx, table, rows = null) {
  const asked = { table, ...(rows ? { rows } : {}) };
  const [{ elsewhere, first, holds }, { used, notes = [] }] = await Promise.all([
    ctx.ask(`${ctx.coreBase()}/data/notes`, asked),
    askLinks(ctx, 'uses', asked),
  ]);
  const names = first && { title: first.title || untitled(), place: first.in || untitled() };
  const text = elsewhere > 1 ? say('asWellMore', { ...names, count: elsewhere - 1 }) : say('asWell', names ?? {});
  const pointing = usedWords(used, rows);
  const ask = [elsewhere > 0 && text, pointing, linkedWords(notes, rows)].filter(Boolean).join(' ');
  return { ask: ask || null, said: holds > 0 ? ` ${say('holds', { count: holds })}` : '' };
}

/** Asks in an open panel. The safe answer comes first and has the focus. */
export function askIn({ doc, screen }, body, text, go) {
  const button = (key, label, run) => menuRow(doc, { key, label, run });
  body.textContent = '';
  const keep = button('remove-keep', say('keep'), () => screen.panels.close());
  body.append(mk(doc, 'p', 'tk-nm-note', text), keep, button('remove-anyway', say('anyway'), go));
  keep.focus();
}

/** The values, one under the other. Empty ones are only counted. */
function drawValues(ctx, { table, title, columns, values, links }) {
  const { doc } = ctx;
  const name = title || untitled();
  const head = barButton(doc, {
    key: `row-table-${table}`,
    label: say('openTable', { table: name }),
    text: say('row', { table: name }),
    iconName: 'open',
    run: () => ctx.openNote(table),
  });
  const list = mk(doc, 'dl', 'tk-dt-values');
  let blank = 0;
  const known = linksOf(links);
  for (const field of columns.map((one) => asField(one, known))) {
    const { text, why } = readCell(field, values[field.id]);
    if (!text) {
      blank += 1;
      continue;
    }
    const value = mk(doc, 'dd', '', text);
    for (const [i, ref] of refsIn(values[field.id]).entries()) {
      if (known.get(ref)?.state === 'gone') continue;
      const to = readRef(ref);
      const label = say('openRow', { name: nameOfLink(field, ref) });
      const run = () => void goToRow(ctx, to.table, to.row);
      value.append(
        barButton(doc, { key: `row-link-${field.id}${i > 0 ? `-${i}` : ''}`, label, iconName: 'open', run }),
      );
    }
    if (why) value.append(mk(doc, 'span', 'tk-f-why', ` ${why}`));
    list.append(mk(doc, 'dt', '', field.name), value);
  }
  return [head, list, blank > 0 && mk(doc, 'p', 'tk-nm-note', say('blank', { count: blank }))].filter(Boolean);
}

/** The row that a note is of. It is read again when the notes are, and what was there stays until then. */
export function renderRowOf(ctx, node) {
  const { doc, local } = ctx;
  const base = ctx.coreBase();
  const box = mk(doc, 'section', 'tk-dt-of');
  const all = (local.rowsOfNotes ??= new Map());
  const key = `${base}/${node.id}`;
  const known = all.get(key) ?? { shown: null, parts: null };
  all.set(key, known);
  known.box = box;
  const draw = () => {
    known.box.textContent = '';
    known.box.append(...(known.parts?.() ?? [mk(doc, 'p', 'tk-nm-note', say('reading'))]));
  };
  draw();
  if (known.shown === ctx.shown) return box;
  const turn = (known.shown = ctx.shown);
  const note = (text) => () => [mk(doc, 'p', 'tk-nm-note', text)];
  const show = (parts) => {
    if (known.shown !== turn || all.get(key) !== known) return;
    known.parts = parts;
    draw();
  };
  ctx.ask(`${base}/data/row`, { note: node.id }).then(
    ({ of }) => show(of ? () => drawValues(ctx, of) : note(say('gone'))),
    (err) => show(note(say('failed', { why: err.message }))),
  );
  return box;
}
