// Shows the look of a timeline at a time, on the items as they are on the page (#3345). Everything is in properties of its
// own that a stylesheet reads, so the note keeps its own look and gets it back when they are taken away.

import { boxElOf } from './item-size.js';
import { TINTS } from './note-timeline-fx.js';

const ITEM = '[data-node-id]';
/** What is left of the other items while one has the whole spotlight. */
const DIMMED = 0.75;
const PLAIN = Object.freeze({ opacity: 1, move: 'none', size: 'none', light: 0, tint: 'none', ink: null });

const itemsOf = (root) => [...(root.querySelectorAll?.(ITEM) ?? [])].filter((el) => !el.classList.contains('is-root'));
const around = (el) => el.parentElement?.closest?.(ITEM) ?? null;

/** The items beside one that has the spotlight, and beside every note around it. Each is dimmed once, with what is in it. */
export function othersOf(items, target) {
  return items.filter((el) => {
    if (el.contains(target) || target.contains(el)) return false;
    const outer = around(el);
    return !outer || outer.classList.contains('is-root') || outer.contains(target);
  });
}

/**
 * How each item on the page looks, by its element. Items that look as always are left out. Around `lit`, a presentation
 * has dimmed everything already.
 */
export function looksOf(root, overrides, lit = null) {
  const items = itemsOf(root);
  const looks = new Map();
  const change = (el, next) => looks.set(el, { ...PLAIN, ...looks.get(el), ...next });
  const spots = [];
  for (const ov of overrides.values()) {
    if (ov.target_stroke_id || ov.target_span_id) continue;
    for (const el of items.filter((one) => one.dataset.nodeId === ov.target_node_id)) {
      const isMoved = Boolean(ov.dx || ov.dy);
      change(el, {
        opacity: ov.visible === false ? 0 : (ov.opacity ?? 1),
        move: isMoved ? `${ov.dx ?? 0}px ${ov.dy ?? 0}px` : 'none',
        size: (ov.scale ?? 1) === 1 ? 'none' : String(ov.scale),
        light: Number(ov.highlight ?? 0),
        tint: Object.hasOwn(TINTS, ov.fill ?? '') ? ov.fill : 'none',
        ink: ov.stroke_progress ?? null,
      });
      if (ov.spot > 0 && ov.target_node_id !== lit) spots.push([el, ov.spot]);
    }
  }
  const most = Math.max(0, ...spots.map(([, amount]) => amount));
  /** How bright an item is left. One with a spotlight, or with one in it or around it, is dimmed less or not at all. */
  const left = (el) => {
    const its = spots.filter(([target]) => el.contains(target) || target.contains(el)).map(([, amount]) => amount);
    return 1 - DIMMED * (most - Math.max(0, ...its));
  };
  for (const el of most > 0 ? items : []) {
    const outer = around(el);
    // What is around an item dims it too, so only the rest is its own.
    const by = left(el) / (outer && !outer.classList.contains('is-root') ? left(outer) : 1);
    if (by < 1) change(el, { opacity: Number(((looks.get(el)?.opacity ?? 1) * by).toFixed(4)) });
  }
  return looks;
}

/** The lines drawn on an item itself, in the order they were drawn. */
export const inkOn = (el) =>
  [...(el.querySelectorAll?.('polyline') ?? [])].filter((line) => line.dataset.drawing && line.closest(ITEM) === el);

const PART = 'is-tl-part';
const parts = new WeakMap();

/** The first part of a line, by its length. Dashes can't do this, because a line can be drawn in a stretched picture. */
export function startOf(points, part) {
  const all = points
    .trim()
    .split(/\s+/)
    .map((one) => one.split(',').map(Number));
  const far = all.map(([x, y], i) => (i === 0 ? 0 : Math.hypot(x - all[i - 1][0], y - all[i - 1][1])));
  let left = far.reduce((sum, n) => sum + n, 0) * part;
  const kept = [all[0]];
  for (let i = 1; i < all.length && left > 0; i += 1) {
    const by = far[i] > left ? left / far[i] : 1;
    kept.push([0, 1].map((n) => all[i - 1][n] + (all[i][n] - all[i - 1][n]) * by));
    left -= far[i];
  }
  return kept.map((at) => at.join(',')).join(' ');
}

/**
 * Draws the lines one after the other, as a pen does. A line that isn't whole yet is hidden, and a copy shows its first
 * part, because the pen's tools read the line itself when it is changed.
 */
function drawInk(el, part) {
  const lines = inkOn(el);
  for (const [i, line] of lines.entries()) {
    const own = part === null ? 1 : Math.min(1, Math.max(0, part * lines.length - i));
    line.classList.toggle('is-tl-undrawn', own < 1);
    if (own === 0 || own === 1) {
      parts.get(line)?.remove();
      parts.delete(line);
      continue;
    }
    if (!parts.has(line)) {
      const copy = line.cloneNode();
      for (const name of ['data-drawing', 'data-line']) copy.removeAttribute(name);
      copy.setAttribute('class', PART);
      line.after(copy);
      parts.set(line, copy);
    }
    parts.get(line).setAttribute('points', startOf(line.getAttribute('points'), own));
  }
}

const VARS = Object.freeze({ opacity: '--tl-opacity', move: '--tl-move', size: '--tl-size', light: '--tl-light' });

/**
 * Puts the looks on the page. `shown` holds the items that had one, each with what draws its box, so that the others lose
 * theirs. A card on a map, or one with a height of its own, has its box drawn by the place it is in. A drawing that is
 * selected (`inkId`) shows whole.
 */
export function showLooks(root, overrides, shown, { inkId = null, lit = null } = {}) {
  const looks = overrides ? looksOf(root, overrides, lit) : new Map();
  for (const [el, box] of shown) {
    if (looks.has(el) && boxElOf(el) === box) continue;
    shown.delete(el);
    if (box.dataset) delete box.dataset.tl;
    box.removeAttribute?.('data-tl');
    drawInk(el, null);
  }
  for (const [el, look] of looks) {
    const box = boxElOf(el);
    shown.set(el, box);
    box.setAttribute('data-tl', look.tint);
    for (const [key, name] of Object.entries(VARS)) box.style.setProperty?.(name, String(look[key]));
    drawInk(el, inkOn(el).some((line) => line.dataset.drawing === inkId) ? null : look.ink);
  }
}
