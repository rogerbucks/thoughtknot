// The rows of copied notes as they are written in the other workspace (#3553, step 8): ids that are free there, links that
// lead to the copies, and plain words where a link led to a note that stays.
import crypto from 'node:crypto';
import { DRAWING_OWNER } from './core-constraints.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { startedAgain } from './research-shape.mjs';
import { isPlainObject } from './schema.mjs';
import { withKeysThere, withoutChoices } from './space-copy-fields.mjs';
import { GENERAL, legacyIdOf, readInner } from './space-copy-read.mjs';
import { isLive } from '../web/live-search.js';
import { rowCollection } from './sqlite-vault-helpers.mjs';

const PKS = Object.freeze({
  placements: 'id',
  edges: 'id',
  spans: 'span_id',
  ink_strokes: 'stroke_id',
  timeline_tracks: 'id',
  timeline_cues: 'id',
  view_overrides: 'id',
  snapshots: 'id',
});

/** An id for each row that is free there. A note keeps its own when nothing there has it, also not in the Bin. */
export function newIds(db, rows) {
  const ids = new Map();
  const known = knownIn(db);
  for (const node of rows.nodes) {
    const legacy = legacyIdOf(node);
    const long = `vs-${rowCollection(node)}-${legacy}`.slice(0, 127);
    const isTaken = [node.id, legacy, long].some((id) => known.has(id));
    const next = isTaken ? crypto.randomUUID() : null;
    ids.set(legacy, next ?? legacy);
    ids.set(node.id, next ?? node.id);
  }
  for (const [table, pk] of Object.entries(PKS)) {
    const there = db.prepare(`SELECT 1 FROM ${table} WHERE ${pk} = ?`);
    for (const row of rows[table]) {
      const id = row[pk];
      if (!ids.has(id)) ids.set(id, there.get(id) ? crypto.randomUUID() : id);
    }
  }
  return ids;
}

/** Every id that is or was a note in this workspace. */
export function knownIn(db) {
  const known = new Set();
  const rows = db.prepare("SELECT id, json_extract(properties_json, '$._legacy_id') AS legacy FROM nodes").all();
  for (const { id, legacy } of rows) {
    known.add(id);
    if (legacy !== null) known.add(String(legacy));
  }
  return known;
}

const NAMES_AN_ID = /(?:^|_)(?:ids?|ref|refs|topic|from|to)$|Ids?$/;
const HOLDS_WORDS = new Set([
  'title',
  'name',
  'label',
  'text',
  'body',
  'caption',
  'summary',
  'description',
  'why',
  'alt',
  'quote',
  'words',
]);
/** A short id can be an ordinary word as well, so that one counts only where an id belongs. */
const isCode = (text) => text.length >= 12 && /\d/.test(text);

const LINE = /\[([^[\]\n]*)\]\(tk:note\/([A-Za-z0-9_.:-]+)(\?[^)\s]*)?\)/g;
const ADDRESS = String.raw`(?:https?:\/\/[^\s\/()<>"']+)?(?:\/s\/([A-Za-z0-9_-]+))?\/app\?(?:[^\s)"'<>]*?&)?note=([^&\s)"'<>]+)(?:&at=([^&\s)"'<>]+))?`;
const NAMED_LINK = new RegExp(String.raw`\[([^[\]\n]*)\]\((${ADDRESS})\)`, 'g');
const BARE_LINK = new RegExp(ADDRESS, 'g');
/** Any other page of a workspace, by its code. */
const PAGE = String.raw`(?:https?:\/\/[^\s\/()<>"']+)?\/s\/([A-Za-z0-9_-]+)(?![A-Za-z0-9_-])[^\s)"'<>]*`;
const NAMED_PAGE = new RegExp(String.raw`\[([^[\]\n]*)\]\((${PAGE})\)`, 'g');
const BARE_PAGE = new RegExp(PAGE, 'g');
/** A line to a note in any other form than the usual one. */
const BARE_LINE = /tk:note\/([A-Za-z0-9_.:-]+)/g;
const ELSEWHERE = '(a link to a note in another place)';

