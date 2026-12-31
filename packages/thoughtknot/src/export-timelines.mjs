// The timelines in a copy of everything (#3590), as one CSV list: each timeline, its moments, its sounds and its steps. The
// moments, and how a sound is played, are kept beside the note under the name of the timeline (#3345).
import { list } from './export-lists.mjs';
import { openPart } from './export-private.mjs';
import { isPlainObject } from './schema.mjs';

const HEADS = ['In', 'Timeline', 'What', 'Name', 'Starts after (ms)', 'Lasts (ms)', 'Step', 'Item', 'Details'];
const orBlank = (one) => (Object.keys(one ?? {}).length > 0 ? one : '');
const objectsIn = (raw) => (Array.isArray(raw) ? raw.filter(isPlainObject) : []);

export function timelines({ db, privacyTier }, pathOf, byId) {
  const isPrivate = privacyTier === 'tier1_private';
  const open = isPrivate ? (one) => one : openPart;
  /** The name and words of a sound can be those of its file, so they stay behind with it. */
  const maySay = (id) => isPrivate || (byId.has(id) && !byId.get(id).isClosed);
  const tracks = db.prepare('SELECT * FROM timeline_tracks WHERE deleted_at IS NULL ORDER BY rowid').all();
  const cuesOf = db.prepare('SELECT * FROM timeline_cues WHERE track_id = ? ORDER BY at_ms, rowid');
  const sets = db.prepare(
    `SELECT deltas_json FROM view_overrides WHERE target_container_id = ? AND owner_id = 'app:timeline'
       AND deleted_at IS NULL ORDER BY rowid LIMIT 1`,
  );
  const rows = [];
  for (const [id, own] of Map.groupBy(tracks, (one) => one.container_id)) {
    if (!byId.has(id) || byId.get(id).isClosed) continue;
    const { moments, sounds, parts: _parts, ...more } = open(JSON.parse(sets.pluck().get(id) ?? '{}')) ?? {};
    const how = isPlainObject(sounds) ? sounds : {};
    const isSound = (one) => Boolean(one.audio_node_id) || Object.hasOwn(how, one.id);
    const main = own.filter((one) => !isSound(one));
    const add = (name, ...cells) => rows.push([pathOf(id), name, ...cells]);
    for (const track of main) add(track.name, 'Timeline', '', '', track.duration_ms || '', '', '', orBlank(more));
    const name = main[0]?.name ?? '';
    for (const { id: _id, name: called, at, ...rest } of objectsIn(moments))
      add(name, 'Moment', called, at, '', '', '', orBlank(rest));
    for (const track of own.filter(isSound)) {
      const { at = 0, words, ...rest } = isPlainObject(how[track.id]) ? how[track.id] : {};
      const item = track.audio_node_id;
      const isSaid = maySay(item);
      const details = { ...rest, ...(isSaid && words ? { words } : {}) };
      add(name, 'Sound', isSaid ? track.name : '', at, track.duration_ms, '', pathOf(item), orBlank(details));
    }
    for (const track of main)
      for (const c of cuesOf.all(track.id)) {
        const changes = open(JSON.parse(c.props_json || '{}')) ?? '';
        add(track.name, 'Step', '', c.at_ms, c.duration_ms, c.step_idx, pathOf(c.target_node_id), changes);
      }
  }
  return list(HEADS, rows);
}
