// The to-dos in the words of a note (#3452): ticking one where it is read, and the list of all that are still to do.
// A to-do is a line of the text, so a tick changes one letter of it, and the list is made from the texts each time.

import { saveMarks } from './note-screen-highlights.js';
import { barButton, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { tick } from './note-screen-words-change.js';
import { readLines, seenIn } from './note-screen-words-read.js';
import { readWords, withWords } from './note-words.js';

const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** The to-do whose tick is the letter at this place, or null when the text says something else there. */
function toDoAt(text, at) {
  const line = readLines(text).find((one) => one.kind === 'task' && one.signs.at(-1).from + 1 === at);
  return line ? { line, words: seenIn(text, line).trim() } : null;
}

/** Ticks a to-do, or takes the tick off. `words` is what was on the screen, so another to-do is never ticked. */
export function tickToDo(ctx, { id, part, at, words = null, isDone }) {
  let isSent = false;
  const make = (marks) => {
    const node = nodeOf(ctx.local, id);
    const text = readWords(node, part);
    const found = toDoAt(text, at);
    if (!found || (words !== null && found.words !== words))
      throw new Error('The words of the note have changed since.');
    if (found.line.isDone === isDone) return null;
    const next = tick(text, found.line.from);
    // Every letter stays where it is, so highlights do too. What is kept of the words around them is made new.
    const change = marks
      .filter(({ place }) => place?.part === part)
      .map(({ id: mark, seen, place: { start, end } }) => ({
        id: mark,
        seen,
        part,
        start,
        end,
        words: next.slice(start, end),
      }));
    isSent = true;
    return { content_json: withWords(node, part, next), change };
  };
  return saveMarks(ctx, id, make, isDone ? 'Done.' : 'To do again.').then(() => {
    // Nothing was sent, so the box goes back to what the note says.
    if (!isSent) return ctx.renderStage();
    return ctx.onChecked?.().catch(() => {});
  });
}

const placeOf = (el) => ({
  id: el.closest(ITEM)?.dataset.nodeId,
  part: el.closest('[data-words]')?.dataset.words,
  at: Number(el.dataset.at),
});

/** Makes the boxes that are drawn work, where the user may change the words. */
export function offerTicks(ctx) {
  const { local, ui } = ctx;
  for (const box of ui.treeHost.querySelectorAll?.('[data-words] .tk-md-check') || []) {
    const { id, part } = placeOf(box);
    const canTick = Boolean(part) && box.dataset.at !== undefined && ctx.canEditWords(nodeOf(local, id));
    box.disabled = !canTick;
    box.classList.toggle('is-open', canTick);
  }
  const { ticked } = local;
  if (!ticked) return;
  local.ticked = null;
  const again = [...ui.treeHost.querySelectorAll('.tk-md-check')].find((box) => {
    const { id, part, at } = placeOf(box);
    return id === ticked.id && part === ticked.part && at === ticked.at;
  });
  again?.focus({ preventScroll: true });
}

export function bindToDos(ctx) {
  const { doc, local, ui } = ctx;
  const boxOf = (ev) => ev.target.closest?.('[data-words] .tk-md-check');
  for (const name of ['click', 'dblclick', 'keydown']) {
    ui.treeHost.addEventListener?.(
      name,
      (ev) => {
        // The press is for the box, and not for the item around it.
        if (boxOf(ev) && (name !== 'keydown' || ev.key === ' ')) ev.stopPropagation();
      },
      name !== 'keydown',
    );
  }
  ui.treeHost.addEventListener?.('change', (ev) => {
    const box = boxOf(ev);
    if (!box) return;
    const place = placeOf(box);
    if (doc.activeElement === box) local.ticked = place;
    void tickToDo(ctx, { ...place, isDone: box.checked });
  });
}

function rowOf(ctx, screen, note, one) {
  const { doc, local } = ctx;
  const row = mk(doc, 'li', 'tk-to-do-row');
  const label = mk(doc, 'label', 'tk-to-do-words');
  const box = mk(doc, 'input', 'tk-md-check');
  box.type = 'checkbox';
  box.dataset.k = `to-do-${note.id}-${one.part}-${one.at}`;
  box.disabled = !ctx.canEditWords(nodeOf(local, note.id));
  box.onchange = async () => {
    box.disabled = true;
    await tickToDo(ctx, { id: note.id, ...one, isDone: true });
    await openToDos(ctx, screen);
  };
  label.append(box, mk(doc, 'span', '', one.words));
  row.append(label);
  return row;
}

/** Everything that is still to do, by note, with the last changed one first. */
export async function openToDos(ctx, screen) {
  const { doc } = ctx;
  const body = screen.body['to-do'];
  if (screen.panels.current() !== 'to-do') {
    body.textContent = '';
    body.append(mk(doc, 'p', 'tk-nm-note', 'Getting the list.'));
    screen.panels.open('to-do', screen.moreButton());
  }
  const parts = [];
  try {
    const { notes, is_cut: isCut } = await ctx.api(`${ctx.coreBase()}/to-dos`);
    const count = notes.reduce((n, note) => n + note.to_dos.length, 0);
    const intro =
      count > 0 ? `${count} open in ${notes.length} ${notes.length === 1 ? 'note' : 'notes'}.` : 'All done.';
    parts.push(mk(doc, 'p', 'tk-nm-note', isCut ? `The first ${count}, from the notes changed last.` : intro));
    for (const note of notes) {
      const title = note.title || 'Untitled';
      const open = () => screen.run(() => ctx.openNote(note.id));
      const head = barButton(doc, { key: `to-do-open-${note.id}`, label: `Open ${title}`, text: title, run: open });
      head.classList.add('tk-to-do-note');
      const list = mk(doc, 'ul', 'tk-to-do-list');
      list.setAttribute('aria-label', title);
      list.append(...note.to_dos.map((one) => rowOf(ctx, screen, note, one)));
      parts.push(head, list);
    }
    if (count === 0) {
      parts.push(mk(doc, 'p', 'tk-nm-note', 'To add one, start a line in a note with [] and a space.'));
    }
  } catch (err) {
    parts.push(mk(doc, 'p', 'tk-nm-note', `The list could not be opened: ${err.message}`));
  }
  body.textContent = '';
  body.append(...parts);
  screen.panels.holdFocus();
}
