// What is typed on a timeline: the name of a moment, and the words of a sound (#3345). It is kept as any other typing on
// the note screen (#3497) until it is saved, also when the connection drops or the app closes. Only when the same words
// were changed somewhere else meanwhile does the user choose.

import { nameOf as partName, withName } from './ink-parts.js';
import { changeTimeline, withSound } from './note-timeline-data.js';
import { mk } from './note-screen-menus.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('timeline-typed', {
  moment: 'Moment',
  words: 'Words to show while it plays',
  gone: 'What this was typed for is no longer on the timeline. Copy the words if you still need them.',
  elsewhere: 'It was changed somewhere else meanwhile, to "{theirs}". Try again puts yours in its place.',
});

/** For each kind: the words as they are saved, those that the timeline has now (or undefined), and what to change. */
const KINDS = {
  moment: {
    clean: (name) => name.trim() || say('moment'),
    now: (timeline, id) => timeline?.moments.find((m) => m.id === id)?.name,
    change: ({ moments }, id, name) => ({ set: { moments: moments.map((m) => (m.id === id ? { ...m, name } : m)) } }),
  },
  group: {
    clean: (name) => name.trim(),
    now: (timeline, id) => (timeline?.groups.has(id) ? (timeline.groups.get(id).name ?? '') : undefined),
    change: ({ deltas }, id, name) => ({
      set: { groups: deltas.groups.map((one) => (one?.id === id ? { ...one, name } : one)) },
    }),
  },
  part: {
    clean: (name) => name.trim(),
    now: (timeline, id) => (timeline?.parts.has(id) ? partName(timeline.parts.get(id)) : undefined),
    change: ({ deltas }, id, name) => (name ? { set: { parts: withName(deltas.parts, id, name) } } : null),
  },
  sound: {
    clean: (words) => words.trim(),
    now: (timeline, id) => timeline?.sounds.find((one) => one.id === id)?.words,
    change: (timeline, id, words) => ({ set: withSound(timeline, id, { words }) }),
  },
};

// `one` says what the words are for: `what` is a key of KINDS, `id` which one, and `note` whose timeline it is on.
const nameOf = ({ note, what, id }) => `timeline/${note}/${what}/${id}`;
const keyOf = (one) => `${one.base}/${nameOf(one)}`;
const zoneOf = ({ base }) => base.split('/').at(-1);
const short = (words) => (words.length > 80 ? `${words.slice(0, 80)}...` : words);
/** What waits to be saved: the `words`, and `from`, what the timeline had when the user began to type. */
const draftOf = ({ local }, one) => local.timelineTyping.get(keyOf(one));

/** Keeps it on the device. In the window of an assistant nothing is saved, so nothing waits to be. */
function keep(ctx, one) {
  if (!ctx.userApi()) return;
  const { words, from } = draftOf(ctx, one);
  void ctx.keep(zoneOf(one), nameOf(one), { kind: 'timeline', ...one, words, from });
}

/** Something was typed. */
function typing(ctx, one, words, from) {
  const { local, saving } = ctx;
  local.timelineTyping.set(keyOf(one), { from, ...draftOf(ctx, one), words });
  const waits = local.unsaved.get(keyOf(one));
  if (waits) waits.title = words;
  if (ctx.userApi()) saving.typed(nameOf(one));
  keep(ctx, one);
}

/** It is saved, or the user doesn't want it any more. Its line goes too, if it had one. */
function letGo(ctx, one) {
  ctx.local.timelineTyping.delete(keyOf(one));
  void ctx.unkeep(zoneOf(one), nameOf(one));
  ctx.saving.saved(nameOf(one));
  if (ctx.local.unsaved.delete(keyOf(one))) ctx.renderStage();
}

/** Puts it in the line of what is not saved, where the user can try again, copy or let go of it. */
function hold(ctx, one, why) {
  ctx.local.unsaved.set(keyOf(one), {
    id: one.note,
    step: `${one.what}-${one.id}`,
    title: draftOf(ctx, one).words,
    why,
    again: () => {
      const draft = draftOf(ctx, one);
      // It can be saved or let go of while others before it in the line are being saved.
      if (!draft) return false;
      // The user has read what it was changed to, and wants their own.
      draft.seen = draft.theirs;
      return saveTyped(ctx, one);
    },
    drop: () => letGo(ctx, one),
  });
}

