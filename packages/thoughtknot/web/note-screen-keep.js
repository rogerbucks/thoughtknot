// Typing on the note screen that is not saved yet (#3497): it is kept until it is, also when the connection drops or the
// app closes, and it is saved later without asking. Only when the same words changed somewhere else does the user choose.

import { restoreDraft } from './research-drafts.js';
import { restoreCell, saveCells } from './data-table-keep.js';
import { readCell, saveCell } from './data-table-save.js';
import { createKeptTyping } from './kept-typing.js';
import { carryOn, renameAfter } from './note-screen-edit.js';
import { restoreRows } from './note-new-row.js';
import { noteOf, saveField, typedWords } from './note-fields-data.js';
import { fieldWith } from './record-facts.js';
import { mk } from './note-screen-menus.js';
import { restoreTyped } from './note-timeline-typed.js';
import { createOwnTyping } from './own-typing.js';
import { createSaveSign, explain } from './save-sign.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('keeping', {
  elsewhere: 'The same words were also changed somewhere else.',
  gone: 'That note is no longer here. Copy the words if you still need them.',
  fieldGone: 'That field is no longer here. Copy the words if you still need them.',
  notYet: 'Not saved yet. {why}',
  waiting: 'Waiting to be saved.',
  unfinished: 'You were still typing "{words}" in {field}. Press Enter in its box to use it.',
  caughtUp: { one: 'What you typed earlier is saved now.', other: '{count} changes you typed earlier are saved now.' },
});

/** Half of one of these is another value, such as 4 of 420. So only the user can say that it is done. */
const EXACT = ['number', 'money', 'percent', 'duration', 'date'];
const KEEP_EVERY_MS = 250;
const LOOK_AGAIN_MS = 60_000;
const zoneOf = (base) => base.split('/').at(-1);
/** The vault in a key, which starts with its address. Another one may be open by the time that a save fails. */
const zoneIn = (key) => key.split('/')[3];

/** What is needed to go on with these words another time, as plain data. */
function snapshot({ id, key, node, saved, first, step, box, marks, kept, sent, removed }) {
  const words = { kind: 'words', id, key, node, saved, first, step, words: box.value };
  return { ...words, marks: marks.list(), kept: [...kept], sent: [...sent], removed: [...removed] };
}

/**
 * A list of what stands in boxes, which is also kept in the browser. `ofBox` says what the sign has to say about one,
 * if anything: a comment is only saved when the user presses Save.
 */
class KeptDrafts extends Map {
  constructor(ctx, kind, ofBox = null) {
    super();
    Object.assign(this, { ctx, kind, ofBox });
  }

  /** Puts back what was kept, without keeping it again. */
  restore(key, value) {
    super.set(key, value);
  }

  set(key, value) {
    super.set(key, value);
    if (!this.ctx) return this;
    const id = `${this.kind}/${key}`;
    // Half a date would clear or change the stored one, so that much is only in its box.
    if (value.isHalf) void this.ctx.unkeep(zoneIn(key), id);
    else void this.ctx.keep(zoneIn(key), id, { kind: this.kind, key, value });
    this.ofBox?.(id, value);
    return this;
  }

  /** Takes it out of its box while it is being sent. It stays kept until `sent` says that it arrived. */
  take(key) {
    super.delete(key);
  }

  sent(key) {
    // What was typed in the box since then is a new one.
    if (!this.has(key)) this.ctx.unkeep(zoneIn(key), `${this.kind}/${key}`);
  }

  delete(key) {
    if (!super.delete(key)) return false;
    const id = `${this.kind}/${key}`;
    this.ctx.unkeep(zoneIn(key), id);
    if (this.ofBox) this.ctx.saving.saved(id);
    return true;
  }
}

