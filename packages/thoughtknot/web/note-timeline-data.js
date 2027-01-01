// What a timeline in a note is made of, and how it is saved (#3345). The timeline is a row of timeline_tracks, and each
// change of look a row of timeline_cues. Moments, and what the playhead runs on, are kept beside the note under a name
// of their own, so changing them takes no check off.

import { viewOn } from './group-clocks.js';
import { takesIn } from './ink-effect.js';
import { withFollowers } from './ink-follow.js';
import { readGroups } from './ink-groups.js';
import { pointsOf } from './ink-first.js';
import { FRAME, framesIn, posedParts, readFrame } from './ink-frames.js';
import { readParts } from './ink-parts.js';
import { heardFor } from './note-timeline-sound.js';
import { parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTimelineData', {
  moment: 'Moment',
  notChanged: 'That was not changed. {message}',
});

const OWNER = 'app:timeline';
const VERSION = 1;
/** What the playhead runs on, and what plays it while its panel is closed. */
export const UNITS = Object.freeze(['sec', 'click', 'date']);
export const STARTS = Object.freeze(['bar', 'press']);

const parse = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) || {};
  } catch {
    return {};
  }
};

/** Told apart from every other one. It is only a name, so it does not have to be hard to guess. */
export const newId = (kind) =>
  `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(8, '0')}`;

/** Every timeline, every effect, and the moments of each. */
export async function fetchTimelines({ api, coreBase }) {
  /** The server gives a part at a time. */
  const all = async (at, name, most) => {
    const rows = [];
    for (;;) {
      const from = rows.length > 0 ? `&offset=${rows.length}` : '';
      const some = (await api(`${coreBase()}/${at}limit=${most}${from}`))?.[name] || [];
      rows.push(...some);
      if (some.length < most) return rows;
    }
  };
  const [timelines, timelineCues, sets] = await Promise.all([
    all('timelines?', 'timelines', 1000),
    all('timeline-cues?', 'cues', 5000),
    all(`view-overrides?owner_id=${encodeURIComponent(OWNER)}&`, 'view_overrides', 1000),
  ]);
  const timelineSets = sets.filter((row) => row.owner_id === OWNER);
  const hasFrames = timelineSets.some((row) => [...readParts(parse(row.deltas_json).parts).values()].some((part) => framesIn(part).length > 0)); // prettier-ignore
  // Most notes have no flip-book, and then there is nothing more to ask for.
  const at = `view-overrides?owner_id=app:drawing&named=${encodeURIComponent(FRAME)}&`;
  const inkFrames = hasFrames ? (await all(at, 'view_overrides', 1000)).map(readFrame).filter(Boolean) : [];
  return { timelines, timelineCues, timelineSets, inkFrames };
}

/** The flip-books in what is stored with a timeline, by their part. They are worked out once for each time it is read. */
const booksBy = new WeakMap();
export function booksIn({ local }, parts) {
  const { inkFrames = [], inkStrokes } = local;
  if (inkFrames.length === 0) return null;
  const known = booksBy.get(inkFrames) ?? new Map();
  booksBy.set(inkFrames, known);
  const key = JSON.stringify([...parts.values()].filter((part) => framesIn(part).length > 0));
  if (!known.has(key)) {
    const rows = new Map(inkStrokes.filter((one) => !one.deleted_at).map((one) => [one.stroke_id, one]));
    known.set(key, posedParts([...parts.values()], inkFrames, { rowOf: (id) => rows.get(id), pointsOf }));
  }
  return known.get(key);
}

/** The flip-books of a note, also of one without a timeline. */
export function booksOn(ctx, noteId) {
  const row = (ctx.local.timelineSets ?? []).find((one) => one.target_container_id === noteId && !one.deleted_at);
  return row ? booksIn(ctx, readParts(parse(row.deltas_json).parts)) : null;
}

const isTime = (n) => Number.isFinite(n) && n >= 0;

/** What is stored beside the note, without anything that can't be read. */
function tidy({ unit, moments, starts, parts, groups }) {
  const list = Array.isArray(moments) ? moments : [];
  return {
    parts: readParts(parts),
    groups: readGroups(groups),
    unit: UNITS.includes(unit) ? unit : 'sec',
    starts: STARTS.includes(starts) ? starts : 'bar',
    moments: list
      .filter((m) => typeof m?.id === 'string' && isTime(m.at))
      .map((m) => ({ ...m, name: String(m.name || say('moment')) }))
      .sort((a, b) => a.at - b.at),
  };
}

function tidied(ctx, deltas) {
  const its = tidy(deltas);
  return { ...its, poses: booksIn(ctx, its.parts) };
}

