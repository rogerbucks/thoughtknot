// The top of the timeline panel with its buttons and the time, and the thin bar that stands there while it is closed (#3345).

import { barButton, icon, mk, panelButton } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';
import { allDays, dayWords } from './note-timeline-dates.js';
import { clock } from './note-timeline-fx.js';

/** A moment this near to the playhead has been reached. */
const NEAR = 20;

/** What the time says: seconds, or how many moments have been reached. */
export function timeWords({ unit, moments, days }, ms) {
  if (days) return dayWords(days, ms);
  if (unit !== 'click') return clock(ms, { tenths: true });
  return `${moments.filter((m) => m.at <= ms + NEAR).length} of ${moments.length}`;
}

export function renderHead(ctx, tl) {
  const { doc, screen } = ctx;
  const head = mk(doc, 'div', 'tk-tl-head');
  const button = (props) => barButton(doc, props);
  const isPlaying = tl.isRunning();
  const time = mk(doc, 'span', 'tk-tl-time', timeWords(tl.data, tl.now()));
  const sounds = panelButton(screen, doc, 'tl-sounds', 'sounds', { label: 'Sounds', text: 'Sound', iconName: 'sound' });
  const gear = panelButton(screen, doc, 'tl-set', 'timeline', { label: 'Timeline settings', iconName: 'options' });
  const addMoment = button({
    key: 'tl-add-moment',
    label: 'Add a moment at the playhead',
    text: 'Moment',
    iconName: 'add',
    run: () => tl.addMoment(),
  });
  // On clicks a sound runs on while the playhead waits, and Play goes on to the next moment.
  const isHeard = !isPlaying && tl.sounds.playing().length > 0;
  const pause = () => (tl.halt(), tl.redraw());
  const quiet = button({ key: 'tl-quiet', label: 'Pause the sound', iconName: 'pause', run: pause });
  head.append(
    button({ key: 'tl-back', label: 'Moment before', iconName: 'back', cls: 'tk-tl-wide', run: () => tl.step(-1) }),
    button({
      key: 'tl-play',
      label: isPlaying ? 'Pause' : 'Play',
      iconName: isPlaying ? 'pause' : 'play',
      cls: 'is-main',
      run: () => tl.toggle(),
    }),
    ...(isHeard ? [quiet] : []),
    button({ key: 'tl-next', label: 'Next moment', iconName: 'closed', cls: 'tk-tl-wide', run: () => tl.step(1) }),
    time,
    ...(tl.data.days ? [] : [addMoment, sounds]),
    mk(doc, 'span', 'tk-tl-gap'),
    gear,
    button({
      key: 'tl-details',
      label: tl.isDetails ? 'Back to the simple view' : 'Show every row and dot',
      text: 'Details',
      iconName: 'list',
      pressed: tl.isDetails,
      run: () => {
        tl.isDetails = !tl.isDetails;
        tl.redraw();
      },
    }),
    button({ key: 'tl-close', label: 'Close the timeline', iconName: 'close', run: () => tl.openPanel(false) }),
  );
  return head;
}

/** The thin bar that opens a closed timeline again. */
export function renderClosed(ctx, tl) {
  const { doc } = ctx;
  const bar = mk(doc, 'button', 'tk-tl-bar');
  bar.type = 'button';
  bar.dataset.k = 'tl-open';
  const { moments, days } = tl.data;
  const long = clock(lengthOf(tl.data));
  const count = moments.length === 1 ? '1 moment' : `${moments.length} moments`;
  bar.append(
    icon(doc, 'play'),
    mk(doc, 'b', '', 'Timeline'),
    mk(doc, 'span', 'tk-tl-hint', days ? allDays(days) : `${long} long, ${count}`),
  );
  bar.append(mk(doc, 'span', 'tk-tl-open', 'Open'));
  bar.onclick = () => tl.openPanel(true);
  return bar;
}
