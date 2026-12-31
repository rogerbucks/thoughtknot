// The row of results under the search box: one for each note, with the piece inside it that matched (#3408).

import { mk } from './note-screen-menus.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('searchHits', {
  more: '{named} and {count} more',
  note: 'note',
  row_note: 'note of a row',
  text: 'text',
  comment: 'comment',
  data: 'data',
  media: 'media',
  map: 'map',
  ink: 'ink',
  group: 'group',
  notes: 'in {count} notes: {named}',
  foundInside: ' · Found inside: {named}',
});

const MOST_SHOWN = 8;
const MOST_NAMED = 3;
/** A titled group is stored as a "section", which is not a word the screen uses. */
const kindOf = ({ kind }) => (kind === 'section' ? say('group') : say.has(kind) ? say(kind) : kind);
const titleOf = (node) => node.title || untitled();
const named = (nodes) => {
  const more = nodes.length - MOST_NAMED;
  const first = nodes.slice(0, MOST_NAMED).map(titleOf).join(', ');
  return more > 0 ? say('more', { named: first, count: more }) : first;
};

/** One result in words: what it is, where it is, and which piece has the match when its own words don't. */
function hitText({ node, places = [], foundInside = [], onlyInside = false }, callbacks) {
  const shared = places.length > 1 ? say('notes', { count: places.length, named: named(places) }) : '';
  const where = shared || callbacks.tellApart?.(node);
  const found = onlyInside ? say('foundInside', { named: named(foundInside.map((m) => m.node)) }) : '';
  return `${node.title || node.id} (${[kindOf(node), where].filter(Boolean).join(', ')})${found}`;
}

/** Draws the results. Pressing one goes to it, and pressing a piece goes to the note it is in. */
export function renderHits(doc, matches, callbacks) {
  const hits = mk(doc, 'div', 'tk-search-hits');
  const chip = (cls, text, run) => {
    const button = mk(doc, 'button', `tk-search-hit-chip${cls}`, text);
    button.type = 'button';
    button.onclick = run;
    hits.appendChild(button);
  };
  for (const m of matches.slice(0, MOST_SHOWN)) {
    const [first] = m.foundInside || [];
    // The note opens at the piece, unless its own words match too.
    const at = m.onlyInside && first ? first.node.id : m.node.id;
    chip('', hitText(m, callbacks), () => callbacks.onJumpToNode?.(at, at === m.node.id ? null : m.node.id));
    for (const { node } of (m.pieces || []).slice(0, MOST_SHOWN)) {
      chip(' is-piece', `↳ ${titleOf(node)} (${kindOf(node)})`, () => callbacks.onJumpToNode?.(node.id, m.node.id));
    }
  }
  return hits;
}
