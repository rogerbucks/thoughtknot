// Photos, sounds, videos and other files in a note (#3345): adding them, and where each one is read from. The server
// keeps a file sealed with its item, and only the user can add or open one.

import { markOf, urlOfFile } from './file-versions.js';
import { menuRow } from './note-screen-menus.js';
import { newId } from './note-timeline-data.js';
import { createDoors, undoThis } from './note-screen-undo.js';
import { showsOthers } from './note-views.js';
import { whereToAdd } from './stage2-slash-actions.js';
import { unsent } from './unsent-files.js';
import { buildCapturePlan, showUndoToast } from './uxin-capture-and-tabs.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteFiles', {
  elsewhere: 'Something you added to your other notes was not saved. Add it there again.',
  photoTooBig: '"{name}" is {size} MB. A photo can be up to {most} MB.',
  soundTooBig: '"{name}" is {size} MB. A sound can be up to {most} MB.',
  videoTooBig: '"{name}" is {size} MB. A video can be up to {most} MB.',
  fileTooBig: '"{name}" is {size} MB. A file can be up to {most} MB.',
  emptyFolder: '"{name}" is empty, or it is a folder.',
  notAdded: '"{name}" was not added. {reason}',
  notPlaced: '"{name}" was not added. {reason} It is kept, but it is not in the note. Find it under "Not in any note".',
  added: 'Added "{name}".',
  addedItems: { one: 'Added {count} item.', other: 'Added {count} items.' },
  onlyInApp: 'Photos, sounds and other files can only be added in ThoughtKnot itself.',
  adding: 'Adding "{name}"...',
  replace: 'Replace the file',
  replaceHint: 'the earlier one stays in the history',
  replaced: 'The file of "{name}" was replaced.',
  notReplaced: 'The file was not replaced. {reason}',
  openNoteFirst: 'Open a note first, then add it there.',
});

const MB = 1024 * 1024;
/** As in src/media-files.mjs, which has the last word. Saying it here saves sending a file that is refused. */
const MOST = Object.freeze({ image: ['photoTooBig', 25], audio: ['soundTooBig', 50], video: ['videoTooBig', 100] });
const OTHER = Object.freeze(['fileTooBig', 25]);
/** Kinds that the server doesn't know, so they are kept as any other file. */
const NOT_SHOWN =
  /^image\/(?:svg|tiff|bmp)|^audio\/(?:midi|(?:x-)?aiff|amr|x-ms)|^video\/(?:(?:x-)?(?:avi|msvideo|flv)|x-ms|mpeg|mp2t)/;
const SHOWN_MS = 10_000;

const parse = (text) => {
  try {
    return (typeof text === 'string' ? JSON.parse(text) : text) || {};
  } catch {
    return {};
  }
};

/** Where the file of an item is read from, or null when it has none, or this window may not open it. */
export function fileUrl(ctx, node) {
  const { original } = parse(node?.representations);
  if (typeof original !== 'string' || !original || !ctx.userApi()) return null;
  // It says which file, so a dated copy shows its own, and a picture that was replaced is read again.
  return urlOfFile(ctx, node.id, markOf(original));
}

/** Why a file can't be kept, or null. */
export function whyNot({ name, type = '', size = 0 }) {
  if (size === 0) return say('emptyFolder', { name });
  const [tooBig, most] = (!NOT_SHOWN.test(type) && MOST[type.split('/')[0]]) || OTHER;
  return size > most * MB ? say(tooBig, { name, size: Math.ceil(size / MB), most }) : null;
}

/** Whether what is kept at this address is private. */
export const isForPrivate = (base) => base.endsWith('/private');

/** Sends a file. The sign says so while it is on its way, and closing the page asks first. */
async function send(base, door, { at, method, file }, { doc = globalThis.document, saving = null }) {
  const isSent = unsent.begin(doc, { isPrivate: isForPrivate(base) });
  const key = {};
  saving?.typed(key, { isSlow: true });
  try {
    return await door(`${base}/${at}`, { method, file });
  } finally {
    saving?.saved(key);
    isSent();
  }
}

