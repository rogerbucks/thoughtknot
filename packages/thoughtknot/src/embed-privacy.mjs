// What an assistant sees of a thing that is shown inside a note's text (#3459). The line in the text names the original.
// When the assistant can't read that one, it is told only that something is hidden: no title, no kind, and no id.
import { lookupNodeMeta, nodeRefInScope } from './mcp-scope-helpers.mjs';
import { leaveOutHidden, reasonsLost, withoutReasons } from './reasons.mjs';
import { Refusal } from './schema.mjs';

export const HIDDEN = '[Something is hidden here](tk:hidden)';
// These run over JSON as text, also JSON inside JSON, so none can take in a quote, a bracket or a backslash.
const LINK = /\[[^[\]"\\\n]*\]\(\s*tk:([^)\s"\\]*)[^)"\\\n]*\)/gi;
const BARE = /\btk:(?!hidden\b)([a-z]+(?:\/|%2f)[^)\s"\\<]*)/gi;
// The start of a stored line, where a list or a long answer was cut off in the middle of it.
const CUT = /\[Shown here: [a-z]*(?:\](?:\((?:t(?:k(?::[^)\s"\\…]*)?)?)?)?)?(?:…|\.\.\.|(?=\\*"))/g;

const isReadable = (target, scope, store) => {
  const [, id] = /^note\/([A-Za-z0-9_.:-]+)(?:\?as=[a-z]+(?:&n=\d{1,3})?)?$/.exec(target) ?? [];
  return Boolean(id && lookupNodeMeta(store, id) && nodeRefInScope(id, scope, store));
};

/** An answer to an assistant, without the places whose original it can't read. A kept version is never read by one. */
export function hideEmbeds(answer, { scope, store }) {
  const text = JSON.stringify(answer);
  if (!text || !/tk:|\[Shown here: /i.test(text)) return answer;
  const seen = new Map();
  const canRead = (target) => {
    if (!seen.has(target)) seen.set(target, isReadable(target, scope, store));
    return seen.get(target);
  };
  const next = text
    .replace(LINK, (all, target) => (canRead(target) ? all : HIDDEN))
    .replace(CUT, HIDDEN)
    .replace(BARE, (all, target) => (canRead(target) ? all : 'tk:hidden'));
  return next === text ? answer : leaveOutHidden(JSON.parse(next));
}

/** Text that was read with something hidden in it can't be saved back, because that would take the place out. */
export function assertNothingHidden(args) {
  if (!/tk:hidden/i.test(JSON.stringify(args ?? {}))) return;
  throw new Refusal('forbidden', `This text has something in it that is hidden from you. ${INSTEAD}`);
}

const INSTEAD = 'The user can change it in the app. Add a new note instead.';
const placesIn = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return (text.match(BARE) ?? []).map((place) => place.toLowerCase());
};

/**
 * An assistant may write around what a text shows, but not take it out, not even by leaving it out. It can't tell what is
 * there, and the same goes for one that it can read, so that a refusal never says which of the two it is.
 */
export function assertPlacesKept(diffs) {
  for (const { path, before, after } of diffs) {
    if (path !== '/content_json') continue;
    // A reason that names the same note does not stand in for the place in the words.
    const left = new Set(placesIn(withoutReasons(after)));
    const isKept = placesIn(withoutReasons(before)).every((place) => left.has(place));
    if (isKept && placesIn(reasonsLost(before, after)).length === 0) continue;
    throw new Refusal('forbidden', `This note shows other things inside its text, and they stay. ${INSTEAD}`);
  }
}

/** A text without the places in it. */
export const withoutPlaces = (text) =>
  String(text ?? '')
    .replace(LINK, ' ')
    .replace(BARE, ' ');

const WORDS = 60;
/**
 * The part of a text where a search found its words, without the places in it. The index cuts a text anywhere and puts
 * signs around each word, so what it gives can't be cleaned afterwards.
 */
export function plainSnippet(raw, query) {
  const text = withoutPlaces(raw).replace(/(?:\\+n|\s)+/g, ' ');
  const words = (String(query).match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => w.toLowerCase());
  const lower = text.toLowerCase();
  const found = words.map((w) => [lower.indexOf(w), w.length]).filter(([at]) => at > -1);
  const [at, size] = found.sort((a, b) => a[0] - b[0])[0] ?? [0, 0];
  const [from, to] = [Math.max(0, at - WORDS), Math.min(text.length, at + size + WORDS)];
  const word = size > 0 ? `[${text.slice(at, at + size)}]` : '';
  return `${from > 0 ? '...' : ''}${text.slice(from, at)}${word}${text.slice(at + size, to)}${to < text.length ? '...' : ''}`;
}

export const showsPlaces = (text) => typeof text === 'string' && /tk:/i.test(text);
