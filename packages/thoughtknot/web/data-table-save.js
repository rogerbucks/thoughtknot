// Changes to a data table from the screen (#3542). Each is a named request that the server carries out, one step of Undo,
// and it is sent with a number of its own, so sending it again after a lost answer never counts twice.

import { NOT_A, isNumberKind, readValue } from './field-values.js';
import { boxValue, inWords } from './note-fields-data.js';
import { howRead, readLocal } from './note-typed.js';
import { barButton, mk } from './note-screen-menus.js';
import { undoThis } from './note-screen-undo.js';
import { isOffline } from './save-state.js';
import { again, announce, nowOf, readHead, reload, takeLinks, tell, twinsToo, waysOf } from './data-table-model.js';
import { keepCell, unkeepCell } from './data-table-keep.js';
import { readTableLinks } from './data-table-map.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { asNames, hasRef, isAllRefs, isLinkIn, isRef, linkWords, partsOf } from './row-links.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataSave', {
  not: 'This {why}.',
  noRow: 'No row in {table} has this name, or more than one has it. Press Enter in the cell to pick one.',
  noRowThen: 'No row in {table} had this name, or more than one had it.',
  noRowOf: 'No row in {table} is called "{name}", or more than one.',
  added: 'Added {name} to {table}.',
  notSaved: 'Not saved. {why}',
  clash:
    'It says "{now}" since, changed on another device. Press Enter in the cell to use yours, or Delete to let yours go.',
  empty: 'nothing',
  yours: 'An assistant had changed that cell. Yours is used, and the other one is in its history.',
  gone: 'That row was removed meanwhile, so "{text}" is not saved.',
  putBack: 'Put the row back with it',
  letGo: 'Let it go',
  busy: 'Another program is saving. Try again in a moment.',
});

const SHOWN_MS = 10_000;
const TRIES = 4;
const WAIT_MS = 400;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isBusy = (err) => err?.status === 503 || /^busy/i.test(err?.message ?? '');

/** Reads other tables again that are on the screen, when rows came or went or got another name. */
function othersToo(ctx, requests) {
  const ids = new Set(requests.map(({ table }) => table));
  const all = [...(ctx.local.dataTables?.values() ?? [])].filter((one) => one.fields && !one.isLeft);
  const isOnlyCells = ({ op, table, columns = [] }) => {
    const naming = all.find(({ id }) => id === table)?.fields.find((field) => field.names);
    return op === 'change_rows' && naming && !columns.some(({ id }) => id === naming.id);
  };
  const own = requests.at(-1).table;
  const isRenamed = !requests.every(isOnlyCells);
  for (const one of all) {
    const isLinked = one.fields.some(({ link }) => link && ids.has(link.table));
    // The table itself is read again by whoever changed it, unless it links to its own rows. A board or chart of it isn't.
    if (((one.id !== own || one.isWhole) && ids.has(one.id)) || (isRenamed && isLinked)) again(ctx, one);
  }
}

/** Sends requests as one step. A server that was busy gets the same ones again, which is safe. */
export async function send(ctx, base, requests, id = ctx.newStep()) {
  for (let n = 1; ; n += 1) {
    try {
      const out = await ctx.api(`${base}/data/change`, { method: 'POST', body: { request_id: id, requests } });
      // The notes of rows show the values too, so they read them again when they are opened.
      for (const known of ctx.local.rowsOfNotes?.values() ?? []) known.shown = null;
      othersToo(ctx, requests);
      // Another column can be another line on a map.
      if (requests.some(({ op }) => op.includes('column'))) void readTableLinks(ctx, { again: true });
      return out;
    } catch (err) {
      if (!isBusy(err) || n === TRIES) throw err;
      await pause(WAIT_MS * n);
    }
  }
}

/** Says what was done, with Undo, and with `more` ways on. Gives the message. */
export function sayDone(ctx, message, entry, more = []) {
  const { doc, hostEl } = ctx;
  const onUndo = entry && undoThis(ctx, { entry });
  return showUndoToast({ doc, hostEl, message, onUndo, more, durationMs: SHOWN_MS })?.toast;
}

/** The step to take back, or none when nothing had to change. */
export const undoable = ({ entry, changed }) => (changed === false ? null : entry);

/** Makes one change, reads the table again, and says so. Gives the answers, or null when it was refused. */
export async function change(ctx, model, requests, message = null) {
  try {
    const out = await ctx.asStep(() => send(ctx, model.base, requests));
    reload(ctx, model);
    if (model.isWhole) twinsToo(ctx, model);
    await ctx.readSteps(ctx);
    const words = typeof message === 'function' ? message(out.answers) : message;
    if (words) sayDone(ctx, words, undoable(out));
    return out;
  } catch (err) {
    ctx.setStatus(say('notSaved', { why: err.message }));
    reload(ctx, model);
    return null;
  }
}

