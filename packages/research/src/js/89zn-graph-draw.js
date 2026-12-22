/* ---------- Graph, where things sit and how they are drawn (spec/44).
   Groups sit in two columns when there is room, or in one. Links between two groups share one
   highway, so lines do not cross the page. Positions are worked out each time, and nothing is saved. */
var GR = { wide: 760, row: 88, max: 430, big: 30 };
/* small steps off the grid, so labels in one row do not run into each other */
var GR_DX = [-5, 6, 0, 7, -6, 4, -7, 5, -3],
  GR_DY = [4, -5, 0, 5, -4, 3, -3, 5, 0];

/* the order of the groups: linked groups next to each other, so highways stay short. Loose ones go last. */
function grOrder(groups, roads, cols) {
  var last = groups.filter(function (g) {
      return g.lone;
    }),
    list = groups
      .filter(function (g) {
        return !g.lone;
      })
      .sort(function (a, b) {
        /* with no highways, columns and sections keep their own order */
        return roads.length ? b.ids.length - a.ids.length : 0;
      });
  var cost = function (l) {
    var at = {},
      sum = 0;
    l.forEach(function (g, i) {
      at[g.id] = i;
    });
    roads.forEach(function (r) {
      var i = at[r.a],
        j = at[r.b];
      if (i == null || j == null) return;
      var dr = Math.abs(Math.floor(i / cols) - Math.floor(j / cols)),
        slant = cols > 1 && i % cols !== j % cols;
      sum += dr === 0 ? 1 : dr === 1 ? (slant ? 1.6 : 1.1) : 4 + dr * 2;
    });
    return sum;
  };
  /* groups with no highway go below those that have one, so no highway has to pass them */
  var met = {};
  roads.forEach(function (r) {
    met[r.a] = met[r.b] = 1;
  });
  if (roads.length) {
    last = list
      .filter(function (g) {
        return !met[g.id];
      })
      .concat(last);
    list = list.filter(function (g) {
      return met[g.id];
    });
  }
  /* a workspace with very many groups keeps the simple order */
  var c = list.length > 24 ? 0 : cost(list),
    better = c > 0;
  while (better) {
    better = false;
    for (var i = 0; i < list.length; i++)
      for (var j = i + 1; j < list.length; j++) {
        var l = list.slice();
        l[i] = list[j];
        l[j] = list[i];
        var d = cost(l);
        if (d < c - 1e-9) {
          list = l;
          c = d;
          better = true;
        }
      }
  }
  return list.concat(last);
}
/* the dots of one group in staggered rows, the best-linked one in the middle of the second row */
function grSlots(ids, w, W, one, wide) {
  if (ids.length > GR.big || wide) return grSpread(ids, one ? w : W - 40, one);
  var o = ids.length > 2 ? [ids[1], ids[2], ids[0]].concat(ids.slice(3)) : ids,
    ox = w * 0.25,
    out = [],
    row = 0,
    i = 0;
  while (i < o.length) {
    var xs = row % 2 === 0 && o.length - i > 1 ? [-ox, ox] : [0];
    xs.forEach(function (x, n) {
      out.push({ id: o[i + n], x: x + GR_DX[(i + n) % 9], y: row * GR.row + GR_DY[(i + n) % 9] });
    });
    i += xs.length;
    row++;
  }
  return { dots: out, h: row ? row * GR.row + 82 : 62, w: w };
}
/* a group with many elements spreads over the full width, in even rows */
function grSpread(ids, w, one) {
  var n = Math.max(2, Math.floor(w / 165)),
    out = [],
    row = 0,
    i = 0;
  while (i < ids.length) {
    var c = one && n < 3 ? n : n - (row % 2);
    for (var k = 0; k < c && i < ids.length; k++, i++)
      out.push({
        id: ids[i],
        x: ((k - (c - 1) / 2) * w) / n + GR_DX[i % 9],
        y: row * (GR.row - 6) + GR_DY[i % 9],
      });
    row++;
  }
  return { dots: out, h: row * (GR.row - 6) + 82, w: w };
}
/* groups two by two; one that needs the full width gets a row of its own, below the one beside it */
function grRows(groups, shut, cols) {
  var out = [];
  for (var i = 0; i < groups.length; i += cols) {
    var row = groups.slice(i, i + cols),
      wide = row.filter(function (g) {
        return cols > 1 && !shut[g.id] && (g.ids.length > GR.big || (row.length === 1 && g.lone && g.ids.length > 6));
      });
    if (!wide.length) {
      out.push(row);
      continue;
    }
    if (wide.length < row.length)
      out.push(
        row.map(function (g) {
          return wide.indexOf(g) < 0 ? g : { gone: true };
        }),
      );
    wide.forEach(function (g) {
      out.push([g]);
      g.wide = true;
    });
  }
  return out;
}
/* blocks: each group as a list (89zo). W: the width there is. shut: collapsed groups. gap: the height an opened highway needs, and which one it is. */
function grLayout(G, roads, W, shut, keep, open, blocks) {
  var one = W < GR.wide,
    cols = one ? 1 : 2,
    w = one ? Math.min(600, W - 56) : Math.min(GR.max, W / 2 - 104),
    groups = grOrder(G.list, roads, cols),
    out = {
      W: W,
      one: one,
      w: w,
      dots: {},
      box: {},
      place: {},
      fold: {},
      mid: [],
      pan: null,
      blocks: blocks,
      line: {},
    },
    rows = grRows(groups, shut, cols),
    y = 14;
  rows.forEach(function (row, at) {
    var parts = row.map(function (g) {
        var ids = shut[g.id]
          ? g.ids.filter(function (x) {
              return keep && keep[x];
            })
          : g.ids;
        return g.gone ? { dots: [], h: 0, w: w } : (blocks ? grLines : grSlots)(ids, w, W, one, g.wide);
      }),
      hgt = Math.max.apply(
        null,
        parts.map(function (p) {
          return p.h;
        }),
      ),
      mine = false;
    row.forEach(function (g, n) {
      if (g.gone) return;
      var gw = parts[n].w,
        cx = one ? 8 + w / 2 : gw > w ? W / 2 : n ? W * 0.75 : W * 0.25,
        /* lists in one row share its height; dots sit in the middle of it */
        tall = blocks ? hgt : parts[n].h,
        top = y + (hgt - tall) / 2,
        here = {};
      out.box[g.id] = { x: cx - gw / 2, y: top, w: gw, h: tall, cx: cx, cy: top + tall / 2 };
      out.line[g.id] = parts[n].line;
      out.place[g.id] = { row: at, col: n };
      parts[n].dots.forEach(function (d) {
        here[d.id] = 1;
        out.dots[d.id] = [cx + d.x, top + 84 + d.y];
      });
      /* a link to an element that is folded away ends at the group's name */
      g.ids.forEach(function (x) {
        if (!here[x]) out.fold[x] = [cx, top + 50];
      });
      if (open && (open.a === g.id || open.b === g.id)) mine = true;
    });
    var space = one ? 56 : 104;
    y += hgt + space;
    out.mid[at] = y - space / 2;
    if (mine && !out.pan) {
      out.pan = { y: y - space / 2, w: one ? w : Math.min(GR.max + 10, W - 28), h: open.h };
      y += open.h;
      out.mid[at] += open.h / 2;
    }
  });
  out.H = y - (one ? 40 : 88);
  return out;
}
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
  var c = L.W / 2 + ((lane % 5) - 2) * 14,
    s1 = A.col ? a.x : a.x + a.w,
    s2 = B.col ? b.x : b.x + b.w,
    u = [A.col ? -1 : 1, 0],
    v = [B.col ? -1 : 1, 0],
    y1 = a.cy + 26,
    y2 = b.cy - 26,
    w = grCurve(p, q, [s1, y1], [c, y1], [c, y2], [s2, y2], u, v, 0.5);
  w.mid = ['C', [c, y1], [c, y1], [c, y1 + 40], 'L', [c, y2 - 40], 'C', [c, y2], [c, y2], [s2, y2]].join(' ');
  w.at = [c, y1 + 60];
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
/* a thing to press in the drawing: a mouse, a finger or the keyboard */
function grBtn(cls, key, label, fn) {
  var g = s('g', {
    class: cls,
    'data-k': key,
    tabindex: '0',
    role: 'button',
    'aria-label': label,
  });
  g.addEventListener('click', fn);
  g.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    fn();
  });
  return g;
}
function grText(cls, x, y, t) {
  return s('text', { class: cls, x: x, y: y, 'text-anchor': 'middle' }, t);
}
function grWrap(t, max) {
  var out = [''];
  String(t)
    .split(' ')
    .forEach(function (w) {
      var i = out.length - 1;
      if (out[i] && (out[i] + ' ' + w).length > max) out.push(w);
      else out[i] += (out[i] ? ' ' : '') + w;
    });
  if (out.length > 3) out = [out[0], out[1], trunc(out.slice(2).join(' '), max)];
  return out.map(function (x) {
    return trunc(x, max + 4);
  });
}
function grHead(p, d, w) {
  var x = p[0],
    y = p[1],
    z = w / 2 + 7;
  return s('path', {
    class: 'gr-tip',
    d:
      'M' +
      p +
      ' L' +
      [x + d[0] * 15 - d[1] * z, y + d[1] * 15 - d[0] * z] +
      ' L' +
      [x + d[0] * 15 + d[1] * z, y + d[1] * 15 + d[0] * z] +
      'Z',
  });
}
/* a glide: the picture part of the way (k) from one layout to the next */
function grMoved(a, b) {
  return JSON.stringify([a.box, a.dots, a.H]) !== JSON.stringify([b.box, b.dots, b.H]);
}
function grBlend(a, b, k) {
  var mix = function (x, y) {
      return x + (y - x) * k;
    },
    out = Object.assign({}, b, { dots: {}, box: {}, H: mix(a.H, b.H) });
  Object.keys(b.dots).forEach(function (id) {
    var p = a.dots[id] || a.fold[id] || b.dots[id];
    out.dots[id] = [mix(p[0], b.dots[id][0]), mix(p[1], b.dots[id][1])];
  });
  Object.keys(b.box).forEach(function (g) {
    var p = a.box[g] || b.box[g],
      o = (out.box[g] = {});
    ['x', 'y', 'w', 'h', 'cx', 'cy'].forEach(function (f) {
      o[f] = mix(p[f], b.box[g][f]);
    });
  });
  return out;
}