/** An address that was typed by hand can have a % that means nothing. */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** An address at the end of a sentence has its full stop behind it. That is part of the id only when there is such an id. */
function withoutStop(id, isKnown) {
  const [stop] = /[.,:;!?]+$/.exec(id) ?? [''];
  return !stop || isKnown(id) ? [id, ''] : [id.slice(0, -stop.length), stop];
}

/** Makes the function that writes one text. `isOurs` tells whether a note is, or was, in the workspace it comes from. */
function textWriter({ ids, from, to, isOurs }) {
  const isKnown = (id) => ids.has(id) || isOurs(id);
  /** `gone` stands for a note that has no address there. */
  const toCopy = (gone, all, code, longId, longAt) => {
    // The last part of the address is the one with a stop behind it.
    const [rawAt, atStop] = longAt ? withoutStop(longAt, (id) => ids.has(decoded(id))) : [longAt, ''];
    const [rawId, idStop] = longAt ? [longId, ''] : withoutStop(longId, (id) => isKnown(decoded(id)));
    const next = toNote(all, code, rawId, rawAt);
    if (next === null) return gone && gone + atStop + idStop;
    return next === all ? all : next + atStop + idStop;
  };
  const toNote = (all, code, rawId, at) => {
    const id = decoded(rawId);
    if (code ? code !== from.code : !isOurs(id)) return all;
    // A private note has no address.
    if (!ids.has(id) || to.zone === 'private') return null;
    const spot = at ? `&at=${encodeURIComponent(ids.get(decoded(at)) ?? decoded(at))}` : '';
    const origin = /^https?:\/\/[^/]+/.exec(all)?.[0] ?? '';
    return `${origin}/s/${to.code}/app?note=${encodeURIComponent(ids.get(id))}${spot}`;
  };
  const line = (all, label, id, more = '') => {
    // A dated copy that doesn't go along is of another note, or is gone.
    const [, kept] = /[?&]kept=([A-Za-z0-9_.:-]+)/.exec(more) ?? [];
    if (!ids.has(id) || (kept && !ids.has(kept)))
      return label.startsWith('Shown here') ? 'Something was shown here in the original.' : label;
    const query = more.replace(/kept=([A-Za-z0-9_.:-]+)/, (whole, kept) => `kept=${ids.get(kept)}`);
    return `[${label}](tk:note/${ids.get(id)}${query})`;
  };
  return (text) => {
    if (!['tk:note/', '/app?', '/s/'].some((part) => text.includes(part))) return text;
    return text
      .replace(LINE, line)
      .replace(BARE_LINE, (all, long) => {
        const [id, stop] = withoutStop(long, isKnown);
        return ids.has(id) ? `tk:note/${ids.get(id)}${stop}` : isOurs(id) ? ELSEWHERE + stop : all;
      })
      .replace(NAMED_LINK, (all, label, url, ...parts) => {
        const next = toCopy(null, url, ...parts);
        return next === null ? label : `[${label}](${next})`;
      })
      .replace(BARE_LINK, (...parts) => toCopy(ELSEWHERE, ...parts))
      .replace(NAMED_PAGE, (all, label, url, code) => (code === from.code ? label : all))
      .replace(BARE_PAGE, (all, code) => (code === from.code ? ELSEWHERE : all));
  };
}

/**
 * Writes any value: ids and names of files by the map, and links in words. JSON inside a text is written too. The id of a
 * note that stays can be its name, so there it is another one, that leads nowhere. Its topic is the one that this goes in.
 * What the user typed is never taken for an id: a title, the words of a note, or the value of a field (`fieldKeys`). Under
 * `representations` every text can be the name of a file, also one that is called `text`.
 */
function valueWriter(names, writeText, { isOurs, topic, fieldKeys, files }) {
  const nowhere = new Map();
  const write = (value, key = '', isInFiles = key === 'representations') => {
    if (typeof value === 'string') {
      if (isInFiles && files.has(value)) return files.get(value);
      const next = names.get(value);
      const isTyped = HOLDS_WORDS.has(key) || fieldKeys.has(key);
      const isId = !isTyped && (isCode(value) || NAMES_AN_ID.test(key));
      if (next !== undefined && isId) return next;
      if (isId && isOurs(value)) {
        if (key === 'topic') return topic;
        if (!nowhere.has(value)) nowhere.set(value, crypto.randomUUID());
        return nowhere.get(value);
      }
      const inner = readInner(value);
      return inner === undefined ? writeText(value) : sameUnless(value, inner, write(inner, '', isInFiles));
    }
    if (Array.isArray(value)) return value.map((one) => write(one, key, isInFiles));
    if (!isPlainObject(value)) return value;
    return Object.fromEntries(
      Object.entries(value).map(([name, one]) => [
        isCode(name) ? write(name, 'id') : name,
        write(one, name, isInFiles || name === 'representations'),
      ]),
    );
  };
  return write;
}

