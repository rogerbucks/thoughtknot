/* Canvas, the right button (spec/40). Held still, it opens the menu. Dragged, it does the opposite of the chosen tool:
   it moves the canvas, or with Pan on it picks boxes. A quick right click does nothing. */
var CVR = { eat: false, end: null, hold: 550, far: 4 };

/* the canvas under a point. A redraw may have replaced the one that was pressed. */
function cvRightAt(x, y) {
  var el = document.elementFromPoint(x, y),
    svg = el && el.closest('svg.board');
  return svg && svg.__c && uiWrapOf(svg) ? { el: el, svg: svg } : null;
}
function cvRightMenu(x, y) {
  var at = cvRightAt(x, y),
    t = at && ctxTarget(at.el, x, y);
  if (t) ctxOpen(t);
}
/* what a drag does: the opposite of the tool the main button has */
function cvRightDrag(p, e) {
  var at = cvRightAt(p.x, p.y);
  if (!at) return;
  if (p.tool !== 'pan') {
    cvHand(at.svg, p, e);
    return;
  }
  var was = S.btool;
  S.btool = 'select';
  bgDown(at.svg, p, at.svg.__c);
  S.btool = was;
  /* no click follows the right button, so the next one counts */
  window.addEventListener('pointerup', function up() {
    window.removeEventListener('pointerup', up);
    S.skipClick = false;
  });
}
function cvRightDown(e) {
  if (CVR.end) CVR.end();
  CVR.eat = false;
  var svg = e.target.closest && e.target.closest('svg.board');
  /* Ctrl and the right button, like Ctrl-click on a Mac, opens the menu at once */
  if (!uiNew() || e.button !== 2 || e.ctrlKey || e.pointerType === 'touch' || !svg || !svg.__c) return;
  /* typing counts as a drag too, but a press beside the note ends it */
  if (S.dragging && !S.endEdit) return;
  /* text being typed keeps the browser's own menu */
  if (e.target.closest('foreignObject,input,textarea,[contenteditable="true"]')) return;
  CVR.eat = true;
  /* only this handles the press, so what an open menu or note does for any press is done here */
  e.stopPropagation();
  ctxClose();
  uiRingClose();
  uiStripClose();
  uiMenuClose();
  cmHide();
  motionStop();
  if (S.endEdit) {
    S.endEdit();
    return;
  }
  var id = e.pointerId,
    /* bgDown reads this as a press of the main button */
    p = {
      x: e.clientX,
      y: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      pointerId: id,
      button: 0,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
      ctrlKey: false,
      tool: S.btool || 'select',
    },
    timer = setTimeout(function () {
      end();
      cvRightMenu(p.x, p.y);
    }, CVR.hold),
    move = function (ev) {
      if (ev.pointerId !== id || Math.abs(ev.clientX - p.x) + Math.abs(ev.clientY - p.y) < CVR.far) return;
      end();
      cvRightDrag(p, ev);
    },
    end = (CVR.end = function () {
      CVR.end = null;
      clearTimeout(timer);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    });
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}
window.addEventListener('pointerdown', cvRightDown, true);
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