/** Puts the kept typing of this vault back, once for each time the app is opened. */
async function bringBack(ctx, base) {
  const { kept, local } = ctx;
  const zone = zoneOf(base);
  const isReady = await kept.ready(zone);
  ctx.saving.setKept(isReady);
  if (!isReady || local.broughtBack.has(zone)) return;
  local.broughtBack.add(zone);
  // The forms of the other screens look after themselves (web/kept-form.js).
  const { found, isElsewhere } = await kept.claim(zone, (name) => !name.startsWith('form/'));
  // Another window is typing in it, and saves it by itself. It is looked at again, in case that window closes.
  if (isElsewhere) {
    local.broughtBack.delete(zone);
    clearTimeout(local.lookingAgain);
    local.lookingAgain = setTimeout(() => ctx.coreBase() === base && void catchUp(ctx), LOOK_AGAIN_MS);
    local.lookingAgain?.unref?.();
  }
  for (const { name, data } of found) {
    if (data.kind === 'words') {
      const edit = carryOn(ctx, base, data);
      const drop = () => ctx.wordsAreSaved(edit);
      local.unsaved.set(`${base}/${data.step}`, { id: data.id, title: data.words, why: say('waiting'), edit, drop });
    } else if (data.kind === 'title') {
      local.unsaved.set(`${base}/${data.id}`, {
        ...data,
        why: say('waiting'),
        drop: () => ctx.titleIsSaved(data.id, zone),
      });
    } else if (data.kind === 'cell') {
      restoreCell(ctx, data, (field, value) => readCell(field, value).text);
      continue;
    } else if (data.kind === 'timeline') {
      restoreTyped(ctx, base, data, say('waiting'));
    } else if (data.kind === 'rows') {
      restoreRows(ctx, base, data, name);
      continue;
    } else if (data.kind === 'field' && !local.fieldDrafts.has(data.key)) {
      const isTried = data.value.why && !isOffline({ message: data.value.why });
      local.fieldDrafts.restore(
        data.key,
        isTried ? data.value : { ...data.value, why: say('waiting'), isWaiting: true, wasOpen: !data.value.why },
      );
    } else if (data.kind === 'comment' && !local.drafts.has(data.key)) {
      local.drafts.restore(data.key, data.value);
    } else if (data.kind === 'research') {
      // It is in its form again. Like a comment, it is only saved when the user presses Save.
      restoreDraft(ctx, data);
      continue;
    } else if (data.kind === 'reason') {
      if (!local.reasonDrafts.has(data.key)) local.reasonDrafts.restore(data.key, data.value);
      ctx.saving.unsaved(name);
    }
    const isRefused = data.kind === 'field' && data.value.why && !isOffline({ message: data.value.why });
    if (isRefused) ctx.saving.refused(name, data.value.why);
    else if (!['comment', 'reason'].includes(data.kind)) ctx.saving.typed(name, { isSlow: true });
  }
}

/** Whether the only thing wrong with it was that nothing answered. */
export const isWaiting = ({ why, isWaiting: is }) =>
  // In any language, because the words of another one can arrive after it was kept.
  is || say.everywhere('waiting').includes(why) || isOffline({ message: why });

async function saveWords(ctx, key, one) {
  const { local } = ctx;
  const { edit } = one;
  try {
    if (!local.nodes.some((n) => n.id === one.id)) throw new Error(say('gone'));
    await edit.save();
    if (edit.theirs) throw new Error(say('elsewhere'));
  } catch (err) {
    one.why = err.message;
    if (!isOffline(err)) ctx.saving.refused(`words/${edit.step}`, err.message);
    return false;
  }
  local.unsaved.delete(key);
  ctx.wordsAreSaved(edit);
  await renameAfter(edit).catch(() => {});
  return true;
}

/** The note or the field of a value is gone, so its box is too. It gets a line of its own, to copy or to let go. */
function showLost(ctx, key, id, draft) {
  const { local, saving } = ctx;
  const name = `field/${key}`;
  const fieldNow = () => fieldWith(local, key.split('/').at(-1), { node: noteOf(ctx, id) });
  const why = () => say(noteOf(ctx, id) ? 'fieldGone' : 'gone');
  const field = fieldNow();
  const drop = () => {
    ctx.unkeep(zoneIn(key), name);
    saving.saved(name);
  };
  /** The note can have come out of the Bin since. */
  const again = async () => {
    await ctx.loadStage();
    if (!fieldNow() || !noteOf(ctx, id)) return ctx.setStatus(why());
    local.unsaved.delete(key);
    local.fieldDrafts.restore(key, draft);
    saving.typed(name);
    await saveField(ctx, id, fieldNow(), draft.text, draft.from ?? null);
  };
  local.fieldDrafts.take(key);
  void ctx.keep(zoneIn(key), name, { kind: 'field', key, value: { text: draft.text, from: draft.from } });
  const title = field ? typedWords(field, draft.text) : draft.text;
  local.unsaved.set(key, { id, step: key.split('/').slice(-2).join('-'), title, why: why(), again, drop });
  saving.refused(name, why());
}

