/* Canvas camera (spec/40): the wheel and the trackpad pan and zoom around the pointer. The canvas goes on in every
   direction. A redraw or a zoom keeps the place the person is looking at. */
var CVC = { at: {}, g: null, t: 0, middle: false };

/* ---------- how far the canvas reaches ---------- */
/* the frame around everything on a canvas, or null when it is empty */
function cvExtent(c) {
  var x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9,
    add = function (b) {
      if (!b) return;
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + (b.w || 0));
      y1 = Math.max(y1, b.y + (b.h || 0));
    };
  allBoxes(null, c).forEach(add);
  groupsIn(c).forEach(function (g) {
    add(groupBox(g, c));
  });
  inksIn(c).forEach(function (e) {
    add(inkBox(inkPts(e)));
  });
  pinsOn(c.cid, true).forEach(add);
  return x1 < x0 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/* the drawing area starts at 0, 0. It grows left and up when something sits there, and right and down for a pinned
   comment that is beyond the notes. */
function cvReach(svg, c) {
  var e = cvExtent(c),
    vb = (svg.getAttribute('viewBox') || '').split(' ').map(Number);
  if (!e || vb.length !== 4) return;
  var pad = S.fit ? 16 : 24,
    dx = vb[0] - Math.min(vb[0], e.x - pad),
    dy = vb[1] - Math.min(vb[1], e.y - pad);
  if (!S.fit && e.x >= 0) dx = 0;
  if (!S.fit && e.y >= 0) dy = 0;
  var W = Math.max(vb[2], e.x + e.w + pad - vb[0]) + dx,
    H = Math.max(vb[3], e.y + e.h + pad - vb[1]) + dy;
  if (W === vb[2] && H === vb[3]) return;
  svg.setAttribute('viewBox', [vb[0] - dx, vb[1] - dy, W, H].join(' '));
  if (S.fit) return;
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.style.width = Math.round(W * bZoom()) + 'px';
  svg.style.height = Math.round(H * bZoom()) + 'px';
}

/* ---------- keeping the place ---------- */
function cvFirst() {
  var svg = document.querySelector('#view svg.board'),
    wrap = svg && uiWrapOf(svg);
  return wrap ? { svg: svg, wrap: wrap } : null;
}
/* the canvas point at the top left of the view. A scroll distance would not do, because the area can grow. */
function cvCorner(v) {
  var k = svgScale(v.svg),
    vb = v.svg.viewBox.baseVal;
  return { x: vb.x + v.wrap.scrollLeft * k, y: vb.y + v.wrap.scrollTop * k };
}
function cvScrollTo(v, p) {
  var k = svgScale(v.svg),
    vb = v.svg.viewBox.baseVal;
  v.wrap.scrollLeft = (p.x - vb.x) / k;
  v.wrap.scrollTop = (p.y - vb.y) / k;
}
/* a canvas seen for the first time opens at the corner of what is on it */
function cvHome(v) {
  var e = cvExtent(v.svg.__c || MAIN);
  return { x: Math.min(0, e ? e.x - 24 : 0), y: Math.min(0, e ? e.y - 24 : 0) };
}
function cvKeepPlace(d0) {
  return function () {
    var old = cvFirst(),
      was = CVC.place;
    if (old && was && !old.wrap.classList.contains('fit') && !S.dragging) CVC.at[was] = cvCorner(old);
    var r = d0.apply(this, arguments);
    if (!uiNew() || S.dragging) return r;
    CVC.place = uiPlace();
    var v = S.fit ? null : cvFirst();
    if (v) cvScrollTo(v, CVC.at[CVC.place] || cvHome(v));
    cvDots();
    return r;
  };
}
/* the dots are part of the canvas: they move and zoom with it, and never crowd together */
function cvDots() {
  var v = cvFirst();
  if (!v) return;
  var z = 1 / svgScale(v.svg),
    vb = v.svg.viewBox.baseVal,
    step = 20 * z;
  while (step < 12) step *= 2;
  v.svg.style.setProperty('--cv-dot', step.toFixed(2) + 'px');
  v.svg.style.backgroundPosition = (-vb.x * z).toFixed(2) + 'px ' + (-vb.y * z).toFixed(2) + 'px';
}

