// What changed in a note since a place was frozen on a dated copy of it (#3457). The user sees the changes that matter
// first, and then does one of two things: update the place, or stay, which is remembered until there is another change.

import { freezePlace } from './note-embed-put.js';
import { drawParts, whoMade } from './note-history.js';
import { drawKnown, openReview } from './note-review.js';
import { barButton, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { wordsFor } from './words.js';

const say = wordsFor('since', {
  added: 'Added: {title}',
  changed: { one: '{count} change since {when}', other: '{count} changes since {when}' },
  cut: 'Only the first {shown} are shown here. The update holds them all.',
  failed: 'The changes could not be read: {why}',
  loading: 'Looking for what changed.',
  more: 'Show all {count}',
  nothing: 'Nothing changed since {when}.',
  onlyRest: { one: '{count} small change since {when}', other: '{count} small changes since {when}' },
  removed: 'Taken out: {title}',
  rest: { one: 'And {count} small change, such as its look.', other: 'And {count} small changes, such as its look.' },
  review: 'Review them',
  stay: 'Stay on {when}',
  stayed: 'It stays on {when}. It asks again when there is another change.',
  untitled: 'Untitled',
  update: 'Update to the newest',
  waiting: 'Not reviewed yet',
  waitingHint: 'An update leaves these out until you review them.',
  who: '{who}, {when}',
  why: 'Why: {why}',
});

const FIRST = 3;
const dayOf = (at) => region().dayOfInstant(at);
const button = (doc, key, text, run, cls = '') => barButton(doc, { key: `since-${key}`, label: text, text, run, cls });

/** One note in it that changed: what, why, who, and what the note itself says of the new words. */
function drawOne(ctx, one) {
  const { doc } = ctx;
  const box = mk(doc, 'section', 'tk-since-one');
  const title = one.title || say('untitled');
  const name = one.state === 'changed' ? title : say(one.state, { title });
  const head = mk(doc, 'h3', 'tk-since-name', name);
  head.dir = 'auto';
  box.append(head, ...drawParts(ctx, { parts: one.parts, more: 0 }));
  if (one.why) box.append(mk(doc, 'p', 'tk-nm-note', say('why', one)));
  if (one.at) box.append(mk(doc, 'p', 'tk-nm-note', say('who', { who: whoMade(one), when: region().moment(one.at) })));
  box.append(...drawKnown(ctx, { note: one, parts: one.parts }));
  return box;
}

function drawWaiting(ctx, waiting) {
  if (waiting.length === 0) return [];
  const { doc } = ctx;
  const box = mk(doc, 'section', 'tk-since-waiting');
  box.append(mk(doc, 'h3', 'tk-nm-head', say('waiting')), mk(doc, 'p', 'tk-nm-note', say('waitingHint')));
  for (const one of waiting) {
    box.append(mk(doc, 'p', 'tk-bin-title', one.title || say('untitled')), ...drawParts(ctx, { ...one, more: 0 }));
  }
  box.append(button(doc, 'review', say('review'), () => void openReview(ctx)));
  return [box];
}

async function send(ctx, line, seen) {
  const body = { note: line.id, kept: line.kept, seen };
  await ctx.userApi()(`${ctx.coreBase()}/places/stay`, { method: 'POST', body });
  await ctx.loadStage();
}

function drawActs(ctx, line, { seen, when }) {
  const { doc, screen } = ctx;
  const acts = mk(doc, 'div', 'tk-rev-acts tk-since-acts');
  const update = () => freezePlace(ctx, line, seen);
  const stay = async () => {
    await send(ctx, line, seen);
    const again = () => screen.run(() => send(ctx, line, null));
    showUndoToast({ doc, hostEl: ctx.hostEl, message: say('stayed', { when }), onUndo: again, durationMs: 10_000 });
  };
  acts.append(
    button(doc, 'update', say('update'), () => void screen.run(update), 'is-main'),
    button(doc, 'stay', say('stay', { when }), () => void screen.run(stay)),
  );
  return acts;
}

function draw(ctx, line, found, isAll = false) {
  const { doc, screen } = ctx;
  const body = screen.body.since;
  const { changes, count, rest, waiting, seen } = found;
  const when = dayOf(found.frozen_at);
  body.textContent = '';
  const title = count > 0 ? say('changed', { count, when }) : rest > 0 ? say('onlyRest', { count: rest, when }) : say('nothing', { when }); // prettier-ignore
  const head = mk(doc, 'p', 'tk-rev-title', title);
  body.append(head, ...changes.slice(0, isAll ? undefined : FIRST).map((one) => drawOne(ctx, one)));
  if (!isAll && changes.length > FIRST) {
    body.append(button(doc, 'more', say('more', { count: changes.length }), () => draw(ctx, line, found, true)));
  }
  if (count > changes.length && (isAll || changes.length <= FIRST)) {
    body.append(mk(doc, 'p', 'tk-nm-note', say('cut', { shown: changes.length })));
  }
  if (count > 0 && rest > 0) body.append(mk(doc, 'p', 'tk-nm-note', say('rest', { count: rest })));
  body.append(...drawWaiting(ctx, waiting));
  if (count + rest > 0) body.append(drawActs(ctx, line, { seen, when }));
  screen.panels.holdFocus();
}

/** Opens what changed since the place was frozen. `line` is the line of the words that shows it. */
export async function openSince(ctx, line) {
  const { doc, screen } = ctx;
  const body = screen.body.since;
  body.textContent = '';
  body.append(mk(doc, 'p', 'tk-nm-note', say('loading')));
  screen.panels.open('since', screen.moreButton());
  try {
    const given = { note: line.id, kept: line.kept };
    draw(ctx, line, await ctx.userApi()(`${ctx.coreBase()}/places/changes`, { method: 'POST', body: given }));
  } catch (err) {
    body.textContent = '';
    body.append(mk(doc, 'p', 'tk-nm-note', say('failed', { why: err.message })));
  }
}
