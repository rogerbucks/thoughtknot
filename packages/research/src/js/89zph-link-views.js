/* ---------- Chord, Arc and Hive (spec/60) ----------
   Three views that set the notes out on a shape, so the links make the pattern. Each is a view of its own with
   Graph's card beside it. */

/* the notes, group by group, best-linked groups first */
function glByGroup(v) {
  return v.M.G.list.map(function (g, n) {
    return { g: g, n: g.lone ? -1 : n % 6, ids: g.ids };
  });
}
/* ---------- Chord: a circle ---------- */
regLook('chord', {
  label: 'Chord',
  view: { rank: 46, icon: 'chord' },
  about: 'Links across a circle of groups',
  words: 'chord circle round links across between groups',
  sketch: function () {
    var at = function (i) {
      var a = (i / 10) * 2 * Math.PI;
      return [80 + 40 * Math.cos(a), 50 + 40 * Math.sin(a)];
    };
    return [[0, 4], [1, 7], [2, 8], [3, 9], [5, 9]].map(function (l) {
      return s('path', { class: 'vp-l', fill: 'none', d: 'M' + at(l[0]) + ' Q80,50 ' + at(l[1]) });
    }).concat([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) {
      return s('circle', { cx: at(i)[0], cy: at(i)[1], r: 4, class: i < 4 ? 'vp-a' : i < 7 ? 'vp-b' : 'vp-d' });
    })); // prettier-ignore
  },
  place: function (v, W) {
    var sets = glByGroup(v),
      n = glIds(v).length + sets.length,
      r = Math.max(110, (n * 26) / (2 * Math.PI)),
      L = { dots: {}, turn: {}, arcs: [], r: r, W: Math.max(W, 2 * r + 400), H: 2 * r + 400 },
      cx = L.W / 2,
      cy = L.H / 2,
      i = 0;
    L.mid = [cx, cy];
    sets.forEach(function (x) {
      var from = i;
      x.ids.forEach(function (id) {
        var a = (i++ / n) * 2 * Math.PI - Math.PI / 2;
        L.turn[id] = (a * 180) / Math.PI;
        L.dots[id] = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      });
      if (x.ids.length) L.arcs.push({ from: from, to: i - 1, n: x.n });
      i++;
    });
    L.n = n;
    return L;
  },
  line: function (v, L, l) {
    var p = L.dots[l.a],
      q = L.dots[l.b],
      c = L.mid,
      k = 0.25,
      m = [c[0] + ((p[0] + q[0]) / 2 - c[0]) * k, c[1] + ((p[1] + q[1]) / 2 - c[1]) * k];
    return { d: 'M' + p + ' Q' + m + ' ' + q, a: m, b: m };
  },
  back: function (v, L, svg) {
    L.arcs.forEach(function (x) {
      var a = ((x.from - 0.4) / L.n) * 2 * Math.PI - Math.PI / 2,
        b = ((x.to + 0.4) / L.n) * 2 * Math.PI - Math.PI / 2,
        r = L.r - 14,
        at = function (t) {
          return [L.mid[0] + r * Math.cos(t), L.mid[1] + r * Math.sin(t)];
        };
      svg.append(
        s('path', {
          class: 'gl-band' + (x.n < 0 ? ' lone' : ' c' + x.n),
          d: 'M' + at(a) + ' A' + r + ' ' + r + ' 0 ' + (b - a > Math.PI ? 1 : 0) + ' 1 ' + at(b),
        }),
      );
    });
  },
  dot: function (v, L, e, p, n) {
    return glDot(v, e, p, n, { turn: L.turn[e.id], max: 24 });
  },
  under: function (v) {
    return glKey(v);
  },
});
/* the groups by name, each in its own colour. Pressing one opens it on the card. */
function glKey(v) {
  return h(
    'div',
    { class: 'gl-key', role: 'group', 'aria-label': 'Groups' },
    v.M.G.list.map(function (g, n) {
      return h(
        'button',
        {
          type: 'button',
          class: 'btn small' + (g.lone ? '' : ' c' + (n % 6)),
          'data-k': 'k:' + g.id,
          'aria-pressed': v.M.st.group === g.id ? 'true' : 'false',
          onclick: function () {
            grPick(v, 'group', g.id);
          },
        },
        h('span', { class: 'gl-spot' + (g.lone ? ' lone' : ''), 'aria-hidden': 'true' }),
        trunc(g.name, 40) + ' (' + g.ids.length + ')',
      );
    }),
  );
}