const keep = (base, door, file, { topic, context_id, id }, screen = {}) => {
  const about = new URLSearchParams({ topic, ...(context_id ? { context: context_id } : {}), ...(id ? { id } : {}) });
  return send(base, door, { at: `files?${about}`, method: 'POST', file }, screen);
};

/** The user is signed out, or Private is locked. */
const CLOSED = [401, 403, 423];
/**
 * A refusal stays one, however often it is sent. When nothing answers, the server has a fault or the user has to sign in
 * again, it can work later.
 */
const canWorkLater = (err) => !err.status || err.status >= 500 || CLOSED.includes(err.status);

/** Why a file is not in the note. One that is kept has no place, and adding it again would make a second item. */
const failure = (name, reason, isKept) => say(isKept ? 'notPlaced' : 'notAdded', { name, reason });

/**
 * Keeps files as items in a note that was just made, as one step of Undo. Says in words which ones are not there, and
 * why. `door` is the user's own way to the server.
 */
export async function addToNote({ door: api, base, note, onFile = () => {} }, files) {
  const doors = createDoors({ api, userApi: () => api });
  const door = doors.inOwnStep(doors.newStep());
  const failed = [];
  for (const file of files) {
    let kept = null;
    try {
      const why = whyNot(file);
      if (why) {
        failed.push(why);
        continue;
      }
      onFile(file);
      kept = (await keep(base, door, file, { topic: note.topic || 'inbox' })).node;
      await door(`${base}/placements`, { method: 'POST', body: { parent_id: note.id, child_id: kept.id } });
    } catch (err) {
      failed.push(failure(file.name, err.message, Boolean(kept)));
    }
  }
  return failed;
}

/**
 * Puts what was dropped, pasted or chosen in the note, and gives the items that were made. Each file is kept by itself,
 * so one that fails loses no other. `base` is where they go, for a file that is ready only after a while: the user can
 * have gone to other notes since, and it still belongs with the ones where it was started. `isOnly` says that the files
 * are nowhere else, so none is let go before it is stored. `onMade` gets each item, also one that was sent later.
 */
export function capture(ctx, plan, base = ctx.coreBase(), more = {}) {
  // Now, because another note or view can be open by the time that it is stored.
  for (const item of plan) {
    const { parent_id: at } = item.placementPayload;
    const into = whereToAdd(ctx.local, at);
    item.into = into?.id ?? at;
    // In another note it is filed where that one is.
    if (showsOthers(ctx.local, at) && into?.topic) item.nodePayload = { ...item.nodePayload, topic: into.topic };
  }
  // An assistant's window has no door of its own, so its changes are tied together as any other action is.
  return ctx.userApi() ? addAll(ctx, plan, base, more) : ctx.asStep(() => addAll(ctx, plan, base, more));
}

