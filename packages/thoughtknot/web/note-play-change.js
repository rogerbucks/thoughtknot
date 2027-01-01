// "Play it", beside a movement in the review and the history (#3457): the note plays that one movement, as it is now. It is
// the same as showing one effect from the timeline, so nothing is changed or saved.

import { clockOf } from './group-clocks.js';
import { barButton } from './note-screen-menus.js';
import { letGoOfInk } from './note-screen-ink-pick.js';
import { wordsFor } from './words.js';

const say = wordsFor('playChange', {
  gone: 'This movement could not be played. Open the note to see its timeline.',
  onDates: 'This timeline runs on dates now, so one movement in it cannot be played.',
  play: 'Play it',
  playNamed: 'Play it: {title}',
});

/** On a screen this narrow, the window with the change covers the note. */
const NARROW = 700;
const [TRIES, WAIT_MS] = [60, 50];

async function ready(ctx, note) {
  const { local, timeline: tl } = ctx;
  if (local.activeContainerId !== note) await ctx.openNote(note);
  for (let i = 0; i < TRIES; i += 1) {
    if (tl.noteId === note && tl.data) return true;
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
  return false;
}

async function play(ctx, { play: { note, see }, now }) {
  const { hostEl, screen, timeline: tl } = ctx;
  if (!(await ready(ctx, note))) return void ctx.setStatus(say('gone'));
  if (tl.data.days) return void ctx.setStatus(say('onDates'));
  if (hostEl.clientWidth <= NARROW) screen.panels.close();
  // With the timeline closed, the note looks as it always does and nothing would move.
  if (!ctx.local.timelineOpen) tl.openPanel(true);
  // What is in a group can run on the time of that group. Nothing that is chosen may take the panel elsewhere then.
  const clock = clockOf({ props: now.props ?? {} });
  if (clock !== tl.open) {
    ctx.selectItem?.(null);
    letGoOfInk(ctx);
  }
  tl.show(clock);
  tl.jump(now.at, { see: { see } });
  tl.play(now.end);
}

/** The button, or nothing when the movement is not in the note like this any more. */
export function playButton(ctx, one, number) {
  if (!one.play || !one.now || !ctx.timeline) return [];
  const label = one.title ? say('playNamed', { title: one.title }) : say('play');
  return [barButton(ctx.doc, { key: `look-play-${number}`, label, text: say('play'), run: () => void play(ctx, one) })];
}
