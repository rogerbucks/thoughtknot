// The settings of a timeline (#3345): what the playhead runs on, what plays it, how fast, and taking the timeline off.

import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { STARTS, UNITS } from './note-timeline-data.js';
import { PLAYBACK_SPEEDS } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTimelineSettings', {
  playheadRuns: 'The playhead runs on',
  plays: 'It plays',
  sec: 'Seconds',
  secHint: 'plays straight through',
  click: 'Clicks',
  clickHint: 'stops at each moment and waits for you',
  date: 'Real dates',
  dateHint: 'shows the note as it stands on any day',
  bar: 'From the timeline',
  barHint: 'nothing is shown on the note',
  press: 'On a click',
  pressHint: 'a play button stands on the note',
  timelineTakenOff: 'Timeline taken off.',
  noteStays: 'the note stays as it is',
  speed: 'Speed',
  takeTimelineOff: 'Take the timeline off',
});

export function fillSettings(ctx, tl) {
  const { doc, screen, local } = ctx;
  const body = screen.body.timeline;
  body.textContent = '';
  if (!tl.data) return;
  body.append(menuHeading(doc, say('playheadRuns')));
  for (const unit of UNITS) {
    const run = () => void tl.change(() => ({ set: { unit } }));
    body.append(
      menuRow(doc, {
        key: `tl-unit-${unit}`,
        label: say(unit),
        hint: say(`${unit}Hint`),
        checked: tl.data.unit === unit,
        run,
      }),
    );
  }
  body.append(menuHeading(doc, say('plays')));
  for (const starts of STARTS) {
    const run = () => void tl.change(() => ({ set: { starts } }));
    body.append(
      menuRow(doc, {
        key: `tl-starts-${starts}`,
        label: say(starts),
        hint: say(`${starts}Hint`),
        checked: tl.data.starts === starts,
        run,
      }),
    );
  }
  const speeds = mk(doc, 'div', 'tk-nm-seg');
  for (const speed of PLAYBACK_SPEEDS) {
    const run = () => {
      tl.player.setSpeed(speed);
      fillSettings(ctx, tl);
    };
    speeds.append(
      menuRow(doc, { key: `tl-speed-${speed}`, label: `${speed}×`, checked: tl.player.speed === speed, run }),
    );
  }
  const off = () =>
    screen.run(async () => {
      local.timelineOpen = false;
      await tl.change((now) => now && { remove: true }, say('timelineTakenOff'));
    });
  const hint = say('noteStays');
  body.append(
    menuHeading(doc, say('speed')),
    speeds,
    menuRow(doc, { key: 'tl-remove', label: say('takeTimelineOff'), hint, run: off }),
  );
}
