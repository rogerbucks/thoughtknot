// How good the evidence of a note is (#3457). An assistant gives the exact words of its source. The app looks for them in
// the copy that is saved here, and works out the confidence itself. What an assistant says of its own certainty is no
// part of it. Nothing is stored, so when a source changes, what rested on it reads differently at once.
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

/** Words as they are compared: the same with other quotes, spaces, marks of Markdown or letters written in two ways. */
const plain = (text) =>
  text
    .normalize('NFKC')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[‐‑–—]/g, '-')
    .replace(/\u00ad|[*_`#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

function textsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const one of value) textsIn(one, out);
  else if (isPlainObject(value)) for (const one of Object.values(value)) textsIn(one, out);
  return out;
}

/** What a source says. Its own reasons are what someone thinks of it, and no words of the source. */
const wordsOf = (node) =>
  textsIn([node.title ?? '', parse(withoutReasons(node.content_json))])
    .map(plain)
    .join('\n');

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
  const words = given.length < FEWEST_LETTERS ? '' : given;
  const about = ({ id, title }) => ({ source: { id, title } });
  if (!words) return { state: 'unquoted', ...about(sources[0]) };
  const checked = sources.find((one) => one.now.includes(words) && one.checked?.includes(words));
  if (checked) return { state: 'confirmed', ...about(checked) };
  const found = sources.find((one) => one.now.includes(words));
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
