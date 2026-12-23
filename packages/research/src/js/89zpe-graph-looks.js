/* ---------- Graph, more ways to draw it (spec/60) ----------
   A look is one way to place the same notes and links. Every look keeps Graph's zoom steps, its card, its suggested
   links and linking by hand, so nothing has to be learned twice. Some looks are picked inside Graph. Others are views
   of their own (89zph, 89zpi) and hold one look. Places are worked out from the page and never saved. */
var GL = { looks: {}, order: [], memo: {} };
/* o.place(v, W) gives L: {W, H, dots: {id: [x, y]}} and what else the look needs. o.back(v, L, svg) draws under the
   notes, and o.dot(v, L, e, p, n) draws a note. o.line(v, L, l) gives a link's {d, a, b}. o.ctl and o.under add rows.
   a and b are the points a line leaves from and comes in by, for its arrow heads. quiet: only a pick shows lines. top: lines lie over the notes. */
function regLook(id, o) {
  GL.looks[id] = Object.assign({ id: id }, o);
  GL.order.push(id);
  if (o.view)
    regView(id, {
      label: o.label,
      scope: 'page',
      icon: o.view.icon,
      rank: o.view.rank,
      group: o.view.group || VP_GROUPS[1],
      about: o.about,
      words: o.words,
      sketch: o.sketch,
      render: function (sc, pg) {
        return graphView(pg, id);
      },
    });
  else
    vpAlso({
      id: 'graph',
      label: o.label,
      icon: 'graph',
      about: o.about + ', in Graph',
      words: o.words,
      sketch: o.sketch,
      use: function (pg) {
        setViewRecipe('page:' + pg.id, 'graph', { look: id });
      },
    });
}
/* the look a view draws in, or nothing for the two looks Graph began with */
function glLook(v) {
  return GL.looks[v.look || viewRecipe('page:' + v.pg.id, 'graph').look] || null;
}
/* true for Graph and for the views that are a look of it */
function grIs(mode) {
  return mode === 'graph' || !!(GL.looks[mode] && GL.looks[mode].view);
}
/* the looks beside Graph and Blocks, in one choice */
var glLooks0 = grLooks;
grLooks = function (v) {
  if (v.look) return null;
  var box = glLooks0.apply(this, arguments),
    now_ = glLook(v),
    pick = h(
      'select',
      {
        class: 'small',
        'data-k': 'looks',
        'aria-label': 'More looks',
        onchange: function () {
          if (pick.value) setViewRecipe('page:' + v.pg.id, 'graph', { look: pick.value });
        },
      },
      h('option', { value: '', text: 'More looks', disabled: now_ ? true : null }),
      GL.order
        .filter(function (id) {
          return !GL.looks[id].view;
        })
        .map(function (id) {
          return h('option', { value: id, text: GL.looks[id].label });
        }),
    );
  pick.value = now_ ? now_.id : '';
  if (now_)
    box.querySelectorAll('[data-k="look:Graph"]').forEach(function (b) {
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () {
        setViewRecipe('page:' + v.pg.id, 'graph', { look: 'graph' });
      });
    });
  return h('div', { class: 'row gl-looks' }, box, pick);
};
/* one setting of a look, kept with the page's Graph recipe */
function glSet(v, key, value) {
  var o = {};
  o[key] = value;
  setViewRecipe('page:' + v.pg.id, 'graph', o);
}
function glGet(v, key) {
  return viewRecipe('page:' + v.pg.id, 'graph')[key];
}

