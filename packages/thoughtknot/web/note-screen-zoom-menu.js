// The menu of the zoom, and what a note is kept to open at (#3398). The zooming itself is in `note-screen-zoom.js`.

import { optionsOf, setOptions } from './note-options.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';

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
    menuHeading(doc, `Now ${percent(by)}`),
    row('fit', eff.layout_mode === 'spatial' ? 'See all of it' : 'Fit everything', () => zoom.fit(), {
      hint: '1',
      checked: how === 'fit',
    }),
    row('wide', 'Fit to the width', () => zoom.fit('wide'), { hint: '2', checked: how === 'wide' }),
    ...(hasPicked ? [row('item', 'Zoom to what is selected', zoom.item, { hint: '3', checked: how === 'item' })] : []),
    sizes,
  );
  if (activeNode._virtual) return;
  const save = (value) => () => keep(ctx, zoom, activeNode.id, value);
  const isNumber = typeof kept === 'number';
  body.append(
    menuHeading(doc, `When this note opens on a ${kind}`),
    row('keep-fit', 'Always fit everything', save('fit'), { checked: kept === 'fit' }),
    row('keep-now', isNumber ? `Open at ${percent(kept)}` : 'Open at this zoom', save(isNumber ? kept : by), {
      checked: isNumber,
    }),
    ...(isNumber && kept !== by ? [row('keep-other', `Open at ${percent(by)} instead`, save(by))] : []),
    row('keep-none', 'Open at 100%', save(null), { checked: kept === null }),
  );
}
