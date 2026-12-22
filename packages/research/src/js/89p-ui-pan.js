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
  /* no redraw swaps the board under the fingers */
  S.dragging = true;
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
  if (c.off) c.m = { x: c.m.x - c.off.x, y: c.m.y - c.off.y };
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
  S.dragging = false;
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
/* where the person is: the workspace, the view and the page. A selection is not a place. */
function uiPlace() {
  return [S.topicId || '', S.view, S.view === 'pages' ? S.page || '' : ''].join('|');
}
/* a board seen for the first time opens at its first corner, not in the empty room around it */
function uiHome(w) {
  var vb = w.querySelector('svg.board') && w.querySelector('svg.board').viewBox.baseVal,
    z = bZoom();
  return vb && vb.width ? [Math.max(0, -vb.x * z - 8), Math.max(0, -vb.y * z - 8)] : [0, 0];
}
/* a redraw keeps each board where it was scrolled to. A tap on a note, an edit, a reply or someone else's change must
   not jump the board back to its corner. Coming back to a board brings back its place too. */
function uiKeepScroll(d0) {
  UIB.at = {};
  return function () {
    var old = [].slice.call(document.querySelectorAll('#view .boardwrap')),
      was = UIB.place,
      fit = !!old[0] && old[0].classList.contains('fit');
    if (was && old.length && !fit)
      UIB.at[was] = old.map(function (w) {
        return [w.scrollLeft, w.scrollTop];
      });
    var r = d0.apply(this, arguments);
    if (!uiNew() || S.dragging) return r;
    var place = (UIB.place = uiPlace()),
      kept = fit && was === place ? null : UIB.at[place];
    if (S.fit) return r;
    [].forEach.call(document.querySelectorAll('#view .boardwrap'), function (w, i) {
      var at = (kept && kept[i]) || uiHome(w);
      w.scrollLeft = at[0];
      w.scrollTop = at[1];
    });
    return r;
  };
}
/* the Pan tool moves the board wherever the finger lands, on a note too. A tap on a note still opens its menu. */
function uiPanDown(g, e) {
  var on = e.target.closest('.drag'),
    touch = e.pointerType === 'touch',
    pan = S.btool === 'pan' || UIB.space;
  if (!pan || g.cam || UIB.pts.size || inkOn(g.svg.__c)) return false;
  if (e.target.closest('foreignObject,.tk-linkdot') || (!touch && (on || !S.fit))) return false;
  if (S.endEdit) S.endEdit();
  g.cam = uiCamStart(g, [{ x: e.clientX, y: e.clientY }]);
  if (!g.cam) return false;
  g.camId = e.pointerId;
  g.cam.tap = on ? on.getAttribute('data-id') : '';
  uiMenuClose();
  if (touch) UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try {
    g.svg.setPointerCapture(e.pointerId);
  } catch (er) {}
  return true;
}
/* a one-finger drag on empty space that has just begun: the board follows from where the finger landed */
function uiPanFrom(g, p, e) {
  g.cam = uiCamStart(g, [p]);
  if (!g.cam) return;
  g.camId = e.pointerId;
  g.cam.moved = true;
  try {
    g.svg.setPointerCapture(e.pointerId);
  } catch (er) {}
  uiCamMove(g, [{ x: e.clientX, y: e.clientY }]);
}
/* a second finger joins a one-finger pan: carry on from here with both */
function uiPanJoin(g, e) {
  UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  var pts = Array.from(UIB.pts.values()),
    m = uiCamMid(pts),
    c = g.cam;
  c.off = { x: m.x - c.m.x, y: m.y - c.m.y };
  c.d0 = uiCamSpan(pts) || 1;
  c.moved = true;
  g.camId = null;
}
/* the finger lifts without moving: a tap on a note opens its menu, on empty space it clears the selection */
function uiPanTap(g) {
  var id = g.cam.tap;
  g.cam = null;
  g.camId = null;
  S.dragging = false;
  S.skipClick = true;
  if (S.ctxTouch || UIB.ring) return;
  if (id) {
    clickBox(id, g.svg.__c);
    return;
  }
  S.sel = '';
  S.multi = [];
  render();
}
/* Before anything else sees a touch. A second finger, wherever it lands, ends what the first one began on a box, and
   a tap just before it opens no menu. A first finger means no other is down, even if its lift was never reported. */
function uiTouchDown(e) {
  if (!uiNew() || e.pointerType !== 'touch') return;
  if (e.isPrimary) {
    UIB.pts.clear();
    return;
  }
  if (S.dropDrag) S.dropDrag();
  clearTimeout(S.tapT);
  S.lastTap = null;
}
(function () {
  window.addEventListener('pointerdown', uiTouchDown, true);
  draw = uiKeepScroll(draw);
  var down = uiGDown,
    move = uiGMove,
    up = uiGUp,
    pts = function () {
      return Array.from(UIB.pts.values());
    };
  uiGDown = function (g, e) {
    if (uiNew() && uiPanDown(g, e)) {
      e.stopPropagation();
      if (e.pointerType !== 'touch') e.preventDefault();
      return;
    }
    if (uiNew() && g.cam && g.camId != null && e.pointerType === 'touch') {
      uiPanJoin(g, e);
      e.stopPropagation();
      return;
    }
    down.apply(this, arguments);
    /* two fingers: take over from the scrolling pan, which cannot move a board drawn to fit */
    if (g.two && !g.cam) {
      g.two = null;
      g.cam = uiCamStart(g, pts());
      if (g.cam) g.cam.moved = true;
    }
  };
  uiGMove = function (g, e) {
    if (g.cam && g.camId != null) {
      if (e.pointerId === g.camId) {
        var c = g.cam;
        if (UIB.pts.has(e.pointerId)) UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (Math.abs(e.clientX - c.m0.x) + Math.abs(e.clientY - c.m0.y) >= 8) c.moved = true;
        if (c.moved) uiCamMove(g, [{ x: e.clientX, y: e.clientY }]);
      }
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
      if (g.cam.moved) uiCamEnd(g);
      else uiPanTap(g);
      e.stopPropagation();
      return;
    }
    up.apply(this, arguments);
  };
})();
