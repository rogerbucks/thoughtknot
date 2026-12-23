/* ---------- Graph, Containment (spec/60): boxes inside boxes, and putting one note inside another ---------- */
var glScene0 = grScene;
/* the notes inside notes are part of this picture, so they join the model with their links */
grScene = function (pg, st) {
  var S_ = glScene0.apply(this, arguments),
    k = GL_NOW && glLook(GL_NOW);
  if (!k || k.id !== 'contain' || st.zoom === 'tables') return S_;
  var C = Object.assign({}, S_.C, { els: S_.C.els.slice(), by: Object.assign({}, S_.C.by) }),
    G = Object.assign({}, S_.G, { of: Object.assign({}, S_.G.of), list: S_.G.list.map(glCopy) }),
    add = function (up, gid, depth) {
      if (depth > 6) return;
      elmKids(up.id).forEach(function (id) {
        var r = partRec(id),
          item = !!recNow('items', id);
        if (!r) return;
        var e = C.by[id];
        if (!e) {
          var full = item ? r.name : noteText(r);
          e = C.by[id] = {
            id: id,
            coll: item ? 'items' : 'boardels',
            full: full,
            name: grShort(full),
            text: trunc(item ? r.definition || r.note : r.text, 280),
            status: item ? r.status || 'not checked' : '',
            kind: item ? kindName(r.kind) : 'note',
            sec: up.sec,
            on: up.on,
            rec: r,
          };
          C.els.push(e);
          G.of[id] = gid;
          G.list
            .find(function (g) {
              return g.id === gid;
            })
            .ids.push(id);
        }
        add(e, gid, depth + 1);
      });
    };
  S_.C.els.forEach(function (e) {
    if (G.of[e.id]) add(e, G.of[e.id], 0);
  });
  C.links = grLinks(C.by);
  G.deg = grDegree(C.links);
  return { C: C, G: G };
};
function glCopy(g) {
  return Object.assign({}, g, { ids: g.ids.slice() });
}
/* the view being drawn, for the model, which is only told the page */
var GL_NOW = null,
  glShow20 = grShow2;
