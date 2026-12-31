// Placing something in the words of a note, showing it another way, and taking it out again (#3459). Each of these only
// changes one line of the words, and is one step of Undo. What is shown stays as it is.

import { readEmbed, writeEmbed } from './note-embed-line.js';
import { stopEditing } from './note-screen-edit.js';
import { ITEM } from './note-screen-pick.js';
import { undoThis } from './note-screen-undo.js';
import { firstWords, readWords, withWords } from './note-words.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const SHOWN_MS = 10_000;

const say = wordsFor('embedPut', {
  added: '"{title}" is shown at the end of the words.',
  changed: 'It is shown another way.',
  takenOut: '"{title}" is out of the words. The original is still there.',
  recheck: '{message} This note needs checking again.',
  moved: 'These words were changed somewhere else. Try again.',
  untitled: 'Untitled',
});

/** Changes the words of one part of a note, from what is stored now. `change` gives null when it no longer fits. */
async function changeWords(ctx, id, partOf, change, message, want = null) {
  if (ctx.local.editing) await stopEditing(ctx);
  const at = `${ctx.coreBase()}/nodes/${encodeURIComponent(id)}`;
  const { node } = await ctx.userApi()(at);
  const part = partOf(node);
  const words = change(readWords(node, part));
  if (words === null) {
    await ctx.loadStage();
    throw new Error(say('moved'));
  }
  const body = { expected_rev: node.rev, patch: { content_json: withWords(node, part, words) } };
  const out = await ctx.api(at, { method: 'PATCH', body });
  ctx.local.wantEmbed = want;
  await ctx.loadStage();
  await ctx.onChecked().catch(() => {});
  const isUnchecked = node.trust_status === 'official' && out.node.trust_status !== 'official';
  showUndoToast({
    doc: ctx.doc,
    hostEl: ctx.hostEl,
    message: isUnchecked ? say('recheck', { message }) : message,
    onUndo: undoThis(ctx),
    durationMs: SHOWN_MS,
  });
}

const titleOf = ({ local }, id) => local.nodes.find((n) => n.id === id)?.title || say('untitled');

/** Shows something after the last words of a note, and goes there. */
export async function addEmbed(ctx, noteId, { id, as, title = titleOf(ctx, id) }) {
  const line = writeEmbed({ id, as });
  const add = (words) => (words.trim() ? `${words.trimEnd()}\n\n${line}` : line);
  const message = say('added', { title });
  await changeWords(ctx, noteId, firstWords, add, message, { noteId, id });
}

/** Which line of which words an element stands for, or null when those can't be changed here. */
export function lineOf(ctx, el) {
  const place = el?.parentElement;
  const { embedId: id, embedAs: as, embedAt: at } = place?.dataset ?? {};
  const words = place?.closest('[data-words]');
  const noteId = words?.closest(ITEM)?.dataset.nodeId;
  const note = ctx.local.nodes.find((n) => n.id === noteId && !n.deleted_at);
  if (!id || at === undefined || !ctx.canEditWords(note)) return null;
  return { id, as, at: Number(at), noteId, part: words.dataset.words };
}

/** The words with another line in the place of one, or without it. Null when that line is no longer there. */
export function withLine(words, { at, id, as }, next) {
  const end = words.indexOf('\n', at) < 0 ? words.length : words.indexOf('\n', at);
  const found = readEmbed(words.slice(at, end));
  if (found?.id !== id || found.as !== as || (at > 0 && words[at - 1] !== '\n')) return null;
  if (next) return words.slice(0, at) + next + words.slice(end);
  const [before, after] = [words.slice(0, at), words.slice(end)];
  // The empty lines around it go with it, up to the one between two paragraphs.
  if (!after.trim()) return before.trimEnd();
  return before.trim() ? `${before.trimEnd()}\n\n${after.replace(/^\n+/, '')}` : after.replace(/^\n+/, '');
}

export const showAs = (ctx, line, as) =>
  changeWords(
    ctx,
    line.noteId,
    () => line.part,
    (words) => withLine(words, line, writeEmbed({ id: line.id, as })),
    say('changed'),
  );

export const takeOutOfWords = (ctx, line) =>
  changeWords(
    ctx,
    line.noteId,
    () => line.part,
    (words) => withLine(words, line, null),
    say('takenOut', { title: titleOf(ctx, line.id) }),
  );
