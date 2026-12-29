// Zero-dependency obstacle-aware orthogonal, curved, and manual connector router.
// Shared identically between Node tests and the browser PWA (/lib/router.mjs).

function rectCenter(r) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function inflateRect(r, pad) {
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

function segmentIntersectsRect(a, b, r) {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  const eps = 1e-6;
  if (maxX <= r.x + eps || minX >= r.x + r.w - eps) return false;
  if (maxY <= r.y + eps || minY >= r.y + r.h - eps) return false;
  return true;
}

function pathHitsAnyObstacle(points, obstacles) {
  for (let i = 0; i < points.length - 1; i += 1) {
    for (const obs of obstacles) {
      if (segmentIntersectsRect(points[i], points[i + 1], obs)) return true;
    }
  }
  return false;
}

function pathLength(points) {
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  return total;
}

function simplifyOrtho(points) {
  const out = [];
  for (const pt of points) {
    if (out.length > 0) {
      const prev = out[out.length - 1];
      if (Math.abs(prev.x - pt.x) < 0.5 && Math.abs(prev.y - pt.y) < 0.5) continue;
    }
    out.push({ x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10 });
  }
  const clean = [];
  for (let i = 0; i < out.length; i += 1) {
    if (i > 0 && i < out.length - 1) {
      const a = clean[clean.length - 1];
      const b = out[i];
      const c = out[i + 1];
      const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
      const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
      if (sameX || sameY) continue;
    }
    clean.push(out[i]);
  }
  return clean;
}

/** Picks clean cardinal attachment ports on source and target node boxes. */
export function pickPorts(fromRect, toRect) {
  const fc = rectCenter(fromRect);
  const tc = rectCenter(toRect);
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? {
          start: { x: fromRect.x + fromRect.w, y: fc.y, dir: 'E' },
          end: { x: toRect.x, y: tc.y, dir: 'W' },
        }
      : {
          start: { x: fromRect.x, y: fc.y, dir: 'W' },
          end: { x: toRect.x + toRect.w, y: tc.y, dir: 'E' },
        };
  }
  return dy >= 0
    ? {
        start: { x: fc.x, y: fromRect.y + fromRect.h, dir: 'S' },
        end: { x: tc.x, y: toRect.y, dir: 'N' },
      }
    : {
        start: { x: fc.x, y: fromRect.y, dir: 'N' },
        end: { x: tc.x, y: toRect.y + toRect.h, dir: 'S' },
      };
}

function nudge(pt, amount) {
  if (pt.dir === 'E') return { x: pt.x + amount, y: pt.y };
  if (pt.dir === 'W') return { x: pt.x - amount, y: pt.y };
  if (pt.dir === 'S') return { x: pt.x, y: pt.y + amount };
  return { x: pt.x, y: pt.y - amount };
}

function candidateOrthogonalPaths(start, end, stubStart, stubEnd, obstacles) {
  const candidates = [];
  const midX = (stubStart.x + stubEnd.x) / 2;
  const midY = (stubStart.y + stubEnd.y) / 2;

  candidates.push([start, stubStart, { x: midX, y: stubStart.y }, { x: midX, y: stubEnd.y }, stubEnd, end]);
  candidates.push([start, stubStart, { x: stubStart.x, y: midY }, { x: stubEnd.x, y: midY }, stubEnd, end]);
  candidates.push([start, stubStart, { x: stubEnd.x, y: stubStart.y }, stubEnd, end]);
  candidates.push([start, stubStart, { x: stubStart.x, y: stubEnd.y }, stubEnd, end]);

  // Add escape lanes above, below, left, and right of every obstacle.
  const xs = new Set([stubStart.x, stubEnd.x]);
  const ys = new Set([stubStart.y, stubEnd.y]);
  for (const r of obstacles) {
    xs.add(r.x - 16);
    xs.add(r.x + r.w + 16);
    ys.add(r.y - 16);
    ys.add(r.y + r.h + 16);
  }
  for (const yLane of ys) {
    candidates.push([start, stubStart, { x: stubStart.x, y: yLane }, { x: stubEnd.x, y: yLane }, stubEnd, end]);
  }
  for (const xLane of xs) {
    candidates.push([start, stubStart, { x: xLane, y: stubStart.y }, { x: xLane, y: stubEnd.y }, stubEnd, end]);
  }
  return candidates.map(simplifyOrtho);
}

/**
 * Computes a routed connector path between two nodes, avoiding all other node boxes.
 * Supports modes: "auto_orthogonal" | "auto_curved" | "manual".
 */
export function routeConnector({
  fromRect,
  toRect,
  obstacles = [],
  mode = 'auto_orthogonal',
  waypoints = [],
  padding = 12,
}) {
  const { start, end } = pickPorts(fromRect, toRect);

  if (mode === 'manual' && Array.isArray(waypoints) && waypoints.length > 0) {
    const pts = [start, ...waypoints.map((p) => ({ x: p.x, y: p.y })), end];
    return { mode, points: pts, svgPath: polylineToSvgPath(pts), labelAt: midpointOfPolyline(pts) };
  }

  const inflated = obstacles.map((r) => inflateRect(r, padding));
  const stubStart = nudge(start, padding + 8);
  const stubEnd = nudge(end, padding + 8);
  const candidates = candidateOrthogonalPaths(start, end, stubStart, stubEnd, inflated);

  let bestClear = null;
  let bestClearScore = Infinity;
  let bestFallback = candidates[0];
  let bestFallbackScore = Infinity;

  for (const pts of candidates) {
    const score = pathLength(pts) + (pts.length - 2) * 30;
    const clear = !pathHitsAnyObstacle(pts, inflated);
    if (clear && score < bestClearScore) {
      bestClear = pts;
      bestClearScore = score;
    }
    if (score < bestFallbackScore) {
      bestFallback = pts;
      bestFallbackScore = score;
    }
  }

  const chosen = bestClear || bestFallback;
  const svgPath = mode === 'auto_curved' ? smoothCurveSvgPath(chosen) : roundedOrthoSvgPath(chosen, 10);
  return {
    mode,
    points: chosen,
    clearOfObstacles: Boolean(bestClear),
    svgPath,
    labelAt: midpointOfPolyline(chosen),
  };
}

export function polylineToSvgPath(points) {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

export function roundedOrthoSvgPath(points, radius = 10) {
  if (points.length <= 2) return polylineToSvgPath(points);
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const v1 = { x: prev.x - curr.x, y: prev.y - curr.y };
    const v2 = { x: next.x - curr.x, y: next.y - curr.y };
    const l1 = Math.hypot(v1.x, v1.y);
    const l2 = Math.hypot(v2.x, v2.y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 1) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }
    const p1 = { x: curr.x + (v1.x / l1) * r, y: curr.y + (v1.y / l1) * r };
    const p2 = { x: curr.x + (v2.x / l2) * r, y: curr.y + (v2.y / l2) * r };
    d += ` L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${curr.x} ${curr.y} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export function smoothCurveSvgPath(points) {
  if (points.length <= 2) return polylineToSvgPath(points);
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    d += ` Q ${curr.x} ${curr.y} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export function midpointOfPolyline(points) {
  const total = pathLength(points);
  if (total === 0) return points[0] || { x: 0, y: 0 };
  let walked = 0;
  const target = total / 2;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (walked + seg >= target && seg > 0) {
      const t = (target - walked) / seg;
      return { x: Math.round((a.x + (b.x - a.x) * t) * 10) / 10, y: Math.round((a.y + (b.y - a.y) * t) * 10) / 10 };
    }
    walked += seg;
  }
  return points[Math.floor(points.length / 2)];
}
