/* Canvas, presses (spec/40). Any button held still opens the menu, as a finger does. A drag with the right button does
   the opposite of the chosen tool: it moves the canvas, or with Pan on it picks boxes. A drag that starts after the menu
   has opened closes it and carries on, so a slow start is no mistake. A quick right click does nothing. */
var CVR = { eat: false, end: null, wait: 0, hold: 550, far: 4, away: 10 };

/* the canvas under a point. A redraw may have replaced the one that was pressed. */
function cvRightAt(x, y) {
  var el = document.elementFromPoint(x, y),
    svg = el && el.closest('svg.board');
  return svg && svg.__c && uiWrapOf(svg) ? { el: el, svg: svg } : null;
}
function cvPressMenu(x, y) {
  var at = cvRightAt(x, y),
    t = at && ctxTarget(at.el, x, y);
  return !!t && !!ctxOpen(t);
}
function cvPressClose() {
  ctxClose();
  uiRingClose();
}
/* the canvas a press is on, or null when the press is not one for a menu or a drag */
function cvPressOn(e) {
  var svg = e.target.closest && e.target.closest('svg.board');
  if (!uiNew() || e.pointerType === 'touch' || !svg || !svg.__c) return null;
  /* text being typed keeps the browser's own menu */
  return e.target.closest('foreignObject,input,textarea,[contenteditable="true"]') ? null : svg;
}
/* Follows a press until the button comes up. It opens the menu after wait, unless the pointer moves first.
   on.drag(event) runs once, when a drag begins. on.up() runs when the button comes up. */
function cvPress(e, p, wait, on) {
  var id = e.pointerId,
    dragged = false,
    move = function (ev) {
      var gone = Math.abs(ev.clientX - p.x) + Math.abs(ev.clientY - p.y);
      if (ev.pointerId !== id || dragged || gone < (p.open ? CVR.away : CVR.far)) return;
      dragged = true;
      clearTimeout(CVR.wait);
      if (p.open) cvPressClose();
      on.drag(ev);
      p.open = false;
    },
    up = function (ev) {
      if (ev.pointerId !== id) return;
      CVR.end();
      if (on.up) on.up();
    };
  CVR.end = function () {
    CVR.end = null;
    clearTimeout(CVR.wait);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
  if (wait)
    CVR.wait = setTimeout(function () {
      p.open = cvPressMenu(p.x, p.y);
      if (p.open && on.open) on.open();
    }, wait);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}
/* the click that may follow a press is no click of the person's */
function cvNoClick() {
  S.skipClick = true;
  setTimeout(function () {
    S.skipClick = false;
  });
}

/* ---------- the right button ---------- */
/* what a drag does: the opposite of the tool the main button has */
function cvRightDrag(p, e) {
  var at = cvRightAt(p.x, p.y);
  if (!at) return;
  /* the drag goes on when the pointer leaves the page */
  try {
    at.svg.setPointerCapture(e.pointerId);
  } catch (er) {}
  if (p.tool !== 'pan') {
    cvHand(at.svg, p, e);
    return;
  }
  var was = S.btool;
  S.btool = 'select';
  bgDown(at.svg, p, at.svg.__c);
  S.btool = was;
}
function cvRightDown(e) {
  /* Ctrl and the main button is a right click on a Mac */
  var ctrl = e.ctrlKey && (e.button === 2 || (MAC && e.button === 0)),
    svg = (e.button === 2 || ctrl) && cvPressOn(e);
  CVR.eat = false;
  if (!svg) return false;
  /* typing counts as a drag too, but a press beside the note ends it */
  if (S.dragging && !S.endEdit) return false;
  /* only this handles the press, so what an open menu or note does for any press is done here */
  e.stopPropagation();
  cvPressClose();
  uiStripClose();
  uiMenuClose();
  cmHide();
  motionStop();
  CVR.eat = true;
  if (S.endEdit) {
    S.endEdit();
    return true;
  }
  /* bgDown reads this as a press of the main button */
  var p = {
    x: e.clientX,
    y: e.clientY,
    clientX: e.clientX,
    clientY: e.clientY,
    pointerId: e.pointerId,
    button: 0,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    ctrlKey: false,
    tool: S.btool || 'select',
    open: ctrl,
  };
  /* with Ctrl the browser's own request opens the menu at once */
  CVR.eat = !ctrl;
  cvPress(e, p, ctrl ? 0 : CVR.hold, {
    drag: function (ev) {
      CVR.eat = true;
      cvRightDrag(p, ev);
    },
    /* no click follows the right button, so the next one counts */
    up: function () {
      setTimeout(cvNoClick);
    },
  });
  return true;
}

/* ---------- the main button held still ---------- */
/* The press goes on to the canvas as usual, so a drag that follows moves the box or picks boxes. */
function cvLeftDown(e) {
  var svg = e.button === 0 && cvPressOn(e);
  if (!svg || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || S.connect || S.dragging || S.endEdit) return;
  if (UIB.space || UIB.ring || inkOn(svg.__c) || e.target.closest('.tk-linkdot,.rsz')) return;
  var p = { x: e.clientX, y: e.clientY };
  cvPress(e, p, CVR.hold, {
    /* the canvas then takes the release for the end of a menu press, as after a finger's long press */
    open: function () {
      S.ctxTouch = true;
    },
    drag: function () {
      S.ctxTouch = false;
    },
    up: function () {
      if (p.open) cvNoClick();
    },
  });
}
function cvPressDown(e) {
  if (CVR.end) CVR.end();
  if (!cvRightDown(e)) cvLeftDown(e);
}
window.addEventListener('pointerdown', cvPressDown, true);
/* two fingers that scroll while a trackpad is pressed are not holding still */
window.addEventListener(
  'wheel',
  function () {
    clearTimeout(CVR.wait);
  },
  { capture: true, passive: true },
);
/* The browser asks for a menu when the button goes down, or on Windows when it comes up. The Menu key still works. */
window.addEventListener(
  'contextmenu',
  function (e) {
    if (!CVR.eat) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
/* From the keyboard: the menu of the selected box, or of the canvas when nothing is selected. A focused control keeps
   its own menu. */
function cvRightKey(e) {
  CVR.eat = false;
  if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return;
  var v = uiNew() && uiBoard() && cvFirst(),
    on = document.activeElement;
  if (!v || dlg.open || S.dragging || (on && on !== document.body)) return;
  var box = [].find.call(v.svg.querySelectorAll('.drag'), function (g) {
      return g.getAttribute('data-id') === S.sel;
    }),
    r = box && box.getBoundingClientRect(),
    at = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : cvMiddle(v),
    t = ctxTarget(box || v.svg, at.x, at.y);
  if (!t || !ctxOpen(t)) return;
  e.preventDefault();
  /* the browser may send its own request for a menu after the key */
  CVR.eat = true;
}
window.addEventListener('keydown', cvRightKey, true);