/** The kinds of sound. Music gets softer while someone speaks. */
export const SOUND_KINDS = Object.freeze(['music', 'speech', 'sound']);

/**
 * The sounds of a timeline. Each has a track of its own for the file, and how it is played is kept with the moments.
 * One whose file was deleted for good stays in the list, so that the user can see it and take it off.
 */
function soundsOf(tracks, deltas) {
  const kept = deltas.sounds && typeof deltas.sounds === 'object' ? deltas.sounds : {};
  return tracks
    .filter((track) => track.audio_node_id || Object.hasOwn(kept, track.id))
    .map((track) => {
      const how = kept[track.id] ?? {};
      const long = track.duration_ms;
      const from = isTime(how.from) && how.from < long ? how.from : 0;
      return {
        id: track.id,
        rev: track.rev,
        name: track.name,
        nodeId: track.audio_node_id ?? null,
        long,
        at: isTime(how.at) ? how.at : 0,
        from,
        to: isTime(how.to) && how.to > from ? Math.min(how.to, long) : long,
        volume: isTime(how.volume) ? Math.min(1, how.volume) : 1,
        isOff: how.isOff === true,
        kind: SOUND_KINDS.includes(how.kind) ? how.kind : 'sound',
        words: typeof how.words === 'string' ? how.words : '',
      };
    })
    .sort((a, b) => a.at - b.at);
}

/** What to save for one sound. What a newer app keeps about it stays. */
export const withSound = (now, id, patch) => ({
  sounds: { ...now?.deltas.sounds, [id]: { ...now?.deltas.sounds?.[id], ...patch } },
});

/** The same without one sound. */
export const withoutSound = (now, id) => ({
  sounds: Object.fromEntries(Object.entries(now.deltas.sounds ?? {}).filter(([key]) => key !== id)),
});

const triedKey = (ctx, id) => `${ctx.coreBase()}/${id}`;

/** The timeline of a note, or null when it has none. `cues` are those on its own time, and `all` also those of groups. A sound has a track of its own (#3345), and that isn't it. `row` is where its moments are kept, if it has any. */
export function timelineOf(ctx, id) {
  const { local } = ctx;
  const tried = local.triedTimelines.get(triedKey(ctx, id));
  if (tried)
    return tried.track
      ? viewOn({ ...tried, ...tidied(ctx, tried.deltas), sounds: soundsOf(tried.tracks, tried.deltas) })
      : null;
  const row = local.timelineSets.find((r) => r.target_container_id === id) ?? null;
  const deltas = parse(row?.deltas_json);
  const tracks = local.timelines.filter((t) => t.container_id === id);
  // The track of a sound stays one when its file was deleted for good.
  const track = tracks.find((t) => !t.audio_node_id && !Object.hasOwn(deltas.sounds ?? {}, t.id));
  if (!track) return null;
  const cues = local.timelineCues.filter((c) => c.track_id === track.id);
  return viewOn({ track, tracks, cues, row, deltas, ...tidied(ctx, deltas), sounds: soundsOf(tracks, deltas) });
}

/** Changes the copy that an assistant's window has. It is never saved, because the note is the user's. */
function tryChange(ctx, id, now, { add, remove, cues = {}, set, tracks = {} }) {
  const at = now ?? { track: null, tracks: [], all: [], deltas: {} };
  const track = add ? { id: add.id, container_id: id, name: add.name } : at.track;
  const gone = new Set((cues.delete ?? []).map((one) => one.id));
  const patches = new Map((cues.update ?? []).map((one) => [one.id, one.patch]));
  const kept = at.all
    .filter((cue) => !gone.has(cue.id))
    .map((cue) => (patches.has(cue.id) ? { ...cue, ...patches.get(cue.id), rev: cue.rev + 1 } : cue));
  const made = (cues.create ?? []).map((cue) => ({ easing: 'ease-in-out', ...cue, id: newId('cue'), rev: 1 }));
  ctx.local.triedTimelines.set(triedKey(ctx, id), {
    track: remove ? null : track,
    tracks: [
      ...at.tracks.filter((one) => !tracks.remove?.includes(one.id)),
      ...(tracks.add ?? []).map((one) => ({ ...one, container_id: id, rev: 1 })),
    ],
    cues: remove ? [] : [...kept, ...made],
    deltas: { ...at.deltas, ...set },
    row: null,
    isTried: true,
  });
  ctx.renderStage();
}

