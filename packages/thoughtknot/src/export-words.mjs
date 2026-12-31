// A note as a Markdown file, for a copy of everything (#3590). The words stay exactly as they are, except that a link to a
// note becomes a link to its file. What has no place in the words is counted or goes in a list, so nothing is lost unseen.
import { readEmbed } from '../web/note-embed-line.js';
import { valueIn } from '../web/table-text.js';
import { baseOf, linkTo } from './export-names.mjs';
import { isPlainObject } from './schema.mjs';

const WORD_FIELDS = ['note', 'text', 'summary', 'body', 'description'];
/** What the app keeps about an item, which is not something that the user wrote. */
const ABOUT = new Set(
  (
    'id rev name title topic kind role status trust_status tags representations ending mime size blocks source rev_id ' +
    'default_layout default_chrome nesting_style source_query query_grammar created_at updated_at createdAt updatedAt ' +
    'filename sha256 itemId'
  ).split(' '),
);
const PLAIN_KINDS = new Set([
  'note',
  'text',
  'media',
  'container',
  'items',
  'topics',
  'containers',
  'pages',
  'map',
  'section',
]);
const PRIVATE = /^(?:tier1_private|private|tier1)$/i;
const PICTURE = /^data:([a-z]+\/[a-z0-9.+-]+)?(?:;[a-z0-9=-]+)*;base64,([a-z0-9+/=\s]+)$/i;
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const lines = (text) => text.replace(/\r\n?/g, '\n');
const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/[\\[\]*_`|<>]/g, '\\$&').trim(); // prettier-ignore
const shown = (value) => (value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value));
const listed = (data) =>
  Object.entries(data)
    .filter(([, value]) => value !== null && value !== '')
    .map(([name, value]) => `- **${plain(name)}:** ${plain(shown(value))}`)
    .join('\n');

/**
 * The words of a note, and what else is in it: `pictures` that are in the text itself, how many parts are `locked`, and
 * the parts that are `kept` in the list of all notes, because Markdown has no place for them.
 */
export function wordsOf(node, isPrivate) {
  const { content } = node;
  const [parts, pictures, kept] = [[], [], {}];
  let locked = 0;
  const other = [];
  for (const block of Array.isArray(content.blocks) ? content.blocks : []) {
    // As on the page: a part that is marked private is closed in a research note.
    if (!isPrivate && PRIVATE.test(String(block?.privacy_tier ?? ''))) {
      locked += 1;
      continue;
    }
    const { type, text, src, map_id: map } = block ?? {};
    const name = plain(block?.caption || block?.alt || block?.title || block?.filename || 'Picture');
    const [, mime, data] = typeof src === 'string' ? (PICTURE.exec(src) ?? []) : [];
    if (type === 'data') {
      const own = isPlainObject(block.fields) ? block.fields : isPlainObject(block.data) ? block.data : {};
      const head = plain(block.title || block.label);
      parts.push([head && `**${head}**`, listed(own), isText(text) ? lines(text) : ''].filter(Boolean).join('\n\n'));
    } else if (typeof text === 'string') parts.push(lines(text));
    else if (type === 'map_chip' && map) parts.push(`[Canvas](tk:note/${map})`);
    else if (data) {
      pictures.push({ name, mime: mime ?? '', buf: Buffer.from(data, 'base64') });
      parts.push({ picture: pictures.length - 1 });
    } else if (/^https?:\/\//i.test(src ?? '') && URL.canParse(src)) {
      const url = new URL(src).href.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
      parts.push(`${type === 'image' ? '!' : ''}[${name}](${url})`);
    } else other.push(block);
  }
  if (other.length > 0) kept.blocks = other;
  // A note has its words in blocks or in one of these. One that has both shows only the blocks.
  const found = WORD_FIELDS.filter((key) => isText(content[key]));
  const isBlank = !parts.some((part) => part !== '');
  if (isBlank && found.length > 0) parts.splice(0, parts.length, lines(content[found[0]]));
  for (const key of isBlank ? found.slice(1) : found) kept[key] = content[key];
  const more = Object.entries(content).filter(([key]) => !ABOUT.has(key) && !WORD_FIELDS.includes(key));
  // Older kinds of records, such as a decision, have their words in fields of their own.
  const written = more.filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value) && value !== '');
  if (!PLAIN_KINDS.has(node.kind) && written.length > 0) {
    parts.push(listed(Object.fromEntries(written)));
  } else Object.assign(kept, Object.fromEntries(written));
  Object.assign(kept, Object.fromEntries(more.filter((one) => !written.includes(one))));
  return { parts: parts.filter((part) => part !== ''), pictures, locked, kept };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LINKS = /`[^`\n]+`|\[([^[\]\n]*)\]\(tk:note\/([A-Za-z0-9_.:-]+)([^)\s]*)\)/g;

/** Every item that the words link to or show. */
export const linkedIn = (parts) =>
  parts.flatMap((part) =>
    typeof part === 'string' ? [...part.matchAll(/\(tk:note\/([A-Za-z0-9_.:-]+)/g)].map(([, id]) => id) : [],
  );

/**
 * Points the links at files. `fileOf(id)` gives the path of an item's file, and whether it is a note, or null when it is
 * not in the copy. Then the link stays as it is, and `gone` counts it. Code is left alone.
 */
export function pointAtFiles(text, from, fileOf, left) {
  let fence = null;
  const point = (all, label, id) => {
    if (label === undefined) return all;
    const file = fileOf(id);
    if (!file) left.gone += 1;
    return file ? `[${label}](${linkTo(from, file.path)})` : all;
  };
  return text
    .split('\n')
    .map((line) => {
      const [, sign] = FENCE.exec(line) ?? [];
      if (fence) {
        if (sign?.startsWith(fence) && /^[\s`~]*$/.test(line)) fence = null;
        return line;
      }
      if (sign) {
        fence = sign;
        return line;
      }
      const place = readEmbed(line);
      if (!place) return line.replace(LINKS, point);
      const file = fileOf(place.id);
      if (!file) left.gone += 1;
      if (!file) return line;
      // Other apps show a note inside a note only when it is written like this.
      if (file.isNote) return `![[${file.path.replace(/\.md$/, '')}]]`;
      return `![${baseOf(file.path).replace(/\.[^.]+$/, '')}](${linkTo(from, file.path)})`;
    })
    .join('\n');
}

const TAKEN = new Set(['title', 'tags', 'tag', 'aliases', 'alias']);
const isSimple = (text) => /^[\p{L}\d][\p{L}\d ._/+-]*$/u.test(text) && text.trim() === text && !/^(?:yes|no|true|false|null|on|off|[\d._+-]+)$/i.test(text); // prettier-ignore
const quoted = (text) => (isSimple(text) ? text : JSON.stringify(text));

/** The block at the top: the title when the file can't be called that, the tags, and the fields with their values. */
export function topOf({ node, title, name, tags, fields, body }) {
  const top = [];
  if (title && title !== name) top.push(`title: ${quoted(title)}`);
  if (tags.length > 0) top.push(`tags: [${tags.join(', ')}]`);
  for (const field of fields) {
    const value = valueIn(node, field);
    if (!value) continue;
    const key = field.name.replace(/[\s:#]+/g, ' ').replace(/^[\s-]+|\s+$/g, '') || 'Field';
    const isNumber = !value.isWords && /^-?\d+(?:\.\d+)?$/.test(value.text);
    top.push(`${TAKEN.has(key.toLowerCase()) ? `${key} (field)` : key}: ${isNumber ? value.text : quoted(value.text)}`);
  }
  // Words that begin with a line across the page would be read as such a block.
  if (top.length === 0 && /^---[ \t]*(?:\n|$)/.test(body)) top.push(`title: ${quoted(title || name)}`);
  return top.length > 0 ? `---\n${top.join('\n')}\n---\n${body ? `\n${body}` : ''}` : body;
}
