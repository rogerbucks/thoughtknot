// The files that an item has and had (#3509): where each one is read from, and how a change from one to another shows.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('file-versions', {
  file: 'File',
  now: 'The new file: {what}',
  open: 'Open it',
  picture: 'The picture as it was before',
  pictureNow: 'The new picture',
  save: 'Save it',
  was: 'The file before: {what}',
});

/** Kinds that the server shows. Any other is only saved, because it can carry a script. */
const PICTURES = new Set(['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP', 'AVIF']);
const PLAYED = new Set(['MP3', 'M4A', 'WAV', 'WEBM', 'OGG', 'AAC', 'FLAC', 'MP4', 'MOV', 'OGV', 'HEIC']);

/** What stands for one file in an address. The same rule is in src/file-versions.mjs. */
export const markOf = (original) => original.split('/').at(-1).replace('.sealed.json', '').slice(0, 16);

/** The browser asks for a file by itself, so the workspace has to be in the address already. */
export function urlOfFile(ctx, id, mark) {
  const url = `${ctx.coreBase()}/files/${encodeURIComponent(id)}?v=${encodeURIComponent(mark)}`;
  return globalThis.__TK_SPACE__?.at(url) ?? url;
}

function sizeWords(bytes) {
  const [size, unit] = bytes >= 1e6 ? [bytes / 1e6, 'megabyte'] : [Math.max(1, bytes / 1e3), 'kilobyte'];
  return region().number(Math.round(size * 10) / 10, { style: 'unit', unit });
}

/** One of the two files of a change. Only the user's own window can open it. */
function drawOne(ctx, id, file, isBefore) {
  const { doc } = ctx;
  const what = [file.ending || say('file'), file.size > 0 && sizeWords(file.size)].filter(Boolean).join(', ');
  const box = mk(doc, 'div', 'tk-file-version');
  const line = mk(doc, 'p', '', say(isBefore ? 'was' : 'now', { what }));
  box.append(line);
  if (!id || !ctx.userApi()) return box;
  const url = urlOfFile(ctx, id, file.mark);
  if (PICTURES.has(file.ending)) {
    const picture = mk(doc, 'img', 'tk-file-picture');
    Object.assign(picture, { src: url, alt: say(isBefore ? 'picture' : 'pictureNow'), loading: 'lazy' });
    box.append(picture);
  }
  const isShown = PICTURES.has(file.ending) || PLAYED.has(file.ending);
  const link = mk(doc, 'a', 'tk-file-open', say(isShown ? 'open' : 'save'));
  link.href = url;
  link.dataset.k = `file-${isBefore ? 'was' : 'now'}-${file.mark}`;
  if (isShown) Object.assign(link, { target: '_blank', rel: 'noopener' });
  else link.setAttribute('download', '');
  box.append(link);
  return box;
}

/** The file before and the one after. */
export const drawFiles = (ctx, { id, was, now }) => [
  ...(was ? [drawOne(ctx, id, was, true)] : []),
  ...(now ? [drawOne(ctx, id, now, false)] : []),
];
