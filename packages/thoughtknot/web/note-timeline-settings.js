// The settings of a timeline (#3345): what the playhead runs on, what plays it, how fast, and taking the timeline off.

import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { STARTS, UNITS } from './note-timeline-data.js';
import { PLAYBACK_SPEEDS } from './timeline-engine.js';

export function fillSettings(ctx, tl) {
  const { doc, screen, local } = ctx;
  const body = screen.body.timeline;
  body.textContent = '';
  if (!tl.data) return;
  body.append(menuHeading(doc, 'The playhead runs on'));
  for (const [unit, label, hint] of UNITS) {
    const run = () => void tl.change(() => ({ set: { unit } }));
    body.append(menuRow(doc, { key: `tl-unit-${unit}`, label, hint, checked: tl.data.unit === unit, run }));
  }
  body.append(menuHeading(doc, 'It plays'));
  for (const [starts, label, hint] of STARTS) {
    const run = () => void tl.change(() => ({ set: { starts } }));
    body.append(menuRow(doc, { key: `tl-starts-${starts}`, label, hint, checked: tl.data.starts === starts, run }));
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
      await tl.change((now) => now && { remove: true }, 'Timeline taken off.');
    });
  const hint = 'the note stays as it is';
  body.append(
    menuHeading(doc, 'Speed'),
    speeds,
    menuRow(doc, { key: 'tl-remove', label: 'Take the timeline off', hint, run: off }),
  );
}
