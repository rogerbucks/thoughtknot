// Where a note keeps its words, and how to change one part of them and nothing else (#3374). Older notes keep them in one
// of four fields, and newer ones in blocks. A part is named by its field, or by "b" and the number of its block.

import { safeObj } from './note-screen-used.js';

const FIELDS = ['note', 'text', 'summary', 'body'];
const isWordsBlock = (block) => block?.type === 'rich_text' || block?.type === 'text';
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const blocksIn = (content) => (Array.isArray(content.blocks) ? content.blocks : []);

const inBlock = (key) => (/^b\d+$/.test(key) ? Number(key.slice(1)) : -1);

/** Whether the content is a set of named parts. Anything else is kept as it is, and not edited. */
export function hasParts(node) {
  const raw = node?.content_json;
  if (raw === null || raw === undefined || raw === '') return true;
  try {
    const content = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Boolean(content) && typeof content === 'object' && !Array.isArray(content);
  } catch {
    return false;
  }
}

/** The words of one part. Line endings are as a text box has them, so that opening one is not a change. */
export function readWords(node, key) {
  const content = safeObj(node?.content_json);
  const at = inBlock(key);
  const found = at < 0 ? content[key] : blocksIn(content)[at]?.text;
  return typeof found === 'string' ? found.replace(/\r\n?/g, '\n') : '';
}

/** Words that may be changed. In a research note, a block that is marked private shows a lock and stays closed. */
export const isOpenBlock = (node, block) =>
  isWordsBlock(block) &&
  (node?.privacy_tier === 'tier1_private' ||
    !/^(?:tier1_private|private|tier1)$/i.test(String(block.privacy_tier || '')));

/** The older field whose words are shown when a note has no blocks. */
export const fieldWords = (node) => {
  const content = safeObj(node?.content_json);
  return FIELDS.find((name) => isText(content[name])) || null;
};

/** A part that is not there yet. */
export const newPart = (node) => `b${blocksIn(safeObj(node?.content_json)).length}`;

/** The first part that has words, or the one that new words go in. */
export function firstWords(node) {
  const content = safeObj(node?.content_json);
  const blocks = blocksIn(content);
  const at = blocks.findIndex((block) => isOpenBlock(node, block));
  if (at > -1) return `b${at}`;
  // Beside blocks, only a note that holds others still shows the words in its fields.
  const seen = blocks.length === 0 || node.role === 'container';
  return FIELDS.find((name) => seen && isText(content[name])) ?? (blocks.length > 0 ? `b${blocks.length}` : 'note');
}

/** The words of every part that is shown. A block marked private in a research note is left out, as it is closed. */
export function allWords(node) {
  const blocks = blocksIn(safeObj(node?.content_json));
  const open = blocks.map((block, i) => (isOpenBlock(node, block) ? `b${i}` : null)).filter(Boolean);
  return [...new Set([...open, firstWords(node)])].map((key) => readWords(node, key)).filter(Boolean);
}

/**
 * Which part it is in a newer version of the note, where blocks may have been added, removed or moved. `saved` is what
 * the part held before. Null means that it can't be told, and then nothing may be written.
 */
export function partIn(older, newer, key, saved, words = '') {
  const at = inBlock(key);
  const [was, now] = [older, newer].map((node) => blocksIn(safeObj(node?.content_json)));
  if (at >= was.length) {
    // They were added already if the answer to that save got lost. Otherwise they go after what is there now.
    const added = now.findIndex(
      (block, i) => i >= was.length && words.trim() && isOpenBlock(newer, block) && readWords(newer, `b${i}`) === words,
    );
    return `b${added < 0 ? now.length : added}`;
  }
  if (at < 0) return key;
  const holds = (i) => isOpenBlock(newer, now[i]) && readWords(newer, `b${i}`) === saved;
  if (holds(at)) return key;
  const same = now.map((_, i) => i).filter(holds);
  if (same.length === 1 && saved.trim()) return `b${same[0]}`;
  return now.length === was.length && isOpenBlock(newer, now[at]) ? key : null;
}

/** The whole content with new words in one part. Fields that held the same words as that part go along with it. */
export function withWords(node, key, words) {
  const content = safeObj(node?.content_json);
  const at = inBlock(key);
  const blocks = [...blocksIn(content)];
  const was = at < 0 ? content[key] : blocks[at]?.text;
  const same = FIELDS.filter((name) => name === key || (isText(was) && content[name] === was));
  const next = { ...content, ...Object.fromEntries(same.map((name) => [name, words])) };
  if (at < 0) return next;
  blocks[at] = { ...(blocks[at] || { type: 'rich_text' }), text: words };
  return { ...next, blocks };
}

/** Words as they are read, without the signs for bold, lists, links and such, and not longer than a line or two. */
export function plainWords(words, most = 90) {
  const plain = words
    .replace(/\[\^[\p{L}\p{N}_-]{1,32}\](?!:)/gu, '')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^\s*(?:#{1,4}|[-+*>]|\d+[.)])\s+/gm, '')
    .replace(/[*`]+|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > most ? `${plain.slice(0, most).trimEnd()}...` : plain || words;
}

/** Where in the stored words a place in the drawn ones is. The signs for bold and such are not drawn, so they are skipped. */
export function placeInWords(words, before) {
  let at = 0;
  for (const letter of before) {
    if (/\s/.test(letter)) continue;
    const next = words.indexOf(letter, at);
    if (next < 0) break;
    at = next + 1;
  }
  return at;
}
