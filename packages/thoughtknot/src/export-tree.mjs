// Where each note goes in a copy of everything (#3590). A note that holds others becomes a folder. One that is in several
// notes goes in the one nearest the top, and the list of all notes says where else it was.
import { createNames, joinPath, safeName } from './export-names.mjs';
import { openItems } from './export-private.mjs';

const parse = (text) => JSON.parse(text || '{}');
/** Deeper than this, a path gets too long for some disks and apps. */
const MOST_PATH = 500;
/** These are not notes: a drawing becomes a picture, and a comment goes in a list. */
const NOT_NOTES = new Set(['ink', 'comments']);
/** What the app keeps for itself, such as a saved view. It goes in a list as it is. */
const OWN = new Set(['altitude_band', 'grouping', 'watchers', 'proposals', 'layout']);

export const collectionOf = (node) => node.props._legacy_collection ?? node.props._mission_store ?? node.kind;

/** Every live item, with what it holds read from its text, by what becomes of it. Research has nothing marked private. */
export function readItems({ db, privacyTier }) {
  const read = db
    .prepare("SELECT * FROM nodes WHERE deleted_at IS NULL AND persistence = 'saved' ORDER BY rowid")
    .all()
    .map((row) => ({ ...row, props: parse(row.properties_json), content: parse(row.content_json) }));
  const all = privacyTier === 'tier1_private' ? read : openItems(read, db);
  const what = (one) => {
    if (NOT_NOTES.has(one.kind)) return one.kind;
    return one.role === 'lens' || OWN.has(collectionOf(one)) ? 'own' : 'notes';
  };
  const { notes = [], ink = [], comments = [], own = [] } = Object.groupBy(all, what);
  const byId = new Map(all.map((one) => [one.id, one]));
  const locked = all.reduce((sum, one) => sum + (one.locked ?? 0), 0);
  return { total: all.length, byId, locked, notes, ink, comments, own };
}

const push = (map, key, one) => (map.has(key) ? map.get(key).push(one) : map.set(key, [one]));
const isTopic = (node) => collectionOf(node) === 'topics';
const isGeneral = (id) => id === 'workspace-main';

/** The note of each topic, by the name that other notes have for it. */
function topicsOf(notes) {
  const topics = new Map();
  for (const one of notes.filter(isTopic)) {
    for (const id of [one.props._legacy_id, one.content.id, one.id]) if (id && !topics.has(id)) topics.set(id, one);
  }
  return topics;
}

/** The notes inside each note. Every note is in one place, also when they hold each other. */
function insides(notes, placements) {
  const byId = new Map(notes.map((one) => [one.id, one]));
  const holds = new Map();
  const isPlaced = new Set();
  for (const { parent_id: parent, child_id: child } of placements) {
    if (parent === child || !byId.has(parent) || !byId.has(child)) continue;
    push(holds, parent, byId.get(child));
    isPlaced.add(child);
  }
  const [inside, seen] = [new Map(), new Set()];
  const spread = (from) => {
    for (const one of from) seen.add(one.id);
    // Level by level, so that the place nearest the top wins.
    for (let level = from; level.length > 0;) {
      const next = [];
      for (const one of level) {
        for (const child of holds.get(one.id) ?? []) {
          if (seen.has(child.id)) continue;
          seen.add(child.id);
          push(inside, one.id, child);
          next.push(child);
        }
      }
      level = next;
    }
  };
  const tops = notes.filter((one) => isTopic(one) || !isPlaced.has(one.id));
  spread(tops);
  // Notes that only hold each other have no top, so the first of them is it.
  for (const one of notes) {
    if (seen.has(one.id)) continue;
    tops.push(one);
    spread([one]);
  }
  return { tops, inside };
}

const titleOf = (node) => {
  const title = String(node.title || node.content.name || node.content.title || '').trim();
  return isTopic(node) && isGeneral(node.props._legacy_id ?? node.id) && (!title || title === 'Main Studio')
    ? 'General'
    : title;
};

/**
 * The place of every note, by its id: `dir` is the folder it stands in, `name` its name there, and `own` the folder that
 * it is itself, or null. `take` gives a name in a folder that nothing else has.
 */
export function placeNotes(notes, placements) {
  const take = createNames();
  const topics = topicsOf(notes);
  const { tops, inside } = insides(notes, placements);
  const places = new Map();
  const loose = new Map();
  let deep = null;

  const put = (node, parentDir) => {
    const children = [...(inside.get(node.id) ?? []), ...(loose.get(node.id) ?? [])];
    let dir = parentDir;
    if (dir.length > MOST_PATH) dir = deep ??= take('', 'More');
    const title = titleOf(node);
    const wanted = safeName(title);
    if (children.length === 0) {
      places.set(node.id, { dir, wanted, title, own: null });
      return [];
    }
    const own = joinPath(dir, take(dir, wanted));
    places.set(node.id, { dir: own, wanted, title, own });
    return children.map((child) => [child, own]);
  };

  const others = new Map();
  const roots = [];
  for (const node of tops) {
    const topic = isTopic(node) ? null : topics.get(node.topic);
    if (isTopic(node)) roots.push(node);
    else if (topic) push(loose, topic.id, node);
    else push(others, node.topic, node);
  }
  const queue = roots.map((node) => [node, '']);
  for (const [topic, list] of others) {
    const dir = take('', isGeneral(topic) ? 'General' : safeName(topic));
    queue.push(...list.map((node) => [node, dir]));
  }
  // A list and not a call within a call, because notes can be thousands deep.
  for (let i = 0; i < queue.length; i += 1) for (const next of put(...queue[i])) queue.push(next);
  return { places, take };
}
