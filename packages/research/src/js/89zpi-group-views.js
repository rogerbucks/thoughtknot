/* ---------- Treemap and Density (spec/60) ----------
   Two views of what weighs most: by size, and by how crowded a place is. */

/* ---------- Treemap ---------- */
/* what sizes a note: its links, its words, or any number the notes hold */
function glSizes(v) {
  var out = [
      ['links', 'Links'],
      ['words', 'Words'],
    ],
    seen = {};
  v.M.C.els.forEach(function (e) {
    var p = e.rec.props || {};
    Object.keys(p).forEach(function (k) {
      if (seen[k] || p[k] === '' || typeof p[k] === 'boolean' || !(Number(p[k]) > 0)) return;
      seen[k] = 1;
      out.push(['p:' + k, k]);
    });
  });
  return out;
}
function glSizeOf(v, e, by) {
  if (by === 'words')
    return String(e.rec.text || [e.rec.name, e.rec.definition, e.rec.note, e.rec.action].join(' '))
      .split(/\s+/)
      .filter(Boolean).length;
  if (by.indexOf('p:') === 0) return Math.max(0, Number((e.rec.props || {})[by.slice(2)]) || 0);
  return v.M.G.deg[e.id] || 0;
}
function glSizeBy(v) {
  var by = glGet(v, 'size');
  return glSizes(v).some(function (x) {
    return x[0] === by;
  })
    ? by
    : 'links';
}
/* rectangles as close to squares as they can be (Bruls, Huizing and van Wijk, 2000). list: [{v}], biggest first. */
function glSquares(list, x, y, w, hh) {
  var total = list.reduce(function (m, i) {
      return m + i.v;
    }, 0),
    k = (w * hh) / (total || 1),
    i = 0;
  var worst = function (row, side) {
    var sum = 0,
      hi = 0,
      lo = Infinity;
    row.forEach(function (r) {
      sum += r.v * k;
      hi = Math.max(hi, r.v * k);
      lo = Math.min(lo, r.v * k);
    });
    return Math.max((side * side * hi) / (sum * sum), (sum * sum) / (side * side * lo));
  };
  while (i < list.length) {
    var side = Math.min(w, hh),
      row = [list[i++]];
    while (i < list.length && worst(row.concat(list[i]), side) <= worst(row, side)) row.push(list[i++]);
    var sum = row.reduce(function (m, r) {
        return m + r.v * k;
      }, 0),
      deep = sum / side,
      at = 0;
    row.forEach(function (r) {
      var long = (r.v * k) / deep;
      if (w < hh) Object.assign(r, { x: x + at, y: y, w: long, h: deep });
      else Object.assign(r, { x: x, y: y + at, w: deep, h: long });
      at += long;
    });
    if (w < hh) ((y += deep), (hh -= deep));
    else ((x += deep), (w -= deep));
  }
  return list;
}
regLook('treemap', {
  label: 'Treemap',
  view: { rank: 49, icon: 'treemap', group: 'Compare and decide' },
  about: 'Size shows what weighs most',
  words: 'treemap size biggest weight share rectangles area most',
  quiet: true,
  top: true,
  sketch: function () {
    return [
      vpBox(10, 8, 70, 84, 'vp-a'),
      vpBox(82, 8, 68, 46, 'vp-b'),
      vpBox(82, 56, 40, 36, 'vp-c'),
      vpBox(124, 56, 26, 36, 'vp-a'),
    ];
  },
  key: function (v) {
    var by = glSizeBy(v);
    return v.M.C.els
      .map(function (e) {
        return glSizeOf(v, e, by);
      })
      .join();
  },
  place: function (v, W) {
    var by = glSizeBy(v),
      C = v.M.C,
      L = { W: W, dots: {}, box: {}, heads: [] },
      most = 0,
      y = 8;
    C.els.forEach(function (e) {
      most = Math.max(most, glSizeOf(v, e, by));
    });
    /* a note with none still has a rectangle to press, and the biggest is at most eight times the smallest */
    var sets = v.M.G.list
      .map(function (g, n) {
        var list = g.ids
          .map(function (id) {
            return { id: id, v: 1 + (most ? (7 * glSizeOf(v, C.by[id], by)) / most : 0) };
          })
          .sort(function (a, b) {
            return b.v - a.v;
          });
        return {
          g: g,
          n: n,
          list: list,
          sum: list.reduce(function (m, r) {
            return m + r.v;
          }, 0),
        };
      })
      .filter(function (x) {
        return x.list.length;
      })
      .sort(function (a, b) {
        return b.sum - a.sum;
      });
    sets.forEach(function (x) {
      var tall = Math.max(56, (x.sum * 5600) / (W - 20));
      L.heads.push([trunc(x.g.name, Math.floor((W - 30) / 8.2)), y + 20]);
      glSquares(x.list, 10, y + 30, W - 20, tall).forEach(function (r) {
        L.box[r.id] = r;
        L.dots[r.id] = [r.x + r.w / 2, r.y + r.h / 2];
      });
      y += tall + 44;
    });
    L.H = y;
    return L;
  },
  back: function (v, L, svg) {
    L.heads.forEach(function (t) {
      svg.append(s('text', { class: 'gr-ti', x: 12, y: t[1] }, t[0]));
    });
  },
  dot: function (v, L, e, p, n) {
    var b = L.box[e.id],
      st = v.M.st,
      by = glSizeBy(v),
      size = glSizeOf(v, e, by),
      lines = cutLines(wrapPx(e.name, b.w - 16, 13), Math.max(1, Math.floor((b.h - 10) / 16))),
      shown = lines
        .map(function (t) {
          return truncPx(t, b.w - 16, 13);
        })
        .join(' '),
      g = grBtn(
        'gr-n' + (n < 0 ? ' free' : ' c' + n) + (st.sel === e.id ? ' on' : v.M.keep && !v.M.keep[e.id] ? ' far' : ''),
        'n:' + e.id,
        (e.full.indexOf(shown) < 0 ? shown : e.full) +
          ', ' +
          (by === 'links'
            ? nOf(size, 'link', 'links')
            : by === 'words'
              ? nOf(size, 'word', 'words')
              : by.slice(2) + ' ' + size),
        function () {
          grPick(v, 'sel', e.id);
        },
      );
    g.setAttribute('data-id', e.id);
    if (st.sel === e.id) g.setAttribute('aria-pressed', 'true');
    g.append(s('rect', { class: 'gl-box', x: b.x + 1.5, y: b.y + 1.5, width: Math.max(1, b.w - 3), height: Math.max(1, b.h - 3), rx: 5 })); // prettier-ignore
    lines.forEach(function (t, i) {
      g.append(i ? ' ' : '', s('text', { class: 'gr-lb', x: b.x + 9, y: b.y + 20 + i * 16 }, truncPx(t, b.w - 16, 13)));
    });
    return g;
  },
  ctl: function (v) {
    var pick = h(
      'select',
      {
        'data-k': 'size',
        onchange: function () {
          glSet(v, 'size', pick.value);
        },
      },
      glSizes(v).map(function (x) {
        return h('option', { value: x[0], text: x[1] });
      }),
    );
    pick.value = glSizeBy(v);
    return h('label', { class: 'small' }, 'Size by ', pick);
  },
});

