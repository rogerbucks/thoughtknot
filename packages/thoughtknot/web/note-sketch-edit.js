// Changing the sketch of the New note box (#3532). It becomes a drawing like any other, right where it is, and Undo makes
// it a sketch again.

import { buildObjectAttachedInkPayload } from './ink-anywhere.js';
import { barButton } from './note-screen-menus.js';
import { pickInk, save } from './note-screen-ink-pick.js';
import { frameOf, keepOn } from './note-screen-pictures.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-sketch-edit', {
  edit: 'Change sketch',
  editLong: 'Change this sketch as a drawing',
  done: 'The sketch is a drawing now.',
});
const PLAIN = '#1d4ed8';

/** A colour of the page as it is kept with ink. A mixed one comes as `color(srgb …)`, with parts from 0 to 1. */
export function hexOf(color) {
  const [, kind, ...parts] = /^(rgba?\(|color\(srgb )([\d.e-]+)[ ,]+([\d.e-]+)[ ,]+([\d.e-]+)/.exec(color ?? '') ?? [];
  if (!kind) return PLAIN;
  const by = kind.startsWith('color') ? 255 : 1;
  const two = (n) =>
    Math.round(Math.min(255, Math.max(0, n * by)))
      .toString(16)
      .padStart(2, '0');
  return `#${parts.map((n) => two(Number(n))).join('')}`;
}

/** The lines of a sketch as they are on the screen. */
function linesOf(svg) {
  const { left, top, width } = svg.getBoundingClientRect();
  const [x0, y0, wide] = svg.getAttribute('viewBox').split(' ').map(Number);
  const by = width / wide;
  const lines = [...svg.children].map((line) =>
    line
      .getAttribute('points')
      .split(' ')
      .map((at) => at.split(',').map(Number))
      .map(([x, y]) => [left + (x - x0) * by, top + (y - y0) * by]),
  );
  return { lines, by };
}

const drawingsOf = ({ local }, id) =>
  local.edges.filter((e) => e.kind === 'annotates' && e.to_id === id && !e.deleted_at).map((e) => e.from_id);

async function change(ctx, root, svg, button) {
  const { local, doc } = ctx;
  const { nodeId: id } = root.dataset;
  const node = local.nodes.find((one) => one.id === id);
  if (!node || local.ink.isSaving) return;
  const { lines, by } = linesOf(svg);
  const { target, kept } = keepOn(ctx, root, lines);
  const style = doc.defaultView?.getComputedStyle?.(svg);
  // How much larger the page shows than its own pixels are.
  const zoom = target.rect.width / target.size.width || 1;
  const width = Math.max(0.5, ((parseFloat(style?.strokeWidth) || 2) * by) / zoom);
  const its = { targetId: target.targetId, anchorSpace: target.anchorSpace, rect: target.rect, size: target.size };
  const each = lines.map((points) =>
    buildObjectAttachedInkPayload({ ...its, points, color: hexOf(style?.stroke), width }),
  );
  const strokes = each.flatMap((one) => one.strokes).map((line, i) => ({ ...line, seq: i + 1 }));
  // The button goes too, so its row is part of the room.
  const last = button.getBoundingClientRect();
  const high = last.top + last.height - svg.getBoundingClientRect().top;
  const room = Math.max(1, Math.round(high / zoom));
  const before = new Set(drawingsOf(ctx, id));
  await save(
    ctx,
    { ...each[0], strokes, kept, sketch: { expected_rev: node.rev, room } },
    say('done'),
    '/ink/annotate',
  );
  const drawing = drawingsOf(ctx, id).find((one) => !before.has(one));
  if (drawing) await pickInk(ctx, drawing);
}

/** Puts a button under the sketch of the open note, for the user. */
export function offerSketch(ctx) {
  const root = frameOf(ctx.ui);
  const svg = root?.querySelector?.('.tk-mm-sketch');
  if (!svg || svg.closest('[data-node-id]') !== root || !ctx.userApi()) return;
  const button = barButton(ctx.doc, {
    key: 'sketch-edit',
    label: say('editLong'),
    text: say('edit'),
    iconName: 'pen',
    run: () => void change(ctx, root, svg, button),
  });
  svg.after(button);
}
