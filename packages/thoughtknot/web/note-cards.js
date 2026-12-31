// A note as flashcards (#3631): one item at a time, its name on the front and the rest on the back. What the user knows is
// put aside, and that is kept with the note. Which card is showing is not.

import { ownBody } from './note-lanes.js';
import { optionsOf, setOptions } from './note-options.js';
import { barButton, focusKey, mk } from './note-screen-menus.js';
import { idIn } from './note-screen-map.js';
import { keyIn } from './note-way.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-cards', {
  cards: 'Cards',
  before: 'The card before',
  next: 'Next card',
  turn: 'Turn over',
  front: 'Show the front',
  know: 'Know it',
  knowIs: 'Know it, and put this card aside',
  again: 'Again',
  againIs: 'Keep it, and go to the next card',
  at: 'Card {at} of {all}',
  known: { one: '{count} known', other: '{count} known' },
  back: 'Bring them back',
  allKnown: 'You know all of them.',
  startOver: 'Start again',
});

const setKnown = (ctx, id, change) => setOptions(ctx, id, ({ known }) => ({ known: change(known) }));

/** Shows one card of a note, with what turns it and goes on. */
export function dressCards(ctx, frame) {
  const { local } = ctx;
  const id = frame.dataset.nodeId;
  const slots = [...(ownBody(frame)?.children ?? [])].filter((one) => one.classList.contains('tk-slot') && idIn(one));
  frame.querySelectorAll('.tk-cards').forEach((bar) => bar.parentElement === frame && bar.remove());
  if (slots.length === 0) return;
  local.cards ??= new Map();
  const known = new Set(optionsOf(ctx, id).known);
  const deck = slots.filter((slot) => !known.has(idIn(slot)));
  const now = local.cards.get(id) ?? { item: null, nth: 0, isBack: false };
  // Something that was looked for shows, also when it was put aside.
  const wanted = slots.find((slot) => idIn(slot) === local.bringIntoView);
  if (wanted) Object.assign(now, { item: local.bringIntoView, isBack: true });
  const shown = wanted ?? deck.find((slot) => idIn(slot) === now.item) ?? deck[Math.min(now.nth, deck.length - 1)];
  const at = deck.indexOf(shown);
  Object.assign(now, { item: shown ? idIn(shown) : null, nth: Math.max(0, at) });
  local.cards.set(id, now);
  for (const slot of slots) {
    slot.classList.toggle('is-away', slot !== shown);
    slot.classList.toggle('is-front', slot === shown && !now.isBack);
  }
  frame.append(drawBar(ctx, frame, { id, slots, deck, at, now }));
}

function drawBar(ctx, frame, { id, slots, deck, at, now }) {
  const { doc, local } = ctx;
  const count = slots.length - deck.length;
  // A card that goes out of sight is not the selected item any more, or Delete would still be for it.
  const isPicked = () => slots.some((slot) => idIn(slot) === local.selectedNodeId);
  const { number } = region();
  const canKeep = Boolean(ctx.userApi());
  const bar = mk(doc, 'div', 'tk-cards');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', say('cards'));
  bar.onclick = (ev) => ev?.stopPropagation?.();
  const show = (change, k) => {
    Object.assign(now, change);
    if ('item' in change && isPicked()) ctx.selectItem(null);
    else dressCards(ctx, frame);
    focusKey(ctx, k, 'card-turn');
  };
  const goTo = (nth) => ({ item: null, nth, isBack: false });
  const add = (row, key, words, run, more = {}) => {
    const { isOff = false, ...given } = more;
    const b = barButton(doc, { key: `card-${key}`, label: say(words), run, ...given });
    b.disabled = isOff;
    row.append(b);
  };
  const row = mk(doc, 'div', 'tk-cards-row');
  if (deck.length > 0) {
    const back = () => show(goTo(at - 1), 'card-before');
    const next = () => show(goTo(at + 1), 'card-next');
    const turn = () => show({ isBack: !now.isBack }, 'card-turn');
    add(row, 'before', 'before', back, { iconName: 'back', isOff: at <= 0 });
    const words = now.isBack ? 'front' : 'turn';
    add(row, 'turn', words, turn, { text: say(words), cls: 'tk-cards-main' });
    add(row, 'next', 'next', next, { iconName: 'closed', isOff: at < 0 || at >= deck.length - 1 });
    bar.onkeydown = (ev) => {
      const way = { ArrowLeft: at > 0 && back, ArrowRight: at < deck.length - 1 && next }[keyIn(ev.key, bar)];
      if (!way) return;
      ev.preventDefault();
      ev.stopPropagation();
      way();
    };
  }
  bar.append(row);
  if (now.isBack && canKeep && at >= 0) {
    const marks = mk(doc, 'div', 'tk-cards-row');
    // After the last card comes the first one again.
    add(marks, 'again', 'againIs', () => show(goTo((at + 1) % deck.length), 'card-turn'), { text: say('again') });
    const know = () => {
      const { item } = now;
      if (isPicked()) local.selectedNodeId = null;
      Object.assign(now, goTo(at >= deck.length - 1 ? 0 : at));
      const isSaved = setKnown(ctx, id, (known) => [...new Set([...known, item])]);
      void isSaved.then(() => focusKey(ctx, 'card-turn', 'card-all'));
    };
    add(marks, 'know', 'knowIs', know, { text: say('know') });
    bar.append(marks);
  }
  const line = mk(doc, 'div', 'tk-cards-row tk-cards-count');
  const words = [
    deck.length === 0 ? say('allKnown') : at >= 0 && say('at', { at: number(at + 1), all: number(deck.length) }),
    count > 0 && deck.length > 0 && say('known', { count }),
  ].filter(Boolean);
  const said = mk(doc, 'span', '', words.join(', '));
  said.setAttribute('role', 'status');
  said.dir = 'auto';
  line.append(said);
  if (count > 0 && canKeep) {
    const over = deck.length === 0 ? 'startOver' : 'back';
    add(line, 'all', over, () => void setKnown(ctx, id, () => []).then(() => focusKey(ctx, 'card-turn')), {
      text: say(over),
    });
  }
  bar.append(line);
  return bar;
}