/* ---------- Density ---------- */
var GL_CELL = 84;
regLook('density', {
  label: 'Density',
  view: { rank: 50, icon: 'density' },
  about: 'Where the notes crowd together',
  words: 'density heat crowded busy dense squares many',
  sketch: function () {
    var out = [];
    [0, 1, 3, 1, 0, 1, 3, 5, 3, 1, 0, 2, 4, 2, 0, 0, 0, 1, 1, 0].forEach(function (n, i) {
      var b = vpBox(18 + (i % 5) * 25, 6 + Math.floor(i / 5) * 22, 23, 20, 'vp-d');
      b.setAttribute('style', 'fill-opacity:' + n / 6);
      out.push(b);
    });
    return out;
  },
  place: function (v, W) {
    var ids = glIds(v),
      F = glForce(ids, v.M.C.links),
      cols = Math.max(3, Math.floor((W - 16) / GL_CELL)),
      lx = Math.min.apply(null, F.X),
      hx = Math.max.apply(null, F.X),
      ly = Math.min.apply(null, F.Y),
      hy = Math.max.apply(null, F.Y),
      /* the drawing is as wide as the screen; nearness is kept, so a crowd stays a crowd */
      k = Math.min(
        (cols * GL_CELL - 24) / (hx - lx || 1),
        /* about three notes to a square on average, so a crowd shows */
        GL_CELL * Math.sqrt(ids.length / 3 / ((hx - lx) * (hy - ly) || 1)),
      ),
      x0 = (W - cols * GL_CELL) / 2,
      L = { W: W, dots: {}, cells: {}, most: 0 },
      sx = (cols * GL_CELL - (hx - lx) * k) / 2;
    ids.forEach(function (id, i) {
      var x = sx + (F.X[i] - lx) * k,
        y = 12 + (F.Y[i] - ly) * k,
        key = Math.min(cols - 1, Math.max(0, Math.floor(x / GL_CELL))) + ',' + Math.floor(y / GL_CELL),
        c = (L.cells[key] = L.cells[key] || { key: key, ids: [] });
      c.ids.push(id);
      L.most = Math.max(L.most, c.ids.length);
      L.dots[id] = [x0 + x, 8 + y];
    });
    L.x0 = x0;
    L.H = ids.length ? 16 + (Math.floor((12 + (hy - ly) * k) / GL_CELL) + 1) * GL_CELL : 0;
    return L;
  },
  back: function (v, L, svg) {
    Object.keys(L.cells)
      .sort(function (a, b) {
        var p = a.split(','),
          q = b.split(',');
        return p[1] - q[1] || p[0] - q[0];
      })
      .forEach(function (key) {
        var c = L.cells[key],
          at = key.split(','),
          x = L.x0 + at[0] * GL_CELL,
          y = 8 + at[1] * GL_CELL,
          on = v.M.st.cell === key,
          g = grBtn(
            'gl-cell',
            'q:' + key,
            c.ids.length +
              ' here: ' +
              c.ids
                .map(function (id) {
                  return v.M.C.by[id].name;
                })
                .join(', '),
            function () {
              v.M.st.cell = on ? '' : key;
              grShow(v);
            },
          ),
          box = s('rect', { x: x + 1, y: y + 1, width: GL_CELL - 2, height: GL_CELL - 2, rx: 6 });
        box.setAttribute('style', 'fill-opacity:' + (0.12 + (0.6 * c.ids.length) / Math.max(5, L.most)).toFixed(2));
        g.setAttribute('aria-pressed', on ? 'true' : 'false');
        g.append(box, s('text', { x: x + 9, y: y + 20 }, String(c.ids.length)));
        svg.append(g);
      });
  },
  /* the squares are what is pressed; a dot only shows where a note is */
  dot: function (v, L, e, p, n) {
    var M = v.M;
    return s('circle', {
      class: 'gl-mark' + (n < 0 ? '' : ' c' + n) + (M.st.sel === e.id ? ' on' : M.keep && !M.keep[e.id] ? ' dim' : ''),
      'data-id': e.id,
      cx: p[0],
      cy: p[1],
      r: M.st.sel === e.id ? 7 : 4,
    });
  },
  under: function (v, L) {
    var c = L.cells[v.M.st.cell];
    if (!c)
      return h('p', { class: 'small mute gl-under', text: 'Darker squares hold more notes. Press one to list them.' });
    return h(
      'div',
      { class: 'gl-under' },
      h('h4', { text: nOf(c.ids.length, 'note', 'notes') + ' here' }),
      h(
        'ul',
        { class: 'gr-list' },
        c.ids.map(function (id) {
          return h('li', null, grGo(v, 'd:' + id, id, v.M.C.by[id].full));
        }),
      ),
    );
  },
});

Object.assign(PV_ICONS, {
  treemap: 'M4 4h16v16H4zM12 4v16M12 13h8M16 13v7',
  density: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16M11 11h2v2h-2z',
  centroid: 'M9 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10zM18 4a2 2 0 1 0 0 .1M19 17a2 2 0 1 0 0 .1M14 10l3-4M14 14l4 3',
});
