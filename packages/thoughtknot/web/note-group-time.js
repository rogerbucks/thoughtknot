// The time of a group with a timeline of its own (#3402), while it is open in the panel or plays on a click. The page always
// shows all of the note. While a group is open its own time runs, and the rest waits at the time that was reached.

import { groupBox } from './group-boxes.js';
import { clockFor, insideOf, timesAt } from './group-clocks.js';
import { placesOf } from './note-ink-effects.js';
import { mk } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';
import { spanOf } from './note-timeline-drag.js';
import { choose, titleOf } from './note-timeline-ink.js';
import { STAYS_MS, drawPress } from './note-timeline-press.js';
import { TimelinePlayer } from './timeline-engine.js';

/** What `tl` needs for it. `chosen` gives the item that is chosen on the page. */
export function bindGroupTime(ctx, tl, chosen) {
  const { player } = tl;
  Object.assign(tl, { open: null, isAll: false, reached: 0, main: null, wants: null, wantsOn: null });
  const isMain = () => !tl.open || tl.isAll;
  const clipOf = (id) => tl.main?.clips.find((one) => one.id === id) ?? null;
  const times = (ms, open = null) =>
    timesAt(tl.main ?? {}, ms, { pressed: tl.marks.times(), open, isCalm: tl.isCalm() });

  /** Whether the time that runs is that of the note. */
  tl.isMain = isMain;
  tl.now = () => (tl.isAll ? times(player.currentTimeMs)(tl.open) : player.currentTimeMs);
  /** The time on each clock while the panel is at `ms`. */
  tl.whenAt = (ms) => {
    if (tl.isAll) return times(player.currentTimeMs);
    return tl.open ? times(tl.reached, { id: tl.open, ms }) : times(ms);
  };
  let tried = {};
  /** All changes that play, with the one that is being dragged as it would be. */
  tl.playing = () => {
    const { plays } = tl.main;
    if (!tl.moving) return plays;
    const own = tl.moving.cues;
    if (tried.own !== own || tried.plays !== plays) {
      const next = new Map(own.map((cue) => [cue.id, cue]));
      tried = { own, plays, all: plays.map((cue) => next.get(cue.id) ?? cue) };
    }
    return tried.all;
  };

  const load = () => {
    const data = isMain() ? tl.main : tl.data;
    player.cues = data?.cues ?? [];
    // The playhead can go past the end, because that is where the next effect may have to be.
    player.lengthMs = data ? spanOf(data) : 0;
  };
  /** Takes what was read of the note, and shows the part of it that is open. */
  tl.take = (main) => {
    tl.main = main;
    if (tl.open && !clipOf(tl.open)) {
      if (!tl.isAll) player.currentTimeMs = tl.reached;
      Object.assign(tl, { open: null, isAll: false });
    }
    tl.data = main && tl.open ? insideOf(main, tl.open) : main;
    load();
  };

  let isSwapping = false;
  function goTo(id) {
    if (id === tl.open || isSwapping) return false;
    isSwapping = true;
    tl.halt();
    tl.sounds.hush();
    const ms = tl.open ? tl.reached : player.currentTimeMs;
    Object.assign(tl, { open: id, reached: ms });
    tl.take(tl.main);
    // The group is at the same moment as before.
    player.currentTimeMs = id ? times(ms)(id) : ms;
    isSwapping = false;
    return true;
  }
  /** Opens the timeline that what is chosen is on. */
  tl.follow = () => {
    if (!tl.main || tl.main.days || !ctx.local.timelineOpen || ctx.show?.isOn()) return goTo(null);
    const item = chosen(ctx);
    if (!item) return false;
    const now = tl.chosenItem();
    // What is done to a group is on the timeline that the group itself is on.
    if (now?.isGroup) return goTo(clockFor(tl.main.groups, now.id));
    // What was joined with something outside can still have its effects in here.
    const isHere = tl.open && tl.data.cues.some((cue) => cue.target_node_id === item.id);
    return goTo(clockFor(tl.main.groups, item.id) ?? (isHere ? tl.open : null));
  };
  /** Shows the timeline of a group, or of the note for null, whatever is chosen. */
  tl.show = (id) => {
    if (goTo(id && clipOf(id) ? id : null)) tl.redraw();
  };
  tl.leave = () => goTo(null);
  /** Back to the timeline of the note, with the group chosen. */
  tl.toMain = () => {
    const { open } = tl;
    if (!open) return;
    goTo(null);
    choose(ctx, open);
    tl.paint();
  };

  /** Plays the whole note from where it was, while the panel stays on the group. */
  tl.playAll = () => {
    if (player.playing || tl.inner.turn) return void (tl.isAll ? tl.toggle() : tl.halt());
    const end = lengthOf(tl.main);
    tl.isAll = true;
    load();
    player.currentTimeMs = tl.reached >= end - 1 ? 0 : tl.reached;
    if (player.currentTimeMs === 0) tl.inner.forgetTurns();
    player.isCalm = tl.isCalm();
    tl.sounds.prime();
    tl.playTo(end, tl.main.unit === 'click' ? tl.main.moments.map((m) => m.at) : []);
  };
  /** Once that has stopped, both times are where they were then. */
  tl.settle = () => {
    if (!tl.isAll || player.playing || tl.inner.turn) return;
    const ms = tl.now();
    tl.reached = player.currentTimeMs;
    tl.isAll = false;
    load();
    player.currentTimeMs = ms;
  };

  tl.marks = createMarks(ctx, tl);
}

