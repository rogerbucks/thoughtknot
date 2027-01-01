// Choosing how big an item is (#3398): by its corner, from the Size menu, and with Alt, Shift and the arrow keys. A
// size on a narrow screen is kept apart, so it changes nothing on a wide one. Each is one step of Undo.

import { isShownInWords } from './note-embed-line.js';
import {
  ACROSS,
  HEIGHT,
  acrossIn,
  boxOf,
  heightIn,
  isSmall,
  lookOf,
  naturalHeight,
  roomAround,
  shrinks,
  sizePatch,
  slotOf,
} from './item-size.js';
import { turnOfBox, zoomAround } from './item-turn.js';
import { fillMapSizes, mapHint, mapStep, mapWords, saveMapSize } from './note-screen-map-size.js';
import { measured } from './note-screen-hold.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { canPick, holderOf, ITEM } from './note-screen-pick.js';
import { whatIsAt } from './note-screen-drag.js';
import { orderFor, placeIn } from './note-screen-order.js';
import { keyIn } from './note-way.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { itemCount, quoted } from './common-words.js';
import { region } from './region.js';
import { showsOthers } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenSize', {
  done: '{name} {what}.',
  quarter: 'Quarter',
  third: 'Third',
  half: 'Half',
  twoThirds: 'Two thirds',
  threeQuarters: 'Three quarters',
  full: 'Full width',
  'small-quarter': 'quarter',
  'small-third': 'third',
  'small-half': 'half',
  'small-twoThirds': 'two thirds',
  'small-threeQuarters': 'three quarters',
  'small-full': 'full width',
  'now-quarter': { one: 'is now a quarter of the width', other: 'are now a quarter of the width' },
  'now-third': { one: 'is now a third of the width', other: 'are now a third of the width' },
  'now-half': { one: 'is now half of the width', other: 'are now half of the width' },
  'now-twoThirds': { one: 'is now two thirds of the width', other: 'are now two thirds of the width' },
  'now-threeQuarters': { one: 'is now three quarters of the width', other: 'are now three quarters of the width' },
  'now-full': { one: 'is now the full width', other: 'are now the full width' },
  onlyTitle: { one: 'shows only its title', other: 'show only their titles' },
  inFull: { one: 'shows in full', other: 'show in full' },
  hidden: { one: 'is hidden when space is narrow', other: 'are hidden when space is narrow' },
  notHidden: { one: 'shows when space is narrow too', other: 'show when space is narrow too' },
  autoWidth: { one: 'has an automatic width', other: 'have an automatic width' },
  fits: { one: 'fits its contents', other: 'fit their contents' },
  matches: { one: 'matches its row', other: 'match their row' },
  nowHigh: { one: 'is now {height} high', other: 'are now {height} high' },
  scrolls: { one: 'scrolls', other: 'scroll' },
  shrinks: { one: 'shrinks to fit', other: 'shrink to fit' },
  size: 'Size',
  elsewhere: 'How it looks is changed in the note that it is in.',
  width: 'Width',
  widthNarrow: 'Width when space is narrow',
  setByLayout: 'This layout sets the width. Choose Grid as the layout to set your own.',
  auto: 'Automatic',
  height: 'Height',
  heightNarrow: 'Height when space is narrow',
  fit: 'Fit the contents',
  always: 'always',
  match: 'Match the row',
  fixed: 'Fixed',
  high: '{height} high',
  tooMuch: 'When there is too much inside',
  scroll: 'Scroll',
  shrink: 'Shrink to fit',
  narrow: 'On phones and where space is narrow',
  hide: 'Hide',
  hideHint: 'a button shows it',
  isShut: 'It shows only its title. Show it in full to change its height.',
});

const SHOWN_MS = 10_000;
/** As in the style sheet, where the gaps of a small grid leave room for its items. */
export const gapOf = (body) =>
  Math.min(10 * (Number(body.style.getPropertyValue?.('--tk-space')) || 1), body.clientWidth * 0.025);
