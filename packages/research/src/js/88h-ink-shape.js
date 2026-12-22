/* Making sense of picked ink, part 1 of 2 (spec/14): what one stroke is, from its geometry alone. People do not draw
   neat boxes. Any rough loop is a box: wobbly, left open, gone round twice or drawn side by side. What has no clear
   meaning is left alone and stays ink. */
var INKS = { snap: 18, far: 36, w: 30, h: 24, letterW: 60, letterH: 36 };

/* ---------- one stroke ---------- */
function inkHull(ps) {
  var a = ps.slice().sort(function (p, q) {
      return p.x - q.x || p.y - q.y;
    }),
    half = function (l) {
      var o = [];
      l.forEach(function (p) {
        while (o.length > 1) {
          var u = o[o.length - 2],
            v = o[o.length - 1];
          if ((v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x) > 0) break;
          o.pop();
        }
        o.push(p);
      });
      return o.slice(0, -1);
    };
  return a.length < 3 ? a : half(a).concat(half(a.reverse()));
}
/* the area a line goes round: a second time round counts again */
function inkRound(ps) {
  var t = 0;
  ps.forEach(function (p, i) {
    var q = ps[(i + 1) % ps.length];
    t += p.x * q.y - q.x * p.y;
  });
  return Math.abs(t) / 2;
}
/* True when a line goes round something. It has to turn most of the way about its middle, and to fill its own outline:
   a star or a spiral does not. */
function inkLoop(ps) {
  var b = inkBox(ps);
  if (b.w < INKS.w || b.h < INKS.h) return false;
  var m = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    turn = 0,
    dots = inkSpots(ps);
  for (var i = 1; i < dots.length; i++) {
    var a = Math.atan2(dots[i].y - m.y, dots[i].x - m.x) - Math.atan2(dots[i - 1].y - m.y, dots[i - 1].x - m.x);
    turn += a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a;
  }
  var laps = Math.abs(turn) / (2 * Math.PI);
  return laps >= 0.8 && inkRound(ps) / Math.max(1, laps) >= 0.68 * inkRound(inkHull(ps));
}
/* how many times a line turns back along its longer side: scratching out goes to and fro */
function inkSwings(ps) {
  var b = inkBox(ps),
    best = 0;
  ['x', 'y'].forEach(function (k) {
    var need = 0.35 * (k === 'x' ? b.w : b.h),
      n = 0,
      dir = 0,
      top = ps[0][k];
    ps.forEach(function (p) {
      var d = p[k] - top;
      if (dir && d * dir > 0) top = p[k];
      else if (Math.abs(d) >= need) {
        if (dir) n++;
        dir = d > 0 ? 1 : -1;
        top = p[k];
      }
    });
    best = Math.max(best, n);
  });
  return best;
}
/* Where a line ends for a link, and whether its own stroke turns back there to make an arrowhead. */
function inkTip(ps) {
  var v = inkSimplify(ps, 3),
    all = inkLen(v),
    end = v[v.length - 1],
    run = 0;
  for (var i = v.length - 2; i > 0; i--) {
    run += Math.hypot(v[i + 1].x - v[i].x, v[i + 1].y - v[i].y);
    if (run > Math.min(60, 0.4 * all)) break;
    var ax = v[i].x - v[i - 1].x,
      ay = v[i].y - v[i - 1].y,
      bx = v[i + 1].x - v[i].x,
      by = v[i + 1].y - v[i].y,
      l = Math.hypot(ax, ay) * Math.hypot(bx, by);
    /* the first sharp turn back is the point; the turns after it draw the head */
    if (l && (ax * bx + ay * by) / l < -0.35) end = Object.assign({ head: true }, v[i]);
  }
  return end;
}

/* ---------- boxes ---------- */
function inkSpanOf(parts) {
  return inkBox(
    [].concat.apply(
      [],
      parts.map(function (x) {
        return x.ps;
      }),
    ),
  );
}
/* a box drawn a side or two at a time: open strokes whose ends meet, joined into one line that goes round */
function inkJoined(open) {
  var left = open.filter(function (x) {
      return x.len >= 20;
    }),
    out = [],
    far = function (a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
  while (left.length) {
    var got = [left.shift()],
      ps = got[0].ps.slice(),
      found = null;
    while (!found && got.length < 7) {
      var z = ps[ps.length - 1],
        best = null,
        d = 24;
      left.forEach(function (x) {
        if (got.indexOf(x) >= 0) return;
        var s0 = far(z, x.ps[0]),
          s1 = far(z, x.ps[x.ps.length - 1]);
        if (Math.min(s0, s1) > d) return;
        d = Math.min(s0, s1);
        best = { x: x, ps: s1 < s0 ? x.ps.slice().reverse() : x.ps };
      });
      if (!best) break;
      got.push(best.x);
      ps = ps.concat(best.ps);
      if (inkLoop(ps)) found = got;
    }
    if (!found) continue;
    out.push({ parts: found, ps: ps });
    left = left.filter(function (x) {
      return found.indexOf(x) < 0;
    });
  }
  return out;
}
/* Which regular shape a drawn loop is most like: diamond, triangle, ellipse, or none for a box. It goes by how much of
   its frame it fills, and whether it reaches the corners. When it is not clear, it is a box. */
function inkShapeKind(ps) {
  var b = inkBox(ps),
    hull = inkHull(ps),
    fill = inkRound(hull) / Math.max(1, b.w * b.h),
    near = function (x, y) {
      return hull.some(function (p) {
        return Math.hypot((p.x - b.x) / b.w - x, (p.y - b.y) / b.h - y) < 0.2;
      });
    },
    top = near(0, 0) || near(1, 0),
    foot = [near(0, 1), near(1, 1)];
  if (fill < 0.68 && !top) return foot[0] && foot[1] ? 'triangle' : foot[0] || foot[1] ? '' : 'diamond';
  return fill >= 0.68 && fill < 0.83 && !top && !foot[0] && !foot[1] ? 'ellipse' : '';
}
function inkMid(b) {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}
/* a round letter is a loop too: small, empty, and beside other writing or inside a box */
function inkLetter(s0, parts, shapes) {
  if (s0.b.w >= INKS.letterW && s0.b.h >= INKS.letterH) return false;
  var own = function (x) {
      return s0.ids.indexOf(x.id) >= 0;
    },
    b = s0.b;
  if (
    parts.some(function (x) {
      return !own(x) && inkNear(b, inkMid(x.b), 0) && x.b.w < b.w && x.b.h < b.h;
    })
  )
    return false;
  return (
    shapes.some(function (o) {
      return o !== s0 && inkArea(o.b) > inkArea(b) && inkNear(o.b, inkMid(b), 0);
    }) ||
    parts.some(function (x) {
      var k = x.b,
        gap = Math.max(k.x - b.x - b.w, b.x - k.x - k.w);
      return !own(x) && gap <= 0.6 * b.h && k.y < b.y + b.h && k.y + k.h > b.y && k.h > 0.4 * b.h && k.h < 1.7 * b.h;
    })
  );
}
