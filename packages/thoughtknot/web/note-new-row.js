// The button under a table that makes a row, and the box beside it for the first words of one (#3450). The box is an
// ordinary one: what is typed in it is kept as any other typing (#3497), and a row is made at Enter or on leaving.
// The one rule: words are let go of only after the server has said that they are stored.

import { noteOf, whenReleased } from './note-fields-data.js';
import { NAME } from './note-rules.js';
import { barButton, mk } from './note-screen-menus.js';
import { keyOf, saveNew, takesLetters } from './note-table-edit.js';
import { isLive, readLive } from './live-search.js';
import { fieldWith } from './record-facts.js';
import { isOffline } from './save-state.js';
import { liveToAdd, topicToAdd, whereToAdd } from './stage2-slash-actions.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteNewRow', {
  addRow: 'Add a row',
  newRow: 'New row',
  boxFor: '{column} of a new row. Press Enter to add it.',
  waiting: 'Waiting to be saved.',
  noAnswer: 'It could not be saved.',
  topicGone: 'The topic is no longer here. Copy the words if you still need them.',
  gone: 'The table is no longer here. Copy the words if you still need them.',
});

/** How often to look whether the box went away without a word, as in a browser that doesn't tell of it. */
const LOOK_MS = 500;

/*
 * Each row that is not stored yet is a line: its `text`, its column, and the `id` that its row has or will have, so that
 * trying again never makes two. `into` is the note that it goes in, from when its box opened: a view can show another note
 * (#3841), and another view can be open by the time that it is saved. `topic` is for a new record, for the same reason. The one in the box is a draft, in `local.rowDrafts`. The others of a note are its queue:
 * on their way in `local.newRows`, or held in `local.unsaved` when they could not be saved.
 */
const queueName = ({ noteId }) => `rows/${noteId}`;
const draftName = ({ noteId }) => `new-row/${noteId}`;
const keyIn = ({ base, noteId }) => `${base}/rows-${noteId}`;
const zoneOf = ({ base }) => base.split('/').at(-1);
const isBlank = ({ text }) => !text.trim();
const newId = () =>
  `node-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (one) => one.toString(16).padStart(2, '0')).join('')}`;
const newLine = (col, text = '', { into = null, topic = null } = {}) => ({
  text,
  col: col.id,
  id: newId(),
  isMade: false,
  isNamed: true,
  into,
  ...(topic ? { topic } : {}),
});

const queueOf = ({ local }, at) => local.newRows?.get(keyIn(at)) ?? local.unsaved.get(keyIn(at))?.row ?? null;

/** Its column can be deleted by now. Then the words go in the name, so they are not lost and hold up no other row. */
const colOf = ({ local }, { col, into }) => fieldWith(local, col, { kinds: readLive(into)?.kinds }) ?? NAME;

/** The rows that are not stored yet stand beside the button, also when the table is not drawn again. */
function showQueue(ctx, at, more = []) {
  const here = ctx.ui.treeHost.querySelectorAll?.('.tk-t-typed') ?? [];
  const text = (queueOf(ctx, at)?.lines ?? []).map((line) => line.text).join(' · ');
  for (const el of [...here, ...more]) if (el.dataset.noteId === at.noteId) el.textContent = text;
}

/** Closing the page asks first while anything waits here. */
function watchClosing(ctx) {
  const { local } = ctx;
  const isBusy = () =>
    [...(local.newRows?.values() ?? []), ...[...local.unsaved.values()].map((one) => one.row)].some(
      (row) => row?.lines.length > 0,
    ) || [...(local.rowDrafts?.values() ?? [])].some((draft) => !isBlank(draft.line));
  local.asksForRows ??= (ev) => isBusy() && ev.preventDefault();
  globalThis.window?.[isBusy() ? 'addEventListener' : 'removeEventListener']?.('beforeunload', local.asksForRows);
}

/** Keeps lines on this device, or lets go of what was kept when there are none. */
function keep(ctx, at, name, lines) {
  watchClosing(ctx);
  return lines.length > 0
    ? ctx.keep(zoneOf(at), name, { kind: 'rows', note: at.noteId, lines })
    : ctx.unkeep(zoneOf(at), name);
}

const keepQueue = (ctx, row) => keep(ctx, row, queueName(row), row.lines);

/** What is in the box now. It counts as typed until it is in the queue, and that is kept by then. */
function keepDraft(ctx, draft) {
  const now = ctx.coreBase() === draft.base ? (ctx.local.rowDrafts?.get(draft.noteId) ?? draft) : draft;
  const name = draftName(draft);
  const isEmpty = isBlank(now.line);
  if (isEmpty) ctx.saving?.saved(name);
  else ctx.saving?.typed(name);
  return keep(ctx, draft, name, isEmpty ? [] : [now.line]);
}

