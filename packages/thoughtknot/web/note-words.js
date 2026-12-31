// Where a note keeps its words, and how to change one part of them and nothing else (#3374). Older notes keep them in one
// of four fields, and newer ones in blocks. A part is named by its field, or by "b" and the number of its block.

import { safeObj } from './note-screen-used.js';

const FIELDS = ['note', 'text', 'summary', 'body'];
export const isWordsBlock = (block) => block?.type === 'rich_text' || block?.type === 'text';
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const blocksIn = (content) => (Array.isArray(content.blocks) ? content.blocks : []);

/** The words of one part, as they are stored. */
export function readWords(node, key) {
  const content = safeObj(node?.content_json);
  const found = /^b\d+$/.test(key) ? blocksIn(content)[Number(key.slice(1))]?.text : content[key];
  return typeof found === 'string' ? found : '';
}

/** The first part that has words, or the one that new words go in. */
export function firstWords(node) {
  const content = safeObj(node?.content_json);
  const blocks = blocksIn(content);
  const at = blocks.findIndex(isWordsBlock);
  if (at > -1) return `b${at}`;
  // Beside blocks, only a note that holds others still shows the words in its fields.
  const seen = blocks.length === 0 || node.role === 'container';
  return FIELDS.find((name) => seen && isText(content[name])) ?? (blocks.length > 0 ? `b${blocks.length}` : 'note');
}

/** The whole content with new words in one part. Fields that held the same words as that part go along with it. */
export function withWords(node, key, words) {
  const content = safeObj(node?.content_json);
  if (/^b\d+$/.test(key)) {
    const blocks = [...blocksIn(content)];
    const at = Number(key.slice(1));
    blocks[at] = { ...(blocks[at] || { type: 'rich_text' }), text: words };
    return { ...content, blocks };
  }
  const was = content[key];
  const same = FIELDS.filter((name) => name === key || (isText(was) && content[name] === was));
  return { ...content, ...Object.fromEntries(same.map((name) => [name, words])) };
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