/* ---------- Arc ---------- */
/* The line runs down the page, so every name reads as a list does, on a phone too. Arcs run beside it. */
regLook('arc', {
  label: 'Arc',
  view: { rank: 47, icon: 'arc' },
  about: 'A list, with links as arcs beside it',
  words: 'arc line list order arcs links beside',
  sketch: function (D) {
    return [[0, 2], [1, 4], [3, 4]].map(function (l) {
      var y = 18 + l[0] * 16,
        z = 18 + l[1] * 16;
      return s('path', { class: 'vp-l', fill: 'none', d: 'M60,' + y + ' C' + (60 - (z - y)) + ',' + y + ' ' + (60 - (z - y)) + ',' + z + ' 60,' + z });
    }).concat([0, 1, 2, 3, 4].map(function (i) {
      return [s('circle', { cx: 60, cy: 18 + i * 16, r: 4, class: i % 2 ? 'vp-b' : 'vp-a' }), vpText(70, 21 + i * 16, D.names[i], 17)];
    })); // prettier-ignore
  },
  place: function (v, W) {
    var L = { dots: {}, heads: [], W: W },
      y = 10,
      row = {},
      far = 0;
    glByGroup(v).forEach(function (x) {
      if (!x.ids.length) return;
      L.heads.push([x.g.name, y + 22]);
      y += 34;
      x.ids.forEach(function (id) {
        row[id] = y + 14;
        y += 30;
      });
      y += 8;
    });
    v.M.C.links.forEach(function (l) {
      far = Math.max(far, Math.abs(row[l.a] - row[l.b]) || 0);
    });
    L.H = y + 8;
    /* the longest arc takes this much of the width, and the others less, by how far they reach */
    L.room = Math.min(W * 0.4, 40 + far * 0.4);
    L.k = far ? (L.room - 14) / far : 0;
    var x0 = L.room + 12 + Math.max(0, (W - L.room - 420) / 3);
    L.x = x0;
    Object.keys(row).forEach(function (id) {
      L.dots[id] = [x0, row[id]];
    });
    return L;
  },
  line: function (v, L, l) {
    var p = L.dots[l.a],
      q = L.dots[l.b],
      x = p[0] - (Math.abs(q[1] - p[1]) * L.k * 4) / 3 - 8;
    return { d: 'M' + p + ' C' + [x, p[1]] + ' ' + [x, q[1]] + ' ' + q, a: [x, p[1]], b: [x, q[1]] };
  },
  back: function (v, L, svg) {
    L.heads.forEach(function (t) {
      svg.append(s('text', { class: 'gr-ti', x: L.x + 12, y: t[1] }, trunc(t[0], Math.floor((L.W - L.x - 20) / 9))));
    });
  },
  dot: function (v, L, e, p, n) {
    return glDot(v, e, p, n, { turn: 0, max: Math.floor((L.W - L.x - 24) / 7) });
  },
});