/** Saves what is waiting in this vault, one after the other. Something that is refused stays, for the user to decide. */
async function saveWaiting(ctx, base) {
  const { local } = ctx;
  const isAway = () => ctx.saving.state() === 'offline' || ctx.coreBase() !== base;
  let count = 0;
  let tried = 0;
  for (const [key, one] of [...local.unsaved]) {
    if (!key.startsWith(`${base}/`) || !isWaiting(one) || isAway()) continue;
    tried += 1;
    if (one.edit) count += Number(await saveWords(ctx, key, one));
    else if (one.again) count += Number((await one.again()) === true);
    else {
      await ctx.saveTitle(one.id, one.title, one.from ?? null);
      count += Number(!local.unsaved.has(key));
    }
  }
  for (const [key, draft] of [...local.fieldDrafts]) {
    if (!key.startsWith(`${base}/`) || !draft.why || isAway()) continue;
    const at = key.lastIndexOf('/');
    const id = key.slice(base.length + 1, at);
    const field = fieldWith(local, key.slice(at + 1), { node: noteOf(ctx, id) });
    if (!field || !noteOf(ctx, id)) {
      showLost(ctx, key, id, draft);
      tried += 1;
      continue;
    }
    if (!isWaiting(draft)) continue;
    if (draft.wasOpen && EXACT.includes(field.kind)) {
      const why = say('unfinished', { words: draft.text, field: field.name });
      local.fieldDrafts.set(key, { text: draft.text, from: draft.from, why, isClash: true, isUnfinished: true });
      tried += 1;
      continue;
    }
    await saveField(ctx, id, field, draft.text, draft.from ?? null);
    count += Number(!local.fieldDrafts.has(key));
  }
  const cells = await saveCells(ctx, base, saveCell);
  count += cells.count;
  tried += cells.tried;
  if (ctx.coreBase() !== base) return;
  // What was refused is on the screen from now on, with the reason.
  if (count === 0) return void (tried > 0 && ctx.renderStage());
  await ctx.loadStage();
  ctx.setStatus(say('caughtUp', { count }));
}

/** Goes on with whatever is left, after the notes could be read. */
export function catchUp(ctx) {
  const base = ctx.coreBase();
  // The one that is going on can be about the other vault.
  const again = () => (base === ctx.coreBase() && base !== at ? catchUp(ctx) : null);
  const at = ctx.local.catchingUpAt;
  if (ctx.local.catchingUp) return ctx.local.catchingUp.then(again);
  ctx.local.catchingUpAt = base;
  const run = async () => {
    await bringBack(ctx, base);
    if (ctx.coreBase() === base && ctx.saving.state() !== 'offline') await saveWaiting(ctx, base);
  };
  ctx.local.catchingUp = run()
    .catch(() => {})
    .finally(() => (ctx.local.catchingUp = null));
  return ctx.local.catchingUp;
}

