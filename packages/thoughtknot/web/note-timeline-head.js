// The top of the timeline panel with its buttons and the time, and the thin bar that stands there while it is closed (#3345).

import { barButton, icon, mk, panelButton } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';
import { allDays, dayWords } from './note-timeline-dates.js';
import { clock } from './note-timeline-fx.js';
import { titleOf } from './note-timeline-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-timeline-head', {
  reached: '{now} of {all}',
  sounds: 'Sounds',
  sound: 'Sound',
  settings: 'Timeline settings',
  addMoment: 'Add a moment at the playhead',
  moment: 'Moment',
  quiet: 'Pause the sound',
  back: 'Moment before',
  next: 'Next moment',
  pause: 'Pause',
  play: 'Play',
  simple: 'Back to the simple view',
  detailed: 'Show every row and dot',
  details: 'Details',
  close: 'Close the timeline',
  timeline: 'Timeline',
  long: '{time} long, {moments}',
  moments: { one: '{count} moment', other: '{count} moments' },
  open: 'Open',
  main: 'Main',
  mainLong: 'Back to the timeline of the note',
  group: 'Timeline of {title}',
  playGroup: 'Play only this group',
  all: 'Play all',
  allLong: 'Play the whole note from where it was',
});

/** A moment this near to the playhead has been reached. */
const NEAR = 20;

/** What the time says: seconds, or how many moments have been reached. */
export function timeWords({ unit, moments, days }, ms) {
  if (days) return dayWords(days, ms);
  if (unit !== 'click') return clock(ms, { tenths: true });
  return say('reached', { now: moments.filter((m) => m.at <= ms + NEAR).length, all: moments.length });
}

export function renderHead(ctx, tl) {
  const { doc, screen } = ctx;
  const head = mk(doc, 'div', 'tk-tl-head');
  const button = (props) => barButton(doc, props);
  const isPlaying = tl.isRunning() && !tl.isAll;
  const details = () =>
    button({
      key: 'tl-details',
      label: tl.isDetails ? say('simple') : say('detailed'),
      text: say('details'),
      iconName: 'list',
      pressed: tl.isDetails,
      run: () => {
        tl.isDetails = !tl.isDetails;
        tl.redraw();
      },
    });
  const close = () =>
    button({ key: 'tl-close', label: say('close'), iconName: 'close', run: () => tl.openPanel(false) });
  const time = mk(doc, 'span', 'tk-tl-time', timeWords(tl.data, tl.now()));
  const sounds = panelButton(screen, doc, 'tl-sounds', 'sounds', {
    label: say('sounds'),
    text: say('sound'),
    iconName: 'sound',
  });
  const gear = panelButton(screen, doc, 'tl-set', 'timeline', { label: say('settings'), iconName: 'options' });
  const addMoment = button({
    key: 'tl-add-moment',
    label: say('addMoment'),
    text: say('moment'),
    iconName: 'add',
    run: () => tl.addMoment(),
  });
  // On clicks a sound runs on while the playhead waits, and Play goes on to the next moment.
  const isHeard = !isPlaying && tl.sounds.playing().length > 0;
  const pause = () => (tl.halt(), tl.redraw());
  const quiet = button({ key: 'tl-quiet', label: say('quiet'), iconName: 'pause', run: pause });
  if (tl.open) {
    // Only this group: what is about the note is one press away, on its own timeline.
    const title = titleOf(ctx, tl.open);
    const isAll = tl.isRunning() && tl.isAll;
    const words = isAll ? { label: say('pause'), text: say('pause') } : { label: say('allLong'), text: say('all') };
    head.classList.add('is-group');
    head.setAttribute('role', 'group');
    head.setAttribute('aria-label', say('group', { title }));
    head.append(
      button({ key: 'tl-main', label: say('mainLong'), text: say('main'), iconName: 'back', run: () => tl.toMain() }),
      mk(doc, 'b', 'tk-tl-of', title),
      button({
        key: 'tl-play',
        label: isPlaying ? say('pause') : say('playGroup'),
        iconName: isPlaying ? 'pause' : 'play',
        cls: 'is-main',
        run: () => tl.toggle(),
      }),
      button({ key: 'tl-play-all', ...words, run: () => tl.playAll() }),
      time,
      mk(doc, 'span', 'tk-tl-gap'),
      details(),
      close(),
    );
    return head;
  }
  head.append(
    button({ key: 'tl-back', label: say('back'), iconName: 'back', cls: 'tk-tl-wide', run: () => tl.step(-1) }),
    button({
      key: 'tl-play',
      label: isPlaying ? say('pause') : say('play'),
      iconName: isPlaying ? 'pause' : 'play',
      cls: 'is-main',
      run: () => tl.toggle(),
    }),
    ...(isHeard ? [quiet] : []),
    button({ key: 'tl-next', label: say('next'), iconName: 'closed', cls: 'tk-tl-wide', run: () => tl.step(1) }),
    time,
    ...(tl.data.days ? [] : [addMoment, sounds]),
    mk(doc, 'span', 'tk-tl-gap'),
    gear,
    details(),
    close(),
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
  const count = say('moments', { count: moments.length });
  bar.append(
    icon(doc, 'play'),
    mk(doc, 'b', '', say('timeline')),
    mk(doc, 'span', 'tk-tl-hint', days ? allDays(days) : say('long', { time: long, moments: count })),
  );
  bar.append(mk(doc, 'span', 'tk-tl-open', say('open')));
  bar.onclick = () => tl.openPanel(true);
  return bar;
}
