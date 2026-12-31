// What is typed on a timeline: the name of a moment, and the words of a sound (#3345). It is kept as any other typing on
// the note screen (#3497) until it is saved, also when the connection drops or the app closes.

import { changeTimeline, withSound } from './note-timeline-data.js';
import { mk } from './note-screen-menus.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('timeline-typed', {
  moment: 'Moment',
  words: 'Words to show while it plays',
  gone: 'What this was typed for is no longer on the timeline. Copy the words if you still need them.',
});

/** What a timeline changes for the words of each kind, or null when what they are for is gone. */
const CHANGES = {
  moment: (now, id, name) =>
    now?.moments.some((m) => m.id === id)
      ? { set: { moments: now.moments.map((m) => (m.id === id ? { ...m, name: name.trim() || say('moment') } : m)) } }
      : null,
  sound: (now, id, words) =>
    now?.sounds.some((one) => one.id === id) ? { set: withSound(now, id, { words: words.trim() }) } : null,
};

// `one` says what the words are for: `what` is 'moment' or 'sound', `id` which one, and `note` whose timeline it is on.
const nameOf = ({ note, what, id }) => `timeline/${note}/${what}/${id}`;
const keyOf = (one) => `${one.base}/${nameOf(one)}`;
const zoneOf = ({ base }) => base.split('/').at(-1);
const typingIn = ({ local }) => local.timelineTyping;

/** What was typed for it and is not saved, or null. The panel can be drawn again while the user types. */
const typedNow = (ctx, one) => typingIn(ctx).get(keyOf(one)) ?? ctx.local.unsaved.get(keyOf(one))?.title ?? null;

const keep = (ctx, one, words) => void ctx.keep(zoneOf(one), nameOf(one), { kind: 'timeline', ...one, words });

/** Something was typed. In the window of an assistant nothing is saved, so nothing waits to be. */
function typing(ctx, one, words) {
  typingIn(ctx).set(keyOf(one), words);
  const waits = ctx.local.unsaved.get(keyOf(one));
  if (waits) waits.title = words;
  if (!ctx.userApi()) return;
  ctx.saving.typed(nameOf(one));
  keep(ctx, one, words);
}

function letGo(ctx, one) {
  typingIn(ctx).delete(keyOf(one));
  ctx.local.unsaved.delete(keyOf(one));
  void ctx.unkeep(zoneOf(one), nameOf(one));
  ctx.saving.saved(nameOf(one));
}

/** Puts it in the line of what is not saved, where the user can try again, copy or let go of it. */
export function hold(ctx, one, words, why) {
  ctx.local.unsaved.set(keyOf(one), {
    id: one.note,
    step: `${one.what}-${one.id}`,
    title: words,
    why,
    again: () => saveTyped(ctx, one, typedNow(ctx, one) ?? words),
    drop: () => letGo(ctx, one),
  });
}

/** Saves it, and resolves to whether it is. What can't be saved stays, and says why. */
async function saveTyped(ctx, one, words) {
  let why = null;
  const change = (now) => {
    const what = CHANGES[one.what](now, one.id, words);
    why = what ? null : say('gone');
    return what;
  };
  await changeTimeline(ctx, one.note, change, (err) => (why = err.message));
  const typed = typingIn(ctx);
  // More was typed in the meantime, and that is saved by itself.
  if (typed.has(keyOf(one)) && typed.get(keyOf(one)) !== words) return false;
  if (!why) {
    letGo(ctx, one);
    return true;
  }
  typed.delete(keyOf(one));
  keep(ctx, one, words);
  hold(ctx, one, words, why);
  if (!isOffline({ message: why })) ctx.saving.refused(nameOf(one), why);
  ctx.renderStage();
  return false;
}

/** Keeps what is typed in this box, and saves it when the box is left. `saved` is what the timeline has now. */
export function bindTyping(ctx, tl, box, { what, id, saved }) {
  const one = { base: ctx.coreBase(), note: tl.noteId, what, id };
  let sent = null;
  box.value = typedNow(ctx, one) ?? saved;
  box.oninput = () => typing(ctx, one, box.value);
  const done = () => {
    // The panel can be drawn again while the user types, and what was typed by then goes on in the new box.
    if (tl.isDrawing || box.value === sent) return;
    if (box.value === saved && sent === null) {
      if (typedNow(ctx, one) === null) return;
      const wasShown = ctx.local.unsaved.has(keyOf(one));
      letGo(ctx, one);
      return void (wasShown && ctx.renderStage());
    }
    sent = box.value;
    typing(ctx, one, sent);
    tl.halt();
    void saveTyped(ctx, one, sent);
  };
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