/** One step with the arrow keys. */
const STEP = 40;
/** The widths by the names of their words. */
const NAMES = new Map([
  [3, 'quarter'],
  [4, 'third'],
  [6, 'half'],
  [8, 'twoThirds'],
  [9, 'threeQuarters'],
  [ACROSS, 'full'],
]);
const widthHint = (across) => (NAMES.has(across) ? say(`small-${NAMES.get(across)}`) : null);
export const CHOICES = Object.freeze({ wide: [...NAMES.keys()], middle: [6, 8, ACROSS], narrow: [6, ACROSS] });

export const elOf = ({ ui }, { nodes, from }) =>
  [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])].find(
    (el) => el.dataset.nodeId === nodes[0].id && holderOf(el) === from && !isShownInWords(el),
  );

/** The place of an item as it is now. One that an area only lists has none, and shows as one without a size. */
export const placeNow = ({ local }, from, id) => placeIn(local, from, id) ?? {};

/** What can be made larger or smaller, with the room around it, or null. */
export function sizable(ctx, el) {
  const room = el && el.tagName !== 'TR' && canPick(ctx) ? roomAround(el) : null;
  const what = room && whatIsAt(ctx, el);
  // What is shown from another note has its size there.
  return what && !showsOthers(ctx.local, what.from) && ctx.local.nodes.some((n) => n.id === what.from)
    ? { ...room, what, el }
    : null;
}

function describe({ nodes }, { across, height, over, mini, hide, ...map }) {
  const count = nodes.length;
  const name = count === 1 ? quoted(nodes[0]) : itemCount(count);
  const parts = [
    mini && 'onlyTitle',
    mini === null && 'inFull',
    hide && 'hidden',
    hide === null && across === undefined && 'notHidden',
    across && `now-${NAMES.get(across)}`,
    across === null && 'autoWidth',
    height === null && 'fits',
    height === 'row' && 'matches',
    Number.isFinite(height) && 'nowHigh',
  ].filter(Boolean);
  const filled = { scroll: 'scrolls', zoom: 'shrinks' }[over];
  const said = [
    ...parts.map((key) => say(key, { count, height })),
    ...mapWords(count, map).filter(Boolean),
    ...(filled ? [say(filled, { count })] : []),
  ];
  return say('done', { name, what: region().list(said) });
}

/**
 * Saves what is kept with the places of items in one note. `patchOf` gives the change for each place. An item that an area
 * only lists gets a place for it, where it shows now.
 */
export async function savePlaces(ctx, { what, el }, patchOf, onSaved = null) {
  const { from, nodes } = what;
  if (showsOthers(ctx.local, from)) throw new Error(say('elsewhere'));
  const frame = el.parentElement.closest(ITEM);
  const [places, items] = [[], []];
  for (const { id } of nodes) {
    const place = placeIn(ctx.local, from, id);
    const patch = patchOf(place ?? {});
    if (place) places.push({ id: place.id, rev: place.rev, patch });
    else items.push({ item: id, patch });
  }
  const order =
    items.length > 0
      ? orderFor(
          ctx,
          frame,
          items.map(({ item }) => item),
        )
      : null;
  const columns = frame.classList.contains('layout-columns');
  const body = { in: from, places, items, columns, ...(order ? { order } : {}) };
  try {
    await ctx.userApi()(`${ctx.coreBase()}/groups/size`, { method: 'POST', body });
    onSaved?.();
  } finally {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage();
  }
  await ctx.onChecked().catch(() => {});
}

/** Saves a size for items of one note. `tier` says how much room there was when it was chosen. */
export async function saveSize(ctx, { what, tier, el, mode }, change) {
  const { doc, hostEl } = ctx;
  if (mode === 'spatial') return saveMapSize(ctx, what, change, (its) => describe(what, its));
  await savePlaces(
    ctx,
    { what, el },
    (place) => sizePatch(place, change, tier === 'narrow'),
    () => {
      // Nothing stays selected that can't be seen.
      if (change.hide && roomAround(el)?.tier === 'narrow') ctx.local.selectedNodeId = null;
    },
  );
  showUndoToast({
    ...{ doc, hostEl, durationMs: SHOWN_MS, onUndo: undoThis(ctx) },
    message: describe(what, change),
  });
}

const setSize = (ctx, it, change) => ctx.screen.run(() => saveSize(ctx, it, change));

