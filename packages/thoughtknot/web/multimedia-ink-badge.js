// The small picture of the strokes that are attached to one item (#3120).

import { mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('inkBadge', {
  strokes: { one: '✒ {count} ink stroke', other: '✒ {count} ink strokes' },
  hidden: '✒ {count} ink hidden',
});

export function renderAttachedInkBadge(doc, strokes, { visible = true }) {
  if (!strokes || strokes.length === 0) return null;
  const wrap = mk(doc, 'div', `tk-mm-ink-attached${visible ? '' : ' is-hidden'}`);
  wrap.appendChild(mk(doc, 'span', 'badge', say(visible ? 'strokes' : 'hidden', { count: strokes.length })));
  if (visible && typeof doc.createElementNS === 'function') {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tk-mm-ink-preview');
    svg.setAttribute('viewBox', '0 0 100 40');
    for (const s of strokes) {
      let pts;
      try {
        pts = typeof s.path_json === 'string' ? JSON.parse(s.path_json) : s.path_json || [];
      } catch {
        pts = [];
      }
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const poly = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute(
        'points',
        pts
          .map((pt) => {
            const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
            const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
            const sx = s.coord_unit === 'norm' ? x * 100 : x;
            const sy = s.coord_unit === 'norm' ? y * 40 : y;
            return `${sx},${sy}`;
          })
          .join(' '),
      );
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', s.color || '#facc15');
      poly.setAttribute('stroke-width', String(s.width || 2));
      svg.appendChild(poly);
    }
    wrap.appendChild(svg);
  }
  return wrap;
}
