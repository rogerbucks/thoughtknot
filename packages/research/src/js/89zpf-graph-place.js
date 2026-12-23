/* ---------- Graph, the looks that place notes by their links (spec/60) ----------
   Network, Force and Flow. Each works out where the dots go; 89zpe draws them. */

/* Linked notes pull together and all notes push apart (Fruchterman and Reingold, 1991). The start is a fixed spiral, so
   the same page always gives the same picture. The more notes, the fewer rounds, so a large page still opens fast. */
function glForce(ids, links) {
  var K = 125,
    n = ids.length,
    at = {},
    X = [],
    Y = [],
    pull = [];
  ids.forEach(function (id, i) {
    at[id] = i;
    X.push(K * 0.7 * Math.sqrt(i + 0.5) * Math.cos(i * 2.39996));
    Y.push(K * 0.7 * Math.sqrt(i + 0.5) * Math.sin(i * 2.39996));
  });
  links.forEach(function (l) {
    if (at[l.a] != null && at[l.b] != null) pull.push([at[l.a], at[l.b]]);
  });
  var rounds = Math.max(3, Math.min(220, Math.floor(2e7 / (n * n + 1)))),
    heat = K * 1.6;
  for (var t = 0; t < rounds; t++) {
    var fx = new Float64Array(n),
      fy = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      fx[i] -= X[i] * 0.35;
      fy[i] -= Y[i] * 0.35;
      for (var j = i + 1; j < n; j++) {
        var dx = X[i] - X[j],
          dy = Y[i] - Y[j],
          d2 = dx * dx + dy * dy + 0.01,
          f = (K * K) / d2;
        fx[i] += dx * f;
        fy[i] += dy * f;
        fx[j] -= dx * f;
        fy[j] -= dy * f;
      }
    }
    pull.forEach(function (p) {
      var dx = X[p[0]] - X[p[1]],
        dy = Y[p[0]] - Y[p[1]],
        f = Math.hypot(dx, dy) / K;
      fx[p[0]] -= dx * f;
      fy[p[0]] -= dy * f;
      fx[p[1]] += dx * f;
      fy[p[1]] += dy * f;
    });
    for (var m = 0; m < n; m++) {
      var far = Math.hypot(fx[m], fy[m]) || 1,
        go = Math.min(far, heat);
      X[m] += (fx[m] / far) * go;
      Y[m] += (fy[m] / far) * go;
    }
    heat *= 0.975;
  }
  return { X: X, Y: Y };
}
/* moves dots apart until no name runs over another */
function glApart(F, w, hh) {
  var n = F.X.length,
    rounds = Math.min(80, Math.floor(1e7 / (n * n + 1)));
  for (var t = 0; t < rounds; t++) {
    var moved = false;
    for (var i = 0; i < n; i++)
      for (var j = i + 1; j < n; j++) {
        var dx = F.X[j] - F.X[i],
          dy = F.Y[j] - F.Y[i],
          ox = w - Math.abs(dx),
          oy = hh - Math.abs(dy);
        if (ox <= 0.5 || oy <= 0.5) continue;
        moved = true;
        if (ox < oy) {
          var sx = ((dx < 0 ? -1 : 1) * ox) / 2;
          F.X[i] -= sx;
          F.X[j] += sx;
        } else {
          var sy = ((dy < 0 ? -1 : 1) * oy) / 2;
          F.Y[i] -= sy;
          F.Y[j] += sy;
        }
      }
    if (!moved) break;
  }
  return F;
}
function glIds(v) {
  return v.M.C.els
    .map(function (e) {
      return e.id;
    })
    .filter(function (id) {
      return v.M.G.of[id];
    });
}
/* the notes with a link, and those with none */
function glSplit(v) {
  var ids = glIds(v),
    has = {};
  v.M.C.links.forEach(function (l) {
    has[l.a] = has[l.b] = 1;
  });
  return {
    on: ids.filter(function (id) {
      return has[id];
    }),
    off: ids.filter(function (id) {
      return !has[id];
    }),
  };
}
/* free places brought into a drawing at least W wide */
function glFrame(ids, F, W, padX, padY) {
  var lx = Math.min.apply(null, F.X),
    hx = Math.max.apply(null, F.X),
    ly = Math.min.apply(null, F.Y),
    hy = Math.max.apply(null, F.Y),
    w = Math.max(W, hx - lx + padX * 2),
    L = { W: Math.round(w), H: Math.round(hy - ly + padY * 2), dots: {} };
  ids.forEach(function (id, i) {
    L.dots[id] = [Math.round(F.X[i] - (lx + hx) / 2 + w / 2), Math.round(F.Y[i] - ly + padY)];
  });
  return L;
}
/* a small picture of dots and lines for the gallery */
function glPic(dots, lines) {
  return function () {
    return lines
      .map(function (l) {
        return vpLine(dots[l[0]][0], dots[l[0]][1], dots[l[1]][0], dots[l[1]][1]);
      })
      .concat(
        dots.map(function (d, i) {
          return s('circle', {
            cx: d[0],
            cy: d[1],
            r: d[2] || 5,
            class: i % 3 === 0 ? 'vp-d' : i % 3 === 1 ? 'vp-a' : 'vp-b',
          });
        }),
      );
  };
}

