// How good the evidence of a note is (#3457). An assistant gives the exact words of its source. The app looks for them in
// the copy that is saved here, and works out the confidence itself. What an assistant says of its own certainty is no
// part of it. Nothing is stored, so when a source changes, what rested on it reads differently at once.
import { NOT_WORDS } from './checked-records.mjs';
import { reasonsIn, withoutReasons } from './reasons.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';

const MOST_NOTES = 200;
/** Fewer letters than this can be found in almost any text. */
const FEWEST_LETTERS = 8;
const LINKS = /\(tk:note\/([^)\s?#]+)/g;
/** How sure each outcome makes a reason. A note is as sure as its weakest one, which the screen works out. */
const SURE = {
  confirmed: 'high',
  found: 'medium',
  estimate: 'medium',
  missing: 'low',
  cut: 'low',
  gone: 'low',
  unquoted: 'low',
  outside: 'low',
  unknown: 'low',
  blocked: 'low',
  none: 'low',
};

const parse = (raw) => {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return isPlainObject(value) ? value : {};
  } catch {
    return {};
  }
};

const OPENS = String.raw`(?<![\p{L}\p{N}*_~])`;
const CLOSES = String.raw`(?![\p{L}\p{N}*_~])`;
/** Words between stars, lines or waves. A star between two numbers is no markup. */
const MARKED = ['*', '_', '~'].map(
  (sign) => new RegExp(`${OPENS}[${sign}]{1,3}(?=\\S)([^${sign}\\n]+)(?<=\\S)[${sign}]{1,3}${CLOSES}`, 'gu'),
);

/** The words of a text as someone reads them, without its Markdown. Marks can stand inside each other. */
function read(text) {
  let out = text
    .replace(/!?\[([^\][\n]*)\]\([^()\s]*\)/g, '$1')
    .replace(/^[ \t]*(?:>[ \t]?)*(?:(?:#{1,6}|[-*+]|\d{1,3}[.)])[ \t]+)?/gm, '')
    .replace(/^\|.*\|[ \t]*$/gm, (row) => row.replaceAll('|', '\n'))
    .replace(/`([^`\n]+)`/g, '$1');
  for (let i = 0; i < 2; i += 1) for (const sign of MARKED) out = out.replace(sign, '$1');
  return out;
}

/** The groups of three in one number, such as "1 500". */
const joinGroups = (text) => text.replace(/(?<![\d.,])(\d{1,3})[ '](?=\d{3}(?!\d))/g, '$1,');

/** Words as they are compared: the same with other quotes, spaces, Markdown or letters written in two ways. */
const plain = (text, { join = joinGroups } = {}) => {
  const clean = read(text)
    .normalize('NFKC')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[‐‑–—]/g, '-')
    .replace(/\u00ad/g, '')
    .replace(/[^\S\n]+/g, ' ');
  // Before a new line or cell becomes a space as well.
  return join(clean).replace(/\s+/g, ' ').trim().toLowerCase();
};

/** Some scripts put no space between words, so there a quote can start anywhere. */
const JOINS = /^(?![\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmr}\p{sc=Mymr}])[\p{L}\p{N}\p{M}]$/u;
const isJoined = (a, b) => JOINS.test(a) && JOINS.test(b);

/** Whether a number goes on across this place, as in "1,500", "> 50" or "50%". An arrow before it is no part of it. */
const isInNumber = (before, words, after) =>
  (/^\d/.test(words) && /(?:\d[.,]|(?<![-=])[<>≤≥±−] ?|-)$/.test(before)) ||
  (/\d$/.test(words) && /^(?:[.,]\d| ?%)/.test(after));

/** Whether these words stand in a text on their own. "500 a year" is not in "1,500 a year". */
function says(text, words) {
  const [first, last] = [[...words][0], [...words].at(-1)];
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const [before, after] = [text.slice(Math.max(0, at - 5), at), text.slice(at + words.length, at + words.length + 5)];
    const isCut =
      isJoined([...before].at(-1) ?? '', first) ||
      isJoined(last, [...after][0] ?? '') ||
      isInNumber(before, words, after);
    if (!isCut) return true;
  }
  return false;
}

function textsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const one of value) textsIn(one, out);
  else if (isPlainObject(value)) for (const one of Object.values(value)) textsIn(one, out);
  return out;
}

/** What a source says. Its own reasons are what someone thinks of it, and no words of the source. */
export function wordsOf(node, { skip = NOT_WORDS } = {}) {
  // An assistant can change these and the check stays, so what is in them is not what the user checked.
  const content = Object.entries(parse(withoutReasons(node.content_json))).filter(([k]) => !skip.includes(k));
  return textsIn([node.title ?? '', Object.fromEntries(content)])
    .map(plain)
    .join('\n');
}

/** A source as it is now, and as the user last checked it, when that was done. */
function sourceAt(db, id) {
  const live = isSafeId(id) && db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!live) return null;
  const base = db.prepare("SELECT * FROM baselines WHERE node_id = ? AND is_current = 1 AND kind = 'user'").get(id);
  // Only a tick counts. A version can also be kept for a note that the user never looked at.
  const isChecked = Boolean(base?.ticked_rev_id) || live.trust_status === 'official';
  const checked = base?.waiting_since ? { ...live, ...parse(base.node_json) } : live;
  return {
    id,
    title: live.title || 'Untitled',
    now: wordsOf(live),
    checked: isChecked ? wordsOf(checked) : null,
    isCut: Boolean(parse(live.properties_json).intake?.note_truncated),
  };
}

function outcomeOf(reason, sourceOf, own) {
  const { quote, tag, from = '' } = reason;
  if (['estimate', 'unknown', 'blocked'].includes(tag)) return { state: tag };
  // A note is no source of itself.
  const ids = [...new Set([...String(from).matchAll(LINKS)].map(([, id]) => id))].filter((id) => id !== own);
  if (ids.length === 0) return { state: from && !/tk:note\//.test(from) ? 'outside' : 'none' };
  const sources = ids.map(sourceOf).filter(Boolean);
  if (sources.length === 0) return { state: 'gone' };
  const given = typeof quote === 'string' ? plain(quote) : '';
  // Someone who copies "12" and "300" from two lines puts a space between them, and that is no number.
  const ways = given.length < FEWEST_LETTERS ? [] : [given, plain(quote, { join: (text) => text })];
  const has = (text) => ways.some((words) => says(text, words));
  const about = ({ id, title }) => ({ source: { id, title } });
  if (ways.length === 0) return { state: 'unquoted', ...about(sources[0]) };
  const checked = sources.find((one) => has(one.now) && one.checked && has(one.checked));
  if (checked) return { state: 'confirmed', ...about(checked) };
  const found = sources.find((one) => has(one.now));
  if (found) return { state: 'found', ...about(found) };
  const cut = sources.find((one) => one.isCut);
  return { state: cut ? 'cut' : 'missing', ...about(cut ?? sources[0]) };
}

/** What the app found for each reason of a note, by its id, and how sure that makes it. */
export function evidenceOf(db, node, sources = new Map()) {
  const sourceOf = (id) => {
    if (!sources.has(id)) sources.set(id, sourceAt(db, id));
    return sources.get(id);
  };
  const found = Object.entries(reasonsIn(node?.content_json))
    .filter(([, reason]) => isPlainObject(reason))
    .map(([id, reason]) => {
      const out = outcomeOf(reason, sourceOf, node.id);
      return [id, { ...out, sure: SURE[out.state] }];
    });
  return Object.fromEntries(found);
}

export function evidenceIn(studioDb, { notes }) {
  if (!Array.isArray(notes) || notes.length > MOST_NOTES || !notes.every(isSafeId)) {
    throw new Refusal('schema', `notes must be a list of ${MOST_NOTES} at most.`);
  }
  const { db } = studioDb;
  const read = db.transaction(() => {
    const sources = new Map();
    const row = db.prepare('SELECT * FROM nodes WHERE id = ?');
    return { notes: Object.fromEntries(notes.map((id) => [id, evidenceOf(db, row.get(id), sources)])) };
  });
  return read.deferred();
}
