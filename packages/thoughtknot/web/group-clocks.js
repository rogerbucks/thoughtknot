// A group with a timeline of its own (#3402): what is in it runs once, again and again, or on a click, while the group
// itself is still on the timeline of the note. All effects are rows of that one timeline. `clock` in an effect names the
// group whose time it runs on, and its start counts from the start of that. The rules are in docs/design/ink-effects.md.

import { isFollow, takesIn } from './ink-effect.js';
import { groupsRound, insideGroup } from './ink-groups.js';
import { parseCueProps } from './timeline-engine.js';

/** The same ways as for a note inside a note, without taking a turn: an effect can start after another one. */
export const RUNS = Object.freeze(['follow', 'loop', 'press']);
export const RATES = Object.freeze([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]);
export const MOST_ROUNDS = 99;
const MOST_PAUSE = 10_000;
/** The least that an effect takes. */
const LEAST = 100;
const { max, min, round } = Math;

const within = (n, least, most, none) => (Number.isFinite(n) && n >= least && n <= most ? n : none);

/** How what is in a group runs, or null when that is on the timeline of the note, or can't be read. */
export function ownOf(group) {
  const { how, at, rate, rounds, pause } = group?.own ?? {};
  if (group?.apart || !RUNS.includes(how)) return null;
  return {
    how,
    at: within(at, 0, Infinity, 0),
    rate: within(rate, 0.01, 100, 1),
    rounds: how === 'loop' ? round(within(rounds, 1, MOST_ROUNDS, 1)) : 1,
    pause: how === 'loop' ? within(pause, 0, MOST_PAUSE, 0) : 0,
  };
}

/** The group whose time a change runs on, or null for that of the note. */
export const clockOf = (cue, props = cue.props ?? parseCueProps(cue.props_json)) =>
  props.ink?.clock ?? props.clock ?? null;

/** An effect on ink that an older app can't read does nothing there. Other looks have it beside them. */
const withClock = (props, clock) => {
  const { clock: _own, ...rest } = props;
  if (!props.ink) return clock ? { ...rest, clock } : rest;
  const { clock: _its, ...ink } = props.ink;
  return { ...rest, ink: clock ? { ...ink, clock } : ink };
};

/** New effects, put on the time of a group. */
export const onClock = (create, clock) =>
  clock ? create.map((cue) => ({ ...cue, props_json: withClock(parseCueProps(cue.props_json), clock) })) : create;

const doneAt = (cue) => cue.at_ms + takesIn(cue, parseCueProps(cue.props_json));

/** The groups that have a timeline of their own, with how long one round is there, and all of it on that of the note. */
export function clipsOf({ all, groups }) {
  return [...(groups?.values() ?? [])].flatMap((group) => {
    const own = ownOf(group);
    if (!own) return [];
    const ends = all.filter((cue) => clockOf(cue) === group.id).map(doneAt);
    const long = max(0, ...ends);
    const one = long > 0 ? long + own.pause : 0;
    return [{ ...own, id: group.id, of: group.of, one, long: (one * own.rounds) / own.rate }];
  });
}

/** Where the time of a group is, when it has run for so long. Before that it is at its start, and then at its end. */
export function timeInside({ one, rounds, rate }, ms, isCalm = false) {
  const by = ms * rate;
  if (by <= 0 || one <= 0) return 0;
  return isCalm || by >= one * rounds - 1e-6 ? one : by % one;
}

/**
 * The time on each clock while the timeline of the note is at `ms`, as a function. `pressed` has how long each group runs
 * that plays on a click, and `open` is the one with a time of its own just now, because the user works on it.
 */
export function timesAt({ clips = [] }, ms, { pressed = null, open = null, isCalm = false } = {}) {
  const at = new Map();
  for (const clip of clips) {
    const run = clip.how === 'press' ? (pressed?.get(clip.id) ?? 0) : ms - clip.at;
    at.set(clip.id, clip.id === open?.id ? open.ms : timeInside(clip, run, isCalm));
  }
  const when = (clock = null) => (clock === null ? ms : (at.get(clock) ?? 0));
  const clipOf = (id) => clips.find((clip) => clip.id === id);
  /** How long ago something at a time on a clock was, on the time of the note. Null when it has not come yet. */
  when.since = (clock, its) => {
    const clip = clipOf(clock);
    const isOpen = clip && clip.id === open?.id;
    const run = !clip ? ms : isOpen ? open.ms / clip.rate : clip.how === 'press' ? pressed?.get(clip.id) : ms - clip.at;
    if (!(run >= 0) || when(clock) < its) return null;
    if (!clip) return ms - its;
    const isOver = !isOpen && run * clip.rate > clip.one * clip.rounds;
    return (when(clock) - its) / clip.rate + (isOver ? run - (clip.one * clip.rounds) / clip.rate : 0);
  };
  /** When that first comes, on the time of the note. A click can be at any time, so that is after all others. */
  when.first = (clock, its) => {
    const clip = clipOf(clock);
    if (!clip) return its;
    return clip.how === 'press' ? Infinity : clip.at + its / clip.rate;
  };
  return when;
}