/* ---------- zoom ---------- */
function cvLimit(z) {
  return Math.max(BZ_STEPS[0], Math.min(BZ_STEPS[BZ_STEPS.length - 1], z));
}
/* zoom to z, keeping what is at pt (screen pixels) in place */
function cvZoomAt(z, pt) {
  var v = cvFirst();
  if (!v) return false;
  cvWheelEnd();
  var g = { svg: v.svg };
  g.cam = uiCamStart(g, [pt || cvMiddle(v)]);
  if (!g.cam) return false;
  g.cam.k = cvLimit(z) / g.cam.s0;
  uiCamEnd(g);
  /* no click follows a key or a button away from the canvas */
  S.skipClick = false;
  return true;
}
function cvMiddle(v) {
  var r = v.wrap.getBoundingClientRect();
  return { x: r.left + v.wrap.clientWidth / 2, y: r.top + v.wrap.clientHeight / 2 };
}
/* zoom so a frame (canvas units) fills the view, never closer than 150% */
function cvShow(f) {
  var v = f && cvFirst();
  if (!v) return;
  cvWheelEnd();
  var z = Math.min((v.wrap.clientWidth - 96) / Math.max(1, f.w), (v.wrap.clientHeight - 220) / Math.max(1, f.h), 1.5);
  S.fit = false;
  S.bzoom = cvLimit(z);
  uiMenuClose();
  draw();
  v = cvFirst();
  if (!v) return;
  var k = svgScale(v.svg);
  cvScrollTo(v, {
    x: f.x + f.w / 2 - (v.wrap.clientWidth * k) / 2,
    y: f.y + f.h / 2 - (v.wrap.clientHeight * k) / 2,
  });
}
function cvFrameOf(ids, c) {
  var bs = ids
    .map(function (id) {
      return boxOf(id, c);
    })
    .filter(Boolean);
  return frameOf(bs);
}

/* ---------- wheel, trackpad and pinch ---------- */
/* A run of wheel events is one gesture: the picture of the canvas moves, and one drawing follows when it stops. */
function cvWheelCam(svg, pt) {
  if (CVC.g && CVC.g.svg !== svg) cvWheelEnd();
  if (!CVC.g) {
    if (S.dragging) return null;
    uiMenuClose();
    var g = { svg: svg };
    g.cam = uiCamStart(g, [pt]);
    if (!g.cam) return null;
    CVC.g = g;
  }
  clearTimeout(CVC.t);
  CVC.t = setTimeout(cvWheelEnd, 140);
  return CVC.g;
}
function cvWheelEnd() {
  var g = CVC.g;
  if (!g) return;
  clearTimeout(CVC.t);
  CVC.g = null;
  var skip = S.skipClick;
  uiCamEnd(g);
  S.skipClick = skip;
}
function cvWheel(e) {
  var svg = e.target.closest && e.target.closest('svg.board'),
    wrap = svg && uiWrapOf(svg);
  if (!uiNew() || !wrap) return;
  var zoom = e.ctrlKey || e.metaKey;
  /* a zoom redraws the canvas, which would close the note being typed in. The page must not zoom instead. */
  if (S.endEdit) {
    if (zoom) e.preventDefault();
    return;
  }
  /* the browser scrolls the canvas by itself, except when it is fitted to the screen or a zoom is still running */
  if (!zoom && !S.fit && !CVC.g) return;
  if (!zoom && e.target.closest('foreignObject')) return;
  e.preventDefault();
  var g = cvWheelCam(svg, { x: e.clientX, y: e.clientY });
  if (!g) return;
  var c = g.cam,
    line = e.deltaMode === 1 ? 16 : 1,
    dy = e.deltaY * line;
  if (zoom) {
    /* a mouse wheel notch is one even step; a trackpad pinch follows the fingers */
    var by = Math.abs(dy) >= 50 ? (dy > 0 ? 1 / 1.2 : 1.2) : Math.exp(-dy * 0.01);
    c.k = cvLimit(c.s0 * c.k * by) / c.s0;
    uiCamMove(g, [c.m]);
  } else uiCamMove(g, [{ x: c.m.x - e.deltaX * line, y: c.m.y - dy }]);
}
/* Safari on a Mac sends its own pinch events. A touch screen's fingers are handled with the other touch gestures. */
function cvPinch(e) {
  var svg = e.target.closest && e.target.closest('svg.board');
  if (!uiNew() || !svg || navigator.maxTouchPoints || S.endEdit) return;
  e.preventDefault();
  if (e.type === 'gestureend') {
    cvWheelEnd();
    return;
  }
  var g = cvWheelCam(svg, { x: e.clientX, y: e.clientY });
  if (!g) return;
  if (e.type === 'gesturestart') g.k0 = g.cam.k;
  g.cam.k = cvLimit(g.cam.s0 * (g.k0 || 1) * e.scale) / g.cam.s0;
  uiCamMove(g, [g.cam.m]);
}

