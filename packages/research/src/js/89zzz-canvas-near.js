/* Canvas, picking by a click (spec/40). A click on or near something picks the closest one. An outline shows which one
   before the click. A second click on the same place steps to what lies beneath. */
var CVN = { mouse: 10, touch: 22, at: null, over: null, wait: 0 };

/* ---------- what is near a point ---------- */
/* the points along a drawn link, from its path: straight, or a curve with two bends */
function cvLinePoints(path) {
  var n = (path.getAttribute('d') || '').match(/-?[\d.]+(?:e-?\d+)?/g) || [],
    p = n.map(Number),
    out = [];
  if (p.length === 4) return [p.slice(0, 2), p.slice(2)];
  if (p.length !== 8) return [];
  for (var i = 0; i <= 16; i++) {
    var t = i / 16,
      u = 1 - t,
      k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    out.push([
      k[0] * p[0] + k[1] * p[2] + k[2] * p[4] + k[3] * p[6],
      k[0] * p[1] + k[1] * p[3] + k[2] * p[5] + k[3] * p[7],
    ]);
  }
  return out;
}
/* how far a point is from a run of points */
function cvLineGap(pts, x, y) {
  var best = Infinity;
  for (var i = 1; i < pts.length; i++) {
    var a = pts[i - 1],
      dx = pts[i][0] - a[0],
      dy = pts[i][1] - a[1],
      len = dx * dx + dy * dy,
      t = len ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}
function cvBoxGap(b, x, y) {
  return Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
}
/* Everything within reach of a place on the screen, the closest first: [{id, kind, d, g}]. A link's id starts with l:
   or r:, as it does in the drawing. Of two that are as close, the one drawn on top comes first, and a group frame comes
   after what it holds. */
function cvNearAll(svg, c, x, y, reach) {
  var p = svgPt(svg, { clientX: x, clientY: y }),
    far = reach * svgScale(svg),
    out = [];
  svg.querySelectorAll('.drag[data-id]').forEach(function (g) {
    var id = g.getAttribute('data-id'),
      b = boxOf(id, c),
      d = b ? cvBoxGap(b, p.x, p.y) : Infinity;
    if (d <= far) out.unshift({ id: id, kind: b.kind, d: d, g: g });
  });
  svg.querySelectorAll('.bedge[data-id]').forEach(function (g) {
    var path = g.querySelector('path'),
      d = path && g.getAttribute('data-id') ? cvLineGap(cvLinePoints(path), p.x, p.y) : Infinity;
    if (d <= far) out.push({ id: g.getAttribute('data-id'), kind: 'link', d: d, g: g });
  });
  /* the ink tools put their own two functions here: near(point, reach, canvas) and pick(id) */
  if (UIB.ink) {
    var ink = UIB.ink.near(p, far, c);
    if (ink) out.push({ id: ink.id, kind: 'ink', d: ink.d, g: ink.g || null });
  }
  var rank = function (q) {
    return q.kind === 'group' ? 1 : 0;
  };
  return out.sort(function (a, b) {
    return rank(a) - rank(b) || a.d - b.d;
  });
}
function cvPickReach() {
  return UIB.lastType === 'touch' ? CVN.touch : CVN.mouse;
}

/* ---------- picking ---------- */
function cvPickNear(q, c) {
  if (q.kind === 'link') cvLinkPick(q.id, c);
  else if (q.kind === 'ink') UIB.ink.pick(q.id);
  else clickBox(q.id, c);
}
/* What a click at a place picks: the closest. Clicked again in the same place, the next one beneath.
   After Escape, or a click elsewhere, it starts from the top again. */
function cvNearNext(all, x, y) {
  var was = CVN.at,
    same = was && Math.hypot(was.x - x, was.y - y) < 5 && now() - was.t < 8000,
    i = same
      ? all.findIndex(function (q) {
          return q.id === was.id;
        })
      : -1,
    q = all[(i + 1) % all.length];
  CVN.at = { x: x, y: y, id: q.id, t: now() };
  return q;
}
/* A click on empty canvas, or on a line. Returns true when it picked something. While two notes are being linked, only
   a box will do. */
function cvNearClick(svg, x, y) {
  var c = svg.__c || MAIN,
    all = cvNearAll(svg, c, x, y, cvPickReach()).filter(function (q) {
      return !S.connect || (q.kind !== 'link' && q.kind !== 'ink' && q.kind !== 'group');
    });
  if (!all.length) {
    CVN.at = null;
    return false;
  }
  cvPickNear(cvNearNext(all, x, y), c);
  return true;
}
/* may a click pick at all? Not while drawing, moving the canvas or typing. */
function cvMayPick(svg) {
  return uiNew() && S.btool !== 'pan' && !inkOn(svg.__c || MAIN) && !S.dragging;
}
(function () {
  var click = uiGClick,
    up = uiGUp,
    box = clickBox;
  uiGClick = function (g, e) {
    var d = UIB.down,
      still = d && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) <= 6;
    if (
      still &&
      !d.shut &&
      !S.skipClick &&
      UIB.lastType !== 'touch' &&
      !e.shiftKey &&
      !e.target.closest('.drag,.tk-linkdot') &&
      cvMayPick(g.svg) &&
      cvNearClick(g.svg, e.clientX, e.clientY)
    ) {
      e.stopPropagation();
      return;
    }
    click.apply(this, arguments);
  };
  /* a finger's tap on empty canvas ends here */
  uiGUp = function (g, e) {
    var p = g.pend,
      tap = p && !g.two && !p.shut && e.type === 'pointerup' && !S.ctxTouch && !UIB.ring && UIB.pts.size === 1;
    if (e.pointerType === 'touch' && tap && cvMayPick(g.svg) && cvNearClick(g.svg, e.clientX, e.clientY)) {
      g.pend = null;
      UIB.pts.delete(e.pointerId);
      S.skipClick = true;
      return;
    }
    up.apply(this, arguments);
  };
  /* A click on a box: something small inside a group frame comes before the frame, and a second click goes beneath. */
  clickBox = function (id, c) {
    var d = UIB.down,
      svg = d && document.querySelector('#view svg.board[data-cid="' + (c || MAIN).cid + '"]');
    if (!uiNew() || !svg || UIB.details || S.connect || CVN.busy) return box.apply(this, arguments);
    var all = cvNearAll(svg, c || MAIN, d.x, d.y, 0.5),
      hit = all.some(function (q) {
        return q.id === id;
      }),
      b = boxOf(id, c || MAIN);
    if (hit && b && b.kind === 'group')
      all = cvNearAll(svg, c || MAIN, d.x, d.y, cvPickReach()).filter(function (q) {
        return q.id === id || q.kind !== 'group';
      });
    var q = hit && all.length > 1 ? cvNearNext(all, d.x, d.y) : null;
    if (!q || q.id === id) return box.apply(this, arguments);
    CVN.busy = true;
    try {
      return cvPickNear(q, c || MAIN);
    } finally {
      CVN.busy = false;
    }
  };
})();

