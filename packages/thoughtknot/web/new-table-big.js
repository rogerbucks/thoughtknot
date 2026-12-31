// The part of the New Table panel for a large paste or a file (#3542): what was understood, how to put it right, and going
// on when it stopped part-way. More rows than a note table takes become a data table.

import { isYearUsual } from './data-table-kinds.js';
import { lookAt, makeJob, rowsOf, separatorOf, textOf } from './data-table-import.js';
import { LIMITS } from './data-table-big.js';
import { barButton, menuHeading, menuRow, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { region } from './region.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('bigTable', {
  file: 'Choose a file',
  fileHint: '.csv, .tsv or .txt',
  excel: 'In Excel or Numbers, save it as CSV first. Then choose that file.',
  reading: 'Reading it.',
  tooBig: 'That file is over 100 MB. Split it into smaller ones first.',
  sending: 'Saving part {part} of {parts}.',
  headed: 'The first row is the headings',
  dates: 'Dates are',
  dmy: 'Day, month, year',
  mdy: 'Month, day, year',
  ymd: 'Year, month, day',
  lost: 'The last answer did not arrive. {why} Carry on is safe: nothing is added twice.',
  stopped: 'It stopped before all of it was saved. {why} Nothing shows until all of it is in.',
  goOn: 'Carry on',
  drop: 'Let it go',
  left: 'Not finished before',
  leftOne: 'Let go of "{name}"',
  change: 'Change',
  made: 'Made "{title}".',
  edited: 'The table was changed since. Change the kind of a column from its heading.',
  sizeOf: '{columns} and {rows} to put in it.',
  columns: { one: '{count} column', other: '{count} columns' },
  rows: { one: '{count} row', other: '{count} rows' },
});

/** Long enough to look at the table first. */
const SHOWN_MS = 60_000;
const FILE_KINDS = '.csv,.tsv,.tab,.txt,text/csv,text/plain,text/tab-separated-values';

/** What a note table takes. Anything larger is a data table. */
export const NOTE_ROWS = 1000;
export const NOTE_COLUMNS = 41;

const withoutEnding = (name) => name.replace(/\.[a-z]{2,4}$/i, '').trim();

/** Rows as the panel needs them: `copied` for a note table, or else `found` for a data table. */
function sort(rows, name) {
  const found = lookAt(rows, name);
  const isSmall = rows.length <= NOTE_ROWS + 1 && found.wide <= NOTE_COLUMNS && found.wide > 1 && found.isHeaded;
  if (!isSmall) return { found };
  const [heads, ...body] = rows.map((row) => Array.from({ length: found.wide }, (_, i) => row[i] ?? ''));
  return { copied: { heads, rows: body }, name };
}

export const readPaste = async (text) => sort(await rowsOf(text, '\t'), '');

export async function readFile(file) {
  if (file.size > LIMITS.bytes) throw new Error(say('tooBig'));
  const text = textOf(new Uint8Array(await file.arrayBuffer()));
  return sort(await rowsOf(text, separatorOf(text)), withoutEnding(file.name));
}

/** Reads the values and sends them, so that making the table is one short step. `big` keeps the job for a second try. */
export async function sendBig(ctx, big, title) {
  big.job ??= await makeJob(ctx, big.found, { title, onPart: big.onPart });
  await big.job.hold();
}

const lastChange = async (ctx, table) =>
  (await ctx.ask(`${ctx.coreBase()}/data/read`, { table: table.id, limit: 1 })).as_at;

/** Says what was made, with Undo, and with Change for as long as the line is there. */
export async function sayMade(ctx, { table, entry, unsure }, { found }, again) {
  const { doc, hostEl } = ctx;
  const made = await lastChange(ctx, table).catch(() => null);
  const onUndo = undoThis(ctx, { entry });
  const change = async () => {
    if ((await lastChange(ctx, table).catch(() => null)) !== made) return void ctx.setStatus(say('edited'));
    await onUndo();
    again({ found, title: table.title });
  };
  const message = [say('made', { title: table.title }), unsure].filter(Boolean).join(' ');
  showUndoToast({ doc, hostEl, message, onUndo, more: [{ label: say('change'), run: change }], durationMs: SHOWN_MS });
}

