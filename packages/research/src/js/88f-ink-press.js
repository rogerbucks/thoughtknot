/* Clicking ink, part 2 of 3 (spec/14): the presses. A press on ink never makes a note. */
/* ink can be picked while nothing else has the canvas: not in Draw, Connect, Pan or Lasso, nor while Claude reads it */
function inkFree(c) {
  return uiNew() && !!c && !inkOn(c) && !S.connect && !UIB.space && (S.btool || 'select') === 'select' && !INKC.on;
}
/* The stroke a press is on. Over a note, a link or a group, only a press right on the stroke counts. */
function inkUnder(svg, e) {
  var c = svg.__c,
    t = e.target;
  if (!t || !t.closest || !inkFree(c) || t.closest('.tk-linkdot,.rsz,foreignObject')) return null;
  return inkHit(svg, c, e, !!t.closest('.drag,.bedge'));
}
/* inside the frame of what is picked, between its strokes: a drag there moves it too */
function inkInside(svg, e) {
  var b = INKP.ids.length && inkFree(svg.__c) && INKP.c.cid === svg.__c.cid && inkPickBox();
  return !!b && !e.target.closest('.drag,.bedge') && inkNear(b, svgPt(svg, e), 10);
}
/* follows a press on the window, because a redraw may replace the canvas under it */
function inkPress(svg, e, hit) {
  var p0 = svgPt(svg, e),
    k = svgScale(svg),
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, dx: 0, dy: 0 },
    c = svg.__c;
  INKP.drag = d;
  INKP.ate = true;
  var end = function () {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('pointerdown', other, true);
      if (d.moved) S.dragging = false;
      INKP.drag = null;
    },
    move = function (ev) {
      if (ev.pointerId !== d.id) return;
      if (!d.moved) {
        if (Math.abs(ev.clientX - d.x) + Math.abs(ev.clientY - d.y) < 6) return;
        d.moved = true;
        /* a drag of ink not picked yet picks its sketch first */
        if (hit && INKP.ids.indexOf(hit.id) < 0) inkPick(hit, c);
        uiMenuClose();
        S.dragging = true;
      }
      d.dx = (ev.clientX - d.x) * k;
      d.dy = (ev.clientY - d.y) * k;
      inkShift(d.dx, d.dy);
    },
    up = function (ev) {
      if (ev.pointerId !== d.id) return;
      end();
      if (d.moved) {
        inkMove(d.dx, d.dy);
        inkMenu();
      } else if (hit) inkPick(hit, c, ev.shiftKey);
      else inkClear();
    },
    stop = function () {
      end();
      if (d.moved) {
        INKP.live = {};
        inkPicked().forEach(function (r) {
          INK_SEEN.delete(r);
        });
        render();
      }
    },
    /* a second finger moves the canvas instead */
    other = function (ev) {
      if (ev.pointerId !== d.id) stop();
    };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', stop, true);
  window.addEventListener('pointerdown', other, true);
  return p0;
}
(function () {
  var down = uiGDown;
  uiGDown = function (g, e) {
    INKP.ate = false;
    INKP.tap = null;
    if (!uiNew() || e.button > 0 || INKP.drag) return down.apply(this, arguments);
    var touch = e.pointerType === 'touch',
      hit = UIB.pts.size && touch ? null : inkUnder(g.svg, e),
      had = INKP.ids.length > 0 && !UIB.shut,
      mine = hit ? INKP.ids.indexOf(hit.id) >= 0 : inkInside(g.svg, e);
    /* one finger on ink not picked yet still moves the canvas; only a tap picks it. A stroke over a note is pressed
       itself, or the note under it would take the tap. */
    if ((hit && (!touch || e.target.closest('.drag'))) || (mine && !(touch && UIB.pts.size))) {
      if (touch) UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      UIB.lastType = e.pointerType;
      if (S.endEdit) S.endEdit();
      e.preventDefault();
      e.stopImmediatePropagation();
      inkPress(g.svg, e, hit);
      return;
    }
    if (hit) INKP.tap = { hit: hit, c: g.svg.__c };
    else if ((!touch || !UIB.pts.size) && !e.shiftKey) inkClear();
    var r = down.apply(this, arguments);
    /* a press that puts ink away, or comes while Claude reads it, makes no note */
    if ((had && !hit) || INKC.on) {
      if (UIB.down) UIB.down.sel = true;
      if (g.pend) g.pend.sel = true;
    }
    return r;
  };
  var up = uiGUp;
  uiGUp = function (g, e) {
    var t = INKP.tap,
      ink = t && e.pointerType === 'touch' && g.pend && !g.two && !UIB.ring;
    INKP.tap = null;
    if (!ink || e.type === 'pointercancel' || UIB.swipe) return up.apply(this, arguments);
    g.pend = null;
    UIB.pts.delete(e.pointerId);
    INKP.ate = true;
    S.skipClick = true;
    e.stopPropagation();
    inkPick(t.hit, t.c);
  };
  var click = uiGClick;
  uiGClick = function (g, e) {
    if (!INKP.ate) return click.apply(this, arguments);
    INKP.ate = false;
    e.stopImmediatePropagation();
  };
  /* held on ink, a finger or the right button picks it and shows the ink actions instead of the tool ring */
  var ring = uiRing;
  uiRing = function (t) {
    var at = t.svg && document.elementFromPoint(t.x, t.y),
      hit =
        at && t.svg.isConnected && inkUnder(t.svg, { target: at, clientX: t.x, clientY: t.y, pointerType: 'touch' });
    if (!hit) return ring.apply(this, arguments);
    INKP.tap = null;
    inkClear();
    inkPick(hit, t.svg.__c);
    return true;
  };
})();

