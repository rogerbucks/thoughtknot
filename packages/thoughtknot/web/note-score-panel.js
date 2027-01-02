// "Show me why" for a score (#3930): what a percentage was worked out from, in words, with each thing that counted. It opens
// with a press on the score. Each part can be pressed in turn, down to the values that somebody typed.

import { untitled } from './common-words.js';
import { inWords, noteOf } from './note-fields-data.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { SCORE, kindWithFacts } from './record-facts.js';
import { isFilled, scoresIn } from './record-scores.js';
import { wordsFor } from './words.js';

const say = wordsFor('scorePanel', {
  none: 'No score yet',
  done: 'It is marked as done, so it is all there.',
  progress: 'This is its own progress.',
  average: 'This is the average of what is part of it. Each part counts the same.',
  nothing: 'Nothing that is part of it has a score yet. Link a goal to it, and fill in the progress of that goal.',
  nothingGoal: 'Fill in its progress to give it a score.',
  fromStart: 'This is how far it has come from where it started to where it has to be.',
  toGoal: 'This is how much there is now of what there has to be.',
  within: 'It is within the most that it can be.',
  reached: 'It is at the least that it has to be, or over it.',
  over: 'It is over the most that it can be, so the score goes down.',
  sameStart: 'It started where it has to be, so there is no way to go.',
  noNumbers: 'It needs one number for now, and one for what it has to be.',
  units: 'The numbers are not in the same unit, so they can not be compared.',
  start: 'Started at',
  now: 'Now',
  goal: 'Has to be',
  empty: 'Not filled in',
  parts: 'Made up of',
  left: {
    one: '{count} part has no score, so it does not count.',
    other: '{count} parts have no score, so they do not count.',
  },
  gone: 'That is no longer there.',
  hasNone: 'Only goals, outcomes and targets have a score.',
  back: 'Back to {name}',
});

const percent = (ctx, value) => {
  const field = ctx.local.fields.find((one) => one.id === SCORE) ?? { kind: 'percent', settings: {} };
  return value === null ? say('none') : inWords(field, value);
};

/** Draws one score. `way` holds the ones that the user came through. */
function draw(ctx, id, way) {
  const { doc, local, screen } = ctx;
  const body = screen.body.score;
  const node = noteOf(ctx, id);
  const score = scoresIn(local).get(id);
  body.textContent = '';
  if (!node || !score) return void body.append(mk(doc, 'p', 'tk-nm-note', say(node ? 'hasNone' : 'gone')));
  const nameOf = (one) => noteOf(ctx, one)?.title || untitled();
  const how =
    score.how === 'nothing' && !score.parts?.length && kindWithFacts(node) === 'goals' ? 'nothingGoal' : score.how;
  body.append(
    menuHeading(doc, nameOf(id)),
    mk(doc, 'p', 'tk-score-now', percent(ctx, score.value)),
    mk(doc, 'p', 'tk-nm-note', say(how)),
  );
  if (score.used) {
    const list = mk(doc, 'dl', 'tk-score-used');
    for (const key of ['start', 'now', 'goal'])
      list.append(
        mk(doc, 'dt', '', say(key)),
        mk(doc, 'dd', '', isFilled(score.used[key]) ? String(score.used[key]) : say('empty')),
      );
    body.append(list);
  }
  const go = (to, next) => () => {
    draw(ctx, to, next);
    body.querySelector('button')?.focus();
  };
  if (score.parts?.length > 0) {
    body.append(menuHeading(doc, say('parts')));
    for (const one of score.parts)
      body.append(
        menuRow(doc, {
          ...{ key: `score-of-${one.id}`, label: nameOf(one.id), hint: percent(ctx, one.value) },
          run: go(one.id, [...way, id]),
        }),
      );
    const count = score.parts.filter((one) => one.value === null).length;
    if (count > 0 && score.value !== null) body.append(mk(doc, 'p', 'tk-nm-note', say('left', { count })));
  }
  const from = way.at(-1);
  if (from)
    body.append(menuRow(doc, { key: 'score-back', label: say('back', { name: nameOf(from) }), run: go(from, way.slice(0, -1)) })); // prettier-ignore
}

export function openScore(ctx, id, button) {
  draw(ctx, id, []);
  ctx.screen.panels.open('score', button);
}