/** A row or a line that was added can push the box that is typed in off the screen. */
function keepInSight({ doc, local }, { noteId }) {
  const box = local.rowDrafts?.get(noteId)?.box;
  if (box && doc.activeElement === box) box.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

/** Nothing of the queue waits any more: it is stored, or the user doesn't want it. */
function letGo(ctx, row) {
  const { local, saving } = ctx;
  row.lines = [];
  const held = local.unsaved.get(keyIn(row));
  // Others can have been typed for this note after a visit to the other vault.
  if (held && held.row !== row) return void keepQueue(ctx, held.row);
  saving?.saved(queueName(row));
  void keepQueue(ctx, row);
  if (local.unsaved.delete(keyIn(row)) && ctx.coreBase() === row.base) ctx.renderStage();
}

/** What could not be saved gets a line above the note, to try again, copy or let go. It stays in its vault. */
function hold(ctx, row, { why = '', isWaiting = !why || isOffline({ message: why }) } = {}) {
  const { local, saving } = ctx;
  const other = local.unsaved.get(keyIn(row))?.row;
  if (other && other !== row) row.lines.push(...other.lines);
  if (row.lines.length === 0) return letGo(ctx, row);
  local.unsaved.set(keyIn(row), {
    id: row.noteId,
    step: `rows-${row.noteId}`,
    row,
    get title() {
      return row.lines.map((line) => line.text).join('\n');
    },
    why: why || say('waiting'),
    isWaiting,
    again: () => tryAgain(ctx, row),
    drop: () => letGo(ctx, row),
  });
  if (isWaiting) saving?.unsaved(queueName(row));
  else saving?.refused(queueName(row), why);
  void keepQueue(ctx, row);
  if (ctx.coreBase() === row.base) ctx.renderStage();
  keepInSight(ctx, row);
}

/** What was typed before the app closed, in the box or after it. It is saved once the note screen catches up. */
export function restoreRows(ctx, base, { note, lines }, name) {
  const at = { base, noteId: note };
  const row = queueOf(ctx, at) ?? { ...at, lines: [] };
  // The app can have closed just when a line went from the box to the queue, and then it is in both.
  const more = lines
    .filter((line) => !line.id || !row.lines.some((one) => one.id === line.id))
    // An earlier version kept lines that had none yet.
    .map((line) => ({ ...line, id: line.id ?? newId() }));
  // The one in the box was the last.
  row.lines = name === draftName(at) ? [...row.lines, ...more] : [...more, ...row.lines];
  if (!row.isGoing) hold(ctx, row);
  if (name === draftName(at)) void keepQueue(ctx, row).then(() => keepDraft(ctx, { ...at, line: newLine(NAME) }));
}

async function tryAgain(ctx, row) {
  if (row.isGoing || ctx.coreBase() !== row.base) return false;
  // The table can be in the Bin by now, and a row can have arrived when only the answer got lost.
  try {
    await ctx.loadStage();
  } catch (err) {
    hold(ctx, row, { why: err.message });
    return false;
  }
  if (ctx.coreBase() !== row.base) return false;
  // A row that was made and is in the Bin by now. What was typed for it still gets one.
  for (const line of row.lines)
    if (line.isMade && !noteOf(ctx, line.id)) Object.assign(line, { id: newId(), isMade: false });
  return send(ctx, row);
}

const hasTopic = ({ local }, topic) =>
  topic === 'workspace-main' || local.nodes.some((n) => n.topic === topic && !n.deleted_at);

/** Stores one line, and throws when it can't. A value that is refused goes on waiting in its own cell. */
async function store(ctx, row, line) {
  const col = colOf(ctx, line);
  const make = async () => {
    if (!isLive(line.into) && !noteOf(ctx, line.into ?? row.noteId)) throw new Error(say('gone'));
    const title = col === NAME ? line.text.trim() : undefined;
    // A record never ends up in another topic than the one that it was typed in.
    if (line.topic && !hasTopic(ctx, line.topic)) throw new Error(say('topicGone'));
    const to = { into: line.into ?? row.noteId, isSet: Boolean(line.into), topic: line.topic };
    const action = { kind: 'note', ...to, id: line.id, title, isQuiet: true };
    await ctx.addThing('create_element', action, () => (line.isMade = true));
    if (!line.isMade) throw new Error(say('noAnswer'));
  };
  if (!line.isMade) {
    let failed = null;
    const note = (err) => {
      failed = err;
      throw err;
    };
    await ctx.screen.run(() => make().catch(note), { stays: true });
    if (failed || !line.isMade) throw failed ?? new Error(say('noAnswer'));
    // The user can be in the other vault by now, and the value must not turn up there. It goes on waiting in its own.
    if (ctx.coreBase() !== row.base) throw new Error('');
  }
  // The name went along with the row. An earlier version made the row first, and gave it its name after that.
  const title = noteOf(ctx, line.id)?.title;
  const isNamed = col === NAME && (line.isNamed || line.text.trim() === title);
  if (!isNamed) await saveNew(ctx, { node: { id: line.id }, col }, line.text);
}

/** Makes a row for each line, one after the other. A line leaves the queue only once it is stored. */
async function makeRows(ctx, row) {
  const isHere = () => ctx.coreBase() === row.base;
  while (row.lines.length > 0) {
    // A press that is going on ends first, and it can be the one that goes to the other vault.
    await whenReleased(ctx);
    const [line] = row.lines;
    if (!line) break;
    try {
      if (!isHere()) throw new Error('');
      await store(ctx, row, line);
    } catch (err) {
      // After signing in again it is saved without asking.
      hold(ctx, row, { why: isHere() ? err.message : '', ...(err.code === 'auth' ? { isWaiting: true } : {}) });
      return false;
    }
    row.lines = row.lines.filter((one) => one !== line);
    void keepQueue(ctx, row);
    if (isHere()) showQueue(ctx, row);
    goOn(ctx, line);
    keepInSight(ctx, row);
  }
  letGo(ctx, row);
  return true;
}

async function send(ctx, row) {
  const { local } = ctx;
  if (row.isGoing) return false;
  row.isGoing = true;
  local.newRows ??= new Map();
  const { newRows } = local;
  newRows.set(keyIn(row), row);
  if (!local.unsaved.has(keyIn(row))) ctx.saving?.typed(queueName(row));
  const making = makeRows(ctx, row);
  // Going to the other vault waits for all of them.
  local.makingRows = Promise.allSettled([local.makingRows, making]);
  try {
    return await making;
  } finally {
    row.isGoing = false;
    if (newRows.get(keyIn(row)) === row) newRows.delete(keyIn(row));
    watchClosing(ctx);
  }
}

/** After Tab the user goes on in the next cell of the row, unless they are somewhere else by now. */
function goOn({ doc, ui }, { next }) {
  if (!next || ![null, doc.body, next.from].includes(doc.activeElement?.dataset?.k ?? doc.activeElement)) return;
  const cells = [...(ui.treeHost.querySelectorAll?.('.tk-t-cell') ?? [])];
  cells.find((td) => td.dataset.k === next.key)?.focus();
}

/** What is in the box goes in the queue, and the box is free for the next one. Resolves once it is stored or held. */
async function finish(ctx, draft, { closes = true, next = null } = {}) {
  const { local, saving } = ctx;
  const { line } = draft;
  draft.line = newLine(colOf(ctx, line), '', line);
  if (closes && local.rowDrafts?.get(draft.noteId) === draft) local.rowDrafts.delete(draft.noteId);
  if (isBlank(line)) return void keepDraft(ctx, draft);
  const row = queueOf(ctx, draft) ?? { base: draft.base, noteId: draft.noteId, lines: [] };
  row.lines.push(next ? { ...line, next } : line);
  // It stays kept as a draft until it is kept in the queue.
  void keepQueue(ctx, row).then(() => keepDraft(ctx, draft));
  if (row.isGoing) return;
  // Without a server there is no use in asking for each one. All of them are saved once it is back.
  if (local.unsaved.has(keyIn(row)) && saving?.state() === 'offline') return void hold(ctx, row);
  await send(ctx, row);
}

/** The box went away, or the user left it. Being drawn again is not leaving, and neither is going to another window. */
function leave(ctx, draft) {
  const { doc, local } = ctx;
  const leaving = (async () => {
    await new Promise((go) => setTimeout(go, 0));
    if (draft.isOver || (draft.box?.isConnected && doc.activeElement === draft.box)) return;
    draft.isOver = true;
    draft.close?.();
    await finish(ctx, draft);
  })();
  local.makingRows = Promise.allSettled([local.makingRows, leaving]);
}

/** Some browsers don't tell when a box that has the focus is taken away, such as when another note opens. */
function lookAfter(ctx, draft, wasGone = false) {
  clearTimeout(draft.looking);
  draft.looking = setTimeout(() => {
    if (draft.isOver || isBlank(draft.line)) return;
    const isGone = !draft.box?.isConnected;
    // It can also be drawn again just now, so it has to be gone twice.
    if (isGone && wasGone) return void leave(ctx, draft);
    lookAfter(ctx, draft, isGone);
  }, LOOK_MS);
  draft.looking?.unref?.();
}

function drawBox(table, draft, holder, button) {
  const { ctx } = table;
  const { doc } = ctx;
  const col = colOf(ctx, draft.line);
  const box = mk(doc, 'input', 'tk-t-box tk-t-new-box');
  box.type = 'text';
  box.dir = 'auto';
  box.value = draft.line.text;
  box.placeholder = col.name;
  box.setAttribute('aria-label', say('boxFor', { column: col.name }));
  box.dataset.k = `box-${table.newRowKey}`;
  draft.box = box;
  draft.close = () => ((box.onblur = null), box.remove());
  const next = (more) => {
    box.value = '';
    void finish(ctx, draft, more);
    showQueue(ctx, draft);
  };
  for (const type of ['onclick', 'ondblclick']) box[type] = (ev) => ev.stopPropagation();
  box.oninput = () => {
    draft.line.text = box.value;
    void keepDraft(ctx, draft);
    lookAfter(ctx, draft);
  };
  box.onblur = () => leave(ctx, draft);
  box.onkeydown = (ev) => {
    // With nothing in the box, Undo is about the row before it.
    if (isBlank(draft.line) && (ev.ctrlKey || ev.metaKey) && /^[zy]$/i.test(ev.key)) return void button.focus();
    ev.stopPropagation();
    if (ev.isComposing || !['Escape', 'Enter', 'Tab'].includes(ev.key)) return;
    const isTyped = !isBlank(draft.line);
    // With nothing typed, Tab goes on as it does everywhere.
    if (ev.key === 'Tab' && (ev.shiftKey || !isTyped)) return;
    ev.preventDefault();
    if (ev.key === 'Enter') {
      // The Enter that led here can still be held down.
      if (!ev.repeat && isTyped) next({ closes: false });
      return;
    }
    // Escape saves too, so typing is never lost.
    draft.isOver = true;
    draft.close();
    const to = table.cols[table.cols.findIndex((one) => one.id === col.id) + 1];
    const cell = to && keyOf({ node: { id: draft.line.id }, col: to, copy: table.firstCopy });
    button.focus();
    next({ next: ev.key === 'Tab' && cell ? { key: cell, from: table.newRowKey } : null });
  };
  holder.prepend(box);
  return box;
}

/** The button under the table, the box for the first words of a row, and the rows that are not stored yet. */
export function newRowButton(table, note) {
  const { ctx, firstCopy } = table;
  const { doc, local } = ctx;
  const isOpen = note.id === local.activeContainerId;
  const at = { base: ctx.coreBase(), noteId: note.id };
  const live = liveToAdd(local, { into: note.id });
  const into = live ?? whereToAdd(local, note.id)?.id ?? null;
  const topic = live ? topicToAdd(local, live) : null;
  const goesHere = ({ line }) => line.into === into && (line.topic ?? null) === topic;
  table.newRowKey = isOpen ? 'new-row' : `new-row-${note.id}|${firstCopy}`;
  const holder = mk(doc, 'span', 'tk-t-new');
  const waiting = mk(doc, 'span', 'tk-t-typed');
  waiting.dataset.noteId = note.id;
  holder.append(waiting);
  showQueue(ctx, at, [waiting]);
  const open = (text = '') => {
    const chosen = table.cols.find((one) => one.id === local.newRowCol);
    local.rowDrafts ??= new Map();
    let draft = local.rowDrafts.get(note.id);
    if (draft?.key !== table.newRowKey || !goesHere(draft) || !draft.box?.isConnected) {
      if (draft) leave(ctx, draft);
      draft = {
        ...at,
        key: table.newRowKey,
        line: newLine(chosen && takesLetters(chosen) ? chosen : NAME, text, { into, topic }),
      };
      local.rowDrafts.set(note.id, draft);
      drawBox(table, draft, holder, button);
      if (text) draft.box.oninput();
    }
    draft.box.focus();
    draft.box.setSelectionRange?.(draft.box.value.length, draft.box.value.length);
    draft.box.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const button = barButton(doc, {
    key: table.newRowKey,
    label: say('addRow'),
    text: say('newRow'),
    iconName: 'add',
    cls: 'tk-t-new-row',
    run: () => open(),
  });
  button.onkeydown = (ev) => {
    if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const isLetter = ev.key.length === 1 && ev.key !== ' ';
    // Further on, Backspace and Delete would delete an item that is chosen. An Enter that is held down opens nothing.
    if (!isLetter && !['Backspace', 'Delete'].includes(ev.key) && !(ev.key === 'Enter' && ev.repeat)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (isLetter) open(ev.key);
  };
  const now = local.rowDrafts?.get(note.id);
  if (now?.key === table.newRowKey && now.base === at.base && goesHere(now)) drawBox(table, now, holder, button);
  table.toNewRow = (col) => {
    local.newRowCol = col?.id ?? null;
    open();
  };
  return [button, holder];
}