/** What was typed before the app closed. It is saved once the note screen catches up. */
export function restoreTyped(ctx, base, { note, what, id, words, from }, why) {
  const one = { base, note, what, id };
  if (draftOf(ctx, one)) return;
  ctx.local.timelineTyping.set(keyOf(one), { words, from });
  hold(ctx, one, why);
}

/** Saves it, and resolves to whether it is. What can't be saved stays, and says why. */
async function saveTyped(ctx, one) {
  const { what, id, note } = one;
  const waiting = draftOf(ctx, one);
  const { words } = waiting;
  // Only a change that is said in the line now counts as read.
  delete waiting.theirs;
  const kind = KINDS[what];
  const mine = kind.clean(words);
  let why = null;
  const change = (timeline) => {
    why = null;
    const theirs = kind.now(timeline, id);
    const draft = draftOf(ctx, one);
    if (theirs === undefined) why = say('gone');
    else if (draft && ![draft.from, draft.seen, mine].includes(theirs)) {
      draft.theirs = theirs;
      why = say('elsewhere', { theirs: short(theirs) });
    }
    return why ? null : kind.change(timeline, id, mine);
  };
  await changeTimeline(ctx, note, change, (err) => (why = err.message));
  const draft = draftOf(ctx, one);
  // The user let go of it meanwhile.
  if (!draft) return !why;
  if (draft.words !== words) {
    // More was typed since, and that is saved by itself. It goes on from what was saved now.
    if (!why) Object.assign(draft, { from: mine });
    keep(ctx, one);
    return false;
  }
  if (!why) {
    letGo(ctx, one);
    return true;
  }
  hold(ctx, one, why);
  if (!isOffline({ message: why })) ctx.saving.refused(nameOf(one), why);
  ctx.renderStage();
  return false;
}

/** The boxes that were typed in and not left yet, each under what it is for. */
const openBoxes = new WeakMap();
const boxesOf = (tl) => openBoxes.get(tl) ?? openBoxes.set(tl, new Map()).get(tl);

/** Whether the box is still there to type in. A panel that closes stays on the page, out of sight. */
function isThere({ hostEl }, box) {
  if (![...hostEl.querySelectorAll(`[data-k="${box.dataset.k}"]`)].includes(box)) return false;
  for (let el = box; el && el !== hostEl; el = el.parentElement) if (el.hidden) return false;
  return true;
}

/**
 * Saves what was typed in a box that is gone, as when Escape closes the timeline. Not every browser says that such a box
 * was left. Runs after the panel is drawn, because the same box is often back by then, with the words in it.
 */
export function saveGone(ctx, tl) {
  for (const [key, { box, done }] of [...boxesOf(tl)]) {
    if (isThere(ctx, box)) continue;
    boxesOf(tl).delete(key);
    void done();
  }
}

/** Keeps what is typed in this box, and saves it when the box is left. `saved` is what the timeline has now. */
export function bindTyping(ctx, tl, box, { what, id, saved }) {
  const one = { base: ctx.coreBase(), note: tl.noteId, what, id };
  let known = saved;
  let sent = null;
  box.value = draftOf(ctx, one)?.words ?? saved;
  const boxes = boxesOf(tl);
  const done = async () => {
    // The panel can be drawn again while the user types, and what was typed by then goes on in the new box.
    if (tl.isDrawing) return;
    if (boxes.get(keyOf(one))?.box === box) boxes.delete(keyOf(one));
    if (box.value === sent) return;
    if (box.value === known && sent === null) return void (draftOf(ctx, one) && letGo(ctx, one));
    const words = box.value;
    sent = words;
    typing(ctx, one, words, known);
    tl.halt();
    if (await saveTyped(ctx, one)) known = KINDS[what].clean(words);
  };
  box.oninput = () => {
    boxes.set(keyOf(one), { box, done });
    typing(ctx, one, box.value, known);
  };
  // The user is still typing, in this box from now on.
  if (boxes.has(keyOf(one))) boxes.set(keyOf(one), { box, done });
  box.onchange = done;
  box.onblur = done;
}

/** The box for the words of a sound that someone says. */
export function wordsBox(ctx, tl, sound) {
  const { doc } = ctx;
  const label = mk(doc, 'label', 'tk-tl-words-in', say('words'));
  const box = mk(doc, 'textarea', 'tk-nm-input');
  Object.assign(box, { rows: 3, dir: 'auto' });
  box.dataset.k = 'tl-sound-words';
  bindTyping(ctx, tl, box, { what: 'sound', id: sound.id, saved: sound.words });
  label.append(box);
  return label;
}
