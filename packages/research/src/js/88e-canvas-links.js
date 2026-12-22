/* Canvas, link lines (spec/40). A link leaves from the middle of a side and bends towards the other box. */
/* The line between two boxes: its path, and the middle of it for the label. The sides that face each other across the
   wider gap are used. The bends stay inside the space between the two ends. */
function cvLinkLine(a, b) {
  var right = b.x + b.w / 2 >= a.x + a.w / 2,
    down = b.y + b.h / 2 >= a.y + a.h / 2,
    gx = right ? b.x - a.x - a.w : a.x - b.x - b.w,
    gy = down ? b.y - a.y - a.h : a.y - b.y - b.h,
    across = gx >= gy,
    p,
    q;
  /* boxes that touch or overlap have no side to leave from */
  if (Math.max(gx, gy) <= 0) {
    p = clip(a, b.x + b.w / 2, b.y + b.h / 2);
    q = clip(b, a.x + a.w / 2, a.y + a.h / 2);
    return { d: 'M' + p.x + ' ' + p.y + ' L' + q.x + ' ' + q.y, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  }
  if (across) {
    var ia = shapeInset(a.o, a.w, a.h),
      ib = shapeInset(b.o, b.w, b.h);
    p = { x: right ? a.x + a.w - ia : a.x + ia, y: a.y + a.h / 2 };
    q = { x: right ? b.x + ib : b.x + b.w - ib, y: b.y + b.h / 2 };
  } else {
    p = { x: a.x + a.w / 2, y: down ? a.y + a.h : a.y };
    q = { x: b.x + b.w / 2, y: down ? b.y : b.y + b.h };
  }
  var mx = (p.x + q.x) / 2,
    my = (p.y + q.y) / 2,
    bend = across ? mx + ' ' + p.y + ' ' + mx + ' ' + q.y : p.x + ' ' + my + ' ' + q.x + ' ' + my;
  return { d: 'M' + p.x + ' ' + p.y + ' C' + bend + ' ' + q.x + ' ' + q.y, x: mx, y: my };
}
