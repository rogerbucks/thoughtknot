// Reads what is in a folder of notes (#3589): which files are notes, their tags, and the links between them. Nothing here
// changes a file or sends one. A link that leads nowhere, and a tag that the app can't use, stay in the words as they are.

const NOTE = /\.(?:md|markdown|txt|text)$/i;
const SYSTEM = new Set(['thumbs.db', 'desktop.ini', 'icon\r']);
const TAG = /^[a-z0-9][a-z0-9._:/-]{0,63}$/;
/** Room for the links, which get longer. A note holds 900,000 bytes. */
const MOST_NOTE_BYTES = 750_000;

export const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
export const holderOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const titleOf = (path) => nameOf(path).replace(NOTE, '');
const lower = (text) => text.normalize('NFC').toLowerCase();

/** Why a file is left out without being read, or null. */
export function leftOut(path) {
  if (/^\..*\.icloud$/i.test(nameOf(path))) return 'cloud';
  const isHidden = path.split('/').some((part) => part.startsWith('.'));
  return isHidden || SYSTEM.has(nameOf(path).toLowerCase()) ? 'system' : null;
}

/** The words in a file, or null when they can't be read without a guess. It is then kept as a file. */
export function wordsIn(path, bytes) {
  if (!NOTE.test(path)) return null;
  const [a, b] = bytes;
  const kind = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
  try {
    const text = new TextDecoder(kind, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
    const size = new TextEncoder().encode(JSON.stringify(text)).length;
    return text.includes('\0') || size > MOST_NOTE_BYTES ? null : text;
  } catch {
    return null;
  }
}

const unquote = (text) => text.trim().replace(/^(["'])(.*)\1$/, '$2');

/** The values of one line of the block at the top: `a, b`, `[a, b]`, or a list under it. */
function valuesOf(front, names, isSpaced) {
  const lines = front.split('\n');
  const at = lines.findIndex((line) => names.includes(/^([A-Za-z]+)\s*:/.exec(line)?.[1].toLowerCase()));
  if (at === -1) return [];
  const own = lines[at].slice(lines[at].indexOf(':') + 1).trim();
  const values = [];
  if (own) values.push(...own.replace(/^\[(.*)\]$/, '$1').split(isSpaced && !own.includes(',') ? /\s+/ : ','));
  else {
    for (const line of lines.slice(at + 1)) {
      const item = /^\s*-\s+(.*)$/.exec(line);
      if (!item) break;
      values.push(item[1]);
    }
  }
  return values.map(unquote).filter(Boolean);
}

/** The block at the top of a note that says what it is about, and the words after it. */
export function splitTop(text) {
  const found = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!found) return { front: '', body: text, tags: [], aliases: [] };
  const front = found[1];
  return {
    front,
    body: text.slice(found[0].length).replace(/^\n+/, ''),
    tags: valuesOf(front, ['tags', 'tag'], true),
    aliases: valuesOf(front, ['aliases', 'alias'], false),
  };
}

/** Runs `change` on the words, and leaves code as it is. */
function outsideCode(text, change) {
  const code = /^(```+|~~~+)[^\n]*\n(?:[\s\S]*?\n)?\1[^\n]*$|^(?:```|~~~)[\s\S]*|`[^`\n]+`/gm;
  let out = '';
  let from = 0;
  for (const found of text.matchAll(code)) {
    out += change(text.slice(from, found.index)) + found[0];
    from = found.index + found[0].length;
  }
  return out + change(text.slice(from));
}

const asTag = (raw) => {
  const tag = raw.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '-');
  return TAG.test(tag) ? tag : null;
};

function tagsIn(body) {
  const found = [];
  outsideCode(body, (words) => {
    for (const [, tag] of words.matchAll(/(?<=^|\s|(?<!\])\()#([\p{L}\p{N}_/-]+)/gu))
      if (/[^\d/_-]/.test(tag)) found.push(tag);
    return words;
  });
  return found;
}

/** The path that a link names, from the folder that its note is in. Null when it leaves the folder that was chosen. */
function joined(from, target) {
  const parts = target.startsWith('/') ? [] : holderOf(from).split('/').filter(Boolean);
  for (const part of target.split('/')) {
    if (part === '..' && parts.length === 0) return null;
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/**
 * Finds the file that a link means. `files` have a path, an id and other names. The one at that path wins, then one in
 * the same folder, then the one nearest the top, as other note apps do.
 */
export function linkFinder(files) {
  const [byPath, byName, byAlias] = [new Map(), new Map(), new Map()];
  const push = (map, key, file) => map.set(key, [...(map.get(key) ?? []), file]);
  for (const file of files) {
    const path = lower(file.path);
    byPath.set(path, file);
    push(byName, nameOf(path), file);
    if (file.isNote) {
      const bare = path.replace(NOTE, '');
      if (!byPath.has(bare)) byPath.set(bare, file);
      push(byName, nameOf(bare), file);
      for (const alias of file.aliases ?? []) push(byAlias, lower(alias), file);
    }
  }
  const depth = (file) => file.path.split('/').length;
  return (from, rawTarget, { isByName = false } = {}) => {
    const target = lower(rawTarget.trim());
    if (!target) return null;
    const near = joined(lower(from), target);
    const exact = (near && byPath.get(near)) || byPath.get(target.replace(/^\//, ''));
    if (exact) return exact;
    if (!isByName) return null;
    const isAt = (file) => {
      const path = lower(file.path);
      return [path, path.replace(NOTE, '')].some((p) => p === target || p.endsWith(`/${target}`));
    };
    const here = holderOf(from);
    const found = (byName.get(nameOf(target)) ?? []).filter(isAt);
    const all = found.length > 0 ? found : (byAlias.get(target) ?? []);
    const order = (a, b) =>
      (holderOf(b.path) === here) - (holderOf(a.path) === here) || depth(a) - depth(b) || (a.path < b.path ? -1 : 1);
    return [...all].sort(order)[0] ?? null;
  };
}

const LINKS =
  /(!?)\[\[([^\]\n|#]*)(#[^\]\n|]*)?(?:\\?\|([^\]\n]*))?\]\]|(!?)\[([^\]\n]*)\]\((<[^>\n]+>|[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/g;
const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Points each link at what was brought in. A picture or a note on a line of its own is shown there. */
function pointLinks(body, from, find) {
  const links = new Set();
  let lost = 0;
  const change = (words) =>
    words.replace(LINKS, (all, wikiShow, wiki, _part, wikiLabel, mdShow, mdLabel, mdUrl, at) => {
      const isWiki = wiki !== undefined;
      const url = isWiki ? wiki : mdUrl.replace(/^<|>$/g, '');
      // On the web, a mail address, or another place in the same note.
      if (!isWiki && /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url)) return all;
      if (isWiki && !url.trim()) return all;
      const file = find(from, isWiki ? url.replace(/\\$/, '') : decoded(url.split('#')[0]), { isByName: isWiki });
      if (!file) {
        lost += 1;
        return all;
      }
      links.add(file.id);
      const isAlone =
        /(?:^|\n)[ \t]*$/.test(words.slice(0, at)) && /^[ \t]*(?:\n|$)/.test(words.slice(at + all.length));
      if ((wikiShow || mdShow) && isAlone) return `[Shown here: card](tk:note/${file.id}?as=card)`;
      const given = (isWiki ? wikiLabel : mdLabel)?.trim();
      // Some apps write how wide a picture is where its name goes.
      const label = given && !/^\d+(?:x\d+)?$/.test(given) ? given : isWiki ? url.trim() : titleOf(file.path);
      return `[${label.replaceAll('[', '(').replaceAll(']', ')')}](tk:note/${file.id})`;
    });
  return { text: outsideCode(body, change), links: [...links], lost };
}

/** A note from the words of a file. What stood at its top is kept at the end, so nothing is left out. */
export function noteFrom(path, words, find) {
  const { front, body, tags } = splitTop(words);
  const raw = [...tags, ...tagsIn(body)];
  const { text, links, lost } = pointLinks(body, path, find);
  const isAllTags = /^tags?\s*:[^\n]*(?:\n\s*-[^\n]*)*\s*$/i.test(front) && tags.every(asTag);
  const fence = front.includes('```') ? '~~~~' : '```';
  const kept =
    front.trim() && !isAllTags ? `${text ? `${text.trimEnd()}\n\n` : ''}${fence}yaml\n${front}\n${fence}` : text;
  return { title: titleOf(path), text: kept, tags: [...new Set(raw.map(asTag).filter(Boolean))], links, lost };
}
