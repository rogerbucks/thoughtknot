// Pure ink stroke bounding-box, lasso/region hit-testing, and region_box span builder.
// Allows Ink-to-Intent ("circle a card or sketch -> local oMLX Vision") without rasterising the whole canvas.

export function computeStrokeBounds(pts) {
  if (!Array.isArray(pts) || pts.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of pts) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const [x, y] = pt;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

function boxesIntersect(a, b) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

/**
 * Selects only ink boardels whose stroke bounds intersect the selection region box.
 */
export function selectStrokesInBox(boardels, regionBox) {
  if (!Array.isArray(boardels) || !regionBox) return [];
  const box = {
    x: Number(regionBox.x) || 0,
    y: Number(regionBox.y) || 0,
    w: Math.max(1, Number(regionBox.w) || 1),
    h: Math.max(1, Number(regionBox.h) || 1),
  };
  return boardels.filter((b) => {
    if (!b || b.kind !== 'ink' || !Array.isArray(b.pts) || b.pts.length === 0) return false;
    const sb = computeStrokeBounds(b.pts);
    return sb ? boxesIntersect(sb, box) : false;
  });
}

/**
 * Computes a tight union bounding box and validated region_box span for the selected ink strokes.
 */
export function buildInkRegionSpan(selectedStrokes, { spanId = 'ink-region-1', pad = 12 } = {}) {
  const valid = (selectedStrokes || []).filter((b) => b && Array.isArray(b.pts) && b.pts.length > 0);
  if (valid.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of valid) {
    const sb = computeStrokeBounds(b.pts);
    if (!sb) continue;
    if (sb.x < minX) minX = sb.x;
    if (sb.y < minY) minY = sb.y;
    if (sb.x + sb.w > maxX) maxX = sb.x + sb.w;
    if (sb.y + sb.h > maxY) maxY = sb.y + sb.h;
  }
  const x = Math.max(0, Math.floor(minX - pad));
  const y = Math.max(0, Math.floor(minY - pad));
  const w = Math.max(1, Math.ceil(maxX - minX + pad * 2));
  const h = Math.max(1, Math.ceil(maxY - minY + pad * 2));
  return {
    strokes: valid,
    span: {
      span_id: spanId,
      type: 'region_box',
      source_file: `record:boardels/${valid[0].id}`,
      box: { x, y, w, h, unit: 'px' },
    },
  };
}
