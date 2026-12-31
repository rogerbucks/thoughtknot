// The rows of a timeline that hold something with a length of its own (#3345): a sound, and a note inside the note that has
// a timeline too.

import { mk } from './note-screen-menus.js';
import { lengthOf } from './note-timeline-data.js';
import { LANE, movable, percent } from './note-timeline-drag.js';
import { clock } from './note-timeline-fx.js';
import { nameOf, setInner } from './note-timeline-inner.js';
import { heardFor } from './note-timeline-sound.js';
import { setSound } from './note-timeline-sounds.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-timeline-clips', {
  sound: 'Sound {name}, {from} to {to}',
  inner: 'Timeline of {title}, {how}, from {from}',
  drag: '{name}. Drag to move it',
});

export function renderSoundRow(ctx, tl, sound, span) {
  const { doc } = ctx;
  const row = mk(doc, 'div', 'tk-tl-item is-sound');
  const line = mk(doc, 'div', 'tk-tl-line');
  line.style.height = `${LANE}px`;
  const bar = mk(doc, 'button', `tk-tl-effect${sound.isOff ? ' is-off' : ''}`);
  bar.type = 'button';
  bar.dataset.k = `tl-s-${sound.id}`;
  bar.dataset.effect = sound.kind;
  bar.append(mk(doc, 'span', '', sound.name));
  const end = sound.at + heardFor(sound);
  bar.setAttribute('aria-label', say('sound', { name: sound.name, from: clock(sound.at), to: clock(end) }));
  bar.title = say('drag', { name: sound.name });
  Object.assign(bar.style, { left: percent(sound.at, span), top: '3px' });
  // On clicks it can run on past the end of the ruler.
  bar.style.width = percent(Math.min(heardFor(sound), Math.max(0, span - sound.at)), span);
  movable(ctx, tl, bar, {
    at: sound.at,
    room: { least: -sound.at, most: Infinity },
    save: (by) => setSound(tl, sound.id, ({ at }) => ({ at: Math.max(0, at + by) })),
    press: () => {
      tl.jump(sound.at);
      tl.openSound = sound.id;
      ctx.screen.fill.sounds();
      ctx.screen.panels.open('sounds', bar);
    },
  });
  line.append(bar);
  row.append(mk(doc, 'span', 'tk-tl-name', sound.name), line);
  return row;
}

/** A note inside the note, where its own timeline plays. Drag it to begin at another time. */
export function renderInnerRow(ctx, tl, one, span) {
  const { doc } = ctx;
  const row = mk(doc, 'div', 'tk-tl-item is-inner');
  const line = mk(doc, 'div', 'tk-tl-line');
  line.style.height = `${LANE}px`;
  const bar = mk(doc, 'button', 'tk-tl-effect');
  bar.type = 'button';
  bar.dataset.k = `tl-n-${one.id}`;
  bar.dataset.effect = 'inner';
  const name = nameOf(one.how);
  bar.append(mk(doc, 'span', '', name));
  // One that repeats goes on for as long as this timeline.
  const end = one.how === 'loop' ? Math.max(lengthOf(tl.data), one.at) : one.at + one.long;
  bar.setAttribute('aria-label', say('inner', { title: one.title, how: name, from: clock(one.at) }));
  bar.title = say('drag', { name });
  const room = Math.max(0, span - one.at);
  Object.assign(bar.style, {
    left: percent(one.at, span),
    top: '3px',
    width: percent(Math.min(end - one.at, room), span),
  });
  movable(ctx, tl, bar, {
    at: one.at,
    room: { least: -one.at, most: Infinity },
    // From where it is by then, because a key that is held saves many times.
    save: (by) => setInner(tl, one.id, (was) => ({ at: Math.max(0, (was.at ?? one.at) + by) })),
    press: () => {
      ctx.selectItem?.(one.id);
      tl.jump(one.at);
      tl.redraw();
    },
  });
  line.append(bar);
  row.append(mk(doc, 'span', 'tk-tl-name', one.title), line);
  return row;
}
