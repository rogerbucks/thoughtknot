// Typing on the note screen that is not saved yet (#3497): it is kept until it is, also when the connection drops or the
// app closes, and it is saved later without asking. Only when the same words changed somewhere else does the user choose.

import { createKeptTyping } from './kept-typing.js';
import { carryOn, renameAfter } from './note-screen-edit.js';
import { saveField } from './note-fields-data.js';
import { mk } from './note-screen-menus.js';
import { createSaveSign, explain } from './save-sign.js';
import { isOffline } from './save-state.js';
import { wordsFor } from './words.js';

const say = wordsFor('keeping', {
  elsewhere: 'The same words were also changed somewhere else.',
  gone: 'That note is no longer here. Copy the words if you still need them.',
  notYet: 'Not saved yet. {why}',
  waiting: 'Waiting to be saved.',
  caughtUp: { one: 'What you typed earlier is saved now.', other: '{count} changes you typed earlier are saved now.' },
});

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
    void this.ctx.keep(zoneIn(key), id, { kind: this.kind, key, value });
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
  for (const { id: name, data } of await kept.all(zone)) {
    // The forms of the other screens (web/kept-form.js).
    if (data.kind === 'form') continue;
    if (local.keeping.has(`${zone}/${name}`) || local.broughtBack.has(`${zone}/${name}`)) continue;
    // Another window is typing in it, and saves it by itself. It is looked at again, in case that window closes.
    if (await kept.isHeld(zone, name)) {
      local.broughtBack.delete(zone);
      clearTimeout(local.lookingAgain);
      local.lookingAgain = setTimeout(() => ctx.coreBase() === base && void catchUp(ctx), LOOK_AGAIN_MS);
      local.lookingAgain?.unref?.();
      continue;
    }
    local.broughtBack.add(`${zone}/${name}`);
    ctx.hold(zone, name);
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
    } else if (data.kind === 'field' && !local.fieldDrafts.has(data.key)) {
      const isTried = data.value.why && !isOffline({ message: data.value.why });
      local.fieldDrafts.restore(
        data.key,
        isTried ? data.value : { ...data.value, why: say('waiting'), isWaiting: true },
      );
    } else if (data.kind === 'comment' && !local.drafts.has(data.key)) {
      local.drafts.restore(data.key, data.value);
    }
    const isRefused = data.kind === 'field' && data.value.why && !isOffline({ message: data.value.why });
    if (isRefused) ctx.saving.refused(name, data.value.why);
    else if (data.kind !== 'comment') ctx.saving.typed(name, { isSlow: true });
  }
}

/** Whether the only thing wrong with it was that nothing answered. */
const isWaiting = ({ why, isWaiting: is }) => is || why === say('waiting') || isOffline({ message: why });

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

/** Saves what is waiting in this vault, one after the other. Something that is refused stays, for the user to decide. */
async function saveWaiting(ctx, base) {
  const { local } = ctx;
  const isAway = () => ctx.saving.state() === 'offline';
  let count = 0;
  let tried = 0;
  for (const [key, one] of [...local.unsaved]) {
    if (!key.startsWith(`${base}/`) || !isWaiting(one) || isAway()) continue;
    tried += 1;
    if (one.edit) count += Number(await saveWords(ctx, key, one));
    else if (one.again) await one.again();
    else {
      await ctx.saveTitle(one.id, one.title, one.from ?? null);
      count += Number(!local.unsaved.has(key));
    }
  }
  for (const [key, draft] of [...local.fieldDrafts]) {
    if (!key.startsWith(`${base}/`) || !draft.why || !isWaiting(draft) || isAway()) continue;
    const at = key.lastIndexOf('/');
    const field = local.fields.find((f) => f.id === key.slice(at + 1));
    if (!field) continue;
    await saveField(ctx, key.slice(base.length + 1, at), field, draft.text, draft.from ?? null);
    count += Number(!local.fieldDrafts.has(key));
  }
  // What was refused is on the screen from now on, with the reason.
  if (count === 0) return void (tried > 0 && ctx.renderStage());
  await ctx.loadStage();
  ctx.setStatus(say('caughtUp', { count }));
}

/** Goes on with whatever is left, after the notes could be read. */
export function catchUp(ctx) {
  const base = ctx.coreBase();
  if (ctx.local.catchingUp) return ctx.local.catchingUp;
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
  ctx.kept = kept ?? createKeptTyping({ readKey, ...(storage === undefined ? {} : { storage }) });
  Object.assign(local, { broughtBack: new Set(), keeping: new Set(), holding: new Map(), catchingUp: null });
  /** Another window leaves it alone from now on, until it is saved or this window closes. */
  ctx.hold = (zone, id) => {
    const at = `${zone}/${id}`;
    if (!local.holding.has(at)) local.holding.set(at, ctx.kept.hold(zone, id));
  };
  ctx.keep = async (zone, id, data) => {
    local.keeping.add(`${zone}/${id}`);
    ctx.hold(zone, id);
    saving.setKept(await ctx.kept.put(zone, id, data));
  };
  ctx.unkeep = (zone, id) => {
    const at = `${zone}/${id}`;
    void ctx.kept.drop(zone, id);
    local.holding.get(at)?.();
    local.holding.delete(at);
  };

  const box = (id, { why, isClash }) => (why || isClash ? saving.refused(id, why) : saving.typed(id));
  local.fieldDrafts = new KeptDrafts(ctx, 'field', box);
  local.drafts = new KeptDrafts(ctx, 'comment');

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

  ctx.saveSign = createSaveSign({ doc, saving, tell: (words) => ctx.setStatus(words) });
  /** Said in the box where the words are typed, when they can't be saved. */
  ctx.whyNotSaved = (err) => (isOffline(err) ? say('notYet', { why: explain(saving) }) : null);
  /** The reason in words, for something that only the user can settle. */
  ctx.reasonOf = (one) => (isWaiting(one) ? [] : [mk(doc, 'span', 'tk-note-why', one.why)]);
  saving.onBack(async () => {
    await local.editing?.saveNow();
    await ctx.loadStage();
  });
}