/** Sets up `ctx.saving`, the sign, and the keeping of what is typed. `storage` is for tests. */
export function bindKeeping(ctx, { storage, kept = null } = {}) {
  const { doc, local, saving } = ctx;
  const readKey = async (zone) => {
    const door = ctx.userApi();
    return door ? (await door(`/api/core/${zone}/typing-key`)).key : null;
  };
  ctx.kept = kept ?? createOwnTyping(createKeptTyping({ readKey, ...(storage === undefined ? {} : { storage }) }));
  Object.assign(local, { broughtBack: new Set(), catchingUp: null, catchingUpAt: null });
  /** Another window leaves it alone from now on, until it is saved or this window closes. */
  ctx.hold = (zone, id) => ctx.kept.hold(zone, id);
  ctx.keep = async (zone, id, data) => {
    saving.setKept(await ctx.kept.put(zone, id, data));
  };
  ctx.unkeep = async (zone, id) => {
    if (!(await ctx.kept.drop(zone, id))) return;
    // Another window left something here as well. It is the turn of that one now.
    local.broughtBack.delete(zone);
    await local.catchingUp;
    if (ctx.getZone() === zone) await catchUp(ctx);
  };

  // One that only waits for its own vault was not refused.
  const box = (id, { why, isClash, isWaiting: waits }) =>
    (why && !waits) || isClash ? saving.refused(id, why) : saving.typed(id);
  local.fieldDrafts = new KeptDrafts(ctx, 'field', box);
  local.drafts = new KeptDrafts(ctx, 'comment');
  local.reasonDrafts = new KeptDrafts(ctx, 'reason', (id) => saving.unsaved(id));

  /** A cell of a table that is still open. It becomes a draft as any other when it is left and can't be saved. */
  ctx.cellIsTyped = (key, value) => {
    saving.typed(`field/${key}`);
    if (value.isHalf) void ctx.unkeep(zoneIn(key), `field/${key}`);
    else void ctx.keep(zoneIn(key), `field/${key}`, { kind: 'field', key, value });
  };
  ctx.valueIsLost = (key, id, draft) => {
    showLost(ctx, key, id, draft);
    ctx.renderStage();
  };
  ctx.cellIsLeft = (key) => {
    if (local.unsaved.has(key)) return;
    const draft = local.fieldDrafts.get(key);
    if (draft) return void local.fieldDrafts.set(key, draft);
    ctx.unkeep(zoneIn(key), `field/${key}`);
    saving.saved(`field/${key}`);
  };

  const keepNow = (edit) => {
    clearTimeout(edit.keeping);
    edit.keeping = null;
    return ctx.keep(zoneOf(edit.base), `words/${edit.step}`, snapshot(edit));
  };
  ctx.wordsAreTyped = (edit) => {
    saving.typed(`words/${edit.step}`);
    ctx.hold(zoneOf(edit.base), `words/${edit.step}`);
    edit.keeping ??= setTimeout(() => void keepNow(edit), KEEP_EVERY_MS);
  };
  ctx.wordsAreSaved = (edit) => {
    clearTimeout(edit.keeping);
    edit.keeping = null;
    ctx.unkeep(zoneOf(edit.base), `words/${edit.step}`);
    saving.saved(`words/${edit.step}`);
  };
  ctx.wordsAreNotSaved = (edit, why) => {
    void keepNow(edit);
    if (!isOffline({ message: why })) saving.refused(`words/${edit.step}`, why);
  };

  const titleOf = (id) => `title/${id}`;
  ctx.titleIsTyped = (id, from, title) => {
    saving.typed(titleOf(id));
    void ctx.keep(ctx.getZone(), titleOf(id), { kind: 'title', id, title, from });
  };
  ctx.titleIsSaved = (id, zone = ctx.getZone()) => {
    ctx.unkeep(zone, titleOf(id));
    saving.saved(titleOf(id));
  };
  /** Nothing new was typed in it. A title that could not be saved before still waits, and stays kept. */
  ctx.titleIsLeft = (id) => {
    const waits = local.unsaved.get(`${ctx.coreBase()}/${id}`);
    if (!waits) return ctx.titleIsSaved(id);
    ctx.titleIsNotSaved(id, waits.from, waits.title, waits.why, ctx.getZone());
  };
  ctx.titleIsNotSaved = (id, from, title, why, zone) => {
    void ctx.keep(zone, titleOf(id), { kind: 'title', id, title, from });
    if (!isOffline({ message: why })) saving.refused(titleOf(id), why);
  };

  ctx.saveSign = createSaveSign({
    doc,
    saving,
    tell: (words) => ctx.setStatus(words),
    onPress: () => saving.state() === 'waiting' && ctx.showWaiting?.(),
  });
  /** Said in the box where the words are typed, when they can't be saved. */
  ctx.whyNotSaved = (err) => (isOffline(err) ? say('notYet', { why: explain(saving) }) : null);
  /** The reason in words, for something that only the user can settle. */
  ctx.reasonOf = (one) => (isWaiting(one) ? [] : [mk(doc, 'span', 'tk-note-why', one.why)]);
  saving.onBack(async () => {
    await local.editing?.saveNow();
    await ctx.loadStage();
  });
}
