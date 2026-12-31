// What is marked private in a research note stays out of a copy of everything (#3590), wherever it is in the note. This runs
// before anything else reads the note, so that no list or file has to know of it.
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

/** An item of a research vault as it may go out. `locked` is how many parts stayed behind, and `isClosed` that all did. */
export function openItem(item) {
  const { props, content } = item;
  if (item.privacy_tier === 'tier1_private' || isMarked(props) || isMarked(content)) {
    const bare = { title: 'Marked private', props: pick(props, PLACE), content: pick(content, ['id']) };
    return { ...item, ...bare, ...asText(bare), representations: '{}', locked: 1, isClosed: true };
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

/** Whether words that a comment or a highlight kept from this item may be told: not when only a closed part has them. */
export const maySay = (item, words) =>
  !item?.locked || !words || textIn(item.content).some((text) => text.includes(words));
