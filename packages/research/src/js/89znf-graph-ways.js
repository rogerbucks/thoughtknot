/* ---------- Graph, the ways highways and lines take (spec/44). ---------- */
/* the way a highway takes: where it leaves each group, the curve between, and where its count sits */
function grWay(r, L, lane) {
  var a = L.box[r.a],
    b = L.box[r.b],
    A = L.place[r.a],
    B = L.place[r.b],
    p = r.a,
    q = r.b;
  if (A.row > B.row || (A.row === B.row && A.col > B.col)) {
    p = r.b;
    q = r.a;
    var t = a;
    a = b;
    b = t;
    t = A;
    A = B;
    B = t;
  }
  var d = B.row - A.row;
  if (d === 0) {
    var y = a.cy,
      x1 = a.x + a.w,
      dx = (b.x - x1) / 3;
    return grCurve(p, q, [x1, y], [x1 + dx, y], [b.x - dx, y], [b.x, y], [1, 0], [-1, 0], 0.5);
  }
  if (d === 1) {
    return grDown(p, q, a, b, L.mid[A.row]);
  }
  /* further apart: along the outside when there is one column, else down the middle */
  if (L.one) {
    var e = a.x + a.w,
      m = e + (L.W - 13 - (lane % 3) * 9 - e) / 0.75;
    return grCurve(p, q, [e, a.cy], [m, a.cy + 20], [m, b.cy - 20], [e, b.cy], [1, 0], [1, 0], 0.24);
  }
  /* a group over the full width stands between them: go round it, through the gaps between the rows */
  if (grWideBetween(L, A.row, B.row)) return grRound(p, q, a, b, L, [L.mid[A.row], L.mid[B.row - 1]], lane);
  if (a.w > L.w || b.w > L.w) return grMiddle(p, q, a, b, A, B, L, lane);
  var c = L.W / 2 + ((lane % 5) - 2) * 14,
    s1 = A.col ? a.x : a.x + a.w,
    s2 = B.col ? b.x : b.x + b.w,
    u = [A.col ? -1 : 1, 0],
    v = [B.col ? -1 : 1, 0],
    y1 = a.cy + 26,
    y2 = b.cy - 26,
    w = grCurve(p, q, [s1, y1], [c, y1], [c, y2], [s2, y2], u, v, 0.5);
  w.mid = ['C', [c, y1], [c, y1], [c, y1 + 40], 'L', [c, y2 - 40], 'C', [c, y2], [c, y2], [s2, y2]].join(' ');
  w.at = [c, y1 + 60 + (lane % 5) * 34];
  return w;
}
/* down the middle, where one end is as wide as the page: that end is met at its edge, never across its elements */
function grMiddle(p, q, a, b, A, B, L, lane) {
  var c = L.W / 2 + ((lane % 5) - 2) * 14,
    from = a.w > L.w,
    to = b.w > L.w,
    s1 = from ? [c, a.y + a.h] : [A.col ? a.x : a.x + a.w, a.cy + 26],
    e1 = to ? [c, b.y] : [B.col ? b.x : b.x + b.w, b.cy - 26],
    u = from ? [0, 1] : [A.col ? -1 : 1, 0],
    v = to ? [0, -1] : [B.col ? -1 : 1, 0],
    w = grCurve(p, q, s1, s1, e1, e1, u, v, 0.5);
  w.mid = (from ? '' : 'C' + [c, s1[1]] + ' ' + [c, s1[1]] + ' ' + [c, s1[1] + 40] + ' ') + 'L' + [c, e1[1] - 40];
  w.mid += to ? ' L' + e1 : ' C' + [c, e1[1]] + ' ' + [c, e1[1]] + ' ' + e1;
  w.at = [c, s1[1] + 60 + (lane % 5) * 34];
  return w;
}
function grWideBetween(L, from, to) {
  return Object.keys(L.box).some(function (id) {
    var row = L.place[id].row;
    return row > from && row < to && L.box[id].w > L.w;
  });
}
function grRound(p, q, a, b, L, mid, lane) {
  var x = L.W - 5 - (lane % 3) * 5,
    s1 = [a.cx, a.y + a.h],
    e1 = [b.cx, b.y],
    w = grCurve(p, q, s1, s1, e1, e1, [0, 1], [0, -1], 0.5);
  w.mid = ['L' + [a.cx, mid[0]], 'L' + [x, mid[0]], 'L' + [x, mid[1]], 'L' + [b.cx, mid[1]], 'L' + e1].join(' ');
  w.at = [(a.cx + x) / 2, mid[0]];
  return w;
}
/* from one row to the next: straight down when the two overlap, else across in the gap between the rows */
function grDown(p, q, a, b, mid) {
  var wide = Math.abs(a.w - b.w) > 10,
    side = a.cx < b.cx ? 1 : -1,
    straight = Math.abs(a.cx - b.cx) < 5 || wide,
    x1 = straight ? (a.w > b.w ? b.cx : a.cx) : a.cx + side * (a.w / 2 - 74),
    x2 = straight ? x1 : b.cx - side * (b.w / 2 - 74),
    y1 = a.y + a.h,
    y2 = b.y,
    way = grCurve(p, q, [x1, y1], [x1, mid], [x2, mid], [x2, y2], [0, 1], [0, -1], 0.5),
    turn = Math.min(46, mid - y1, y2 - mid);
  if (straight) return way;
  way.mid =
    'L' + [x1, mid - turn] + ' C' + [x1, mid + 6] + ' ' + [x2, mid - 6] + ' ' + [x2, mid + turn] + ' L' + [x2, y2];
  /* two highways can cross in one gap: their counts sit apart */
  way.at = [(x1 + x2) / 2 + side * 26, mid + 9];
  return way;
}
function grCurve(p, q, s1, c1, c2, e1, u, v, t) {
  var k = 1 - t,
    f = function (i) {
      return k * k * k * s1[i] + 3 * k * k * t * c1[i] + 3 * k * t * t * c2[i] + t * t * t * e1[i];
    };
  return { p: p, q: q, s: s1, e: e1, u: u, v: v, mid: 'C' + c1 + ' ' + c2 + ' ' + e1, at: [f(0), f(1)] };
}
/* a line inside a group curves round the element in the middle, so it does not run through it */
function grBend(p, q, hub) {
  if (!hub || hub === p || hub === q) return 'L' + q;
  var dx = q[0] - p[0],
    dy = q[1] - p[1],
    n = Math.hypot(dx, dy) || 1,
    t = ((hub[0] - p[0]) * dx + (hub[1] - p[1]) * dy) / n / n,
    off = ((hub[0] - p[0]) * dy - (hub[1] - p[1]) * dx) / n;
  if (t < 0 || t > 1 || Math.abs(off) > 34) return 'L' + q;
  var k = (off > 0 ? -1 : 1) * (80 - Math.abs(off));
  return 'Q' + ((p[0] + q[0]) / 2 + (dy / n) * k) + ' ' + ((p[1] + q[1]) / 2 - (dx / n) * k) + ' ' + q;
}
/* one link along its highway, from dot to dot */
function grRoute(l, w, G, at) {
  var x = l.a,
    y = l.b;
  if (G.of[x] !== w.p) {
    x = l.b;
    y = l.a;
  }
  var p = at(x),
    q = at(y),
    out = function (o, u) {
      return [o[0] - u[0] * 46, o[1] - u[1] * 46];
    };
  if (!p || !q) return '';
  return 'M' + p + ' C' + p + ' ' + out(w.s, w.u) + ' ' + w.s + ' ' + w.mid + ' C' + out(w.e, w.v) + ' ' + q + ' ' + q;
}
