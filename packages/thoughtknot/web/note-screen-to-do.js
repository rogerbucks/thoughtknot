// The to-dos in the words of a note (#3452): ticking one where it is read, and the list of all that are still to do.
// A to-do is a line of the text, so a tick changes one letter of it, and the list is made from the texts each time.

import { saveMarks } from './note-screen-highlights.js';
import { barButton, mk } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { tick } from './note-screen-words-change.js';
import { readLines, seenIn } from './note-screen-words-read.js';
import { remindBell } from './note-remind.js';
import { readWords, withWords } from './note-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('to-do', {
  again: 'To do again.',
  changed: 'The words of the note have changed since.',
  comment: 'comment',
  covers: 'These are the to-dos in your words, and comments to act on. The items of a Checklist are not here.',
  done: 'Done.',
  failed: 'The list could not be opened: {why}',
  first: 'The first {count}, from the notes changed last.',
  how: 'To add one, start a line in a note with [] and a space.',
  loading: 'Getting the list.',
  none: 'Nothing is waiting.',
  open: { one: '{count} thing to do.', other: '{count} things to do.' },
  isPlanned: 'Added to Now. Ticking either one ticks both.',
  notPlanned: 'That could not be planned: {why}',
  plan: 'Plan this',
  planIt: 'Plan this: {words}',
  planned: 'in Now',
  show: 'Open {title}',
  untitled: 'Untitled',
});

const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** The to-do whose tick is the letter at this place, or null when the text says something else there. */
function toDoAt(text, at) {
  const line = readLines(text).find((one) => one.kind === 'task' && one.signs.at(-1).from + 1 === at);
  return line ? { line, words: seenIn(text, line).trim() } : null;
}

/** Ticks a to-do, or takes the tick off. `words` is what was on the screen, so another to-do is never ticked. */
export function tickToDo(ctx, { id, part, at, words = null, isDone, stays = false }) {
  let isSent = false;
  const make = (marks) => {
    const node = nodeOf(ctx.local, id);
    const text = readWords(node, part);
    const found = toDoAt(text, at);
    if (!found || (words !== null && found.words !== words)) throw new Error(say('changed'));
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
  return saveMarks(ctx, id, make, say(isDone ? 'done' : 'again'), { stays }).then(() => {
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
const isAt = (box) => (line) => line.kind === 'task' && line.signs.at(-1).from + 1 === Number(box.dataset.at);

export function offerTicks(ctx) {
  const { local, ui } = ctx;
  const plans = (local.marks ?? []).filter((one) => one.plan && one.place);
  for (const box of ui.treeHost.querySelectorAll?.('[data-words] .tk-md-check') || []) {
    const { id, part } = placeOf(box);
    const canTick = Boolean(part) && box.dataset.at !== undefined && ctx.canEditWords(nodeOf(local, id));
    box.disabled = !canTick;
    box.classList.toggle('is-open', canTick);
    const li = box.parentElement;
    const isPlanned = plans.some(({ node_id: on, place }) => {
      const [line] =
        on === id && place.part === part ? readLines(readWords(nodeOf(local, id), part)).filter(isAt(box)) : [];
      return line && place.start < line.to && place.end > line.start;
    });
    // The style file shows this. As words in the page, it would move the highlights after it.
    if (isPlanned) li.dataset.now = say('planned');
    else delete li.dataset.now;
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

/** Makes a Now record of a to-do. From then on the two are always both done, or both not. */
async function plan(ctx, note, { part, at, words }) {
  const { screen } = ctx;
  try {
    const { rev } = nodeOf(ctx.local, note.id);
    const body = { node_id: note.id, expected_rev: rev, part, at, words };
    await ctx.asStep(() => ctx.userApi()(`${ctx.coreBase()}/to-dos/plan`, { method: 'POST', body }));
    ctx.setStatus(say('isPlanned'));
  } catch (err) {
    ctx.setStatus(say('notPlanned', { why: err.message }));
  }
  await ctx.loadStage();
  await ctx.onChecked?.().catch(() => {});
  await showAgain(ctx, screen);
}

/** Shows what is left after a change, unless the user closed the list while it was saved. They may be typing by now. */
const showAgain = (ctx, screen) => (screen.panels.current() === 'to-do' ? openToDos(ctx, screen) : null);

function rowOf(ctx, screen, note, one) {
  const { doc, local } = ctx;
  const row = mk(doc, 'li', 'tk-to-do-row');
  const label = mk(doc, 'label', 'tk-to-do-words');
  const box = mk(doc, 'input', 'tk-md-check');
  box.type = 'checkbox';
  box.dataset.k = `to-do-${note.id}-${one.comment ?? `${one.part}-${one.at}`}`;
  box.disabled = !one.comment && !ctx.canEditWords(nodeOf(local, note.id));
  box.onchange = async () => {
    box.disabled = true;
    if (one.comment) await ctx.settleComment(one.comment);
    else await tickToDo(ctx, { id: note.id, ...one, isDone: true, stays: true });
    await showAgain(ctx, screen);
  };
  const words = mk(doc, 'span', '', one.words);
  words.setAttribute('dir', 'auto');
  label.append(box, words);
  row.append(label);
  const bell = remindBell(ctx, note, one, () => openToDos(ctx, screen));
  if (one.comment || one.is_planned)
    row.append(mk(doc, 'span', 'tk-to-do-kind', say(one.comment ? 'comment' : 'planned')));
  else if (ctx.canEditWords(nodeOf(local, note.id))) {
    const key = `plan-${note.id}-${one.part}-${one.at}`;
    row.append(
      barButton(doc, { key, label: say('planIt', one), text: say('plan'), run: () => void plan(ctx, note, one) }),
    );
  }
  if (bell) row.append(bell);
  return row;
}

/** Everything that is still to do, by note, with the last changed one first. */
export async function openToDos(ctx, screen) {
  const { doc } = ctx;
  const body = screen.body['to-do'];
  const note = (text) => mk(doc, 'p', 'tk-nm-note', text);
  if (screen.panels.current() !== 'to-do') {
    body.textContent = '';
    body.append(note(say('loading')));
    screen.panels.open('to-do', screen.moreButton());
  }
  const parts = [];
  try {
    const base = ctx.coreBase();
    const { notes, is_cut: isCut } = await ctx.api(`${base}/to-dos`);
    if (base !== ctx.coreBase()) return;
    const count = notes.reduce((n, one) => n + one.to_dos.length, 0);
    parts.push(note(count === 0 ? say('none') : say(isCut ? 'first' : 'open', { count })));
    for (const one of notes) {
      const title = one.title || say('untitled');
      const open = () => screen.run(() => ctx.openNote(one.id));
      const head = barButton(doc, {
        key: `to-do-open-${one.id}`,
        label: say('show', { title }),
        text: title,
        run: open,
      });
      head.classList.add('tk-to-do-note');
      const list = mk(doc, 'ul', 'tk-to-do-list');
      list.setAttribute('aria-label', title);
      list.append(...one.to_dos.map((it) => rowOf(ctx, screen, one, it)));
      parts.push(head, list);
    }
    if (count === 0) parts.push(note(say('how')));
    parts.push(note(say('covers')));
  } catch (err) {
    parts.push(note(say('failed', { why: err.message })));
  }
  body.textContent = '';
  body.append(...parts);
  screen.panels.holdFocus();
}
