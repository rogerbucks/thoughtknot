// Timelines inside timelines (#3345, #3588): a note in the open note can have a timeline of its own. It keeps in step with
// the one of the open note, repeats, takes a turn while that one waits, or has a play button of its own. How each runs is
// kept with the timeline of the open note, by the id of the note inside.

import { showInk } from './note-ink-effects.js';
import { barButton, mk } from './note-screen-menus.js';
import { dayAt, dayLooks, onDates } from './note-timeline-dates.js';
import { lengthOf, timelineOf } from './note-timeline-data.js';
import { drawingsOn } from './note-timeline-ink.js';
import { STAYS_MS, drawPress } from './note-timeline-press.js';
import { TimelinePlayer, evaluateTimelineAt } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-timeline-inner', {
  follow: 'In step',
  followHow: 'runs with this timeline',
  loop: 'Repeat',
  loopHow: 'again and again, with this timeline',
  turn: 'Take a turn',
  turnHow: 'this timeline waits until it ends',
  press: 'On a click',
  pressHow: 'it has a play button of its own',
  way: '{way}: {how}',
  own: 'Its own timeline',
  set: 'Its timeline: {way}.',
  begins: 'It begins at the playhead now.',
  hereHow: 'Begin at the playhead',
  here: 'Begin here',
  untitled: 'Untitled',
});
const WAYS = Object.freeze(['follow', 'loop', 'turn', 'press']);
/** What a way to run is called. */
export const nameOf = (how) => say(how);
const ITEM = '[data-node-id]';
const NEAR = 20;
const LISTEN_MS = 200;

/** The notes on the page that have a timeline, each with its place. The same note can be there twice. */
const placesOf = ({ ui, local }) => {
  const owners = new Set(local.timelines.map((track) => track.container_id));
  for (const key of local.triedTimelines.keys()) owners.add(key.split('/').at(-1));
  const all = [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])];
  return all.filter((el) => !el.classList.contains('is-root') && owners.has(el.dataset.nodeId));
};

/** The ways that a note inside can run. Two clocks that differ can't keep in step, and nothing waits on a day. */
export function waysFor(outer, unit) {
  const others = outer.unit === 'date' ? ['press'] : ['turn', 'press'];
  const isSame = outer.unit === unit;
  return WAYS.filter((how) => others.includes(how) || (isSame && (unit !== 'date' || how === 'follow')));
}

/** The changes of look that are for what is in the note now. An item that was moved out of it is no longer its own. */
function cuesInside(ctx, id, cues) {
  const within = new Set([id]);
  for (const el of placesOf(ctx).filter((one) => one.dataset.nodeId === id))
    for (const one of el.querySelectorAll?.(ITEM) ?? []) within.add(one.dataset.nodeId);
  for (const drawing of drawingsOn(ctx, within)) within.add(drawing);
  return cues.filter((cue) => within.has(cue.target_node_id));
}

/** What runs inside the open note, and how. `outer` is the timeline of the open note, if it has one. */
export function readInner(ctx, outer) {
  const kept = outer?.deltas.inner ?? {};
  return [...new Set(placesOf(ctx).map((el) => el.dataset.nodeId))].flatMap((id) => {
    const data = onDates(ctx, id, timelineOf(ctx, id));
    const long = data ? lengthOf(data) : 0;
    if (long <= 0) return [];
    const { how, at } = kept[id] ?? {};
    const own = data.starts === 'press' ? 'press' : 'follow';
    const ways = outer ? waysFor(outer, data.unit) : [];
    const chosen = [how, own, 'press'].find((one) => ways.includes(one));
    // Without a timeline around it, or in one that runs on dates, only one that was made for a click has its own button.
    const hasButton = own === 'press' || how === 'press';
    if (!outer && !hasButton) return [];
    // It is still in the list, or the panel could never offer the button.
    const isQuiet = Boolean(outer?.days) && chosen === 'press' && !hasButton;
    const title = ctx.local.nodes.find((n) => n.id === id)?.title || say('untitled');
    const from = Number.isFinite(at) && at >= 0 ? at : 0;
    const cues = cuesInside(ctx, id, data.cues);
    return [{ id, title, data, cues, long, how: outer ? chosen : 'press', at: from, isQuiet }];
  });
}

