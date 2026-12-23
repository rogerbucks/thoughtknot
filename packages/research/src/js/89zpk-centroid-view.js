/* ---------- Centroid: each group as one circle (spec/60) ---------- */
regLook('centroid', {
  label: 'Centroid',
  view: { rank: 51, icon: 'centroid' },
  about: 'Each group as one circle',
  words: 'centroid clusters groups circles summary overview',
  sketch: function () {
    return [vpLine(46, 50, 114, 36), vpLine(46, 50, 104, 80)].concat(
      [[46, 50, 20, 'vp-a'], [114, 34, 15, 'vp-b'], [104, 80, 10, 'vp-d']].map(function (c) {
        return s('circle', { cx: c[0], cy: c[1], r: c[2], class: c[3] });
      }),
    ); // prettier-ignore
  },
  place: function (v, W) {
    var L = { dots: {}, turn: {}, hub: {}, W: W },
      list = v.M.G.list.filter(function (g) {
        return g.ids.length;
      }),
      size = list.map(function (g) {
        return Math.max(54, (g.ids.length * 25) / (2 * Math.PI) - 16);
      }),
      cell = Math.max.apply(null, size.concat(54)) * 2 + 350,
      n = Math.max(1, Math.min(list.length, Math.floor(W / cell))),
      w = Math.max(cell, W / n),
      y = 0;
    L.W = Math.max(W, n * w);
    for (var i = 0; i < list.length; i += n) {
      var tall = Math.max.apply(null, size.slice(i, i + n)) * 2 + 350;
      list.slice(i, i + n).forEach(function (g, c, row) {
        var r = size[i + c],
          x = L.W / 2 + (c - (row.length - 1) / 2) * w,
          cy = y + tall / 2;
        L.hub[g.id] = [x, cy, r];
        g.ids.forEach(function (id, m) {
          /* a half step round, so no name lies on the line between two groups */
          var a = ((m + 0.5) / g.ids.length) * 2 * Math.PI - Math.PI / 2;
          L.turn[id] = (a * 180) / Math.PI;
          L.dots[id] = [x + (r + 16) * Math.cos(a), cy + (r + 16) * Math.sin(a)];
        });
      });
      y += tall;
    }
    L.H = y;
    return L;
  },
  quiet: true,
  back: function (v, L, svg) {
    var M = v.M,
      marks = [];
    M.roads.forEach(function (r) {
      var a = L.hub[r.a],
        b = L.hub[r.b],
        n = r.links.length;
      if (!n || !a || !b) return;
      var on = M.st.road === r.k,
        at = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        t = nOf(n, 'link', 'links'),
        g = grBtn('gr-c' + (on ? ' on' : ''), 'r:' + r.k, grPair(M, r.a, r.b) + ': ' + t, function () {
          grPick(v, 'road', r.k);
        });
      svg.append(
        s('path', {
          class: 'gr-hw' + (M.keep && !on ? ' dim' : ''),
          'stroke-width': 3 + Math.min(8, n) * 2,
          d: 'M' + a.slice(0, 2) + ' L' + b.slice(0, 2),
        }),
      );
      g.append(
        s('rect', { x: at[0] - 38, y: at[1] - 14, width: 76, height: 28, rx: 14 }),
        s('text', { x: at[0], y: at[1] + 5, 'text-anchor': 'middle' }, t),
      );
      marks.push(g);
    });
    M.G.list.forEach(function (g, n) {
      var c = L.hub[g.id];
      if (!c) return;
      /* a name too long for its circle is read out as it is shown */
      var lines = grWrap(g.name.replace(/^Around /, ''), Math.floor((c[2] * 2 - 14) / 7.4)),
        shown = lines.join(' '),
        e = grBtn(
          'gl-hub' + (g.lone ? ' lone' : ' c' + (n % 6)),
          'g:' + g.id,
          (g.name.indexOf(shown) < 0 ? shown : g.name) + ', ' + nOf(g.ids.length, 'note', 'notes'),
          function () {
            grPick(v, 'group', g.id);
          },
        );
      if (M.st.group === g.id) e.setAttribute('aria-pressed', 'true');
      e.append(s('circle', { cx: c[0], cy: c[1], r: c[2] }));
      lines.concat(String(g.ids.length)).forEach(function (t, i, all) {
        e.append(' ', grText('gr-lb', c[0], c[1] + 5 + (i - (all.length - 1) / 2) * 15, t));
      });
      svg.append(e);
    });
    L.marks = marks;
  },
  dot: function (v, L, e, p, n) {
    return glDot(v, e, p, n, { turn: L.turn[e.id], max: 20, r: 5 });
  },
  over: function (v, L, svg) {
    svg.append.apply(svg, L.marks);
  },
});
