// The names of files and folders in a copy of everything (#3590), and the links between them. A name has to work on a Mac,
// on Windows and in the apps that read Markdown, so it can differ from the title. The note then keeps its title at the top.

/** What a file system refuses, or what ends a link early. */
const NOT_IN_NAMES = /[\\/:*?"<>|[\]#^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d|thumbs|desktop|icon)(?:\.|$)/i;
const MOST_LETTERS = 80;
const MOST_BYTES = 180;

export function safeName(title, usual = 'Untitled') {
  const clean = String(title ?? '')
    .normalize('NFC')
    .replace(NOT_IN_NAMES, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+/, '');
  let name = '';
  for (const letter of [...clean].slice(0, MOST_LETTERS)) {
    if (Buffer.byteLength(name + letter) > MOST_BYTES) break;
    name += letter;
  }
  name = name.replace(/[\s.]+$/, '');
  if (!name) return usual;
  return RESERVED.test(name) ? `_${name}` : name;
}

/** Gives each name in a folder once. Most disks take "Plan" and "plan" for the same name. */
export function createNames() {
  const taken = new Map();
  // The last number that a name got, or a folder with thousands of the same name would take minutes.
  const last = new Map();
  return (dir, name, ending = '') => {
    if (!taken.has(dir)) taken.set(dir, new Set());
    const names = taken.get(dir);
    const key = (n) => `${name}${n > 1 ? ` (${n})` : ''}${ending}`;
    const one = `${dir}/${key(1)}`.normalize('NFC').toLowerCase();
    let n = (last.get(one) ?? 0) + 1;
    while (names.has(key(n).normalize('NFC').toLowerCase())) n += 1;
    last.set(one, n);
    names.add(key(n).normalize('NFC').toLowerCase());
    return key(n);
  };
}

export const joinPath = (dir, name) => (dir ? `${dir}/${name}` : name);
export const dirOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const baseOf = (path) => path.slice(path.lastIndexOf('/') + 1);

/** The address of one file from another, as a link in Markdown has it. Letters of any language stay readable. */
export function linkTo(from, to) {
  const here = dirOf(from).split('/').filter(Boolean);
  const there = to.split('/');
  let same = 0;
  while (same < here.length && same < there.length - 1 && here[same] === there[same]) same += 1;
  const parts = [...here.slice(same).map(() => '..'), ...there.slice(same)];
  return parts.join('/').replace(/[%\s()]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
}
