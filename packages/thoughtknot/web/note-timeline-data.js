// What a timeline in a note is made of, and how it is saved (#3345). The timeline is a row of timeline_tracks, and each
// change of look a row of timeline_cues. Moments, and what the playhead runs on, are kept beside the note under a name
// of their own, so changing them takes no check off.

import { takesIn } from './ink-effect.js';
import { parseCueProps } from './timeline-engine.js';

const OWNER = 'app:timeline';
const VERSION = 1;
export const UNITS = Object.freeze([
  ['sec', 'Seconds', 'plays straight through'],
  ['click', 'Clicks', 'stops at each moment and waits for you'],
]);

/** What plays it while its panel is closed. */
export const STARTS = Object.freeze([
  ['bar', 'From the timeline', 'nothing is shown on the note'],
  ['press', 'On a click', 'a play button stands on the note'],
]);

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
  return { timelines, timelineCues, timelineSets: sets.filter((row) => row.owner_id === OWNER) };
}

const isTime = (n) => Number.isFinite(n) && n >= 0;

/** What is stored beside the note, without anything that can't be read. */
function tidy({ unit, moments, starts }) {
  const list = Array.isArray(moments) ? moments : [];
  return {
    unit: UNITS.some(([key]) => key === unit) ? unit : 'sec',
    starts: STARTS.some(([key]) => key === starts) ? starts : 'bar',
    moments: list
      .filter((m) => typeof m?.id === 'string' && isTime(m.at))
      .map((m) => ({ ...m, name: String(m.name || 'Moment') }))
      .sort((a, b) => a.at - b.at),
  };
}

const triedKey = (ctx, id) => `${ctx.coreBase()}/${id}`;

/** The timeline of a note, or null when it has none. A sound has a track of its own (#3345), and that isn't it. `row` is where its moments are kept, if it has any. */
export function timelineOf(ctx, id) {
  const { local } = ctx;
  const tried = local.triedTimelines.get(triedKey(ctx, id));
  if (tried) return tried.track ? { ...tried, ...tidy(tried.deltas) } : null;
  const track = local.timelines.find((t) => t.container_id === id && !t.audio_node_id);
  if (!track) return null;
  const row = local.timelineSets.find((r) => r.target_container_id === id) ?? null;
  const cues = local.timelineCues.filter((c) => c.track_id === track.id);
  return { track, cues, row, deltas: parse(row?.deltas_json), ...tidy(parse(row?.deltas_json)) };
}

/** Changes the copy that an assistant's window has. It is never saved, because the note is the user's. */
function tryChange(ctx, id, now, { add, remove, cues = {}, set }) {
  const at = now ?? { track: null, cues: [], deltas: {} };
  const track = add ? { id: add.id, container_id: id, name: add.name } : at.track;
  const gone = new Set((cues.delete ?? []).map((one) => one.id));
  const patches = new Map((cues.update ?? []).map((one) => [one.id, one.patch]));
  const kept = at.cues
    .filter((cue) => !gone.has(cue.id))
    .map((cue) => (patches.has(cue.id) ? { ...cue, ...patches.get(cue.id), rev: cue.rev + 1 } : cue));
  const made = (cues.create ?? []).map((cue) => ({ easing: 'ease-in-out', ...cue, id: newId('cue'), rev: 1 }));
  ctx.local.triedTimelines.set(triedKey(ctx, id), {
    track: remove ? null : track,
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
  const user = ctx.userApi();
  const isStored = ctx.local.nodes.some((n) => n.id === id);
  if (!user || !isStored) {
    tryChange(ctx, id, now, what);
    return true;
  }
  const { add, remove, cues, set } = what;
  const base = ctx.coreBase();
  if (add) await user(`${base}/timelines`, { method: 'POST', body: { ...add, container_id: id } });
  if (cues) await user(`${base}/timeline-cues/change`, { method: 'POST', body: cues });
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
    await user(`${base}/timelines/${encodeURIComponent(now.track.id)}`, { method: 'DELETE', body: {} });
    if (row) await user(`${at}/${encodeURIComponent(row.id)}`, { method: 'DELETE', body: {} });
  }
  await ctx.loadStage();
  return true;
}

/**
 * Makes one change after the ones before it, so that each starts from what the last one saved. `change` gets the timeline
 * as it is by then and says what to add, change or take off, or nothing. Resolves to whether something was changed.
 */
export function changeTimeline(ctx, id, change) {
  const { local } = ctx;
  const run = async () => {
    try {
      return await ctx.asStep(() => save(ctx, id, change));
    } catch (err) {
      await ctx.loadStage();
      ctx.setStatus(`That was not changed. ${err.message}`);
      return false;
    }
  };
  local.timelineSaved = local.timelineSaved.then(run);
  return local.timelineSaved;
}

/** The effects, each with its rows in order. A row without the name of an effect is one by itself. */
export function effectsIn(cues) {
  const found = new Map();
  for (const cue of cues) {
    const props = parseCueProps(cue.props_json);
    const id = props.fx?.id ?? cue.id;
    const one = found.get(id) ?? { id, name: props.fx?.name ?? 'look', target: cue.target_node_id, cues: [] };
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

/** When a timeline ends: with its last effect, or its last moment. */
export const lengthOf = ({ cues, moments }) => Math.max(0, ...cues.map(endOf), ...moments.map((m) => m.at));