/** What to do with more than fits in a height that the user set. */
function fillOver(doc, body, { looks, el, tier, row }) {
  const isShrunk = looks.every((look) => shrinks(el, look, tier));
  body.append(
    menuHeading(doc, say('tooMuch')),
    row('scroll', say('scroll'), { over: 'scroll' }, { checked: !isShrunk }),
    row('zoom', say('shrink'), { over: 'zoom' }, { checked: isShrunk }),
  );
}

function fillHeights(doc, body, { looks, el, mode, tier, row }) {
  const isNarrow = tier === 'narrow';
  const heights = looks.map((look) => heightIn(look, tier));
  const fixed = heights.find((h) => Number.isFinite(h));
  body.append(
    menuHeading(doc, isNarrow ? say('heightNarrow') : say('height')),
    row('fit', say('fit'), { height: null }, { hint: say('always'), checked: heights.every((h) => h === null) }),
  );
  if (mode === 'grid' && !isNarrow) {
    body.append(row('row', say('match'), { height: 'row' }, { checked: heights.every((h) => h === 'row') }));
  }
  const now = Math.round(Math.max(HEIGHT.least, Math.min(fixed ?? Math.min(naturalHeight(el), 360), HEIGHT.most)));
  const isFixed = heights.every((h) => Number.isFinite(h));
  body.append(
    row(
      'fixed',
      say('fixed'),
      { height: now },
      { hint: isFixed ? say('high', { height: fixed }) : null, checked: isFixed },
    ),
  );
  if (isFixed) fillOver(doc, body, { looks, el, tier, row });
}

/** The sizes to choose from. `it` is what they are for. */
function fillSizes(ctx, body, it) {
  const { doc } = ctx;
  const { what, mode, tier, el } = it;
  body.textContent = '';
  const looks = what.nodes.map(({ id }) => lookOf(placeNow(ctx, what.from, id)));
  const all = (test) => looks.every(test);
  const row = (key, label, change, { hint = null, checked, at = it } = {}) =>
    menuRow(doc, { key: `size-${key}`, label, hint, checked, run: () => setSize(ctx, at, change) });
  // One that shows only its title is as high as that, so its height is chosen when it shows in full.
  const isShut = what.nodes.some((_, i) => isSmall(elOf(ctx, { nodes: [what.nodes[i]], from: what.from })));
  if (mode === 'spatial') {
    const places = what.nodes.map(({ id }) => placeNow(ctx, what.from, id));
    if (fillMapSizes(doc, body, { places, nodes: what.nodes, now: heightNow(ctx, el), row, isShut }))
      fillOver(doc, body, { looks, el, tier, row });
    return;
  }
  const isNarrow = tier === 'narrow';
  body.append(menuHeading(doc, isNarrow ? say('widthNarrow') : say('width')));
  if (mode === 'grid') {
    const seg = mk(doc, 'div', 'tk-nm-seg is-widths');
    for (const across of CHOICES[tier]) {
      const checked = all((look) => acrossIn(look, tier) === across);
      const change = { across, ...(isNarrow ? { hide: null } : {}) };
      seg.append(row(`across-${across}`, say(NAMES.get(across)), change, { checked }));
    }
    body.append(seg);
  } else {
    body.append(mk(doc, 'p', 'tk-nm-note', say('setByLayout')));
  }
  const hideRow = (at) => {
    const checked = all(({ narrow }) => narrow.hide);
    // Pressed again, it shows as before.
    body.append(row('hide', say('hide'), { hide: checked ? null : true }, { at, checked, hint: say('hideHint') }));
  };
  if (isNarrow) hideRow(it);
  if (!isShut) fillHeights(doc, body, { looks, el, mode, tier, row });
  if (isNarrow) return;
  const at = { ...it, tier: 'narrow' };
  body.append(menuHeading(doc, say('narrow')));
  const widths = [
    [null, say('auto')],
    [6, say('half')],
  ];
  for (const [across, label] of mode === 'grid' ? widths : []) {
    const checked = all(({ narrow }) => !narrow.hide && (across === 6) === (narrow.across === 6));
    const hint = across ? null : say('small-full');
    body.append(row(`narrow-${across ?? 'auto'}`, label, { across, hide: null }, { at, checked, hint }));
  }
  hideRow(at);
}