/* ---------- drawing one look ---------- */
var glMove0 = grMove;
grMove = function (v, key) {
  var k = glLook(v);
  if (!k) return glMove0.apply(this, arguments);
  glShow(v, k, key);
};
/* the same notes and links in the same width keep their places, so a press never moves anything */
function glPlace(v, k) {
  var C = v.M.C,
    key = JSON.stringify([
      v.pg.id,
      v.w,
      k.key ? k.key(v) : '',
      C.els.map(function (e) {
        return e.id + ':' + v.M.G.of[e.id];
      }),
      C.links.map(function (l) {
        return l.a + '>' + l.b;
      }),
    ]),
    had = GL.memo[k.id];
  if (had && had.key === key) return had.L;
  var L = k.place(v, v.w);
  GL.memo[k.id] = { key: key, L: L };
  return L;
}
function glShow(v, k, key) {
  var st = v.M.st,
    to = glPlace(v, k),
    was = st.gl;
  st.was = null;
  st.gl = { k: k.id, W: to.W, dots: to.dots };
  cancelAnimationFrame(v.raf);
  var end = function () {
    glPaint(v, k, to);
    if (key && !grBusy(v)) grFocus(v, key);
  };
  if (!was || was.k !== k.id || was.dots === to.dots || !v.root.isConnected || grCalm()) return end();
  var t0 = performance.now(),
    step = function (t) {
      var x = Math.min(1, Math.max(0, (t - t0) / 260));
      if (x >= 1 || !v.root.isConnected) return end();
      glPaint(v, k, glBlend(was, to, 1 - Math.pow(1 - x, 3)));
      v.raf = requestAnimationFrame(step);
    };
  v.raf = requestAnimationFrame(step);
}
function glBlend(a, b, x) {
  var dots = {};
  Object.keys(b.dots).forEach(function (id) {
    var p = a.dots[id] || b.dots[id],
      q = b.dots[id];
    dots[id] = [p[0] + (q[0] - p[0]) * x, p[1] + (q[1] - p[1]) * x];
  });
  return Object.assign({}, b, { dots: dots });
}
function glPaint(v, k, L) {
  var M = v.M,
    svg = s('svg', {
      class: 'gr-map gl-map gl-' + k.id,
      viewBox: '0 0 ' + L.W + ' ' + L.H,
      width: L.W,
      height: L.H,
      role: 'group',
      'aria-label': k.label + ' of ' + M.pg.name,
    }),
    lines = s('g'),
    tone = {};
  M.G.list.forEach(function (g, n) {
    g.ids.forEach(function (id) {
      tone[id] = g.lone ? -1 : n % 6;
    });
  });
  if (k.back) k.back(v, L, svg);
  if (k.line !== false) glLines(v, k, L, lines);
  if (!k.top) svg.append(lines);
  M.C.els.forEach(function (e) {
    if (!L.dots[e.id]) return;
    svg.append((k.dot || grDot)(v, L, e, L.dots[e.id], tone[e.id] == null ? -1 : tone[e.id]));
  });
  if (k.top) (svg.append(lines), lines.setAttribute('class', 'gl-top'));
  if (k.over) k.over(v, L, svg);
  grDrag(v, L, svg);
  var box = h('div', { class: 'gl-scroll' + (M.st.fit ? ' fit' : ''), role: 'group', 'aria-label': 'Picture' }, svg),
    pan = M.road ? grPanel(v) : null;
  if (pan) pan.classList.add('gl-pan');
  v.pic.replaceChildren.apply(v.pic, [glCtl(v, k, L), box, pan].concat(k.under ? k.under(v, L) : []).filter(Boolean));
  /* the picture stays where it was scrolled to, also when the page is drawn again; at first its middle shows */
  var at = (v.M.st.glAt =
      v.M.st.glAt && v.M.st.glAt.k === k.id ? v.M.st.glAt : { k: k.id, x: (L.at || L.W / 2) - v.w / 2 }),
    put_ = function () {
      box.scrollLeft = at.x;
      box.addEventListener('scroll', function () {
        at.x = box.scrollLeft;
      });
    };
  if (box.isConnected) put_();
  else requestAnimationFrame(put_);
}
/* the row above a picture: what the look can be told, and a button to see all of a wide one */
function glCtl(v, k, L) {
  var own = k.ctl ? k.ctl(v, L) : [],
    st = v.M.st,
    fit =
      L.W > v.w + 1
        ? h('button', {
            type: 'button',
            class: 'btn small',
            'data-k': 'fit',
            'aria-pressed': st.fit ? 'true' : 'false',
            text: 'Fit to width',
            onclick: function () {
              st.fit = !st.fit;
              grShow(v);
            },
          })
        : null;
  own = [].concat(own, fit).filter(Boolean);
  return own.length ? h('div', { class: 'gl-ctl' }, own) : null;
}