/** Saves how a note inside runs. `make` gets how it is kept now. What a newer app keeps about it stays. */
export const setInner = (tl, id, make, message = null) =>
  tl.change((now) => {
    if (!now) return null;
    const was = now.deltas.inner?.[id] ?? {};
    return { set: { inner: { ...now.deltas.inner, [id]: { ...was, ...make(was) } } } };
  }, message);

/** Where the timeline of a note inside is, while the one around it is at `ms`. */
export function innerTime({ how, at, long }, ms) {
  const by = Math.max(0, ms - at);
  if (how === 'loop') return by % long;
  if (how === 'turn') return ms > at + 1 ? long : 0;
  return Math.min(by, long);
}

/** Two looks of one item as one: fades, sizes and moves add up, and for colour the first one wins. */
export function bothLooks(a, b) {
  if (!a || !b) return a ?? b;
  const out = { ...b, ...a };
  const add = (key, none, sum) => {
    if (key in a || key in b) out[key] = sum(a[key] ?? none, b[key] ?? none);
  };
  for (const key of ['dx', 'dy']) add(key, 0, (x, y) => x + y);
  for (const key of ['opacity', 'scale']) add(key, 1, (x, y) => Number((x * y).toFixed(4)));
  for (const key of ['highlight', 'spot']) add(key, 0, (x, y) => Math.max(Number(x), Number(y)));
  add('visible', true, (x, y) => x !== false && y !== false);
  return out;
}