async function addAll(ctx, plan, base, more) {
  const { doc, hostEl, local, saving, setStatus } = ctx;
  const { isOnly = false, onMade = () => {} } = more;
  const isUser = Boolean(ctx.userApi());
  if (plan.some((item) => item.file) && !isUser) {
    return void setStatus(say('onlyInApp'));
  }
  // A large file takes a while, and nothing else has to wait for it. All of it is one step of Undo.
  const step = ctx.newStep();
  const door = isUser ? ctx.inOwnStep(step) : ctx.api;
  const post = (at, body) => door(`${base}/${at}`, { method: 'POST', body });
  const made = [];
  const failed = [];
  let isKept = false;
  /** It stays in the page, for the user to send again. Not what was dropped in Private when that is closed by now. */
  const hold = (item, why) => {
    const again = () => addAll(ctx, [item], base, more);
    return unsent.hold({ doc, file: item.file, why, isOnly, isPrivate: isForPrivate(base), saving, again });
  };
  for (const item of plan) {
    const { file, nodePayload, placementPayload, inheritedTags } = item;
    const why = file && whyNot(file);
    if (why && isOnly) {
      hold(item, why);
      continue;
    }
    if (why) {
      failed.push(why);
      continue;
    }
    let node = null;
    // The same each time it is sent, so that one whose answer got lost isn't stored twice.
    if (file) item.fileId ??= newId('node');
    try {
      if (file) setStatus(say('adding', { name: file.name }));
      ({ node } = file
        ? await keep(base, door, file, { ...nodePayload, id: item.fileId }, ctx)
        : await post('nodes', nodePayload));
      isKept = true;
      if (inheritedTags?.length > 0) await post(`nodes/${encodeURIComponent(node.id)}/tags`, { tags: inheritedTags });
      await post('placements', { ...placementPayload, parent_id: item.into, child_id: node.id });
      made.push(node);
    } catch (err) {
      const isHeld = file && !node && (isOnly || canWorkLater(err)) && hold(item, err.message);
      if (!isHeld) failed.push(failure(file?.name ?? nodePayload.title, err.message, Boolean(node)));
    }
  }
  const isHere = base === ctx.coreBase();
  if (isHere) for (const { id } of made) local.newItems.add(id);
  if (isKept) await ctx.loadStage();
  setStatus('');
  // The names are of the other vault, and only its own screen shows them.
  if (base !== ctx.coreBase()) {
    if (failed.length > 0) setStatus(say('elsewhere'));
    return made;
  }
  if (made.length + failed.length === 0) return made;
  const added =
    made.length === 1 ? say('added', { name: made[0].title || untitled() }) : say('addedItems', { count: made.length });
  showUndoToast({
    doc,
    hostEl,
    message: [...(made.length > 0 ? [added] : []), ...failed].join(' '),
    onUndo: isKept && isHere ? undoThis(ctx, isUser ? { entry: `step/${step}` } : {}) : null,
    durationMs: SHOWN_MS,
  });
  // What is done with one says so itself, in place of this message and with its own Undo.
  for (const node of made) await onMade(node);
  return made;
}

/** Lets the user choose files from the device, and adds them at the end of the open note. */
export function chooseFiles(ctx) {
  const { doc, local } = ctx;
  const note = whereToAdd(local);
  if (!note) return void ctx.setStatus(say('openNoteFirst'));
  const input = doc.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.onchange = () => {
    const items = [...input.files].map((file) => ({ kind: 'media', title: file.name, file }));
    if (items.length === 0) return;
    const plan = buildCapturePlan({
      containerId: note.id,
      defaultTopic: note.topic || undefined,
      items,
      activeFocusFilter: local.focusFilter,
    });
    void capture(ctx, plan);
  };
  input.click();
  return input;
}

/** Puts another file in the place of the one that an item has. The earlier one can be opened from its history. */
export async function replaceFile(ctx, node, file) {
  const base = ctx.coreBase();
  const failed = (reason) => ctx.setStatus(say('notReplaced', { reason }));
  const why = whyNot(file);
  if (why) return void failed(why);
  const step = ctx.newStep();
  // Both the version and the item are those of the menu, so a change from somewhere else is not written over.
  const at = `files/${encodeURIComponent(node.id)}?rev=${node.rev}`;
  try {
    await send(base, ctx.inOwnStep(step), { at, method: 'PUT', file }, ctx);
  } catch (err) {
    return void (base === ctx.coreBase() && failed(err.message));
  }
  // The names are of the other vault.
  if (base !== ctx.coreBase()) return;
  await ctx.loadStage();
  const { doc, hostEl } = ctx;
  const message = say('replaced', { name: node.title || untitled() });
  showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx, { entry: `step/${step}` }), durationMs: SHOWN_MS });
}

/** The row in the menu of an item that has a file of its own. */
export function replaceRow(ctx, body, { node, key, run }) {
  if (node.kind !== 'media' || !fileUrl(ctx, node)) return;
  const choose = () => {
    const input = ctx.doc.createElement('input');
    input.type = 'file';
    input.onchange = () => input.files[0] && void replaceFile(ctx, node, input.files[0]);
    input.click();
  };
  body.appendChild(menuRow(ctx.doc, { key, label: say('replace'), hint: say('replaceHint'), run: () => run(choose) }));
}
