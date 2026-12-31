// A timeline that plays on a click (#3588). Where the user chose that, a round play button stands on the note while the
// panel is closed. It plays on the note itself, and then the note looks as it always does.

import { barButton } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';

/** How long the last look stays before the note is itself again. */
const STAYS_MS = 1500;

const isAtEnd = (tl) => tl.now() >= lengthOf(tl.data) - 1;

/** Whether the button belongs on the note as it is now. */
const isWanted = ({ local, show, timeline: tl }) =>
  Boolean(tl.data?.starts === 'press' && !local.timelineOpen && !show?.isOn() && lengthOf(tl.data) > 0);

/** Forgets a play on the note, so that nothing of it stays on the items. Resolves to whether there was one. */
export function endPress(ctx) {
  const { timeline: tl } = ctx;
  clearTimeout(tl.goesBack);
  if (!tl.isPressed) return false;
  tl.isPressed = false;
  tl.halt();
  tl.sounds.hush();
  tl.player.seek(0);
  tl.seen = null;
  return true;
}

function press(ctx) {
  const { timeline: tl } = ctx;
  clearTimeout(tl.goesBack);
  // The panel can have left the playhead anywhere, and Play on the note is about all of it.
  if (!tl.isPressed) tl.player.seek(0);
  tl.isPressed = true;
  tl.toggle();
}

/** Draws the button, or takes it away. Called each time the panel would be drawn. */
export function showPress(ctx, { stays = STAYS_MS } = {}) {
  const { doc, ui, timeline: tl } = ctx;
  if (!isWanted(ctx)) endPress(ctx);
  const host = ui.pressHost;
  const isPlaying = tl.player.playing;
  host.hidden = !isWanted(ctx);
  // The same button stays, so that it keeps the focus and a second click finds it.
  if (!host.hidden && !host.firstChild) {
    const play = barButton(doc, { key: 'tl-press', label: 'Play', iconName: 'play', run: () => press(ctx) });
    const hold = barButton(doc, { key: 'tl-press-hold', label: 'Pause', iconName: 'pause', run: () => press(ctx) });
    const stop = barButton(doc, { key: 'tl-press-stop', label: 'Stop', text: 'Stop', run: () => leave(ctx) });
    host.append(play, hold, stop);
  }
  if (host.hidden) return;
  const [play, hold, stop] = host.children;
  const had = [play, hold, stop].includes(doc.activeElement);
  const isPart = Boolean(tl.isPressed && !isPlaying && !isAtEnd(tl));
  // On clicks a sound runs on after the end, and it can be stopped until it is over.
  const isHeard = () => tl.isPressed && tl.sounds.playing().length > 0;
  const canStop = isPart || (!isPlaying && isHeard());
  host.classList.toggle('is-playing', isPlaying);
  const now = isPlaying ? hold : play;
  now.hidden = false;
  // The focus goes over before the one that has it is hidden, or it would be lost.
  if (had && doc.activeElement !== now && (doc.activeElement !== stop || !canStop)) now.focus?.();
  (isPlaying ? play : hold).hidden = true;
  stop.hidden = !canStop;
  const label = isPart ? 'Play on' : `Play ${tl.data.track.name || 'Timeline'}`;
  play.setAttribute('aria-label', label);
  play.title = label;
  clearTimeout(tl.goesBack);
  if (tl.isPressed && !isPlaying && isAtEnd(tl)) {
    const end = () => (isHeard() ? (tl.goesBack = setTimeout(end, stays)) : leave(ctx));
    tl.goesBack = setTimeout(end, stays);
  }
}

function leave(ctx) {
  if (!endPress(ctx)) return;
  ctx.timeline.paint();
  showPress(ctx);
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