/**
 * What a timeline shows: that of the note, or that of one group. `all` keeps every change, and `plays` those with a clock.
 * `lost` are those whose group has no time of its own any more. They do nothing, and are listed so that they can be taken off.
 */
export function viewOn(data, open = null) {
  const all = data.all ?? data.cues;
  const clips = data.clips ?? clipsOf({ all, groups: data.groups });
  const clocks = new Set([null, ...clips.map(({ id }) => id)]);
  const plays = data.plays ?? (all.every((cue) => clockOf(cue) === null) ? all : all.filter((cue) => clocks.has(clockOf(cue)))); // prettier-ignore
  const cues = plays.length === all.length && clips.length === 0 ? all : plays.filter((cue) => clockOf(cue) === open);
  const lost = plays.length === all.length || open !== null ? [] : all.filter((cue) => !clocks.has(clockOf(cue)));
  return { ...data, all, plays, clips, cues, lost, open };
}

/** The same for the panel of an open group. Moments, sounds and notes inside are only on the timeline of the note. */
export const insideOf = (data, open) => ({
  ...viewOn(data, open),
  ...{ unit: 'sec', moments: [], sounds: [], inner: [], clips: [] },
});

const without = (props) => {
  const { follows: _follows, ...ink } = props.ink;
  return { ...props, ink };
};

/** Changes that put these effects on another clock. One that follows something on the other side keeps its time. */
function moved(all, cues, { clock, at, rate }) {
  const ids = new Set(cues.map((cue) => cue.id));
  const parted = ({ id, props }) => isFollow(props.ink?.follows) && ids.has(id) !== ids.has(props.ink.follows.id);
  const read = all.map((cue) => ({ ...cue, props: parseCueProps(cue.props_json) }));
  return read.flatMap((cue) => {
    const props = parted(cue) ? without(cue.props) : cue.props;
    if (!ids.has(cue.id)) return parted(cue) ? [{ id: cue.id, expected_rev: cue.rev, patch: { props_json: props } }] : []; // prettier-ignore
    const next = withClock(props, clock);
    if (next.ink?.pause) next.ink = { ...next.ink, pause: min(1000, round(next.ink.pause * rate)) };
    const duration_ms = cue.duration_ms > 0 ? max(LEAST, round(cue.duration_ms * rate)) : 0;
    const patch = { at_ms: max(0, round(at(cue.at_ms))), duration_ms, props_json: next };
    return [{ id: cue.id, expected_rev: cue.rev, patch }];
  });
}

const targetOf = (cue) => parseCueProps(cue.props_json).ink?.group ?? cue.target_node_id;
const isOn = (clock, ids) => (cue) => clockOf(cue) === clock && (!ids || ids.includes(targetOf(cue)));

/** Two lists of changes as one, with one change for each effect. */
function together(all, more) {
  const out = new Map(all.map((one) => [one.id, one]));
  for (const one of more) out.set(one.id, { ...one, patch: { ...one.patch, ...out.get(one.id)?.patch } });
  return [...out.values()];
}

/**
 * The changes that take what is in a group onto its own time, at the same moments. `from` is when that begins. Something
 * that begins before the group did makes the group begin then, and what was in it already comes that much later.
 */
export function goInside({ all, groups }, id, ids = insideGroup(groups, id)) {
  const group = groups.get(id);
  const own = ownOf(group);
  const cues = all.filter(isOn(null, ids));
  const first = min(...cues.map((cue) => cue.at_ms));
  const hasPlace = own && own.how !== 'press';
  const from = hasPlace ? min(own.at, first) : first;
  const rate = own?.rate ?? 1;
  const later = hasPlace ? round((own.at - from) * rate) : 0;
  const inside = later > 0 ? all.filter((cue) => clockOf(cue) === id) : [];
  const shift = inside.map((cue) => ({ id: cue.id, expected_rev: cue.rev, patch: { at_ms: cue.at_ms + later } }));
  return { from, update: together(moved(all, cues, { clock: id, rate, at: (ms) => (ms - from) * rate }), shift) };
}

/** The changes that take it back to the timeline of the note. It plays once there. `now` is for one that waits for a click. */
export function goOutside({ all, groups }, id, { now = 0, ids = null } = {}) {
  const own = ownOf(groups.get(id));
  if (!own) return [];
  const from = own.how === 'press' ? now : own.at;
  return moved(all, all.filter(isOn(id, ids)), { clock: null, rate: 1 / own.rate, at: (ms) => from + ms / own.rate });
}

/** The group whose time new effects on this item go on, or null. */
export const clockFor = (groups, id) => {
  const group = groupsRound(groups, id).find(ownOf);
  return group ? group.id : null;
};

/** Whether a group can have its own time. One that is inside another one with its own time, or the other way round, can't. */
export const canHaveClock = (groups, id) =>
  clockFor(groups, id) === null && !insideGroup(groups, id).some((one) => one !== id && ownOf(groups.get(one)));