/** What plays the timelines inside. There is one for each note screen. */
export function createInner(ctx, tl, makeSounds) {
  const runs = new Map();
  let all = [];
  /** What had its turn since the playhead was last moved, and at what time. */
  const turned = new Map();
  /** Where a timeline inside is, or null while it shows nothing. */
  function timeOf(one, ms) {
    const run = runs.get(one.id);
    if (run?.isOn) return run.player.currentTimeMs;
    if (ms === null || one.how === 'press') return null;
    return hadTurn(one) ? one.long : innerTime(one, ms);
  }
  const due = (ms) => all.find((one) => one.how === 'turn' && Math.abs(one.at - ms) < NEAR && !hadTurn(one));
  const hadTurn = ({ id, at }) => turned.get(id) === at;

  function runOf(id) {
    if (runs.has(id)) return runs.get(id);
    const player = new TimelinePlayer();
    const run = { player, ink: {}, isOn: false, goesBack: null, isTurn: false, data: null };
    run.sounds = makeSounds({ player, halt: () => hold(id), isOnClicks: () => run.data?.unit === 'click' });
    let wasPlaying = false;
    player.subscribe(() => {
      // One timeline is heard at a time, and the one of the open note goes first.
      const isFirst = player.playing && !tl.player.playing;
      if (run.isOn) run.sounds.follow({ playing: isFirst, ms: player.currentTimeMs, speed: player.speed });
      tl.paint();
      if (wasPlaying === player.playing) return;
      wasPlaying = player.playing;
      if (!player.playing && run.isTurn && isOver(id)) return whenQuiet(run, () => run.isTurn && endTurn(id));
      drawButtons();
      if (run.isTurn) tl.redraw();
    });
    runs.set(id, run);
    return run;
  }
  const isHeard = (run) => run.sounds.playing().length > 0;
  /** On clicks a sound runs on after the end. What comes next waits until it is over. */
  function whenQuiet(run, then, first = 0) {
    clearTimeout(run.goesBack);
    if (!first && !isHeard(run)) return then();
    run.goesBack = setTimeout(() => whenQuiet(run, then), first || LISTEN_MS);
  }
  const isOver = (id) => runs.get(id).player.currentTimeMs >= lengthOf(runs.get(id).data) - 1;

  function play(id) {
    const run = runOf(id);
    const { player, data } = run;
    clearTimeout(run.goesBack);
    // Two notes that are heard at once can't be followed.
    for (const [other, { player: its }] of runs)
      if (other !== id && (its.playing || isHeard(runs.get(other)))) hold(other);
    if (run.isTail) {
      // Only its sound was still running on.
      run.isTail = false;
      run.sounds.resume(player.currentTimeMs);
      return void (run.isTurn ? whenQuiet(run, () => run.isTurn && endTurn(id)) : drawButtons());
    }
    if (isOver(id)) {
      run.sounds.hush();
      player.seek(0);
    }
    run.isOn = true;
    player.stops = data.unit === 'click' && !run.isTurn ? data.moments.map((m) => m.at) : [];
    player.isCalm = tl.isCalm();
    run.sounds.prime();
    player.play();
  }
  function hold(id) {
    const run = runOf(id);
    const { player, sounds } = run;
    run.isTail = run.isTail || (!player.playing && isOver(id) && isHeard(run));
    clearTimeout(run.goesBack);
    sounds.hold(player.currentTimeMs);
    player.pause();
  }
  /** The note inside looks as it always does again. */
  function end(id) {
    const run = runs.get(id);
    if (!run?.isOn) return;
    clearTimeout(run.goesBack);
    Object.assign(run, { isOn: false, isTurn: false, isTail: false });
    run.sounds.hush();
    if (run.player.playing) run.player.pause();
    run.player.seek(0);
  }
  function endTurn(id) {
    end(id);
    inner.turn = null;
    drawButtons();
    tl.afterTurn();
  }

  /** The play buttons, on every note inside that has one of its own. */
  function drawButtons() {
    for (const el of placesOf(ctx)) {
      const id = el.dataset.nodeId;
      const one = all.find((each) => each.id === id && each.how === 'press' && !each.isQuiet);
      const box = [...(el.children ?? [])].find((child) => child.classList?.contains('tk-tl-press'));
      if (!one) {
        box?.remove();
        continue;
      }
      const host = box ?? el.appendChild(mk(ctx.doc, 'div', 'tk-tl-press is-inner'));
      const run = runOf(id);
      const isPlaying = run.player.playing;
      const isDone = run.isOn && !isPlaying && isOver(id);
      drawPress(ctx, host, {
        key: `tl-press-${id}`,
        name: one.title,
        isPlaying,
        isPart: run.isOn && !isPlaying && !isDone,
        canStop: run.isOn && !isPlaying && (!isDone || isHeard(run)),
        press: () => (run.player.playing ? hold(id) : play(id)),
        stop: () => (end(id), drawButtons()),
      });
      clearTimeout(run.goesBack);
      if (isDone) whenQuiet(run, () => (end(id), drawButtons()), STAYS_MS);
    }
  }

  const inner = {
    /** The note inside that has its turn, while the timeline around it waits. */
    turn: null,
    /** Brings everything up to date with the page. */
    show(list) {
      all = list;
      // It can be deleted, moved out or changed while it has its turn.
      if (inner.turn && !all.some(({ id, how }) => id === inner.turn && how === 'turn')) inner.dropTurn();
      for (const [id, run] of runs) {
        const one = all.find((each) => each.id === id);
        if (!one || (run.isOn && !run.isTurn && one.how !== 'press')) end(id);
        if (one) continue;
        showInk(ctx.ui.stageBody, run.ink);
        runs.delete(id);
      }
      for (const { id, data, long } of all) {
        const run = runOf(id);
        run.data = data;
        Object.assign(run.player, { cues: data.cues, lengthMs: long });
        run.sounds.show(data);
      }
      drawButtons();
    },
    /** An original that is shown in a note came after the rest, with items that the timelines inside can change. */
    cameLate() {
      for (const one of all) one.cues = cuesInside(ctx, one.id, one.data.cues);
    },
    /** The times where the timeline around has to wait. */
    turns: () => all.filter((one) => one.how === 'turn').map((one) => one.at),
    /** Whether something still waits for its turn at this time. */
    isDue: (ms) => Boolean(due(ms)),
    /** Starts the turn of what waits at this time. Says whether there is one. */
    takeTurn(ms) {
      const one = due(ms);
      if (!one) return false;
      inner.turn = one.id;
      turned.set(one.id, one.at);
      Object.assign(runOf(one.id), { isTurn: true });
      play(one.id);
      return true;
    },
    /** Everything up to this time has had its turn. */
    passTurns(ms) {
      for (const { id, how, at } of all) if (how === 'turn' && at < ms + NEAR) turned.set(id, at);
    },
    /** Going on ends the turn that is being shown. */
    skipTurn(ms) {
      if (!inner.turn) return;
      inner.dropTurn();
      inner.passTurns(ms);
    },
    /** The playhead was moved, so what comes after it takes its turn again. */
    forgetTurns: () => turned.clear(),
    /** Pauses the turn, or lets it go on. */
    toggleTurn() {
      (inner.isPlaying() ? hold : play)(inner.turn);
      tl.redraw();
    },
    isPlaying() {
      const run = inner.turn && runs.get(inner.turn);
      return Boolean(run && (run.player.playing || isHeard(run)));
    },
    /** Ends the turn halfway. It comes again when the timeline around it goes on from here. */
    dropTurn() {
      const { turn } = inner;
      inner.turn = null;
      turned.delete(turn);
      if (turn) end(turn);
    },
    /** Stops everything that has its own button. */
    stop() {
      inner.dropTurn();
      for (const id of runs.keys()) end(id);
    },
    /** Shows what the timelines inside do with drawings. Gives the lines that are about. */
    showInk(isShown, ms, how) {
      return all.flatMap((one) => {
        const at = isShown ? timeOf(one, ms) : null;
        const cues = at === null ? null : one.cues;
        return [
          ...showInk(ctx.ui.stageBody, runOf(one.id).ink, {
            ...how,
            cues,
            parts: one.data.parts,
            groups: one.data.groups,
            ms: at ?? 0,
          }),
        ];
      });
    },
    /** The changes of everything inside that shows, each with its own time. */
    running: (ms) =>
      all
        .map((one) => ({ cues: one.cues, groups: one.data.groups, ms: timeOf(one, ms) }))
        .filter((one) => one.ms !== null),
    /** The looks of everything inside, added to those of the timeline around it. `ms` is null when that one isn't shown. */
    looks(overrides, ms) {
      const sum = new Map(overrides ?? []);
      for (const one of all) {
        const at = timeOf(one, ms);
        if (at === null) continue;
        const isCalm = tl.isCalm();
        const { cues, data } = one;
        const { days } = data;
        const own = days
          ? dayLooks(days, ms !== null && one.how === 'follow' ? dayAt(tl.data.days, ms) : dayAt(days, at))
          : evaluateTimelineAt(cues, at, { isCalm }).overrides;
        for (const [key, look] of own) sum.set(key, bothLooks(sum.get(key), look));
      }
      return sum;
    },
    isOn: () => [...runs.values()].some((run) => run.isOn),
  };
  return inner;
}

