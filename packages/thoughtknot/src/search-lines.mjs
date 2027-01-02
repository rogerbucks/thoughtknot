// The index of a vault holds the words of a note as they are stored, which is JSON. A new line stands there as \n, so the
// first word after it is in the index as "nzebra" (#3482). A search asks for both, and then looks in the text itself, so
// that "ice" doesn't find "nice". That needs no change of the vault, so an older version can still open it.
import { sanitizeFtsQuery } from './vault-fts.mjs';

/** What a new line and a tab leave in front of a word. */
const BEFORE = ['n', 't'];
/** Names of values that nearly every note has. With these, a short word would mean reading the text of all notes. */
const KEYS = ['text', 'type', 'title'];
const SPACES = { b: ' ', f: ' ', n: ' ', r: ' ', t: ' ' };

/** Stored JSON with its signs for a new line, a tab and the like read as what they are. */
export const readEscapes = (text) =>
  String(text ?? '').replace(/\\(?:u([0-9a-f]{4})|(.))/gis, (_, hex, one) =>
    hex ? String.fromCharCode(Number.parseInt(hex, 16)) : (SPACES[one] ?? one),
  );

/** Only the words, as the index cuts them: no signs, no accents and no capitals. */
const plain = (text) =>
  ` ${text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')}`;

/** Every word that is looked for starts a word of the text. */
function hasWords(words, ...texts) {
  const all = plain(texts.map(readEscapes).join(' '));
  return Number(words.split('\n').every((word) => all.includes(plain(word).trimEnd())));
}

const ready = new WeakSet();

/**
 * For a query on `nodes_fts` joined with the notes `n`: what to ask for, and its values. Empty words give null.
 * `onlyPlain` is for an index of text that has no signs of JSON in it.
 */
export function wordsToFind(db, query) {
  // A sign that stands alone, such as a dash between words, says nothing to look for.
  const words = (String(query ?? '').match(/[\p{L}\p{N}_-]+/gu) ?? []).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (words.length === 0) return null;
  const onlyPlain = sanitizeFtsQuery(words.join(' '));
  if (!ready.has(db)) {
    db.function('tk_has_words', { deterministic: true, varargs: true }, hasWords);
    ready.add(db);
  }
  const signsFor = (word) =>
    BEFORE.filter((sign) => !KEYS.some((key) => key.startsWith(`${sign}${word.toLowerCase()}`)));
  const either = words.map((word) => `(${['', ...signsFor(word)].map((sign) => `"${sign}${word}"*`).join(' OR ')})`);
  return {
    onlyPlain,
    sql: `nodes_fts MATCH ? AND (n.rowid IN (SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH ?)
      OR tk_has_words(?, n.title, n.content_json, n.properties_json, n.topic))`,
    params: [either.join(' AND '), onlyPlain, words.join('\n')],
  };
}