/* ---------- the pointer, the keys and the drawing ---------- */
/* a mouse over ink shows it can be pressed */
var inkOver = 0;
function inkHover(e) {
  if (inkOver || e.pointerType === 'touch' || e.buttons || !uiNew()) return;
  inkOver = requestAnimationFrame(function () {
    inkOver = 0;
    var svg = e.target.closest && e.target.closest('svg.board');
    if (svg && svg.__c) svg.classList.toggle('overink', !!(inkUnder(svg, e) || (INKP.ids.length && inkInside(svg, e))));
  });
}
document.addEventListener('pointermove', inkHover, { passive: true });
/* true when the key was for the ink that is picked */
function inkKey(e) {
  if (!INKP.ids.length || !uiNew() || e.altKey) return false;
  var t = e.target,
    k = e.key.toLowerCase(),
    mod = e.metaKey || e.ctrlKey,
    n = e.shiftKey ? 1 : 8,
    dx = { arrowleft: -n, arrowright: n }[k] || 0,
    dy = { arrowup: -n, arrowdown: n }[k] || 0,
    menu = t.closest && t.closest('[role="menu"],[role="toolbar"]');
  if (t.closest && t.closest('input,textarea,select,[contenteditable="true"],dialog,[popover]')) return false;
  if (document.querySelector('dialog[open],[popover]:popover-open') || UIB.strip || S.dragging) return false;
  if (k === 'escape') {
    inkClear();
    return true;
  }
  if (menu) return false;
  if (mod && k === 'd' && !e.shiftKey) inkCopy();
  else if (mod) return false;
  else if (k === 'delete' || k === 'backspace') inkDelete();
  else if (dx || dy) {
    uiMenuClose();
    inkMove(dx, dy);
  } else return false;
  return true;
}
window.addEventListener(
  'keydown',
  function (e) {
    if (!e.key || !inkKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
/* From the keyboard, the drawing is one stop. Enter picks a word or shape, and Enter again the next one. */
function inkStop(layer, c) {
  var next = function () {
    var seen = {},
      first = [];
    inksIn(c).forEach(function (r) {
      if (seen[r.id]) return;
      first.push(r);
      /* the words in a box get a turn of their own */
      (inkClosed(inkGeo(r)) ? [r.id] : inkUnit(r, c)).forEach(function (id) {
        seen[id] = 1;
      });
    });
    var at = first.findIndex(function (r) {
        return INKP.at === r.id;
      }),
      r = first[(at + 1) % first.length];
    INKP.at = r.id;
    inkClear();
    inkPick(r, c);
    var b = document.querySelector('#tkElMenu button');
    if (b) b.focus();
  };
  layer.setAttribute('tabindex', '0');
  layer.setAttribute('role', 'button');
  layer.setAttribute('aria-label', 'Drawing: press Enter to pick a word or shape, and again for the next one');
  layer.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !inkFree(c)) return;
    e.preventDefault();
    e.stopPropagation();
    next();
  });
}
/* a drawing that Claude named shows its name beneath it */
function inkNames(layer, c) {
  var seen = {};
  inksIn(c).forEach(function (e) {
    if (typeof e.nm !== 'string' || !e.nm || !e.ig || seen[e.ig]) return;
    seen[e.ig] = 1;
    var b = inkBox(
      [].concat.apply(
        [],
        inksIn(c)
          .filter(function (x) {
            return x.ig === e.ig;
          })
          .map(inkPts),
      ),
    );
    layer.append(s('text', { class: 'inkname', x: b.x + b.w / 2, y: b.y + b.h + 20 }, trunc(e.nm, 40)));
  });
}
(function () {
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board'),
      layer = svg && (svg.querySelector(':scope>g.inklayer:not(.inkhl)') || svg.querySelector(':scope>g.inklayer'));
    c = c || MAIN;
    if (!layer || !uiNew()) return st;
    if (!inkOn(c)) inkStop(layer, c);
    inkNames(layer, c);
    return st;
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (INKP.ids.length) {
      var bd = inkBoard(),
        left = inkPicked().map(function (e) {
          return e.id;
        });
      if (!bd || bd.c.cid !== INKP.c.cid || inkOn(bd.c) || S.sel || S.multi.length || !left.length) inkClear();
      else {
        INKP.ids = left;
        inkMark();
      }
    }
    return r;
  };
})();
/* the menu goes with its ink while the canvas scrolls */
window.addEventListener(
  'scroll',
  function () {
    var m = INKP.ids.length && !INKP.drag && document.getElementById('tkElMenu'),
      bd = m && inkBoard(),
      b = bd && inkPickBox();
    if (b) inkPlaceBy(m, bd.svg, b, true);
  },
  true,
);