/* ---------- Force: near means linked ---------- */
regLook('force', {
  label: 'Force',
  about: 'Linked notes pull together',
  words: 'force cluster near close pull together network',
  sketch: glPic([[50, 40], [66, 58], [38, 62], [112, 30], [126, 50], [104, 58], [82, 84]], [[0, 1], [1, 2], [0, 2], [3, 4], [4, 5], [3, 5], [1, 5]]), // prettier-ignore
  place: function (v, W) {
    var two = glSplit(v),
      L = two.on.length
        ? glFrame(two.on, glApart(glForce(two.on, v.M.C.links), 122, 66), W, 76, 40)
        : { W: W, H: 0, dots: {} };
    L.H = glLoose(L, two.off, W, L.H, 'Not linked yet');
    return L;
  },
  back: glSays,
});

/* ---------- Network ---------- */
/* Every name has room. The places from Force, set out in even rows, so every name can be read and the page is no wider than the screen */
regLook('network', {
  label: 'Network',
  about: 'All notes and links, evenly spread',
  words: 'network web links nodes edges all',
  sketch: glPic([[30, 24], [80, 20], [130, 26], [34, 54], [84, 50], [128, 56], [56, 84], [106, 82]], [[0, 1], [1, 2], [0, 4], [3, 4], [4, 5], [4, 6], [5, 7], [1, 5]]), // prettier-ignore
  place: function (v, W) {
    var two = glSplit(v),
      ids = two.on,
      F = glForce(ids, v.M.C.links),
      n = Math.max(2, Math.min(Math.floor((W - 10) / 150), Math.ceil(Math.sqrt(ids.length * 1.4)))),
      w = Math.min(190, (W - 10) / n),
      L = { W: W, H: 20, dots: {} },
      byY = ids
        .map(function (id, i) {
          return { id: id, x: F.X[i], y: F.Y[i] };
        })
        .sort(function (a, b) {
          return a.y - b.y;
        });
    for (var i = 0, row = 0; i < byY.length; i += n, row++)
      byY
        .slice(i, i + n)
        .sort(function (a, b) {
          return a.x - b.x;
        })
        .forEach(function (d, c, all) {
          var x = W / 2 + (c - (all.length - 1) / 2) * w + (row % 2 && n > 2 ? 14 : -14);
          L.dots[d.id] = [Math.round(x), 36 + row * 104 + (c % 2) * 16];
          L.H = 36 + (row + 1) * 104;
        });
    L.H = glLoose(L, two.off, W, L.H, 'Not linked yet');
    return L;
  },
  back: glSays,
});