/** Text that nothing changed in stays the very same, so its order and spaces do too. */
const sameUnless = (text, before, after) =>
  canonicalJson(before) === canonicalJson(after) ? text : JSON.stringify(after);

/** What a view that fills itself takes along: its shape. Nothing here can hold words of the user. */
const SHAPE = ['v', 'at', 'layout', 'from', 'columns', 'widths', 'sort', 'measures'];
/**
 * A view that fills itself (#3930) lists other records there. So what was written in it for the ones here stays behind, such as
 * its filter, its colours and how its choices look.
 */
function shapeOnly(value) {
  if (!isLive(value?.from)) return value;
  const shape = Object.fromEntries(SHAPE.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]));
  const { field, part = null } = value.group ?? {};
  return typeof field === 'string' ? { ...shape, group: { field, part } } : shape;
}

/** Every row as it is written there. `files` has the new name of each file, and `fields` comes from bringFields. */
export function rowsThere({ rows, waiting }, { ids, files, fields, topicTo, wholeTopic, from, to, isOurs, now, tier }) {
  const names = new Map([...ids, ...fields.ids, ...files]);
  const topic = wholeTopic === null || wholeTopic === GENERAL ? topicTo : (ids.get(wholeTopic) ?? topicTo);
  const writeText = textWriter({ ids, from, to, isOurs });
  const write = valueWriter(names, writeText, { isOurs, topic, fieldKeys: fields.typedKeys, files });
  const json = (text, change = (value) => value, prepare = (value) => value, key = '') => {
    if (typeof text !== 'string') return text;
    const before = JSON.parse(text);
    return sameUnless(text, before, change(write(prepare(before), key)));
  };
  const id = (old) => (old === null || old === undefined ? null : (ids.get(old) ?? null));
  const inTopic = (value) => (isPlainObject(value) && typeof value.topic === 'string' ? { ...value, topic } : value);
  /** The topics that a note is filed under belong to the other workspace. Here it is filed where it goes. */
  const filedHere = (value) => {
    const filed = isPlainObject(value) && isPlainObject(value.classification) ? value.classification : null;
    if (!Array.isArray(filed?.topics) || filed.topics.length === 0) return value;
    return { ...value, classification: { ...filed, topics: [topic] } };
  };
  const props = (text) => json(text, (value) => filedHere(inTopic(withKeysThere(value, fields))));
  // What the user made of it in the other workspace is no result here.
  const fresh = (value) => {
    if (!isPlainObject(value)) return value;
    const { research_suggested: _suggested, ...kept } = value;
    return isPlainObject(kept.research) ? { ...kept, research: startedAgain(kept.research) } : kept;
  };
  const withFields = (given) => {
    const value = fresh(given);
    return isPlainObject(value?.properties) ? { ...value, properties: withKeysThere(value.properties, fields) } : value;
  };
  const content = (text) => json(text, (value) => filedHere(withFields(inTopic(value))));
  /** A note in a dated copy has the same fields as the note itself. Its values can be kept as text there. */
  const inText = (value, change) => {
    const inner = readInner(value);
    return inner === undefined ? change(value) : sameUnless(value, inner, change(inner));
  };
  const asKept = (node) => ({
    ...node,
    properties_json: inText(node.properties_json, (value) => withKeysThere(value, fields)),
    content_json: inText(node.content_json, withFields),
  });
  const first = { rev: 1 };
  const out = {};
  out.nodes = rows.nodes.map((node) => {
    // What an assistant changed since the tick is in these words, so the copy has no tick.
    const isUnseen = waiting.has(node.id) && node.trust_status === 'official';
    return {
      ...node,
      ...first,
      ...(isUnseen ? { trust_status: 'not checked', verified_at: null } : {}),
      id: ids.get(node.id),
      title: typeof node.title === 'string' ? writeText(node.title) : node.title,
      topic,
      context_id: id(node.context_id),
      privacy_tier: tier,
      representations: json(node.representations, undefined, undefined, 'representations'),
      content_json: content(node.content_json),
      properties_json: props(node.properties_json),
    };
  });
  out.snapshots = rows.snapshots
    .map((copy) => {
      const written = write(JSON.parse(copy.payload_json));
      const payload = Array.isArray(written.nodes) ? { ...written, nodes: written.nodes.map(asKept) } : written;
      const root = id(copy.root_node_id) ?? id(rows.placements.find((p) => p.frozen_snapshot_id === copy.id)?.child_id);
      return {
        ...copy,
        id: ids.get(copy.id),
        root_node_id: root,
        as_at_rev_id: 0,
        basis_hash: sha256Canonical(payload),
        payload_json: canonicalJson(payload),
      };
    })
    .filter((copy) => copy.root_node_id !== null);
  out.placements = rows.placements.map((place) => ({
    ...place,
    ...first,
    id: ids.get(place.id),
    parent_id: ids.get(place.parent_id),
    child_id: ids.get(place.child_id),
    frozen_snapshot_id: id(place.frozen_snapshot_id),
    properties_json: json(place.properties_json),
  }));
  out.edges = rows.edges.map((edge) => ({
    ...edge,
    ...first,
    id: ids.get(edge.id),
    from_id: ids.get(edge.from_id),
    to_id: ids.get(edge.to_id),
    from_sub_id: write(edge.from_sub_id, 'id'),
    to_sub_id: write(edge.to_sub_id, 'id'),
    anchor_json: json(edge.anchor_json),
    properties_json: json(edge.properties_json, inTopic),
  }));
  out.node_tags = rows.node_tags.map((tag) => ({ ...tag, node_id: ids.get(tag.node_id) }));
  out.node_goals = rows.node_goals.map((goal) => ({ node_id: ids.get(goal.node_id), goal_id: ids.get(goal.goal_id) }));
  out.spans = rows.spans.map((span) => ({
    ...span,
    span_id: ids.get(span.span_id),
    node_id: ids.get(span.node_id),
    blob_id: null,
    source_file: files.get(span.source_file) ?? span.source_file,
    locator_json: json(span.locator_json),
  }));
  out.ink_strokes = rows.ink_strokes.map((stroke) => ({
    ...stroke,
    ...first,
    stroke_id: ids.get(stroke.stroke_id),
    ink_node_id: ids.get(stroke.ink_node_id),
  }));
  out.timeline_tracks = rows.timeline_tracks.map((track) => ({
    ...track,
    ...first,
    id: ids.get(track.id),
    container_id: ids.get(track.container_id),
    audio_node_id: id(track.audio_node_id),
  }));
  // A cue for a stroke or for words that are gone has nothing to show.
  const isThere = (old) => old === null || ids.has(old);
  out.timeline_cues = rows.timeline_cues
    .filter((cue) => isThere(cue.target_stroke_id) && isThere(cue.target_span_id))
    .map((cue) => ({
      ...cue,
      ...first,
      id: ids.get(cue.id),
      track_id: ids.get(cue.track_id),
      target_node_id: ids.get(cue.target_node_id),
      target_stroke_id: id(cue.target_stroke_id),
      target_span_id: id(cue.target_span_id),
      props_json: json(cue.props_json),
    }));
  out.view_overrides = rows.view_overrides.map((view) => ({
    ...view,
    ...first,
    id: ids.get(view.id),
    // The first version of a tidied line has the id of that line as its name.
    name: view.owner_id === DRAWING_OWNER ? (ids.get(view.name) ?? view.name) : view.name,
    target_container_id: ids.get(view.target_container_id),
    deltas_json: json(
      view.deltas_json,
      undefined,
      (value) => withoutChoices(shapeOnly(value), fields.unusedChoices) ?? {},
    ),
    updated_at: now,
  }));
  return out;
}
