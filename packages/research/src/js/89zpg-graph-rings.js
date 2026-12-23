/* ---------- Graph, the looks with a note in the middle: Radial and Ego (spec/60) ---------- */
/* the note in the middle: the one a person put there, or the best-linked one */
function glCentre(v) {
  var M = v.M,
    c = M.st.mid;
  if (c && M.G.of[c]) return c;
  c = '';
  glIds(v).forEach(function (id) {
    if (!c || (M.G.deg[id] || 0) > (M.G.deg[c] || 0)) c = id;
  });
  return c;
}
/* how many links each note is from the middle */
function glSteps(links, from) {
  var near = {},
    d = {},
    up = {},
    todo = [from];
  links.forEach(function (l) {
    (near[l.a] = near[l.a] || []).push(l.b);
    (near[l.b] = near[l.b] || []).push(l.a);
  });
  d[from] = 0;
  while (todo.length) {
    var x = todo.shift();
    (near[x] || []).forEach(function (y) {
      if (d[y] != null) return;
      d[y] = d[x] + 1;
      up[y] = x;
      todo.push(y);
    });
  }
  return { d: d, up: up };
}
function glRings(v, W, most, say) {
  var mid = glCentre(v),
    ids = glIds(v),
    S_ = glSteps(v.M.C.links, mid),
    rings = [],
    r = 0,
    turn = {},
    L = { dots: {}, rings: [] };
  ids.forEach(function (id) {
    var d = S_.d[id];
    if (d > 0 && d <= most) (rings[d] = rings[d] || []).push(id);
  });
  turn[mid] = -Math.PI / 2;
  for (var d = 1; d < rings.length; d++) {
    var ring = rings[d].sort(function (a, b) {
        return turn[S_.up[a]] - turn[S_.up[b]];
      }),
      gap = (2 * Math.PI) / ring.length,
      sum = [0, 0];
    r = Math.max(r + 116, (ring.length * 128) / (2 * Math.PI), 130);
    /* the whole ring turns so that notes sit as near as they can to the note that leads to them */
    ring.forEach(function (id, i) {
      var off = (d === 1 ? -Math.PI / 2 : turn[S_.up[id]]) - i * gap;
      sum[0] += Math.cos(off);
      sum[1] += Math.sin(off);
    });
    var off = d === 1 ? -Math.PI / 2 : Math.atan2(sum[1], sum[0]);
    ring.forEach(function (id, i) {
      turn[id] = off + i * gap;
      L.dots[id] = [r * Math.cos(turn[id]), r * Math.sin(turn[id])];
    });
    /* its name sits halfway between two notes */
    L.rings.push([r, turn[ring[0]] + gap / 2]);
  }
  L.W = Math.max(W, 2 * r + 150);
  var cx = L.W / 2,
    cy = r + 44;
  if (mid) L.dots[mid] = [0, 0];
  Object.keys(L.dots).forEach(function (id) {
    L.dots[id] = [Math.round(L.dots[id][0] + cx), Math.round(L.dots[id][1] + cy)];
  });
  L.mid = [cx, cy];
  L.H = glLoose(
    L,
    ids.filter(function (id) {
      return !L.dots[id];
    }),
    W,
    mid ? 2 * r + 110 : 0,
    say,
  );
  return L;
}
function glRingBack(v, L, svg) {
  L.rings.forEach(function (x, i) {
    svg.append(
      s('circle', { class: 'gl-ring', cx: L.mid[0], cy: L.mid[1], r: x[0] }),
      glSay(
        L.mid[0] + x[0] * Math.cos(x[1]),
        L.mid[1] + x[0] * Math.sin(x[1]) + 4,
        nOf(i + 1, 'link', 'links') + ' away',
        'gl-far',
      ),
    );
  });
  glSays(v, L, svg);
}
function glMidCtl(v) {
  var M = v.M,
    mid = glCentre(v),
    sel = M.st.sel;
  if (!mid) return [];
  return [
    h('span', { class: 'small', role: 'status' }, 'In the middle: ', h('b', { text: trunc(M.C.by[mid].name, 40) })),
    sel && sel !== mid
      ? h('button', {
          type: 'button',
          class: 'btn small primary',
          'data-k': 'mid',
          text: 'Put "' + trunc(M.C.by[sel].name, 30) + '" in the middle',
          onclick: function () {
            M.st.mid = sel;
            grShow(v);
          },
        })
      : null,
  ];
}
regLook('radial', {
  label: 'Radial',
  about: 'Rings around one note, by distance',
  words: 'radial rings circle around centre middle distance touches',
  sketch: glPic([[80, 50, 8], [80, 22], [106, 60], [54, 60], [40, 20], [124, 22], [140, 74], [22, 78]], [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 6], [3, 7]]), // prettier-ignore
  key: glCentre,
  place: function (v, W) {
    return glRings(v, W, 1e9, 'Not linked to it');
  },
  back: glRingBack,
  ctl: glMidCtl,
});
regLook('ego', {
  label: 'Ego',
  about: 'One note and what is near it',
  words: 'ego one note neighbours near around centre middle touches',
  sketch: glPic(
    [
      [80, 50, 10],
      [80, 18],
      [112, 50],
      [80, 82],
      [48, 50],
    ],
    [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
    ],
  ),
  key: glCentre,
  place: function (v, W) {
    return glRings(v, W, 2, 'More than two links away, or not linked');
  },
  back: glRingBack,
  ctl: glMidCtl,
});
