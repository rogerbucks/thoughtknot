/* Interface board pan and zoom (spec/30): two fingers, or the Pan tool, move the board from any zoom, Fit included. */
/* The gesture moves a picture of the board, so nothing redraws under the fingers. When it ends, the board is drawn
   once at the new zoom and scrolled so the point first touched sits under the fingers again. */
function uiCamMid(pts) {
  var x = 0,
    y = 0;
  pts.forEach(function (q) {
    x += q.x;
    y += q.y;
  });
  return { x: x / pts.length, y: y / pts.length };
}
function uiCamSpan(pts) {
  return pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
}
function uiCamStart(g, pts) {
  var ctm = g.svg.getScreenCTM(),
    r = g.svg.getBoundingClientRect(),
    m = uiCamMid(pts);
  if (!ctm || !uiWrapOf(g.svg)) return null;
  var q = g.svg.createSVGPoint();
  q.x = m.x;
  q.y = m.y;
  return {
    m0: m,
    m: m,
    d0: uiCamSpan(pts) || 1,
    k: 1,
    s0: ctm.a,
    p: q.matrixTransform(ctm.inverse()),
    ox: m.x - r.left,
    oy: m.y - r.top,
  };
}
function uiCamMove(g, pts) {
  var c = g.cam;
  c.m = uiCamMid(pts);
  if (pts.length > 1) c.k = uiCamSpan(pts) / c.d0;
  g.svg.style.transformOrigin = c.ox + 'px ' + c.oy + 'px';
  g.svg.style.transform =
    'translate(' + (c.m.x - c.m0.x) + 'px,' + (c.m.y - c.m0.y) + 'px) scale(' + c.k.toFixed(3) + ')';
}
function uiCamEnd(g) {
  var c = g.cam;
  g.cam = null;
  g.camId = null;
  S.skipClick = true;
  g.svg.style.transform = '';
  S.bzoom = Math.max(BZ_STEPS[0], Math.min(BZ_STEPS[BZ_STEPS.length - 1], c.s0 * c.k));
  S.fit = false;
  /* drawn now, not on the next frame, so the scroll below lands on the new board */
  draw();
  var svg = document.querySelector('#view svg.board'),
    w = svg && uiWrapOf(svg),
    ctm = svg && svg.getScreenCTM();
  if (!w || !ctm) return;
  var q = svg.createSVGPoint();
  q.x = c.p.x;
  q.y = c.p.y;
  var at = q.matrixTransform(ctm);
  w.scrollLeft += at.x - c.m.x;
  w.scrollTop += at.y - c.m.y;
}
/* a redraw keeps each board where it was scrolled to. An edit, a reply or someone else's change must not jump the
   board back to its corner. */
function uiKeepScroll(d0) {
  return function () {
    var key = location.hash,
      kept = [].map.call(document.querySelectorAll('#view .boardwrap'), function (w) {
        return [w.scrollLeft, w.scrollTop];
      }),
      r = d0.apply(this, arguments);
    if (uiNew() && key === location.hash)
      [].forEach.call(document.querySelectorAll('#view .boardwrap'), function (w, i) {
        if (!kept[i]) return;
        w.scrollLeft = kept[i][0];
        w.scrollTop = kept[i][1];
      });
    return r;
  };
}
(function () {
  draw = uiKeepScroll(draw);
  var down = uiGDown,
    move = uiGMove,
    up = uiGUp,
    pts = function () {
      return Array.from(UIB.pts.values());
    };
  uiGDown = function (g, e) {
    /* the Pan tool from Fit: there is nothing to scroll, so move the picture instead */
    if (uiNew() && S.fit && (S.btool === 'pan' || UIB.space) && !e.target.closest('.drag')) {
      g.cam = uiCamStart(g, [{ x: e.clientX, y: e.clientY }]);
      g.camId = e.pointerId;
      if (g.cam) {
        try {
          g.svg.setPointerCapture(e.pointerId);
        } catch (er) {}
        e.stopPropagation();
        e.preventDefault();
        return;
      }
    }
    down.apply(this, arguments);
    /* two fingers: take over from the scrolling pan, which cannot move a board drawn to fit */
    if (g.two && !g.cam) {
      g.two = null;
      g.cam = uiCamStart(g, pts());
    }
  };
  uiGMove = function (g, e) {
    if (g.cam && g.camId != null) {
      if (e.pointerId === g.camId) uiCamMove(g, [{ x: e.clientX, y: e.clientY }]);
      e.stopPropagation();
      return;
    }
    move.apply(this, arguments);
    if (g.cam && e.pointerType === 'touch') {
      if (UIB.pts.size > 1) uiCamMove(g, pts());
      e.stopPropagation();
    }
  };
  uiGUp = function (g, e) {
    if (g.cam && (g.camId == null || e.pointerId === g.camId)) {
      UIB.pts.delete(e.pointerId);
      uiCamEnd(g);
      e.stopPropagation();
      return;
    }
    up.apply(this, arguments);
  };
})();
