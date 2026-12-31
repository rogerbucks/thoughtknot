// Presenting a note by the effects on its timeline (#3402): each press plays the next effect, or the next line, or all of
// them. It needs no moments. How it goes on is kept with the timeline. The rules are in docs/design/ink-effects.md.

import { takesIn } from './ink-effect.js';
import { lineEnds } from './note-ink-effects.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';
import { PLAYBACK_SPEEDS, parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('show-effects', {
  shows: 'Each press shows',
  line: 'A line',
  effect: 'An effect',
  all: 'Everything',
  speed: 'Speed',
});

/** What one press shows. */
export const BY = Object.freeze(['line', 'effect', 'all']);
/** Two ends this close are one, in milliseconds. */
const SAME = 20;

/** Whether there is something to present in this way. */
export const hasEffects = (tl) =>
  Boolean(
    tl?.data && !tl.data.days && (tl.data.cues.some((cue) => cue.duration_ms > 0) || clipsIn(tl.data).length > 0),
  );

/** The groups with a timeline of their own that has its time on this one. */
const clipsIn = ({ clips = [] }) => clips.filter((one) => one.how !== 'press' && one.long > 0);

/** The ends of what is on one part. Effects that overlap end together, so that one press shows them. */
function endsOf(spans) {
  const joined = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = joined.at(-1);
    if (last && from < last[1] - SAME) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  return joined.map(([, to]) => to);
}

const aboutOf = ({ props_json: raw }) => {
  const { part, group } = parseCueProps(raw).ink ?? {};
  return [part, group];
};

/** Where a press stops: `[{ near, from, to }]`. `ink` is what the page has worked out for the lines. */
export function effectStops(data, by, ink = null) {
  const all = lengthOf(data);
  const parts = Map.groupBy(
    by === 'all' ? [] : data.cues.filter((cue) => cue.duration_ms > 0),
    (cue) => `${cue.target_node_id} ${cue.target_stroke_id ?? ''} ${JSON.stringify(aboutOf(cue))}`,
  );
  const ends = [...parts.values()].flatMap((cues) =>
    endsOf(cues.map((cue) => [cue.at_ms, cue.at_ms + takesIn(cue, parseCueProps(cue.props_json))])),
  );
  const clips = by === 'all' ? [] : clipsIn(data);
  ends.push(...clips.map((one) => one.at + one.long));
  if (by === 'line' && ink) ends.push(...lineEnds(ink));
  const stops = [];
  /** The item that what ends there is on. Everything at once has none. */
  const nearAt = (ms) => {
    const cue = [...parts.values()]
      .flat()
      .findLast((cue) => cue.at_ms < ms && ms <= cue.at_ms + takesIn(cue, parseCueProps(cue.props_json)) + SAME);
    if (!cue) return clips.findLast((one) => one.at < ms && ms <= one.at + one.long + SAME)?.of[0] ?? null;
    // An effect on a group has the note itself as its target, so something in the group stands for it.
    const { group } = parseCueProps(cue.props_json).ink ?? {};
    return group ? (data.groups?.get(group)?.of[0] ?? null) : cue.target_node_id;
  };
  for (const to of [...ends, all].map(Math.round).sort((a, b) => a - b)) {
    const from = stops.at(-1)?.to ?? 0;
    // Of two that are nearly the same, the later one.
    if (stops.length > 0 && to - from <= SAME)
      Object.assign(stops.at(-1), { to, near: nearAt(to) ?? stops.at(-1).near });
    else if (to > 0) stops.push({ id: null, near: nearAt(to), from, to });
  }
  return stops;
}

/** How this note is presented, as it was kept. What can't be read is left out. */
export function keptPresent(tl) {
  const { by, auto, loop, speed } = tl?.data?.deltas?.present ?? {};
  return {
    ...(BY.includes(by) && { by }),
    ...(typeof auto === 'boolean' && { isAuto: auto }),
    ...(typeof loop === 'boolean' && { isLoop: loop }),
    ...(PLAYBACK_SPEEDS.includes(speed) && { speed }),
  };
}

/** Keeps it with the timeline. A note without one has nowhere for it. */
export const keepPresent = (tl, { by, isAuto, isLoop, speed }) =>
  tl.change(({ deltas }) => ({
    set: { present: { ...deltas.present, by, auto: isAuto, loop: isLoop, speed } },
  }));

/** The choices that only a timeline has. */
export function effectRows({ doc, show }, body, { isBy }) {
  const group = (name, all, value, words, pick) => {
    const seg = mk(doc, 'div', 'tk-nm-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', say(name));
    for (const one of all) {
      seg.append(menuRow(doc, { key: `present-${name}-${one}`, label: words(one), checked: one === value, run: () => pick(one) })); // prettier-ignore
    }
    body.append(menuHeading(doc, say(name)), seg);
  };
  if (isBy) group('shows', BY, show.by, say, (by) => show.set({ by }));
  group('speed', PLAYBACK_SPEEDS, show.speed, (n) => `${n}×`, (speed) => show.set({ speed })); // prettier-ignore
}