export const nameColumn = ({ id, kind_rev }) => ({ id, kind_rev });
const draftKey = (row, col) => `${row}/${col}`;
export const signKey = (model, row, field) => `${model.base}/${model.id}/${draftKey(row, field.id)}`;
export const draftOf = (model, row, field) => model.drafts.get(draftKey(row, field.id));

export function dropDraft(ctx, model, row, field) {
  if (!model.drafts.delete(draftKey(row, field.id))) return;
  ctx.saving?.saved(signKey(model, row, field));
  unkeepCell(ctx, model, { row, field });
  twinsToo(ctx, model, (_, one) => tell(one));
}

/**
 * What to store for what was typed or pasted. Something that doesn't fit its column is kept as it is, and marked, as the
 * user may put it right later. `unsure` says how a date or number was read that could mean two things.
 */
export function toStore(field, typed) {
  const text = typed.trim();
  if (text === '') return { value: null };
  // The server finds the row with that name.
  if (field.kind === 'link') return { value: hasRef(text) ? text : typed };
  if (field.kind === 'choice') {
    const found = field.choices.find((c) => c.id === text || c.name.toLowerCase() === text.toLowerCase());
    return found ? { value: found.id } : { value: text, isMisfit: true };
  }
  if (field.kind === 'text') return { value: typed };
  const read = readLocal(field, text);
  const { fits, value } = readValue(field, read.text);
  if (!fits || read.isWrong) return { value: text, isMisfit: true };
  const stored = field.kind === 'yesno' ? (value ? 'yes' : 'no') : String(value);
  return { value: stored, unsure: howRead(field, text) };
}

/** What a cell shows, and why when that doesn't fit its column. */
export function readCell(field, raw, isFixed = false) {
  if (raw === null || raw === undefined || raw === '') return { text: '' };
  const noRow = () => {
    const table = field.link.title || untitled();
    const name = partsOf(raw).filter((one) => !isRef(one)).join(', '); // prettier-ignore
    return { why: hasRef(raw) ? say('noRowOf', { table, name }) : say(isFixed ? 'noRowThen' : 'noRow', { table }) };
  };
  if (isLinkIn(field, raw))
    return { text: linkWords(field.links, raw), ...(field.kind === 'link' && !isAllRefs(raw) ? noRow() : {}) };
  if (field.kind === 'link') return { text: raw, ...noRow() };
  const { fits } = readValue(field, raw);
  return fits
    ? { text: inWords(field, raw) }
    : { text: raw, why: say('not', { why: NOT_A[field.kind] ?? NOT_A.text }) };
}

/** What stands in the box when a cell is changed. */
export const inBox = (field, raw) =>
  raw === null || raw === undefined
    ? ''
    : isLinkIn(field, raw)
      ? asNames(raw, (ref) => field.links.get(ref)?.name ?? '')
      : boxValue(field, raw);
export const isPick = ({ kind }) => kind === 'choice' || kind === 'yesno';
export const isNumber = ({ kind }) => isNumberKind(kind);

/** Shows the new value at once, wherever that row is on the screen. */
function show(model, row, field, value) {
  model.touched += 1;
  const before = [...model.last.values()].map(({ rows }) => rows);
  for (const rows of [...model.pages.values(), ...before]) {
    const one = rows.find((it) => it.row === row);
    if (one) one[field.id] = value;
  }
}

const goneWords = ({ field, value }) => say('gone', { text: readCell(field, value).text || say('empty') });
export const lostWords = ({ lost }) => lost.map(goneWords);
const clashWords = (field, now) => say('clash', { now: readCell(field, now).text || say('empty') });

/** What was typed in rows that went to the Bin meanwhile. It stays above the table until the user has chosen. */
export function lostRows(ctx, model, view) {
  const { doc } = ctx;
  // The buttons go with the message, so the focus goes to the table.
  const goBack = () => nowOf(view).wrap.focus({ preventScroll: true });
  return (view.isFixed ? [] : model.lost).map((cell) => {
    const { row, field, was, value } = cell;
    const key = `${row}-${field.id}`;
    const line = mk(doc, 'div', 'tk-dt-state');
    const let_ = () => {
      model.lost = model.lost.filter((one) => one !== cell);
      ctx.saving?.saved(signKey(model, row, field));
      unkeepCell(ctx, model, cell);
      tell(model);
    };
    const putBack = async () => {
      const rows = [{ row, set: [value], was: [was] }];
      const out = await change(ctx, model, [
        { op: 'put_back_rows', table: model.id, rows: [row] },
        { op: 'change_rows', table: model.id, columns: [nameColumn(field)], rows },
      ]);
      if (!out) return;
      const clash = out.answers[1].clashes?.find(({ result }) => result === 'ask');
      if (clash) {
        // The cell was changed as well before its row went, so the words wait in it, as with any cell.
        const now = clash.now ?? null;
        const why = clashWords(field, now);
        const draft = { ...cell, id: ctx.newStep(), why, now, isClash: true };
        model.drafts.set(draftKey(row, field.id), draft);
        keepCell(ctx, model, draft);
        announce(model, `${field.name}: ${why}`);
      }
      let_();
      goBack();
    };
    const button = (name, label, run) => barButton(doc, { key: `data-${name}-${key}`, label, text: label, run });
    line.append(
      mk(doc, 'p', 'tk-nm-note', goneWords(cell)),
      button('put-back', say('putBack'), () => void putBack()),
      button('let-go', say('letGo'), () => (let_(), goBack())),
    );
    return line;
  });
}

