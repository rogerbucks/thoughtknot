// What an assistant sees of a thing that is shown inside a note's text (#3459). The line in the text names the original.
// When the assistant can't read that one, it is told only that something is hidden: no title, no kind, and no id.
import { lookupNodeMeta, nodeRefInScope } from './mcp-scope-helpers.mjs';
import { Refusal } from './schema.mjs';

export const HIDDEN = '[Something is hidden here](tk:hidden)';
// Both run over JSON as text, also JSON inside JSON, so neither can take in a quote, a bracket or a backslash.
// A list shows only the start of a text, so the second part takes a line that was cut off.
const LINK = /\[[^[\]"\\\n]*\]\(\s*tk:([^)\s"\\]*)[^)"\\\n]*\)|\[Shown here\b[^[\]"\\\n]*(?:\]\([^)\s"\\]*)?/gi;
const BARE = /\btk:(?!hidden\b)([a-z]+(?:\/|%2f)[^)\s"\\<]*)/gi;

const isReadable = (target, scope, store) => {
  const [, id] = /^note\/([A-Za-z0-9_.:-]+)(?:\?as=[a-z]+)?$/.exec(target) ?? [];
  return Boolean(id && lookupNodeMeta(store, id) && nodeRefInScope(id, scope, store));
};

/** An answer to an assistant, without the places whose original it can't read. A frozen copy is never read by one. */
export function hideEmbeds(answer, { scope, store }) {
  const text = JSON.stringify(answer);
  if (!text || !/tk:|\[Shown here/i.test(text)) return answer;
  const seen = new Map();
  const canRead = (target) => {
    if (!seen.has(target)) seen.set(target, isReadable(target, scope, store));
    return seen.get(target);
  };
  const next = text
    .replace(LINK, (all, target) => (target && canRead(target) ? all : HIDDEN))
    .replace(BARE, (all, target) => (canRead(target) ? all : 'tk:hidden'));
  return next === text ? answer : JSON.parse(next);
}

/** Text that was read with something hidden in it can't be saved back, because that would take the place out. */
export function assertNothingHidden(args) {
  if (!/tk:hidden/i.test(JSON.stringify(args ?? {}))) return;
  throw new Refusal(
    'forbidden',
    'This text has something in it that is hidden from you, so it can only be changed in the app. Add a new note instead.',
  );
}
