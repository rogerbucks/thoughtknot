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