/** The totals and counts after a change that moves no row. The order stays while the user goes on typing. */
async function addUpAgain(ctx, model, field) {
  const { sort, filter, group } = waysOf(ctx, model);
  const isMoved = [...sort, ...filter.rules, ...(group ? [group] : [])].some((rule) => rule.field.id === field.id);
  if (isMoved || model.words) return void (model.isBehind = true);
  await readHead(ctx, model);
}

/** Sorts and filters again, once the user has left the table. */
export function settle(ctx, model) {
  if (!model.isBehind || model.edit) return;
  model.isBehind = false;
  reload(ctx, model);
}

/** Saves one cell. It shows at once, and what can't be saved stays in the cell with the reason. */
export async function saveCell(ctx, model, cell) {
  // `before` is what has to be there first, such as a new row for a link to go to.
  const { row, field, was, value, before = [], added = value, id = ctx.newStep() } = cell;
  const sign = signKey(model, row, field);
  show(model, row, field, value);
  model.drafts.delete(draftKey(row, field.id));
  // A later save of the same cell takes the place of this one.
  const mine = { row, field, value };
  model.pending.set(draftKey(row, field.id), mine);
  const answered = () => {
    if (model.pending.get(draftKey(row, field.id)) === mine) model.pending.delete(draftKey(row, field.id));
    model.answered += 1;
  };
  ctx.saving?.typed(sign);
  // Until the server has it, also when the page is closed before the answer.
  keepCell(ctx, model, { row, field, was, value, before, added, id });
  tell(model);
  const keep = (why, more = {}) => {
    show(model, row, field, more.now === undefined ? was : more.now);
    const draft = { ...cell, id, why, isWaiting: false, isClash: false, ...more };
    model.drafts.set(draftKey(row, field.id), draft);
    keepCell(ctx, model, draft);
  };
  try {
    const columns = [nameColumn(field)];
    const request = { op: 'change_rows', table: model.id, columns, rows: [{ row, set: [value], was: [was] }] };
    const out = await ctx.asStep(() => send(ctx, model.base, [...before, request], id)).finally(answered);
    const { answers } = out;
    const { clashes = [], merged = [], removed = [], missing = [], links } = answers.at(-1);
    takeLinks(model, links);
    if (removed.length + missing.length > 0) {
      model.lost.push({ row, field, was, value });
      keepCell(ctx, model, { row, field, was, value }, { isLost: true });
      tell(model);
      return void reload(ctx, model);
    }
    ctx.saving?.saved(sign);
    if (before.length > 0)
      sayDone(ctx, say('added', { name: added, table: field.link.title || untitled() }), undoable(out));
    const [clash] = clashes;
    if (clash?.result === 'ask') {
      const now = clash.now ?? null;
      keep(clashWords(field, now), { now, isClash: true });
    } else unkeepCell(ctx, model, cell);
    if (clash && clash.result !== 'ask') ctx.setStatus(say('yours'));
    // Only the server knows whether words are the name of a row.
    if (field.kind === 'link' && clash?.result !== 'ask' && (merged.length > 0 || !isAllRefs(value)))
      reload(ctx, model);
    const { why } = clash?.result === 'ask' ? draftOf(model, row, field) : readCell(field, value);
    if (why && before.length === 0) announce(model, `${field.name}: ${why}`);
    if (model.isWhole) {
      reload(ctx, model);
      twinsToo(ctx, model);
    } else await addUpAgain(ctx, model, field);
    await ctx.readSteps(ctx);
  } catch (err) {
    const isWaiting = isOffline(err) || isBusy(err);
    keep(say('notSaved', { why: isBusy(err) ? say('busy') : err.message }), { isWaiting });
    if (isWaiting) model.waits ??= ctx.saving?.onBack(() => sendWaiting(ctx, model));
    else ctx.saving?.refused(sign, err.message);
    if (!isWaiting && /column/i.test(err.message)) reload(ctx, model);
  }
  tell(model);
  // A value that waits shows in the other places of the table too.
  twinsToo(ctx, model, (_, one) => tell(one));
}

/** What could not be sent while nothing answered goes again, with the same number, so it counts once. */
async function sendWaiting(ctx, model) {
  for (const draft of [...model.drafts.values()].filter((one) => one.isWaiting)) await saveCell(ctx, model, draft);
}
