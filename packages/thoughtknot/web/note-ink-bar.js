// What is in the bar of an effect on ink, over its settings (#3402): choosing one to change, putting more in, taking them
// apart, joining bars, and playing only this one.

import { NAME_OF, addTo, joinBars, joinable, missingIn, onlyThis, splitBar, stretch } from './ink-bars.js';
import { barButton, menuRow, mk } from './note-screen-menus.js';
import { effectsIn } from './note-timeline-data.js';
import { countLines } from './note-timeline-ink.js';
import { clock, effectName, makeEffect, nameOfEffect } from './note-timeline-fx.js';
import { linesOfEffect } from './note-ink-parts.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-bar', {
  madeOf: 'What this effect is made of',
  add: '+ {name}',
  addLong: 'Add {name} to this effect',
  play: 'Play this',
  playLong: 'Play only this effect',
  shorter: 'Make all of it shorter',
  longer: 'Make all of it longer',
  all: 'all takes {seconds} s',
  only: 'Only {name}',
  onlyLong: 'Keep only {name}, and take the others out',
  split: 'Split apart',
  splitLong: 'Give each of these an effect of its own, at the same time as now',
  join: 'Join with {name}',
  joinLong: 'Join with {name} at {time}, so that they move together',
  kept: 'Only {name} is left.',
  isSplit: 'Split apart.',
  joined: 'Joined with {name}.',
});
const STEP = 100;
const nameOf = (cue) => effectName(NAME_OF[cue.props.ink.kind]);

/** Rows for one effect on ink, with `cue` the part of it that is chosen. */
export function renderInkBar(ctx, tl, effect, cue) {
  const { doc } = ctx;
  if (!effect.cues.every((one) => NAME_OF[one.props.ink?.kind])) return [];
  const isSeveral = effect.cues.length > 1;
  /** Changes the bar as it is by then. */
  const save = (make, message = null) =>
    tl.change((now) => {
      const all = effectsIn(now.cues);
      const own = all.find((one) => one.id === effect.id);
      const cues = own && make(own, all, now);
      return cues ? { cues } : null;
    }, message);

  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('madeOf'));
  for (const [i, one] of isSeveral ? effect.cues.entries() : []) {
    const run = () => tl.pick({ kind: 'cue', id: one.id });
    seg.append(menuRow(doc, { key: `tl-of-${i}`, label: nameOf(one), checked: one.id === cue.id, run }));
  }
  const lines = linesOfEffect(ctx, effect)?.length || countLines(ctx, effect.target);
  const adds = missingIn(effect).map((kind) => {
    const name = effectName(NAME_OF[kind]);
    const run = async () => {
      const before = new Set(effect.cues.map((one) => one.id));
      const add = (own, _all, now) => addTo(own, makeEffect(now, NAME_OF[kind], own.target, own.at, lines)[0]);
      if (!(await save(add))) return;
      const made = effectsIn(tl.data.cues).find((one) => one.id === effect.id);
      const fresh = made?.cues.find((one) => !before.has(one.id));
      if (fresh) tl.pick({ kind: 'cue', id: fresh.id });
    };
    return barButton(doc, { key: `tl-put-${kind}`, label: say('addLong', { name }), text: say('add', { name }), run });
  });

  const play = () => {
    tl.jump(effect.at);
    tl.play(effect.end);
  };
  const tools = [barButton(doc, { key: 'tl-bar-play', label: say('playLong'), text: say('play'), iconName: 'play', run: play })]; // prettier-ignore
  if (isSeveral) {
    const name = nameOf(cue);
    const longer = (by) => () => void save((own) => stretch(own, by));
    const seconds = Number(((effect.end - effect.at) / 1000).toFixed(1));
    const only = () => void save((own) => onlyThis(own, cue.id), say('kept', { name }));
    tools.push(
      barButton(doc, { key: 'tl-bar-shorter', label: say('shorter'), text: '−', run: longer(-STEP) }),
      mk(doc, 'span', 'tk-tl-label', say('all', { seconds })),
      barButton(doc, { key: 'tl-bar-longer', label: say('longer'), text: '+', run: longer(STEP) }),
      barButton(doc, { key: 'tl-bar-split', label: say('splitLong'), text: say('split'), run: () => void save(splitBar, say('isSplit')) }), // prettier-ignore
      barButton(doc, { key: 'tl-bar-only', label: say('onlyLong', { name }), text: say('only', { name }), run: only }),
    );
  }
  for (const other of joinable(effectsIn(tl.data.cues), effect)) {
    const name = nameOfEffect(other);
    const join = (own, all) => {
      const its = all.find((one) => one.id === other.id);
      return its && joinBars(own, its);
    };
    const words = { label: say('joinLong', { name, time: clock(other.at) }), text: say('join', { name }) };
    const run = () => void save(join, say('joined', { name }));
    tools.push(barButton(doc, { key: `tl-join-${other.id}`, ...words, run }));
  }
  return [[...(isSeveral ? [seg] : []), ...adds], tools].map((parts) => {
    const row = mk(doc, 'div', 'tk-tl-part');
    row.append(...parts);
    return row;
  });
}
