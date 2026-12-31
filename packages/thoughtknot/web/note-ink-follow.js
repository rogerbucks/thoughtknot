// Whether an effect on ink starts at a time, with another effect or after one (#3402), in its settings.

import { FOLLOWS } from './ink-effect.js';
import { canFollow, follows, leadOf, leaderOf, startBy } from './ink-follow.js';
import { mk } from './note-screen-menus.js';
import { effectsIn } from './note-timeline-data.js';
import { clock, nameOfEffect } from './note-timeline-fx.js';
import { titleOf } from './note-timeline-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-follow', {
  starts: 'Starts',
  time: 'At a time',
  with: 'With another effect',
  after: 'After another effect',
  which: 'Which effect',
  one: '{time} {name}, {title}',
});

function choice(doc, { key, label, options, value, change }) {
  const el = mk(doc, 'label', 'tk-tl-label', `${label} `);
  const list = mk(doc, 'select', 'tk-tl-select');
  list.dataset.k = key;
  for (const [id, text] of options) {
    const option = mk(doc, 'option', '', text);
    option.value = id;
    list.append(option);
  }
  list.value = value;
  list.onchange = () => change(list.value);
  el.append(list);
  return el;
}

/** Nothing when there is no other effect to follow. */
export function renderStart(ctx, tl, cue) {
  const { doc } = ctx;
  const effects = effectsIn(tl.data.cues);
  const own = effects.find((one) => one.cues.some((c) => c.id === cue.id));
  const others = own ? canFollow(effects, own) : [];
  if (others.length === 0) return [];
  const its = leaderOf(effects, own);
  const leader = its && others.includes(its.leader) ? its.leader : null;
  const how = leader ? its.how : 'time';
  /** It is about the whole effect, whichever part of it is open. */
  const follow = (id, by) =>
    void tl.change((now) => {
      const all = effectsIn(now.cues);
      const [mine, other] = [own.id, id].map((one) => all.find((effect) => effect.id === one));
      if (!mine || (id && !other)) return null;
      return { cues: { update: follows(mine, other ?? null, by) } };
    });
  /** The one that it is nearest to already, so that it moves the least. */
  const nearest = (by) => {
    const far = (one) => Math.abs(startBy(leadOf(one, by), by) - own.at);
    return others.reduce((best, one) => (far(one) < far(best) ? one : best));
  };
  const start = choice(doc, {
    key: 'tl-ink-starts',
    label: say('starts'),
    options: ['time', ...FOLLOWS].map((one) => [one, say(one)]),
    value: how,
    change: (by) => follow(by === 'time' ? null : (leader ?? nearest(by)).id, by),
  });
  if (!leader) return [start];
  const which = choice(doc, {
    key: 'tl-ink-which',
    label: say('which'),
    options: others.map((one) => {
      const words = { time: clock(one.at), name: nameOfEffect(one), title: titleOf(ctx, one.target) };
      return [one.id, say('one', words)];
    }),
    value: leader.id,
    change: (id) => follow(id, how),
  });
  return [start, which];
}