/* ---------- Space or the middle button and a drag. The right button's drag (88d) uses cvHand too. ---------- */
function cvHandDown(e) {
  CVC.middle = false;
  var svg = e.target.closest && e.target.closest('svg.board');
  if (!uiNew() || !svg || e.pointerType === 'touch' || S.endEdit) return;
  if (e.button !== 1 && !(e.button === 0 && UIB.space)) return;
  if (!cvHand(svg, { x: e.clientX, y: e.clientY }, e)) return;
  /* this also keeps Windows from starting its own scrolling */
  e.preventDefault();
  e.stopPropagation();
  CVC.middle = e.button === 1;
}
/* the canvas follows the pointer from the point from (screen pixels) until the button of press e comes up */
function cvHand(svg, from, e) {
  var g = { svg: svg },
    id = e.pointerId,
    main = e.type === 'pointerdown' && e.button === 0,
    wrap = uiWrapOf(svg);
  uiMenuClose();
  g.cam = uiCamStart(g, [from]);
  if (!g.cam) return false;
  wrap.classList.add('panning');
  var move = function (ev) {
      if (ev.pointerId === id) uiCamMove(g, [{ x: ev.clientX, y: ev.clientY }]);
    },
    up = function (ev) {
      if (ev.pointerId !== id) return;
      ['pointermove', 'pointerup', 'pointercancel'].forEach(function (t) {
        window.removeEventListener(t, t === 'pointermove' ? move : up, true);
      });
      wrap.classList.remove('panning');
      uiCamEnd(g);
      /* only the main button is followed by a click */
      if (!main) S.skipClick = false;
    };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return true;
}

