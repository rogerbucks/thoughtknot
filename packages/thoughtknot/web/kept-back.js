// What no new record may be drafted from in the research notes (#3930), because a draft repeats its words. The server decides what
// an assistant gets (src/leave-out-views.mjs). This is only for what the screen offers, so where it can't tell, it says yes.

import { FACTS_OF, objectOf } from './record-facts.js';

/** The same words as in src/marked-private.mjs. */
const MARK = /^\s*(?:tier1_private|private|tier1)\s*$/i;
function holdsMark(value) {
  if (!value || typeof value !== 'object') return false;
  return MARK.test(String(value.privacy_tier ?? '')) || Object.values(value).some(holdsMark);
}
const ABOUT = ['annotates', 'derived_from'];
/** Notes, and what only holds others. A group is a `section`, and a canvas a `map`. */
const NOTES = ['note', 'items', 'page', 'container', 'section', 'map', 'topics'];

const kindOf = (node) => objectOf(node.properties_json)._legacy_collection ?? node.kind;
const isOpenKind = (node) => NOTES.includes(kindOf(node)) || Object.hasOwn(FACTS_OF, kindOf(node));
const isMarked = (node) => [node.content_json, node.properties_json].some((raw) => holdsMark(objectOf(raw)));

/** Gives a test for the notes of `local`: whether its words are kept from an assistant, or are of something that is. */
export function keptBackIn({ nodes, edges, placements = [] }) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const about = Map.groupBy(
    edges.filter((edge) => !edge.deleted_at && ABOUT.includes(edge.kind)),
    (edge) => edge.from_id,
  );
  const inside = Map.groupBy(
    placements.filter((place) => !place.deleted_at),
    (place) => place.child_id,
  );
  const known = new Map();
  const isKept = (node) => {
    if (!node || node.deleted_at) return true;
    if (known.has(node.id)) return known.get(node.id);
    // Notes can hold each other, and then the others around them tell.
    known.set(node.id, false);
    // In a topic of its own, it could be left out there and not here.
    const isOther = (id) => byId.get(id)?.topic !== node.topic || isKept(byId.get(id));
    const parents = inside.get(node.id) ?? [];
    const answer =
      !isOpenKind(node) ||
      isMarked(node) ||
      (about.get(node.id) ?? []).some((edge) => isOther(edge.to_id)) ||
      (parents.length > 0 && parents.every((place) => isOther(place.parent_id)));
    known.set(node.id, answer);
    return answer;
  };
  return isKept;
}
