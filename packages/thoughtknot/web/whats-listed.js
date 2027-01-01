// What search and lists show, and what is found through the note that holds it (#3408). The app, the server and the AI
// tools all use this, so they give the same list. Nothing is stored for it: it follows from where each item is now.

/** What can go inside a note. Anything else, such as a note, a risk or a research area, is always listed. */
export const PIECE_KINDS = Object.freeze([
  ...'text media data ink table list livelist livelists source sources reference external_ref file files'.split(' '),
  ...'photo image video audio voice comment comments captures boardels highlights section'.split(' '),
]);
const PIECES = new Set(PIECE_KINDS);
const lower = (text) =>
  String(text || '')
    .trim()
    .toLowerCase();

function read(raw) {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) || {};
  } catch {
    return {};
  }
}

/** A research area holds nearly everything, so what is only in an area is not in a note. */
const isArea = (node) =>
  ['topic', 'topics'].includes(lower(node.kind)) || read(node.properties_json)._legacy_collection === 'topics';

/** 'note' is always listed. 'part' never is: a titled group, or one line drawn on the canvas. 'element' depends. */
export function sortOf(node) {
  const kind = lower(node.kind);
  // It only stands for a research note that private ones speak about (#3573).
  if (read(node.properties_json).research_stand_in) return 'part';
  if (kind === 'section') return node.role === 'element' ? 'element' : 'part';
  // The canvas saves each line as an item of its own.
  if (['items', 'boardels'].includes(kind) && lower(read(node.content_json).kind) === 'ink') return 'part';
  return PIECES.has(kind) && node.role !== 'container' ? 'element' : 'note';
}

export const picksPieces = (kinds) => kinds.some((kind) => PIECES.has(lower(kind)));

/** A link that says an item is on another one, as a drawing or a comment is. */
export const isOn = (edge) => edge.kind === 'annotates' && !edge.deleted_at;

/** The live items that directly hold each item. A research grouping only points at things, so it doesn't count. */
export function holdersIn({ nodes, placements = [], edges = [] }) {
  const live = new Map(nodes.filter((n) => !n.deleted_at && n.kind !== 'grouping').map((n) => [n.id, n]));
  const held = new Map();
  const add = (child, parent) => {
    if (child === parent || !live.has(parent)) return;
    if (!held.has(child)) held.set(child, new Set());
    held.get(child).add(parent);
  };
  for (const p of placements) if (!p.deleted_at) add(p.child_id, p.parent_id);
  for (const e of edges) if (isOn(e)) add(e.from_id, e.to_id);
  // A comment names what it is on (#3453).
  for (const n of nodes) if (lower(n.kind) === 'comments' && !n.deleted_at) add(n.id, read(n.content_json).itemId);
  return (id) => [...(held.get(id) || [])].map((one) => live.get(one));
}

/**
 * Puts matches under what is listed for them. Each entry is `{ node, own, inside, places }`: the listed item, its own
 * match if it has one, the matches inside it, and the notes that a shared item is in.
 */
export function gather(matches, holdersOf) {
  const known = new Map();
  /** What an item is listed as, and what it adds for the items inside it: the nearest notes, and the areas above. */
  const leadsTo = (node) => {
    if (known.has(node.id)) return known.get(node.id);
    const sort = sortOf(node);
    const answer = { listed: [], places: [], notes: [], areas: [] };
    known.set(node.id, answer);
    if (sort === 'note') {
      const up = isArea(node) ? { areas: [node] } : { notes: [node] };
      return Object.assign(answer, { listed: [node] }, up);
    }
    const above = holdersOf(node.id).map(leadsTo);
    const each = (key) => [...new Map(above.flatMap((a) => a[key]).map((n) => [n.id, n])).values()];
    const [notes, areas] = [each('notes'), each('areas')];
    if (sort === 'part') return Object.assign(answer, { listed: notes.length > 0 ? notes : areas, notes, areas });
    if (notes.length === 1) return Object.assign(answer, { listed: notes, notes });
    // A drawing made straight on an area has only the area to be found through, as a group in one does.
    if (notes.length === 0 && areas.length > 0 && lower(node.kind) === 'ink')
      return Object.assign(answer, { listed: areas });
    return Object.assign(answer, { listed: [node], places: notes, notes: [node] });
  };
  const entries = new Map();
  for (const match of matches) {
    const { listed, places } = leadsTo(match.node);
    for (const node of listed) {
      if (!entries.has(node.id)) entries.set(node.id, { node, own: null, inside: [], places: [] });
      const entry = entries.get(node.id);
      if (node.id === match.node.id) Object.assign(entry, { own: match, places });
      else entry.inside.push(match);
    }
  }
  return [...entries.values()];
}

/**
 * Keeps what a filter asks for. A note stays when it passes, and also when a match inside it does. Then only the matches
 * that pass are said to be found inside, so a photo that was tagged or put in a grouping still leads somewhere.
 */
export const keepWanted = (entries, passes) =>
  entries.flatMap((entry) => {
    if (passes(entry.node)) return [entry];
    const inside = entry.inside.filter((m) => passes(m.node));
    return inside.length > 0 ? [{ ...entry, own: null, inside }] : [];
  });

/** The matches one by one, for when the user asked for the pieces themselves. */
export const oneByOne = (matches, holdersOf) =>
  matches.map((own) => {
    const [first] = gather([own], holdersOf);
    const places = first && first.node.id !== own.node.id ? gather([own], holdersOf).map((e) => e.node) : first?.places;
    return { node: own.node, own, inside: [], places: places || [] };
  });
