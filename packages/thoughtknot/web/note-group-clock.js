// What is in a group can run on a timeline of its own (#3402): the choice of that and its settings in the panel, and the one
// bar that stands for it on the timeline of the note.

import { MOST_ROUNDS, RATES, RUNS, goInside, goOutside, ownOf } from './group-clocks.js';
import { barButton, mk } from './note-screen-menus.js';
import { LANE, movable, percent } from './note-timeline-drag.js';
import { clock } from './note-timeline-fx.js';
import { nameOf } from './note-timeline-inner.js';
import { choose, memberHere } from './note-timeline-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('group-clock', {
  runs: 'Inside runs on',
  main: 'This timeline',
  mainLong: 'What is in the group is on the timeline of the note',
  follow: 'Its own timeline, once',
  loop: 'Its own timeline, again and again',
  press: 'Its own timeline, when its play button is pressed',
  now: 'What is in it has a timeline of its own now.',
  back: 'What is in it is on this timeline again.',
  open: 'Open it',
  openLong: 'Show the timeline of this group',
  empty: 'Nothing happens in it yet. Open it to add an effect.',
  speed: 'Speed',
  rounds: 'Times',
  pause: 'Pause between',
  seconds: '{number} s',
  earlier: 'Earlier',
  later: 'Later',
  earlierBy: 'Earlier by a tenth of a second',
  laterBy: 'Later by a tenth of a second',
  here: 'Begin here',
  hereLong: 'Begin at the playhead',
  times: '{name} × {number}',
  bar: '{title}, its own timeline: {name}, {from} to {to}',
  mark: '{title}, its own timeline: {name}',
  drag: '{name}. Drag to move it. Double-click to open it',
});

const NUDGE = 100;
/** How many times one that repeats runs at first. */
const FIRST_ROUNDS = 3;
const ROUNDS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, MOST_ROUNDS];
const PAUSES = [0, 200, 500, 1000, 2000, 5000];

/** Changes how a group runs, from how it is by then. What a newer app keeps about it stays. */
const setOwn = (tl, id, make) =>
  tl.change((now) => {
    const own = ownOf(now?.groups.get(id));
    const patch = own && make(own);
    if (!patch) return null;
    return { set: { groups: now.deltas.groups.map((one) => (one.id === id ? { ...one, own: { ...one.own, ...patch } } : one)) } }; // prettier-ignore
  });

/** Puts what is in a group on a timeline of its own, or back. Everything stays at the same moment. */
function runOn(ctx, tl, id, how) {
  const at = Math.round(tl.now());
  // The group itself stays chosen. A press on something in it would open it.
  Object.assign(tl, { wants: id, wantsOn: ctx.local.selectedNodeId ?? ctx.local.ink.picked });
  const isBack = how === 'main';
  return tl.change(
    (now) => {
      const group = now?.groups.get(id);
      const own = ownOf(group);
      if (!group || (own?.how ?? 'main') === how) return null;
      const keep = (next) => ({
        groups: now.deltas.groups.map((one) => {
          if (one.id !== id) return one;
          const { own: _own, ...rest } = one;
          return next ? { ...rest, own: next } : rest;
        }),
      });
      if (isBack) return { set: keep(null), cues: { update: goOutside(now, id, { now: at }) } };
      const rounds = how === 'loop' ? { rounds: own?.how === 'loop' ? own.rounds : FIRST_ROUNDS } : {};
      if (own) return { set: keep({ ...group.own, how, ...rounds }) };
      const { from, update } = goInside(now, id);
      return { set: keep({ how, at: Number.isFinite(from) ? from : at, ...rounds }), cues: { update } };
    },
    say(isBack ? 'back' : 'now'),
  );
}

/** Opens the timeline of a group, with the thing in it that is chosen on the page. */
function openIt(ctx, tl, group) {
  const { local } = ctx;
  const now = local.selectedNodeId ?? local.ink.picked;
  tl.picked = null;
  void choose(ctx, group.of.includes(now) ? now : memberHere(ctx, group.of));
}

function list(doc, { key, options, value, words, change }) {
  const label = mk(doc, 'label', 'tk-tl-label', `${say(key)} `);
  const el = mk(doc, 'select', 'tk-tl-select');
  el.dataset.k = `tl-own-${key}`;
  // One that was set in another way stays in the list.
  for (const one of [...new Set([...options, value])].sort((a, b) => a - b)) {
    const option = mk(doc, 'option', '', words(one));
    option.value = String(one);
    el.append(option);
  }
  el.value = String(value);
  el.onchange = () => void change(Number(el.value));
  label.append(el);
  return label;
}