/* ---------- lines ---------- */
function glLines(v, k, L, lines) {
  var M = v.M,
    sel = M.st.sel,
    draw = function (l, cls, heads) {
      var way = L.dots[l.a] && L.dots[l.b] ? (k.line || glStraight)(v, L, l) : null;
      if (!way) return;
      grLinkLine(lines, l, cls + (way.cls ? ' ' + way.cls : ''), way.d, false);
      if (!heads) return;
      if (heads.to) lines.append(glTip(way.b, L.dots[l.b], cls, L.down));
      if (heads.from) lines.append(glTip(way.a, L.dots[l.a], cls, L.down));
    };
  M.C.links.forEach(function (l) {
    var on = sel ? l.a === sel || l.b === sel : !!M.road && grKey(M.G.of[l.a], M.G.of[l.b]) === M.road.k;
    if (k.quiet && !on) return;
    draw(l, 'gr-l' + (on ? ' on' : M.keep ? ' dim' : ''), l.heads);
  });
  M.sug.forEach(function (x) {
    if (sel ? x.a === sel || x.b === sel : M.road && M.road.sug.indexOf(x) >= 0) draw(x, 'gr-l gr-hint', null);
  });
}
function glStraight(v, L, l) {
  var p = L.dots[l.a],
    q = L.dots[l.b];
  return { d: 'M' + p + ' L' + q, a: q, b: p };
}
/* an arrow head beside a dot, on the side its line comes from; clear of the name when it comes from below */
function glTip(from, to, cls, down) {
  var dx = from[0] - to[0],
    dy = from[1] - to[1],
    n = Math.hypot(dx, dy) || 1,
    x = dx / n,
    y = dy / n,
    far = down && y > 0.5 ? 30 : 13,
    a = [to[0] + x * far, to[1] + y * far],
    b = [a[0] + x * 10, a[1] + y * 10];
  return s('path', {
    class: cls.replace('gr-l', 'gl-tip'),
    d: 'M' + a + ' L' + [b[0] - y * 5, b[1] + x * 5] + ' L' + [b[0] + y * 5, b[1] - x * 5] + 'Z',
  });
}

/* ---------- dots with their names at an angle ---------- */
/* o: {r, turn: degrees the name runs at, max: letters} The name runs outward and is never upside down. */
function glDot(v, e, p, n, o) {
  var M = v.M,
    deg = M.G.deg[e.id] || 0,
    on = M.st.sel === e.id,
    r = o.r || 6,
    t = trunc(e.name, o.max || 24),
    a = ((o.turn % 360) + 360) % 360,
    flip = a > 90 && a < 270,
    g = grBtn(
      'gr-n' +
        (n < 0 ? '' : ' c' + n) +
        (deg ? '' : ' free') +
        (on ? ' on' : M.keep ? (M.keep[e.id] ? ' hit' : ' dim') : ''),
      'n:' + e.id,
      (e.full.indexOf(t) < 0 ? t : e.full) + ', ' + (deg ? nOf(deg, 'link', 'links') : 'no links'),
      function () {
        grPick(v, 'sel', e.id);
      },
    );
  g.setAttribute('data-id', e.id);
  if (on) g.setAttribute('aria-pressed', 'true');
  var long = t.length * 7 + r + 10;
  g.append(
    s('rect', {
      class: 'gr-hit',
      x: p[0] - 12,
      y: p[1] - 12,
      width: long + 12,
      height: 24,
      transform: 'rotate(' + a + ' ' + p + ')',
    }),
    s('circle', { cx: p[0], cy: p[1], r: r }),
    s(
      'text',
      {
        class: 'gr-lb',
        x: p[0] + (flip ? -1 : 1) * (r + 6),
        y: p[1] + 4.5,
        'text-anchor': flip ? 'end' : 'start',
        transform: 'rotate(' + (flip ? a - 180 : a) + ' ' + p + ')',
      },
      t,
    ),
  );
  return g;
}
/* a word in the picture that is not a button */
function glSay(x, y, t, cls) {
  return s('text', { class: 'gl-say' + (cls ? ' ' + cls : ''), x: x, y: y, 'text-anchor': 'middle' }, t);
}
/* rows of dots under a picture, for the notes it has no place for. They are part of the picture. */
function glLoose(L, ids, W, y, say) {
  if (!ids.length) return y;
  var n = Math.max(2, Math.floor((W - 20) / 132)),
    w = (W - 20) / n,
    x0 = (L.W - w * Math.min(n, ids.length)) / 2;
  L.says = (L.says || []).concat([[L.W / 2, y + 26, say + ' (' + ids.length + ')']]);
  ids.forEach(function (id, i) {
    L.dots[id] = [x0 + w * ((i % n) + 0.5), y + 66 + Math.floor(i / n) * 86];
  });
  return y + 66 + Math.ceil(ids.length / n) * 86;
}
function glSays(v, L, svg) {
  (L.says || []).forEach(function (t) {
    svg.append(glSay(t[0], t[1], t[2]));
  });
}