/* ---------- minimap: the whole canvas, with the view as a frame. Press or drag to go there. ---------- */
var cvOldMap = miniMap;
miniMap = function (wrap, svg, c) {
  if (!uiNew()) return cvOldMap.apply(this, arguments);
  var MW = 170,
    view = s('rect', { class: 'mmvp', rx: 2 }),
    m = s('svg', { class: 'mm', width: MW, height: 90, role: 'img', 'aria-label': 'Minimap. Click to jump.' }),
    e = cvExtent(c) || { x: 0, y: 0, w: 900, h: 520 },
    f = { x: e.x - 80, y: e.y - 80, w: e.w + 160, h: e.h + 160 };
  m.setAttribute('viewBox', [f.x, f.y, f.w, f.h].join(' '));
  boardBoxes(c).forEach(function (b) {
    var st = b.kind === 'note' ? 'note' : { official: 'ok', 'my link': 'link' }[b.o.status] || 'todo';
    m.append(s('rect', { class: 'mmb ' + st, x: b.x, y: b.y, width: b.w, height: b.h, rx: 6 }));
  });
  m.append(view);
  var upd = function () {
    if (!svg.isConnected) return;
    var k = svgScale(svg),
      p = cvCorner({ svg: svg, wrap: wrap });
    view.setAttribute('x', p.x);
    view.setAttribute('y', p.y);
    view.setAttribute('width', wrap.clientWidth * k);
    view.setAttribute('height', wrap.clientHeight * k);
  };
  wrap.addEventListener('scroll', upd);
  requestAnimationFrame(upd);
  var go = function (ev) {
    var p = svgPt(m, ev),
      k = svgScale(svg);
    cvScrollTo({ svg: svg, wrap: wrap }, { x: p.x - (wrap.clientWidth * k) / 2, y: p.y - (wrap.clientHeight * k) / 2 });
  };
  m.addEventListener('pointerdown', function (ev) {
    m.setPointerCapture(ev.pointerId);
    go(ev);
  });
  m.addEventListener('pointermove', function (ev) {
    if (ev.buttons) go(ev);
  });
  return h('div', { class: 'mmwrap', title: 'Minimap: the whole canvas. The frame shows where you are.' }, m);
};

/* ---------- keys: plus and minus zoom, 0 is actual size, Shift+1 fits all, Shift+2 fits what is picked ---------- */
function cvZoomKey(e, c) {
  if (e.shiftKey && e.code === 'Digit1') {
    if (!S.fit) uiToolRun('fit');
  } else if (e.shiftKey && e.code === 'Digit2') cvShow(cvFrameOf(cvPicked(c), c) || cvExtent(c));
  else if (e.key === '+' || e.key === '=') zoomStep(1);
  else if (e.key === '-') zoomStep(-1);
  else if (e.key === '0') cvZoomAt(1);
  else return false;
  return true;
}
(function () {
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board');
    if (svg) cvReach(svg, c || MAIN);
    return st;
  };
  draw = cvKeepPlace(draw);
  /* typing on a phone zooms in; afterwards the view goes back to the same place on the canvas */
  var room = uiEditRoom,
    back = uiEditBack;
  uiEditRoom = function (svg) {
    var at = cvCorner({ svg: svg, wrap: uiWrapOf(svg) }),
      r = room.apply(this, arguments);
    if (UIB.back && r !== svg) UIB.back.corner = at;
    return r;
  };
  uiEditBack = function () {
    var k = UIB.back;
    back.apply(this, arguments);
    var v = k && k.corner && k.place === uiPlace() && !S.fit && S.bzoom === k.z && cvFirst();
    if (v) cvScrollTo(v, k.corner);
  };
  var zoom = setZoom,
    step = zoomStep;
  setZoom = function (z) {
    if (!uiNew() || S.dragging || !cvZoomAt(z)) return zoom.apply(this, arguments);
  };
  zoomStep = function () {
    var v = uiNew() && S.fit && cvFirst();
    /* from Fit, a step starts at the size on screen */
    if (v) S.bzoom = 1 / svgScale(v.svg);
    return step.apply(this, arguments);
  };
  var keys = cvKeyDown;
  cvKeyDown = function (e, c) {
    if (!e.metaKey && !e.ctrlKey && cvZoomKey(e, c)) return true;
    return keys.apply(this, arguments);
  };
  document.addEventListener('wheel', cvWheel, { passive: false, capture: true });
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (t) {
    document.addEventListener(t, cvPinch, { passive: false });
  });
  /* a press ends a zoom that is still settling, so it lands on the canvas as drawn */
  window.addEventListener('pointerdown', cvWheelEnd, true);
  window.addEventListener('pointerdown', cvHandDown, true);
  /* Linux pastes the last selected text after a middle press, which here only moves the canvas */
  window.addEventListener(
    'keydown',
    function () {
      CVC.middle = false;
    },
    true,
  );
  window.addEventListener(
    'paste',
    function (e) {
      if (!CVC.middle) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
})();