/* ---------- Hive: an axis for each kind ---------- */
var GL_AXES = 5;
regLook('hive', {
  label: 'Hive',
  view: { rank: 48, icon: 'hive' },
  about: 'An axis for each kind of note',
  words: 'hive axes axis kinds kind types spokes',
  sketch: function () {
    var out = [];
    [-90, 30, 150].forEach(function (a, i) {
      var c = Math.cos((a * Math.PI) / 180),
        z = Math.sin((a * Math.PI) / 180);
      out.push(vpLine(80 + 10 * c, 56 + 10 * z, 80 + 44 * c, 56 + 44 * z));
      [16, 28, 40].forEach(function (r) {
        out.push(s('circle', { cx: 80 + r * c, cy: 56 + r * z, r: 4, class: ['vp-a', 'vp-b', 'vp-d'][i] }));
      });
    });
    return out;
  },
  key: function (v) {
    return v.M.C.els
      .map(function (e) {
        return e.kind;
      })
      .join();
  },
  place: function (v, W) {
    var M = v.M,
      by = {},
      deg = M.G.deg;
    M.C.els.forEach(function (e) {
      if (M.G.of[e.id]) (by[e.kind] = by[e.kind] || []).push(e.id);
    });
    var kinds = Object.keys(by).sort(function (a, b) {
        return by[b].length - by[a].length;
      }),
      axes = kinds.slice(0, kinds.length > GL_AXES ? GL_AXES - 1 : GL_AXES).map(function (k) {
        return { name: k, ids: by[k] };
      }),
      rest = kinds.slice(axes.length);
    /* past five axes a hive can't be read, so the smallest kinds share the last one */
    if (rest.length)
      axes.push({
        name: rest.join(', '),
        ids: rest.reduce(function (m, k) {
          return m.concat(by[k]);
        }, []),
      });
    var most = Math.max.apply(
        null,
        axes
          .map(function (a) {
            return a.ids.length;
          })
          .concat(0),
      ),
      /* the more axes, the further out they start, so names on one keep clear of the next */
      from = 34 + axes.length * 16,
      far = from + 4 + most * 28,
      L = { dots: {}, turn: {}, ax: {}, axes: [], W: Math.max(W, 2 * far + 260), H: 2 * far + 120 },
      c = [L.W / 2, far + 60];
    if (axes.length === 2) L.H = Math.max(260, far + 60 + 200);
    L.mid = c;
    L.from = from - 20;
    axes.forEach(function (x, i) {
      var a = -Math.PI / 2 + (axes.length === 2 ? i * Math.PI : (i / axes.length) * 2 * Math.PI),
        u = [Math.cos(a), Math.sin(a)],
        long = from + 4 + x.ids.length * 28;
      x.ids.sort(function (p, q) {
        return (deg[p] || 0) - (deg[q] || 0);
      });
      x.ids.forEach(function (id, n) {
        L.dots[id] = [c[0] + u[0] * (from + n * 28), c[1] + u[1] * (from + n * 28)];
        L.turn[id] = (a * 180) / Math.PI + 90;
        L.ax[id] = i;
      });
      L.axes.push({ name: x.name, u: u, long: long });
    });
    if (axes.length === 2) L.H = 2 * far + 120;
    return L;
  },
  line: function (v, L, l) {
    var p = L.dots[l.a],
      q = L.dots[l.b],
      c = L.mid,
      m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (L.ax[l.a] === L.ax[l.b]) {
      var u = L.axes[L.ax[l.a]].u,
        w = Math.hypot(p[0] - q[0], p[1] - q[1]) * 0.35 + 14;
      m = [m[0] + u[1] * w, m[1] - u[0] * w];
    } else m = [m[0] + (m[0] - c[0]) * 0.2, m[1] + (m[1] - c[1]) * 0.2];
    return { d: 'M' + p + ' Q' + m + ' ' + q, a: m, b: m };
  },
  back: function (v, L, svg) {
    var c = L.mid;
    L.axes.forEach(function (x) {
      var e = [c[0] + x.u[0] * x.long, c[1] + x.u[1] * x.long];
      svg.append(
        s('path', { class: 'gl-axis', d: 'M' + [c[0] + x.u[0] * L.from, c[1] + x.u[1] * L.from] + ' L' + e }),
        s(
          'text',
          {
            class: 'gr-ti',
            x: Math.max(80, Math.min(L.W - 80, e[0] + x.u[0] * 22)),
            y: e[1] + x.u[1] * 22 + 5,
            'text-anchor': 'middle',
          },
          trunc(x.name.charAt(0).toUpperCase() + x.name.slice(1), 40),
        ),
      );
    });
  },
  dot: function (v, L, e, p, n) {
    return glDot(v, e, p, n, { turn: L.turn[e.id], max: 18 });
  },
});
Object.assign(PV_ICONS, {
  chord: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM6 6q6 6 13 1M5 16q7-5 12 3',
  arc: 'M4 12h.01M9 12h.01M14 12h.01M20 12h.01M4 9a5 5 0 0 1 10 0M9 15a5.5 5.5 0 0 0 11 0',
  hive: 'M12 11V3M13 13l7 5M11 13l-7 5M14 5q5 3 5 10M10 5q-5 3-5 10',
});
