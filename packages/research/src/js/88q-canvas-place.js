/* Canvas, placing a new note (spec/40). The Note button adds one in the middle of the view. Dragged from the button,
   the note opens where it is dropped. */
/* Where a new note goes, as the middle of its top line. It is the free place nearest the middle of the view. When every
   place in view is taken, it is just beside the middle. */
function cvNewSpot(c) {
  var v = cvFirst(),
    s = brSpot(c),
    z = itemSize({}),
    at = { x: s.x + z.w / 2, y: s.y + z.h / 2 - 10 };
  if (!v || (v.svg.__c || MAIN).cid !== c.cid) return at;
  var r = v.wrap.getBoundingClientRect(),
    a = svgPt(v.svg, { clientX: r.left, clientY: r.top }),
    b = svgPt(v.svg, { clientX: r.right, clientY: r.bottom });
  if (at.x - TW / 2 > a.x && at.x + TW / 2 < b.x && at.y - 20 > a.y && at.y + 60 < b.y) return at;
  var m = brMiddle(v),
    p = svgPt(v.svg, { clientX: m.x, clientY: m.y }),
    taken = function (q) {
      return Math.abs(q.x + TW / 2 - p.x) < 12 && Math.abs(q.y + 20 - p.y) < 12;
    };
  for (var i = 0, bs = boardBoxes(c); i < 40 && bs.some(taken); i++) {
    p.x += 24;
    p.y += 24;
  }
  return { x: p.x, y: p.y };
}
function cvNewHere(c, shape) {
  var p = cvNewSpot(c);
  return uiNewNote(c, p.x, p.y, null, shape);
}
/* what the pointer carries: a note, or the outline of a shape, at the size it will have. k is pixels to a unit. */
function cvGhost(shape, k) {
  var w = shape ? SHAPES[shape][1] : TW,
    hh = shape ? SHAPES[shape][2] : 60;
  return h(
    'div',
    {
      id: 'tkGhost',
      class: shape ? 'tk-ghostshape' : null,
      style: 'width:' + w * k + 'px;height:' + hh * k + 'px',
    },
    shape
      ? s('svg', { viewBox: '0 0 ' + w + ' ' + hh, 'aria-hidden': 'true' }, s('path', { d: shapePath(shape, w, hh) }))
      : 'New note',
  );
}
/* A press on the button that moves away carries a note along. Escape, or a drop outside the canvas, adds nothing. */
function cvPlaceDown(e) {
  var btn = e.target.closest && e.target.closest('#tkDockNote,#tkStrip[data-key="shapes"] .tk-chip'),
    shape = btn && btn.id !== 'tkDockNote' ? btn.dataset.tool : '',
    from = { x: e.clientX, y: e.clientY },
    id = e.pointerId,
    ghost = null;
  if (!btn || e.button || !uiBoard()) return;
  var end = function () {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('keydown', key, true);
      if (!ghost) return;
      ghost.remove();
      ghost = null;
      S.dragging = false;
      render();
    },
    move = function (ev) {
      if (ev.pointerId !== id) return;
      if (!ghost) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 6) return;
        var v = cvFirst(),
          k = v ? 1 / svgScale(v.svg) : 1;
        if (S.endEdit) S.endEdit();
        /* no redraw takes the button away while it is held */
        S.dragging = true;
        ghost = cvGhost(shape, k);
        document.body.append(ghost);
      }
      ghost.style.left = ev.clientX + 'px';
      ghost.style.top = ev.clientY + 'px';
      ghost.classList.toggle('tk-ghoston', !!cvRightAt(ev.clientX, ev.clientY));
    },
    up = function (ev) {
      if (ev.pointerId !== id) return;
      var at = ghost && cvRightAt(ev.clientX, ev.clientY),
        p = at && svgPt(at.svg, ev),
        did = !!ghost;
      end();
      if (did) {
        cvNoClick();
        uiStripClose();
      }
      if (at) uiNewNote(at.svg.__c, p.x, p.y, null, shape);
    },
    key = function (ev) {
      if (ev.key !== 'Escape' || !ghost) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      end();
      /* the button is still down: its click would add a note after all */
      window.addEventListener('pointerup', cvNoClick, { capture: true, once: true });
    };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('keydown', key, true);
}
window.addEventListener('pointerdown', cvPlaceDown, true);