/** The rows about the time of a chosen group. */
export function renderClock(ctx, tl, group) {
  const { doc } = ctx;
  const { id } = group;
  const own = ownOf(group);
  const button = (key, words, more) => barButton(doc, { key: `tl-own-${key}`, ...words, ...more });
  const row = mk(doc, 'div', 'tk-tl-part');
  const ways = mk(doc, 'div', 'tk-tl-choices');
  ways.setAttribute('role', 'group');
  ways.setAttribute('aria-label', say('runs'));
  ways.append(mk(doc, 'span', 'tk-tl-label', say('runs')));
  for (const how of ['main', ...RUNS]) {
    const words =
      how === 'main' ? { label: say('mainLong'), text: say('main') } : { label: say(how), text: nameOf(how) };
    ways.append(button(how, words, { pressed: (own?.how ?? 'main') === how, run: () => void runOn(ctx, tl, id, how) }));
  }
  row.append(ways);
  const clip = tl.data.clips.find((one) => one.id === id);
  if (!own || !clip) return [row];
  const set = (patch) => setOwn(tl, id, () => patch);
  const more = mk(doc, 'div', 'tk-tl-part');
  more.append(button('open', { label: say('openLong'), text: say('open') }, { run: () => openIt(ctx, tl, group) }));
  if (clip.one <= 0) {
    more.append(mk(doc, 'span', 'tk-tl-hint', say('empty')));
    return [row, more];
  }
  if (own.how === 'loop') {
    more.append(
      list(doc, { key: 'rounds', options: ROUNDS, value: own.rounds, words: (n) => `${n}×`, change: (rounds) => set({ rounds }) }), // prettier-ignore
      list(doc, { key: 'pause', options: PAUSES, value: own.pause, words: (n) => say('seconds', { number: n / 1000 }), change: (pause) => set({ pause }) }), // prettier-ignore
    );
  }
  more.append(list(doc, { key: 'speed', options: RATES, value: own.rate, words: (n) => `${n}×`, change: (rate) => set({ rate }) })); // prettier-ignore
  if (own.how === 'press') return [row, more];
  const move = (by) => () => void setOwn(tl, id, ({ at }) => ({ at: Math.max(0, at + by) }));
  more.append(
    button('earlier', { label: say('earlierBy'), text: say('earlier') }, { run: move(-NUDGE) }),
    button('later', { label: say('laterBy'), text: say('later') }, { run: move(NUDGE) }),
    button(
      'here',
      { label: say('hereLong'), text: say('here') },
      { run: () => void set({ at: Math.round(tl.now()) }) },
    ),
  );
  return [row, more];
}

/** The bar of a group's own timeline. One that waits for a click has a mark, because it has no place in time. */
export function renderClip(ctx, tl, clip, { lane, span, title }) {
  const { doc } = ctx;
  const { id, how, at, long, rounds } = clip;
  const isPress = how === 'press';
  const name = how === 'loop' ? say('times', { name: nameOf(how), number: rounds }) : nameOf(how);
  const bar = mk(doc, 'button', `tk-tl-effect is-clip${isPress ? ' is-mark' : ''}`);
  bar.type = 'button';
  bar.dataset.k = `tl-g-${id}`;
  bar.dataset.effect = 'group';
  bar.append(mk(doc, 'span', '', name));
  const times = { title, name, from: clock(at), to: clock(at + long) };
  bar.setAttribute('aria-label', say(isPress ? 'mark' : 'bar', times));
  bar.title = isPress ? say('openLong') : say('drag', { name });
  bar.style.top = `${lane * LANE + 3}px`;
  const group = tl.data.groups.get(id);
  bar.ondblclick = (ev) => {
    ev.stopPropagation();
    openIt(ctx, tl, group);
  };
  const press = () => {
    tl.picked = null;
    choose(ctx, id);
  };
  if (isPress) {
    bar.style.left = percent(0, span);
    bar.onclick = press;
    return bar;
  }
  Object.assign(bar.style, { left: percent(at, span), width: percent(long, span) });
  for (let i = 1; i < rounds && long > 0; i += 1) {
    const line = mk(doc, 'i', 'tk-tl-round');
    line.style.left = `${(i / rounds) * 100}%`;
    bar.append(line);
  }
  movable(ctx, tl, bar, {
    at,
    room: { least: -at, most: Infinity },
    save: (by) => setOwn(tl, id, (now) => ({ at: Math.max(0, now.at + by) })),
    press: () => {
      tl.jump(at);
      press();
    },
  });
  return bar;
}