/** The play buttons on groups that play on a click. */
function createMarks(ctx, tl) {
  const { doc, ui } = ctx;
  const runs = new Map();
  const waiting = () =>
    (
      ctx.show?.isOn()
        ? ['moments', 'effects'].includes(ctx.show.how)
        : (ctx.local.timelineOpen || tl.isPressed) && !tl.open
    )
      ? (tl.main?.clips ?? []).filter((one) => one.how === 'press' && one.long > 0)
      : [];
  function end(id) {
    const run = runs.get(id);
    clearTimeout(run?.goesBack);
    runs.delete(id);
    run?.player.pause();
    run?.host.remove();
  }
  function runOf(clip) {
    if (runs.has(clip.id)) return runs.get(clip.id);
    const run = { player: new TimelinePlayer(), isOn: false, goesBack: null };
    run.host = ui.stageBody.appendChild(mk(doc, 'div', 'tk-tl-press is-inner is-group'));
    runs.set(clip.id, run);
    let wasPlaying = false;
    run.player.subscribe(() => {
      const { playing } = run.player;
      if (wasPlaying && !playing && run.player.currentTimeMs >= run.player.lengthMs - 1) {
        run.goesBack = setTimeout(() => leave(run), STAYS_MS);
      }
      wasPlaying = playing;
      tl.paint();
    });
    return run;
  }
  function leave(run) {
    clearTimeout(run.goesBack);
    run.isOn = false;
    if (run.player.playing) run.player.pause();
    run.player.currentTimeMs = 0;
    tl.paint();
  }
  function press(run) {
    clearTimeout(run.goesBack);
    if (run.player.playing) return run.player.pause();
    run.isOn = true;
    run.player.speed = tl.player.speed;
    run.player.play();
  }
  return {
    isOn: () => [...runs.values()].some((run) => run.isOn),
    /** How long each of them runs. */
    times: () => new Map([...runs].filter(([, run]) => run.isOn).map(([id, run]) => [id, run.player.currentTimeMs])),
    /** Puts the buttons where the groups are, and takes away those of others. */
    place() {
      const all = waiting();
      for (const id of runs.keys()) if (!all.some((one) => one.id === id)) end(id);
      for (const clip of all) {
        const at = groupBox(ui.stageBody, clip, placesOf);
        if (!at) {
          end(clip.id);
          continue;
        }
        const run = runOf(clip);
        run.player.lengthMs = clip.long;
        const [left, top, right, bottom] = at.box;
        const px = (n) => `${Math.round(n)}px`;
        Object.assign(run.host.style, { left: px(left), top: px(top), width: px(right - left), height: px(bottom - top) }); // prettier-ignore
        const { playing: isPlaying, currentTimeMs: ms } = run.player;
        const isPart = run.isOn && !isPlaying && ms < clip.long - 1;
        const state = `${titleOf(ctx, clip.id)} ${isPlaying} ${isPart}`;
        if (run.state === state) continue;
        run.state = state;
        drawPress(ctx, run.host, {
          key: `tl-mark-${clip.id}`,
          name: titleOf(ctx, clip.id),
          isPlaying,
          isPart,
          press: () => press(run),
          stop: () => leave(run),
        });
      }
    },
  };
}