grShow2 = function (v) {
  GL_NOW = v;
  try {
    return glShow20.apply(this, arguments);
  } finally {
    GL_NOW = null;
  }
};
/* The boxes: each section, or each page when several show, holds its notes, and a note holds the notes inside it. */
function glBoxes(v, W) {
  var C = v.M.C,
    inside = {},
    tops = {},
    order = [],
    L = { dots: {}, box: {}, heads: [], W: W },
    many = v.M.st.zoom === 'all' || v.M.st.zoom === 'out';
  C.els.forEach(function (e) {
    elmKids(e.id).forEach(function (k) {
      if (C.by[k]) inside[k] = 1;
    });
  });
  C.els.forEach(function (e) {
    if (inside[e.id] || !v.M.G.of[e.id]) return;
    var pg = many && e.on && pageById(e.on),
      name = pg ? pg.name : many ? 'On no page' : cName(e.sec);
    if (!tops[name]) ((tops[name] = []), order.push(name));
    tops[name].push(e.id);
  });
  var size = function (id, d) {
      var ks = d > 6 ? [] : elmKids(id).filter(function (k) {
            return C.by[k];
          }), // prettier-ignore
        in_ = ks.map(function (k) {
          return size(k, d + 1);
        });
      return {
        id: id,
        kids: in_,
        w: in_.length
          ? Math.max.apply(
              null,
              in_.map(function (x) {
                return x.w;
              }),
            ) + 20
          : 200,
        h:
          in_.reduce(function (m, x) {
            return m + x.h + 8;
          }, 36) + (in_.length ? 4 : 0),
      };
    },
    lay = function (b, x, y, w) {
      L.box[b.id] = { x: x, y: y, w: w, h: b.h, n: b.kids.length };
      L.dots[b.id] = [x + 16, y + 18];
      var at = y + 36;
      b.kids.forEach(function (k) {
        lay(k, x + 10, at, w - 20);
        at += k.h + 8;
      });
    },
    y = 12;
  order.forEach(function (name) {
    var bs = tops[name].map(function (id) {
        return size(id, 0);
      }),
      w = Math.max.apply(
        null,
        bs.map(function (b) {
          return b.w;
        }),
      ),
      n = Math.max(1, Math.floor((W - 24) / (w + 12))),
      col = [];
    w = (W - 36) / n - 12;
    for (var i = 0; i < n; i++) col.push(y + 40);
    bs.forEach(function (b) {
      var c = col.indexOf(Math.min.apply(null, col));
      lay(b, 24 + c * (w + 12), col[c], w);
      col[c] += b.h + 12;
    });
    var end = Math.max.apply(null, col);
    L.heads.push({ name: name, n: bs.length, y: y, h: end - y });
    y = end + 14;
  });
  L.H = y;
  return L;
}
regLook('contain', {
  label: 'Containment',
  about: 'Notes inside notes, as boxes',
  words: 'containment contains inside boxes nested holds part',
  quiet: true,
  top: true,
  sketch: function () {
    return [vpBox(10, 8, 140, 84, 'vp-c'), vpBox(20, 20, 58, 62, 'vp-a'), vpBox(28, 34, 42, 16, 'vp-c')].concat(
      vpBox(28, 58, 42, 16, 'vp-c'),
      vpBox(88, 20, 52, 26, 'vp-b'),
      vpBox(88, 56, 52, 26, 'vp-a'),
    );
  },
  key: function (v) {
    return [v.M.st.zoom, v.M.C.els.map(function (e) {
      return elmKids(e.id);
    }), v.M.C.els.map(function (e) {
      return e.sec;
    }).join()]; // prettier-ignore
  },
  place: glBoxes,
  back: function (v, L, svg) {
    L.heads.forEach(function (x) {
      svg.append(
        s('rect', { class: 'gl-frame', x: 10, y: x.y, width: L.W - 20, height: x.h, rx: 14 }),
        s('text', { class: 'gr-ti', x: 24, y: x.y + 26 }, trunc(x.name, Math.floor((L.W - 60) / 8))),
      );
    });
  },
  /* a line bows over the names between its ends */
  line: function (v, L, l) {
    var p = L.dots[l.a],
      q = L.dots[l.b],
      m = [(p[0] + q[0]) / 2 - 20, (p[1] + q[1]) / 2 - 34];
    return { d: 'M' + p + ' Q' + m + ' ' + q, a: m, b: m };
  },
  dot: function (v, L, e, p, n) {
    var b = L.box[e.id],
      st = v.M.st,
      t = trunc(e.name, Math.floor((b.w - 40) / 7.2)),
      g = grBtn(
        'gr-n' + (n < 0 ? '' : ' c' + n) + (st.sel === e.id ? ' on' : v.M.keep && !v.M.keep[e.id] ? ' far' : ''),
        'n:' + e.id,
        (e.full.indexOf(t) < 0 ? t : e.full) + (b.n ? ', holds ' + nOf(b.n, 'note', 'notes') : ''),
        function () {
          if (st.into && st.into !== e.id) return glPut(v, st.into, e.id);
          grPick(v, 'sel', e.id);
        },
      );
    g.setAttribute('data-id', e.id);
    if (st.sel === e.id) g.setAttribute('aria-pressed', 'true');
    g.append(
      s('rect', { class: 'gl-box', x: b.x, y: b.y, width: b.w, height: b.h, rx: 8 }),
      s('circle', { cx: p[0], cy: p[1], r: 5 }),
      s('text', { class: 'gr-lb', x: p[0] + 12, y: p[1] + 5 }, t),
    );
    return g;
  },
  ctl: function (v) {
    var st = v.M.st,
      e = v.M.C.by[st.sel];
    if (st.into && st.into !== st.sel) st.into = '';
    if (!e || e.coll === 'plans')
      return h('span', { class: 'small mute', text: 'Press a note, then put it inside another.' });
    return [
      st.into
        ? h('b', { class: 'small', role: 'status', text: 'Press the note it goes inside.' })
        : btn('Put "' + trunc(e.name, 30) + '" inside\u2026', function () {
            st.into = e.id;
            grShow(v);
          }),
      st.into
        ? btn('Cancel', function () {
            st.into = '';
            grShow(v);
          })
        : null,
      !st.into && elmParent(e.id)
        ? btn('Take it out', function () {
            glPut(v, e.id, '');
          })
        : null,
    ];
  },
});
/* puts a note inside another, or takes it out, with Undo */
function glPut(v, id, into) {
  var was = elmParent(id) || '',
    links = ctnHere(id),
    name = '"' + trunc(v.M.C.by[id].name, 40) + '"';
  v.M.st.into = '';
  return Promise.resolve()
    .then(function () {
      /* where a note may sit in many, one more is added and the others stay (21zd) */
      if (links) return into ? ctnPutIn(id, into) : ctnTakeOut(id, was);
      return elmSetParent(id, into);
    })
    .then(function () {
      toastUndo(
        name + (into ? ' is inside "' + trunc(v.M.C.by[into].name, 40) + '".' : ' is on its own again.'),
        links
          ? undoLast
          : function () {
              return elmSetParent(id, was);
            },
      );
      render();
    })
    .catch(function (e) {
      handleErr(e);
      grShow(v);
    });
}
