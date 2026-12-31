// What is marked private in a research note stays out of a copy of everything (#3590), wherever it is in the note. This runs
// before anything else reads the note, so that no list or file has to know of it.
import { FORMULAS } from '../web/field-cells.js';
import { isMediaBlockPrivacyBlocked } from '../web/multimedia-block-view.js';
import { isPlainObject } from './schema.mjs';

export const WORD_FIELDS = ['note', 'text', 'summary', 'body', 'description'];
const PRIVATE = /^\s*(?:tier1_private|private|tier1)\s*$/i;
const BLOCKS = new Set(['blocks', 'children']);
/** What says where a note goes. It has none of its words. */
const PLACE = ['_legacy_collection', '_legacy_id', '_mission_store'];

const isMarked = (value) => isPlainObject(value) && PRIVATE.test(String(value.privacy_tier ?? ''));
const pick = (from, keys) => Object.fromEntries(keys.filter((key) => key in from).map((key) => [key, from[key]]));

/** `value` without the parts in it that are marked. `count.n` goes up by one for each. */
function without(value, count, key = '') {
  if (Array.isArray(value)) {
    // As on the page, a block is closed too when it shows a file from a private folder.
    const isOut = (one) =>
      isMarked(one) || (BLOCKS.has(key) && isMediaBlockPrivacyBlocked(one, { activeZone: 'research' }));
    const open = value.filter((one) => !isOut(one));
    count.n += value.length - open.length;
    return open.map((one) => without(one, count, key));
  }
  if (!isPlainObject(value)) return value;
  const open = Object.entries(value).filter(([, one]) => !isMarked(one));
  count.n += Object.keys(value).length - open.length;
  return Object.fromEntries(open.map(([name, one]) => [name, without(one, count, name)]));
}

/** An object without its marked parts, or null when all of it is marked. */
export const openPart = (value) => (isMarked(value) ? null : without(value, { n: 0 }));

const textIn = (value) => {
  if (typeof value === 'string') return [value.replace(/\r\n?/g, '\n')];
  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(textIn) : [];
};

/** Fields are read from the text of a note, so that is without the closed parts too. */
const asText = ({ props, content }) => ({
  properties_json: JSON.stringify(props),
  content_json: JSON.stringify(content),
});

/** What is left of an item that stays behind: that there is one, and where. */
function closedItem(item) {
  const props = pick(item.props, PLACE);
  const bare = { title: 'Marked private', props, content: pick(item.content, ['id']) };
  return { ...item, ...bare, ...asText(bare), representations: '{}', locked: 1, isClosed: true };
}

/** An item of a research vault as it may go out. `locked` is how many parts stayed behind, and `isClosed` that all did. */
function openItem(item) {
  const { props, content } = item;
  if (item.privacy_tier === 'tier1_private' || isMarked(props) || isMarked(content)) {
    return closedItem(item);
  }
  const count = { n: 0 };
  const open = { props: without(props, count), content: without(content, count) };
  // An older field can have the same words as the closed part, and the page shows only the blocks.
  if (count.n > 0 && Array.isArray(content.blocks)) {
    for (const key of WORD_FIELDS) {
      delete open.content[key];
      delete open.props[key];
    }
  }
  return count.n > 0 ? { ...item, ...open, ...asText(open), locked: count.n } : { ...item, locked: 0 };
}

/** The items of a research vault as they may go out. What was drawn or said on a note that stays behind stays with it. */
export function openItems(items, db) {
  const open = items.map(openItem);
  const closed = new Set(open.filter((one) => one.isClosed).map((one) => one.id));
  if (closed.size === 0) return open;
  const drawn = db.prepare("SELECT from_id, to_id FROM edges WHERE kind = 'annotates' AND deleted_at IS NULL").all();
  const on = new Set(drawn.filter((edge) => closed.has(edge.to_id)).map((edge) => edge.from_id));
  const isOnClosed = ({ id, kind, content }) =>
    (kind === 'ink' && on.has(id)) || (kind === 'comments' && closed.has(content.itemId));
  return open.map((one) => (!one.isClosed && isOnClosed(one) ? closedItem(one) : one));
}

/**
 * What an item keeps, with each formula but not the answer it had when it was last saved: that can be worked out from a
 * note that stays behind. The answer that may go out is at the top of the note. A value that was typed over one stays.
 */
export function withoutAnswers(kept) {
  if (!isPlainObject(kept)) return kept;
  const next = { ...kept };
  if (isPlainObject(kept.properties)) next.properties = withoutAnswers(kept.properties);
  if (!isPlainObject(kept[FORMULAS])) return next;
  next[FORMULAS] = {};
  for (const [key, one] of Object.entries(kept[FORMULAS])) {
    const { answer, ...rest } = isPlainObject(one) ? one : {};
    next[FORMULAS][key] = rest;
    if ((answer ?? null) === (kept[key] ?? null)) delete next[key];
  }
  return next;
}

/** Whether words that a comment or a highlight kept from this item may be told: not when only a closed part has them. */
export const maySay = (item, words) =>
  !item?.locked || !words || textIn(item.content).some((text) => text.includes(words));
