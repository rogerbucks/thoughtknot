// A timeline that plays on a click (#3588). Where the user chose that, a round play button stands on the note while the
// panel is closed. It plays on the note itself, and then the note looks as it always does.

import { barButton } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-timeline-press', {
  play: 'Play',
  playIt: 'Play {name}',
  playOn: 'Play on',
  pause: 'Pause {name}',
  stop: 'Stop',
  stopIt: 'Stop {name}',
  timeline: 'Timeline',
});

/** How long the last look stays before the note is itself again. */
export const STAYS_MS = 1500;

/** Not while a note inside still has its turn, also when that one is paused. */
const isAtEnd = (tl) => !tl.inner.turn && tl.now() >= lengthOf(tl.data) - 1;
/** A turn of a note inside takes no time of this timeline, and it is something to play. */
const canPlay = ({ data, inner }) => lengthOf(data) > 0 || inner.turns().length > 0;

/** Whether the button belongs on the note as it is now. */
const isWanted = ({ local, show, timeline: tl }) =>
  Boolean(tl.data?.starts === 'press' && !local.timelineOpen && !show?.isOn() && canPlay(tl));

/** Nothing that happens on the button is about what is under it. */
function keepToItself(host) {
  for (const type of ['pointerdown', 'dblclick', 'keydown', 'contextmenu'])
    host.addEventListener(type, (ev) => ev.stopPropagation());
}

/**
 * Play, Pause and Stop on a note. The same buttons stay, so that they keep the focus and a second click finds them.
 * `isPart` says that it was stopped on the way, and then it can go on or be left.
 */
export function drawPress({ doc }, host, { key, name, isPlaying, isPart, canStop = isPart, press, stop: leave }) {
  if (!host.firstChild) {
    keepToItself(host);
    host.append(
      barButton(doc, { key, label: say('play'), iconName: 'play', cls: 'tk-tl-press-play', run: () => host.press() }),
      barButton(doc, { key: `${key}-hold`, label: say('pause', { name }), iconName: 'pause', run: () => host.press() }),
      barButton(doc, {
        key: `${key}-stop`,
        label: say('stopIt', { name }),
        text: say('stop'),
        run: () => host.leave(),
      }),
    );
  }
  Object.assign(host, { press, leave });
  const [play, hold, stop] = host.children;
  const had = [play, hold, stop].includes(doc.activeElement);
  host.classList.toggle('is-playing', isPlaying);
  const now = isPlaying ? hold : play;
  now.hidden = false;
  // The focus goes over before the one that has it is hidden, or it would be lost.
  if (had && doc.activeElement !== now && (doc.activeElement !== stop || !canStop)) now.focus?.();
  (isPlaying ? play : hold).hidden = true;
  stop.hidden = !canStop;
  play.title = isPart ? say('playOn') : say('playIt', { name });
  play.setAttribute('aria-label', play.title);
}

/** Forgets a play on the note, so that nothing of it stays on the items. Resolves to whether there was one. */
export function endPress(ctx) {
  const { timeline: tl } = ctx;
  clearTimeout(tl.goesBack);
  if (!tl.isPressed) return false;
  tl.isPressed = false;
  tl.halt();
  tl.sounds.hush();
  tl.inner.forgetTurns();
  tl.player.seek(0);
  tl.seen = null;
  return true;
}

function press(ctx) {
  const { timeline: tl } = ctx;
  clearTimeout(tl.goesBack);
  // The panel can have left the playhead anywhere, and Play on the note is about all of it.
  if (!tl.isPressed) tl.jump(0);
  tl.isPressed = true;
  tl.toggle();
}

function leave(ctx) {
  if (!endPress(ctx)) return;
  ctx.timeline.paint();
  showPress(ctx);
}

/** Draws the button of the open note, or takes it away. Called each time the panel would be drawn. */
export function showPress(ctx) {
  const { ui, timeline: tl } = ctx;
  if (!isWanted(ctx)) endPress(ctx);
  const host = ui.pressHost;
  host.hidden = !isWanted(ctx);
  if (host.hidden) return;
  const isPlaying = tl.isRunning();
  const isPart = Boolean(tl.isPressed && !isPlaying && !isAtEnd(tl));
  // On clicks a sound runs on after the end, and it can be stopped until it is over.
  const isHeard = () => tl.isPressed && tl.sounds.playing().length > 0;
  const canStop = isPart || (!isPlaying && isHeard());
  const name = tl.data.track.name || say('timeline');
  drawPress(ctx, host, {
    key: 'tl-press',
    name,
    isPlaying,
    isPart,
    canStop,
    press: () => press(ctx),
    stop: () => leave(ctx),
  });
  clearTimeout(tl.goesBack);
  if (tl.isPressed && !isPlaying && isAtEnd(tl)) {
    const end = () => (isHeard() ? (tl.goesBack = setTimeout(end, STAYS_MS)) : leave(ctx));
    tl.goesBack = setTimeout(end, STAYS_MS);
  }
}

/** Keeps the round buttons above the panel. */
export function liftButtons({ ui, hostEl }) {
  const bottomOf = (el) => el.getBoundingClientRect?.().bottom ?? 0;
  const lift = () => {
    hostEl.style.setProperty?.('--tk-foot', `${ui.timelineHost.offsetHeight || 0}px`);
    // On a phone there is a row of buttons under it.
    const under = ui.timelineHost.offsetHeight ? bottomOf(hostEl) - bottomOf(ui.timelineHost) : 0;
    hostEl.style.setProperty?.('--tl-under', `${Math.max(0, Math.round(under))}px`);
  };
  lift();
  if (ui.timelineSize || typeof ResizeObserver !== 'function') return;
  ui.timelineSize = new ResizeObserver(lift);
  for (const el of [ui.timelineHost, ui.phoneBar, hostEl]) if (el) ui.timelineSize.observe(el);
}