/* ---------- the outline before a click ---------- */
function cvOver(g) {
  if (CVN.over === g) return;
  if (CVN.over) CVN.over.classList.remove('tk-near');
  CVN.over = g;
  if (g) g.classList.add('tk-near');
}
function cvOverAt(x, y) {
  var el = document.elementFromPoint(x, y),
    svg = el && el.closest('svg.board');
  if (!svg || !svg.__c || !cvMayPick(svg) || UIB.space || el.closest('.tk-linkdot')) return cvOver(null);
  var on = el.closest('.drag'),
    q = cvNearAll(svg, svg.__c, x, y, CVN.mouse)[0];
  /* the box under the pointer is what a click hits, unless it is a frame */
  if (on && (!q || !on.classList.contains('grp'))) return cvOver(on);
  cvOver(q ? q.g : null);
}
window.addEventListener(
  'keydown',
  function (e) {
    if (e.key === 'Escape') CVN.at = null;
  },
  true,
);
window.addEventListener(
  'pointermove',
  function (e) {
    if (e.pointerType !== 'mouse' || !uiNew()) return;
    CVN.x = e.clientX;
    CVN.y = e.clientY;
    if (e.buttons) {
      cvOver(null);
      return;
    }
    if (CVN.wait) return;
    CVN.wait = requestAnimationFrame(function () {
      CVN.wait = 0;
      cvOverAt(CVN.x, CVN.y);
    });
  },
  { capture: true, passive: true },
);