/** The rows of the panel about what was read. `state` is the panel's own, and `draw` fills it again. */
export function bigRows(ctx, state, { go, draw }) {
  const { doc } = ctx;
  const { big } = state;
  const { found } = big;
  if (state.why) {
    const drop = () => {
      void big.job?.drop()?.catch(() => {});
      // When only the last answer was lost, the table is there after all, and then it shows.
      void ctx.loadStage();
      Object.assign(state, { big: null, why: null });
      draw();
    };
    return [
      menuRow(doc, { key: 'table-go-on', label: say('goOn'), run: go }),
      menuRow(doc, { key: 'table-drop', label: say('drop'), run: drop }),
    ];
  }
  const set = (change) => () => {
    Object.assign(found, change);
    draw();
  };
  const { isHeaded, order, isOpen } = found;
  const isTicked = (one) => order === one && (found.isChosen || !found.isMixed);
  const rows = [
    menuRow(doc, {
      key: 'table-headed',
      label: say('headed'),
      checked: isHeaded,
      run: set({ isHeaded: !isHeaded }),
    }),
  ];
  if (!isOpen) return rows;
  const both = mk(doc, 'div', 'tk-nm-seg');
  both.setAttribute('role', 'group');
  both.setAttribute('aria-label', say('dates'));
  for (const one of isYearUsual() ? ['ymd', 'dmy', 'mdy'] : ['dmy', 'mdy'])
    both.append(menuRow(doc, { key: `table-${one}`, label: say(one), checked: isTicked(one), run: set({ order: one, isChosen: true }) })); // prettier-ignore
  return [...rows, menuHeading(doc, say('dates')), both];
}

/** One line about what is read, or on its way. */
export function saysOf({ big, why, sent, isIn }) {
  if (why) return say(isIn ? 'lost' : 'stopped', { why });
  if (sent) return say('sending', { part: sent[0], parts: sent[1] });
  const { rows, wide, isHeaded } = big.found;
  const count = rows.length - (isHeaded ? 1 : 0);
  return say('sizeOf', { columns: say('columns', { count: wide }), rows: say('rows', { count }) });
}
export const readingNow = () => say('reading');

/** The way to a file on this device, and what an earlier paste left behind. */
export function fileRows(ctx, { onFile }) {
  const { doc } = ctx;
  const box = mk(doc, 'div', 'tk-nm-list');
  const choose = () => {
    const input = doc.createElement('input');
    Object.assign(input, { type: 'file', accept: FILE_KINDS });
    input.onchange = () => input.files[0] && onFile(input.files[0]);
    input.click();
  };
  box.append(
    menuRow(doc, { key: 'table-file', label: say('file'), hint: say('fileHint'), run: choose }),
    mk(doc, 'p', 'tk-nm-note', say('excel')),
  );
  // An assistant's window is refused, and then there is nothing to show.
  const show = (pastes) => drawLeft(ctx, box, pastes);
  void (ctx.userApi?.() ?? ctx.api)(`${ctx.coreBase()}/data/pastes`).then(show, () => {});
  return box;
}

function drawLeft(ctx, box, pastes) {
  const { doc } = ctx;
  if (pastes.length === 0) return;
  box.append(menuHeading(doc, say('left')));
  for (const { paste, about, at, device } of pastes) {
    const line = mk(doc, 'div', 'tk-f-choice');
    const name = about || say('file');
    const run = async () => {
      await ctx.ask(`${ctx.coreBase()}/data/pastes/drop`, { paste, device });
      line.remove();
    };
    line.append(
      mk(doc, 'span', 'tk-nm-label', `${name}, ${region().dayOfInstant(at)}`),
      barButton(doc, { key: `paste-off-${paste}`, label: say('leftOne', { name }), text: say('drop'), run }),
    );
    box.append(line);
  }
}
