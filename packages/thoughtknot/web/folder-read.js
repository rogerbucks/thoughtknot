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

/** The title that a note has at its top, which its file could not be called or is not called. */
function titleIn(front) {
  const own = /^title[ \t]*:[ \t]*(\S.*)$/im.exec(front)?.[1].trim() ?? '';
  if (/^[|>&*!{[#]/.test(own)) return '';
  // What comes after a # is a remark and not a part of the title. In single quotes, two of them stand for one.
  const [, double, single] = /^(?:("(?:[^"\\]|\\.)*")|'((?:[^']|'')*)')\s*(?:#.*)?$/.exec(own) ?? [];
  if (single !== undefined) return single.replaceAll("''", "'");
  try {
    if (double) return JSON.parse(double);
  } catch {
    return unquote(double);
  }
  return own.replace(/\s#.*$/, '').trimEnd();
}

/** The block at the top of a note that says what it is about, and the words after it. */
export function splitTop(text) {
  const found = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  // Two lines across the page can also be just that.
  const isAbout = found?.[1].split('\n').every((line) => /^(?:[^\s:#-][^:]*:(?:\s|$)|[\s#-]|$)/.test(line));
  if (!isAbout || !/^[^\s:#-][^:\n]*:/m.test(found[1]))
    return { front: '', title: '', body: text, tags: [], aliases: [] };
  const front = found[1];
  return {
    front,
    title: titleIn(front),
    body: text.slice(found[0].length).replace(/^\n+/, ''),
    tags: valuesOf(front, ['tags', 'tag'], true),
    aliases: valuesOf(front, ['aliases', 'alias'], false),
  };
}

/** Runs `change` on the words between blocks of code. Goes line by line, because odd text can be very long. */
function outsideCode(text, change) {
  const out = [];
  let words = [];
  let fence = null;
  const flush = () => {
    if (words.length > 0) out.push(change(words.join('\n')));
    words = [];
  };
  for (const line of text.split('\n')) {
    const [, sign] = /^ {0,3}(`{3,}|~{3,})/.exec(line) ?? [];
    if (fence) {
      out.push(line);
      if (sign?.startsWith(fence) && /^[\s`~]*$/.test(line)) fence = null;
    } else if (sign) {
      flush();
      out.push(line);
      fence = sign;
    } else words.push(line);
  }
  flush();
  return out.join('\n');
}

const asTag = (raw) => {
  const tag = raw.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '-');
  return TAG.test(tag) ? tag : null;
};

function tagsIn(body) {
  const found = [];
  outsideCode(body, (words) => {
    for (const [, tag] of words.replace(/`[^`\n]+`/g, ' ').matchAll(/(?<=^|\s|(?<!\])\()#([\p{L}\p{N}_/-]+)/gu))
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
  const push = (map, key, file) => (map.has(key) ? map.get(key).push(file) : map.set(key, [file]));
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

/** Code in a line comes first, so that a link in it is left alone. */
const LINKS =
  /`[^`\n]+`|(!?)\[\[([^[\]\n|#]{0,1000})(#[^[\]\n|]{0,1000})?(?:\\?\|([^[\]\n]{0,1000}))?\]\]|(!?)\[([^[\]\n]{0,1000})\]\((<[^>\n]+>|[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/g;
const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Whether there is nothing else on the line. */
function isAlone(words, from, to) {
  const isSpace = (at) => words[at] === ' ' || words[at] === '\t';
  let [before, after] = [from - 1, to];
  while (isSpace(before)) before -= 1;
  while (isSpace(after)) after += 1;
  return [undefined, '\n'].includes(words[before]) && [undefined, '\n'].includes(words[after]);
}

/** Points each link at what was brought in. A picture or a note on a line of its own is shown there. */
function pointLinks(body, from, find) {
  const links = new Set();
  let lost = 0;
  const change = (words) =>
    words.replace(LINKS, (all, wikiShow, wiki, wikiPart, wikiLabel, mdShow, mdLabel, mdUrl, at) => {
      if (all.startsWith('`')) return all;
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
      const given = (isWiki ? wikiLabel : mdLabel)?.trim();
      // Some apps write how wide a picture is where its name goes.
      const own = given && !/^\d+(?:x\d+)?$/.test(given) ? given : '';
      const part = (isWiki ? wikiPart : /#.*$/.exec(decoded(url))?.[0])?.replace(/^#\^?/, '').trim();
      const say = (label) => {
        // A link opens the note and not a heading in it, so the heading stays in the words.
        const all = part && !label.toLowerCase().includes(part.toLowerCase()) ? `${label} (${part})` : label;
        return all.replaceAll('[', '(').replaceAll(']', ')');
      };
      if ((wikiShow || mdShow) && isAlone(words, at, at + all.length)) {
        const isName = !own || [nameOf(file.path), nameOf(file.path).replace(/\.[^.]+$/, '')].includes(own);
        const caption = isName ? part : say(own);
        return `[Shown here: card](tk:note/${file.id}?as=card)${caption ? `\n${caption}` : ''}`;
      }
      return `[${say(own || (isWiki ? url.trim().replace(/\\$/, '') : titleOf(file.path)))}](tk:note/${file.id})`;
    });
  return { text: outsideCode(body, change), links: [...links], lost };
}

/** A note from the words of a file. What stood at its top is kept at the end, so nothing is left out. */
export function noteFrom(path, words, find) {
  const { front, title, body, tags } = splitTop(words);
  const raw = [...tags, ...tagsIn(body)];
  const { text, links, lost } = pointLinks(body, path, find);
  // What the note has in places of its own is not kept a second time in its words.
  const hashes = (words) => words.split('#').length;
  // A line with a remark after the title stays, or the remark would be lost.
  const others = title
    ? front.replace(/^title[ \t]*:.*(?:\n|$)/im, (line) => (hashes(line) > hashes(title) ? line : '')).trimEnd()
    : front;
  const isAllTags =
    /^tags?[ \t]*:(?:[ \t]*[^\s][^\n]*|[ \t]*(?:\n[ \t]*-[ \t]+[^\n]+)+)\s*$/i.test(others) && tags.every(asTag);
  const fence = others.includes('```') ? '~~~~' : '```';
  const kept =
    others.trim() && !isAllTags ? `${text ? `${text.trimEnd()}\n\n` : ''}${fence}yaml\n${others}\n${fence}` : text;
  return { title: title || titleOf(path), text: kept, tags: [...new Set(raw.map(asTag).filter(Boolean))], links, lost };
}
