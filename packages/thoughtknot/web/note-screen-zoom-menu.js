// The menu of the zoom, and what a note is kept to open at (#3398). The zooming itself is in `note-screen-zoom.js`.

import { optionsOf, setOptions } from './note-options.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenZoomMenu', {
  now: 'Now {percent}',
  fitEverything: 'Fit everything',
  seeAll: 'See all of it',
  fitWidth: 'Fit to the width',
  zoomWhatSelected: 'Zoom to what is selected',
  phone: 'When this note opens on a phone',
  tablet: 'When this note opens on a tablet',
  desktop: 'When this note opens on a desktop',
  alwaysFitEverything: 'Always fit everything',
  open: 'Open at {percent}',
  openZoom: 'Open at this zoom',
  openInstead: 'Open at {percent} instead',
  open2: 'Open at 100%',
});

const CHOICES = Object.freeze([0.5, 0.75, 1, 1.5, 2]);
export const percent = (by) => `${Math.round(by * 100)}%`;

/** The kind of screen, because what fits on one does not fit on another. */
export function screenKind({ ui }) {
  if (ui.phoneBar.getClientRects?.().length > 0) return 'phone';
  return globalThis.matchMedia?.('(pointer: coarse)').matches ? 'tablet' : 'desktop';
}

/** What is kept for a note on this kind of screen: a number, 'fit', or null for 100%. */
export const keptFor = (ctx, id) => optionsOf(ctx, id).zoom[screenKind(ctx)] ?? null;

function keep(ctx, zoom, id, value) {
  if (value === 'fit') zoom.fit();
  const kind = screenKind(ctx);
  return setOptions(ctx, id, ({ zoom: was }) => ({ zoom: { ...was, [kind]: value } }));
}

export function fillZoom(ctx, screen, zoom) {
  const { doc, ui } = ctx;
  const { by, how } = zoom.now();
  const { activeNode, eff } = screen.lastView;
  const body = screen.body.zoom;
  const kind = screenKind(ctx);
  const kept = keptFor(ctx, activeNode.id);
  // Only a computer has keys for these.
  const row = (name, label, run, { hint, ...more } = {}) =>
    menuRow(doc, { key: `zoom-${name}`, label, run, hint: kind === 'desktop' ? hint : null, ...more });
  const sizes = mk(doc, 'div', 'tk-nm-seg is-zooms');
  for (const one of CHOICES)
    sizes.append(row(one * 100, percent(one), () => zoom.to(one), { checked: by === one && !how }));
  const hasPicked = Boolean(ui.treeHost.querySelector?.('.is-picked, .is-selected'));
  body.textContent = '';
  body.append(
    menuHeading(doc, say('now', { percent: percent(by) })),
    row('fit', eff.layout_mode === 'spatial' ? say('seeAll') : say('fitEverything'), () => zoom.fit(), {
      hint: '1',
      checked: how === 'fit',
    }),
    row('wide', say('fitWidth'), () => zoom.fit('wide'), { hint: '2', checked: how === 'wide' }),
    ...(hasPicked ? [row('item', say('zoomWhatSelected'), zoom.item, { hint: '3', checked: how === 'item' })] : []),
    sizes,
  );
  if (activeNode._virtual) return;
  const save = (value) => () => keep(ctx, zoom, activeNode.id, value);
  const isNumber = typeof kept === 'number';
  body.append(
    menuHeading(doc, say(kind)),
    row('keep-fit', say('alwaysFitEverything'), save('fit'), { checked: kept === 'fit' }),
    row('keep-now', isNumber ? say('open', { percent: percent(kept) }) : say('openZoom'), save(isNumber ? kept : by), {
      checked: isNumber,
    }),
    ...(isNumber && kept !== by ? [row('keep-other', say('openInstead', { percent: percent(by) }), save(by))] : []),
    row('keep-none', say('open2'), save(null), { checked: kept === null }),
  );
}
