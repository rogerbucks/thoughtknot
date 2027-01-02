// Placing something in the words of a note, showing it another way, and taking it out again (#3459). Each of these only
// changes one line of the words, and is one step of Undo. What is shown stays as it is.

import { readEmbed, writeEmbed } from './note-embed-line.js';
import { expectPlace, freeze, startsOn } from './note-embed-places.js';
import { ITEM } from './note-screen-pick.js';
import { undoThis } from './note-screen-undo.js';
import { firstWords, readWords, withWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const SHOWN_MS = 10_000;

const say = wordsFor('embedPut', {
  added: '"{title}" is shown at the end of the words.',
  changed: 'It is shown another way.',
  frozen: 'It is frozen, and stays as it is now.',
  updated: 'It shows the newest version, and is frozen on that one.',
  follows: 'It follows the note again.',
  takenOut: '"{title}" is out of the words. The original is still there.',
  recheck: '{message} This note needs checking again.',
  moved: 'These words were changed somewhere else. Try again.',
  untitled: 'Untitled',
});

/** Changes the words of one part of a note, from what is stored now. `change` gives null when it no longer fits. */
async function changeWords(ctx, id, partOf, change, message, { place = null, isNew = false } = {}) {
  if (ctx.local.editing) await ctx.stopEditing();
  const at = `${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`;
  const { node } = await ctx.userApi()(at);
  const part = partOf(node);
  const words = change(readWords(node, part));
  if (words === null) {
    await ctx.loadStage();
    throw new Error(say('moved'));
  }
  // Read together with the notes, so that it is drawn at once.
  if (place) expectPlace(ctx, place);
  const body = { expected_rev: node.rev, patch: { content_json: withWords(node, part, words) } };
  const out = await ctx.api(at, { method: 'PATCH', body });
  ctx.local.wantEmbed = isNew ? { noteId: id, id: place.id } : null;
  await ctx.loadStage();
  await ctx.onChecked().catch(() => {});
  const isUnchecked = node.trust_status === 'official' && out.node.trust_status !== 'official';
  toast(ctx, isUnchecked ? say('recheck', { message }) : message);
}

const titleOf = ({ local }, id) => local.nodes.find((n) => n.id === id)?.title || say('untitled');

/** Shows something after the last words of a note, and goes there. A new table is there to be filled in, so it follows. */
export async function addEmbed(ctx, noteId, { id, as, n = null, title = titleOf(ctx, id), isNew = false }) {
  const kept = isNew ? null : await startsOn(ctx, noteId, id);
  const line = writeEmbed({ id, as, n, kept });
  const add = (words) => (words.trim() ? `${words.trimEnd()}\n\n${line}` : line);
  const message = say('added', { title });
  await changeWords(ctx, noteId, firstWords, add, message, { place: { id, kept }, isNew: true });
}

/** Which line of which words an element stands for, or null when those can't be changed here. */
export function lineOf(ctx, el) {
  const place = el?.parentElement;
  const { embedId: id, embedAs: as, embedN: n = null, embedKept: kept = null, embedAt: at } = place?.dataset ?? {};
  const words = place?.closest('[data-words]');
  const noteId = words?.closest(ITEM)?.dataset.nodeId;
  const note = ctx.local.nodes.find((n) => n.id === noteId && !n.deleted_at);
  if (!id || at === undefined || !ctx.canEditWords(note)) return null;
  return { id, as, n: n === null ? null : Number(n), kept, at: Number(at), noteId, part: words.dataset.words };
}

/** The words with another line in the place of one, or without it. Null when that line is no longer there. */
export function withLine(words, { at, id, as, n = null, kept = null }, next) {
  const end = words.indexOf('\n', at) < 0 ? words.length : words.indexOf('\n', at);
  const found = readEmbed(words.slice(at, end));
  if (
    found?.id !== id ||
    found.as !== as ||
    (found.n ?? null) !== n ||
    (found.kept ?? null) !== kept ||
    (at > 0 && words[at - 1] !== '\n')
  )
    return null;
  if (next) return words.slice(0, at) + next + words.slice(end);
  const [before, after] = [words.slice(0, at), words.slice(end)];
  // The empty lines around it go with it, up to the one between two paragraphs.
  if (!after.trim()) return before.trimEnd();
  return before.trim() ? `${before.trimEnd()}\n\n${after.replace(/^\n+/, '')}` : after.replace(/^\n+/, '');
}

export const changeLine = (ctx, line, change, message = say('changed')) =>
  changeWords(
    ctx,
    line.noteId,
    () => line.part,
    (words) => withLine(words, line, writeEmbed({ ...line, ...change })),
    message,
    { place: { ...line, ...change } },
  );

export const showAs = (ctx, line, as) => changeLine(ctx, line, { as });

const toast = (ctx, message) =>
  showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
/** Says that a place shows something another way, where no word of the note changed for it. */
export const sayShown = (ctx) => toast(ctx, say('changed'));

/** Keeps a place at what it shows now. On one that is frozen already, that is an update. */
export const freezePlace = async (ctx, line, seen = null) =>
  changeLine(ctx, line, { kept: await freeze(ctx, line.id, seen) }, say(line.kept ? 'updated' : 'frozen'));

export const followAgain = (ctx, line) => changeLine(ctx, line, { kept: null }, say('follows'));

export const takeOutOfWords = (ctx, line) =>
  changeWords(
    ctx,
    line.noteId,
    () => line.part,
    (words) => withLine(words, line, null),
    say('takenOut', { title: titleOf(ctx, line.id) }),
  );