export function openSizes(ctx, it, button) {
  const { screen } = ctx;
  // The note can have been drawn again since, or have more or less room.
  screen.fill.size = () => {
    const now = sizable(ctx, elOf(ctx, it.what));
    fillSizes(ctx, screen.body.size, now ? { ...now, what: it.what } : it);
  };
  screen.panels.open('size', button);
}

/** The row in the menu of an item, or of several that are selected, that shows the sizes. */
export function sizeRow(ctx, body, target, what = null) {
  const el = what ? elOf(ctx, what) : ctx.ui.treeHost.querySelector?.('.is-selected');
  const it = sizable(ctx, el);
  if (!it) return;
  const { tier, mode } = it;
  const shown = what ?? it.what;
  const look = lookOf(placeNow(ctx, shown.from, shown.nodes[0].id));
  const height = heightIn(look, tier);
  const hint = [
    mode === 'grid' ? widthHint(acrossIn(look, tier)) : null,
    height === null
      ? say('fits', { count: 1 })
      : height === 'row'
        ? say('matches', { count: 1 })
        : say('high', { height }),
  ].filter(Boolean);
  const said = mode === 'spatial' ? mapHint(placeNow(ctx, shown.from, shown.nodes[0].id)) : hint.join(', ');
  const run = () => openSizes(ctx, { ...it, what: shown }, ctx.ui.itemBar.querySelector('[aria-expanded="true"]'));
  body.append(
    menuRow(ctx.doc, {
      key: `${target}-size`,
      label: say('size'),
      hint: shown.nodes.length === 1 ? said : null,
      run,
    }),
  );
}

/** Makes an item one step wider or narrower, or higher or lower. Presses that come quickly are done one by one. */
export function sizeBy(ctx, readWhat, key) {
  const { local } = ctx;
  const go = () =>
    ctx.screen.run(async () => {
      const what = readWhat();
      const it = what && sizable(ctx, elOf(ctx, what));
      if (!it) return;
      const place = placeNow(ctx, what.from, what.nodes[0].id);
      const look = lookOf(place);
      if (isSmall(it.el) && (key === 'ArrowUp' || key === 'ArrowDown')) {
        return void ctx.setStatus?.(say('isShut'));
      }
      if (it.mode === 'spatial') {
        return saveSize(ctx, { ...it, what }, mapStep(place, key, heightNow(ctx, it.el)));
      }
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const fits = naturalHeight(it.el);
        const now = heightNow(ctx, it.el);
        const next = Math.round(
          Math.max(HEIGHT.least, Math.min(now + (key === 'ArrowUp' ? -STEP : STEP), HEIGHT.most)),
        );
        const isFit = heightIn(look, it.tier) !== null && Math.abs(next - fits) < STEP / 2;
        return saveSize(ctx, { ...it, what }, { height: isFit ? null : next });
      }
      if (it.mode !== 'grid') return;
      const now = acrossIn(look, it.tier);
      const list = CHOICES[it.tier];
      const across =
        keyIn(key, it.el.parentElement) === 'ArrowRight' ? list.find((n) => n > now) : list.findLast((n) => n < now);
      if (across) await saveSize(ctx, { ...it, what }, { across });
    });
  local.arranging = (local.arranging ?? Promise.resolve()).then(go);
  return local.arranging;
}

/** How much larger things are on the screen than in the note, which can be zoomed. */
export function scaleOf(el) {
  const slot = slotOf(el);
  return turnOfBox(slot) ? zoomAround(slot) : slot.getBoundingClientRect().width / slot.offsetWidth || 1;
}

/** How high an item is in the note, whatever a timeline or the zoom makes of it. */
const heightNow = (ctx, el) => measured(ctx, () => sizeShown(el).height / scaleOf(el));

/** How wide and high an item shows, along its own sides. */
export function sizeShown(el) {
  const slot = slotOf(el);
  if (!turnOfBox(slot)) return boxOf(el);
  const scale = zoomAround(slot);
  return { width: slot.offsetWidth * scale, height: slot.offsetHeight * scale };
}