/** Saves one change. An effect is saved whole, and everything here is one step of Undo. */
async function save(ctx, id, change) {
  const now = timelineOf(ctx, id);
  const what = change(now);
  if (!what) return false;
  if (what.cues && now) what.cues = withFollowers(now.all, what.cues, effectsIn);
  const user = ctx.userApi();
  const isStored = ctx.local.nodes.some((n) => n.id === id);
  if (!user || !isStored) {
    tryChange(ctx, id, now, what);
    return true;
  }
  const { add, remove, cues, set, tracks = {} } = what;
  const base = ctx.coreBase();
  if (add) await user(`${base}/timelines`, { method: 'POST', body: { ...add, container_id: id } });
  const drop = (track) => user(`${base}/timelines/${encodeURIComponent(track)}`, { method: 'DELETE', body: {} });
  for (const one of tracks.add ?? []) {
    await user(`${base}/timelines`, { method: 'POST', body: { ...one, container_id: id } });
  }
  for (const one of tracks.remove ?? []) await drop(one);
  const isAny = cues && ['create', 'update', 'delete'].some((key) => cues[key]?.length > 0);
  if (isAny) await user(`${base}/timeline-cues/change`, { method: 'POST', body: cues });
  const row = now?.row ?? ctx.local.timelineSets.find((r) => r.target_container_id === id);
  const at = `${base}/view-overrides`;
  if (set && row) {
    // What a newer app keeps in here stays.
    const deltas_json = { v: VERSION, ...parse(row.deltas_json), ...set };
    const body = { expected_rev: row.rev, patch: { deltas_json } };
    await user(`${at}/${encodeURIComponent(row.id)}`, { method: 'PATCH', body });
  } else if (set) {
    const kept = { owner_id: OWNER, persistence: 'saved', deltas_json: { v: VERSION, ...set } };
    await user(at, { method: 'POST', body: { target_container_id: id, ...kept } });
  }
  if (remove) {
    for (const one of [now.track, ...now.sounds]) await drop(one.id);
    if (row) await user(`${at}/${encodeURIComponent(row.id)}`, { method: 'DELETE', body: {} });
  }
  await ctx.loadStage();
  return true;
}

/**
 * Makes one change after the ones before it, so that each starts from what the last one saved. `change` gets the timeline
 * as it is by then and says what to add, change or take off, or nothing. Resolves to whether something was changed.
 * `onFail` is for a change that isn't lost when it fails, and gets the reason.
 */
export function changeTimeline(ctx, id, change, onFail = null) {
  const { local } = ctx;
  const run = async () => {
    try {
      return await ctx.asStep(() => save(ctx, id, change));
    } catch (err) {
      await ctx.loadStage();
      if (onFail) onFail(err);
      else ctx.setStatus(say('notChanged', { message: err.message }));
      return false;
    }
  };
  local.timelineSaved = local.timelineSaved.then(run);
  return local.timelineSaved;
}

/** What a change is about: an item, a drawing or a group. */
export const targetOf = (cue, props = parseCueProps(cue.props_json)) => props.ink?.group ?? cue.target_node_id;

/** The effects, each with its rows in order. A row without the name of an effect is one by itself. */
export function effectsIn(cues) {
  const found = new Map();
  for (const cue of cues) {
    const props = parseCueProps(cue.props_json);
    const id = props.fx?.id ?? cue.id;
    const one = found.get(id) ?? { id, name: props.fx?.name ?? 'look', target: targetOf(cue, props), cues: [] };
    one.cues.push({ ...cue, props });
    found.set(id, one);
  }
  for (const one of found.values()) {
    one.cues.sort((a, b) => a.at_ms - b.at_ms || a.duration_ms - b.duration_ms);
    one.at = one.cues[0].at_ms;
    one.end = Math.max(...one.cues.map(endOf));
  }
  return [...found.values()].sort((a, b) => a.at - b.at || a.end - b.end);
}

/** When a change of look is complete. */
export const endOf = (cue) => cue.at_ms + takesIn(cue, cue.props ?? parseCueProps(cue.props_json));

/** On clicks a sound runs on by itself, so only its start counts. That takes a moment, or nothing would play one at 0. */
const BEGINS = 100;

/** When a timeline ends: with its last effect, moment or sound. */
export function lengthOf({ cues, moments, sounds = [], inner = [], clips = [], unit, days }) {
  if (days) return days.count * days.perDay;
  return Math.max(
    0,
    ...cues.map(endOf),
    ...moments.map((m) => m.at),
    ...clips.filter((one) => one.how !== 'press').map((one) => one.at + one.long),
    // A note inside it that runs along has to be able to end too. For one that takes a turn, this one waits.
    ...inner.filter((one) => one.how !== 'press').map((one) => one.at + (one.how === 'turn' ? 0 : one.long)),
    ...sounds.filter((one) => !one.isOff).map((one) => one.at + (unit === 'click' ? BEGINS : heardFor(one))),
  );
}