/* ---------- Flow: links run one way ---------- */
/* Columns by the longest way from a start. A link that would run back is a loop. Neighbours sit level where they can. */
function glLayers(ids, links) {
  var by = {},
    steps = ids.map(function (id) {
      return (by[id] = { ref: { id: id }, order: null });
    }),
    ls = links
      .filter(function (l) {
        return by[l.a] && by[l.b];
      })
      .map(function (l) {
        return { from: by[l.a], to: by[l.b], l: l };
      }),
    rk = wfRanks({ steps: steps, links: ls }),
    cols = [],
    loops = {};
  rk.back.forEach(function (x) {
    loops[x.l.k || x.l.a + '>' + x.l.b] = 1;
  });
  ids.forEach(function (id) {
    (cols[rk.rank[id]] = cols[rk.rank[id]] || []).push(id);
  });
  for (var c = 0; c < cols.length; c++) cols[c] = cols[c] || [];
  var near = {};
  ls.forEach(function (x) {
    (near[x.to.ref.id] = near[x.to.ref.id] || []).push(x.from.ref.id);
    (near[x.from.ref.id] = near[x.from.ref.id] || []).push(x.to.ref.id);
  });
  for (var t = 0; t < 4; t++) {
    var at = {};
    cols.forEach(function (col) {
      col.forEach(function (id, i) {
        at[id] = (i + 0.5) / col.length;
      });
    });
    (t % 2 ? cols.slice().reverse() : cols).forEach(function (col) {
      var want = {};
      col.forEach(function (id) {
        var ns = near[id] || [];
        want[id] = ns.length
          ? ns.reduce(function (m, x) {
              return m + at[x];
            }, 0) / ns.length
          : at[id];
      });
      col.sort(function (a, b) {
        return want[a] - want[b];
      });
      col.forEach(function (id, i) {
        at[id] = (i + 0.5) / col.length;
      });
    });
  }
  return { cols: cols, rank: rk.rank, loops: loops };
}
function glCurveX(v, L, l) {
  var p = L.dots[l.a],
    q = L.dots[l.b],
    back = L.loops && L.loops[l.k];
  if (back || p[0] >= q[0]) {
    var y = Math.min(p[1], q[1]) - 52;
    return {
      d: 'M' + p + ' C' + [p[0] + 60, y] + ' ' + [q[0] - 60, y] + ' ' + q,
      a: [p[0] + 60, y],
      b: [q[0] - 60, y],
      cls: 'loop',
    };
  }
  var m = (q[0] - p[0]) / 2;
  return {
    d: 'M' + p + ' C' + [p[0] + m, p[1]] + ' ' + [q[0] - m, q[1]] + ' ' + q,
    a: [p[0] + m, p[1]],
    b: [q[0] - m, q[1]],
  };
}
regLook('flow', {
  label: 'Flow',
  about: 'What leads to what, left to right',
  words: 'flow steps leads cause effect process direction left right',
  sketch: glPic([[22, 50], [64, 28], [64, 72], [106, 28], [106, 72], [142, 50]], [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5]]), // prettier-ignore
  place: function (v, W) {
    var two = glSplit(v),
      ly = glLayers(two.on, v.M.C.links),
      most = Math.max.apply(
        null,
        ly.cols
          .map(function (c) {
            return c.length;
          })
          .concat(0),
      ),
      n = ly.cols.length,
      wide = Math.max(170, Math.min(230, W / Math.max(1, n))),
      L = { W: Math.max(W, n * wide), H: most ? most * 92 + 60 : 0, dots: {}, loops: ly.loops },
      x0 = (L.W - n * wide) / 2;
    L.at = x0 + W / 2;
    ly.cols.forEach(function (col, c) {
      col.forEach(function (id, i) {
        L.dots[id] = [
          Math.round(x0 + (c + 0.5) * wide),
          Math.round(60 + (most * 92) / 2 + (i - (col.length - 1) / 2) * 92 - 46),
        ];
      });
    });
    L.H = glLoose(L, two.off, W, L.H, 'Not linked yet');
    return L;
  },
  line: glCurveX,
  back: glSays,
});