/** In the strip, for a chosen note that has a timeline: how it runs inside this one, and from when. */
export function renderInnerChoice({ doc }, tl, item) {
  const one = tl.data.inner?.find((each) => each.id === item.id);
  if (!one) return [];
  const part = mk(doc, 'div', 'tk-tl-part');
  const list = mk(doc, 'div', 'tk-tl-choices');
  list.append(mk(doc, 'span', 'tk-tl-label', say('own')));
  for (const how of waysFor(tl.data, one.data.unit)) {
    const run = () => void setInner(tl, one.id, () => ({ how }), say('set', { way: nameOf(how) }));
    const words = {
      key: `tl-inner-${how}`,
      label: say('way', { way: nameOf(how), how: say(`${how}How`) }),
      text: nameOf(how),
      cls: 'tk-tl-fx',
    };
    list.append(barButton(doc, { ...words, pressed: one.how === how && !one.isQuiet, run }));
  }
  // On dates it is on the same day, wherever it begins.
  if (one.how !== 'press' && !tl.data.days) {
    const run = () => void setInner(tl, one.id, () => ({ at: Math.round(tl.now()) }), say('begins'));
    list.append(barButton(doc, { key: 'tl-inner-here', label: say('hereHow'), text: say('here'), run }));
  }
  part.append(list);
  return [part];
}
