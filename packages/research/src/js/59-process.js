/* ---------- Process views, what they share (spec/61) ----------
   One process, five pictures. State machine, Pipeline, Event flow, Petri net and Actor model draw the same steps and
   "next" links as Workflow (57). So a link drawn in one shows in all of them. Each says in words what it leaves out. */
function prRead(scope) {
  var rows = planEls(scope),
    g = wfGraph(rows),
    rk = wfRanks(g),
    P = {
      scope: scope,
      key: scopeKey(scope),
      rows: rows,
      g: g,
      rk: rk,
      steps: g.steps,
      links: g.links,
      out: {},
      into: {},
    };
  P.links.forEach(function (l) {
    (P.out[l.from.ref.id] = P.out[l.from.ref.id] || []).push(l);
    (P.into[l.to.ref.id] = P.into[l.to.ref.id] || []).push(l);
  });
  P.ends = P.steps.filter(function (r) {
    return !P.out[r.ref.id];
  });
  return P;
}
function prNames(list, none) {
  return (
    list
      .map(function (r) {
        return r.title;
      })
      .join(', ') || none
  );
}
/* Where each step goes: columns by the longest way from a start, or rows when o.down. nodes: [{id, w, h, round, name}], links:
   [{k, a, b, back}]. A link that passes a column gets a place of its own there, so no line runs behind a name.
   Gives {W, H, at: {id: [x, y]}, way: {k: [points]}}. */
function prPlace(nodes, links, o) {
  var size = {},
    ids = nodes.map(function (n) {
      size[n.id] = n;
      return n.id;
    }),
    fwd = links.filter(function (l) {
      return !l.back;
    }),
    rank = glLayers(
      ids,
      fwd.map(function (l) {
        return { a: l.a, b: l.b, k: l.k };
      }),
    ).rank,
    chain = [],
    via = {};
  fwd.forEach(function (l) {
    var last = l.a;
    via[l.k] = [l.a];
    for (var r = rank[l.a] + 1; r < rank[l.b]; r++) {
      var d = 'via:' + l.k + ':' + r;
      size[d] = { id: d, w: 10, h: 10, via: true };
      ids.push(d);
      via[l.k].push(d);
      chain.push({ a: last, b: d, k: d });
      last = d;
    }
    via[l.k].push(l.b);
    chain.push({ a: last, b: l.b, k: l.k });
  });
  var cols = glLayers(ids, chain).cols,
    long = o.down ? 'h' : 'w',
    side = o.down ? 'w' : 'h',
    spans = cols.map(function (col) {
      return col.reduce(function (sum, id) {
        return sum + size[id][side] + o.gap;
      }, 0);
    }),
    most = Math.max.apply(null, spans.concat(o.min || 0)),
    at = {},
    x = o.pad;
  cols.forEach(function (col, c) {
    var deep = Math.max.apply(
        null,
        col.map(function (id) {
          return size[id][long];
        }),
      ),
      y = o.pad + (most - spans[c]) / 2 + o.gap / 2;
    col.forEach(function (id) {
      var m = y + size[id][side] / 2;
      at[id] = o.down ? [m, x + deep / 2] : [x + deep / 2, m];
      y += size[id][side] + o.gap;
    });
    x += deep + o.step;
  });
  x = Math.max(x - o.step, 0) + o.pad;
  var way = {};
  Object.keys(via).forEach(function (k) {
    way[k] = via[k].map(function (id) {
      return at[id];
    });
  });
  return o.down
    ? { W: most + o.pad * 2, H: x, at: at, way: way, size: size, down: true }
    : { W: x, H: most + o.pad * 2, at: at, way: way, size: size };
}
/* a line through points, with round corners */
function prBend(ps) {
  var d = 'M' + ps[0];
  for (var i = 1; i < ps.length - 1; i++) {
    var toward = function (p, q) {
      var len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1,
        k = Math.min(9, len / 2) / len;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    d += ' L' + toward(ps[i], ps[i - 1]) + ' Q' + ps[i] + ' ' + toward(ps[i], ps[i + 1]);
  }
  return d + ' L' + ps[ps.length - 1];
}
/* A link that runs back leaves through the gap after its note and goes round the outside in lane n. It comes in
   through the gap before the other. So it crosses no note. */
function prBack(L, a, b, A, B, n) {
  var off = 12 + (n % 4) * 5,
    side = L.down ? 0 : 1,
    long = 1 - side,
    half = function (N) {
      return (L.down ? N.h : N.w) / 2;
    },
    /* how far from the middle it leaves, and how far out the edge of a circle is there */
    aside = function (N) {
      return N.round ? 8 : (L.down ? N.w : N.h) / 4;
    },
    edge = function (N) {
      return N.round ? Math.sqrt(half(N) * half(N) - 64) : half(N);
    },
    lane = (L.down ? L.W : L.H) + 6 + n * 22,
    pt = function (s, l) {
      return L.down ? [s, l] : [l, s];
    },
    from = a[side] + aside(A),
    to = b[side] + aside(B),
    out = a[long] + Math.max(half(A), (A.name || 0) / 2) + off,
    into = b[long] - Math.max(half(B), (B.name || 0) / 2) - off;
  return {
    d: prBend([pt(from, a[long] + edge(A)), pt(from, out), pt(lane, out), pt(lane, into), pt(to, into), pt(to, b[long] - edge(B))]), // prettier-ignore
    mid: pt(lane, (out + into) / 2),
  };
}
/* The line of one link, from edge to edge: {d, mid} */
function prLine(L, l, n) {
  var a = L.at[l.a],
    b = L.at[l.b],
    A = L.size[l.a],
    B = L.size[l.b];
  if (l.back) return prBack(L, a, b, A, B, n);
  var pts = L.way[l.k].slice(),
    e = pts.length - 1,
    out = '';
  pts[0] = L.down ? [a[0], a[1] + A.h / 2] : [a[0] + A.w / 2, a[1]];
  pts[e] = L.down ? [b[0], b[1] - B.h / 2] : [b[0] - B.w / 2, b[1]];
  for (var i = 0; i < e; i++) {
    var s0 = pts[i],
      s1 = pts[i + 1],
      m = L.down ? (s1[1] - s0[1]) / 2 : (s1[0] - s0[0]) / 2;
    out += ' C' + (L.down ? [s0[0], s0[1] + m, s1[0], s1[1] - m] : [s0[0] + m, s0[1], s1[0] - m, s1[1]]) + ' ' + s1;
  }
  return { d: 'M' + pts[0] + out, mid: [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2] };
}
/* the drawing the shapes go in, with its arrow head */
function prSvg(W, H, label) {
  var svg = svgEl('svg', {
      class: 'wf pr',
      width: Math.round(W),
      height: Math.round(H),
      viewBox: '0 0 ' + Math.round(W) + ' ' + Math.round(H),
      role: 'group',
      'aria-label': label,
    }),
    defs = svgEl('defs', {}),
    mk = svgEl('marker', { id: 'prArrow', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '7', markerHeight: '7', orient: 'auto' }); // prettier-ignore
  mk.append(svgEl('path', { d: 'M0 0L8 4L0 8z', class: 'gt-head' }));
  defs.append(mk);
  svg.append(defs);
  return svg;
}
function prText(x, y, t, cls, anchor) {
  var e = svgEl('text', { x: x, y: y, class: cls || 'tl-label', 'text-anchor': anchor || 'middle' });
  e.textContent = t;
  return e;
}
/* A step as a button. shape is what it is drawn as. Press it and then the next one, or drag, to link them (58c). */
function prNode(P, r, o) {
  var id = r.ref.id,
    lines = grWrap(r.title, o.max || 18),
    shown = lines.join(' '),
    name = r.title.indexOf(shown) < 0 ? shown + ' (' + r.title + ')' : r.title,
    drag = o.drag || wfDrag(P.rows),
    g = svgEl('g', {
      class: 'wf-step' + (o.cls ? ' ' + o.cls : '') + (isDone(r) ? ' done' : '') + (S.wfFrom === id ? ' from' : ''),
      tabindex: '0',
      role: 'button',
      'aria-pressed': String(S.wfFrom === id),
      'data-id': id,
      'aria-label': name + ', ' + o.is + '. Press it, then the note that comes next.',
    }),
    tip = svgEl('title', {});
  tip.textContent = r.title;
  g.append(tip);
  [].concat(o.shape).forEach(function (e) {
    g.append(e);
  });
  lines.forEach(function (t, i) {
    g.append(prText(o.x, o.y + 5 + (i - (lines.length - 1) / 2) * 15, t, 'tl-label', o.anchor));
  });
  g.addEventListener('click', function () {
    if (!g._dragged) wfPick(P.rows, id);
    g._dragged = false;
  });
  g.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    wfPick(P.rows, id);
  });
  g.addEventListener('focus', function () {
    S.pvFocus = id;
  });
  if (S.pvFocus === id)
    setTimeout(function () {
      if (g.isConnected && !dlg.open) g.focus({ preventScroll: true });
    }, 0);
  plDrag(g, drag, r);
  return g;
}

/* ---------- what a link says ---------- */
/* An event and a condition belong to the link. A link that is a line or a relation keeps them itself. One that is a
   name in the note's "next" property keeps them on that note, under the id of the note it leads to. */
function prSaid(l, f) {
  var o = l.rel || l.el || (l.from.rec.nextOn || {})[l.to.ref.id] || {};
  return String(o[f] || '');
}
function prSay(l, f, value) {
  var c = l.rel ? 'relations' : l.el ? 'boardels' : l.from.ref.c,
    rec = recNow(c, (l.rel || l.el || l.from.rec).id);
  if (!rec) return;
  var set = l.rel ? linkLoosen(rec) : {};
  if (l.rel || l.el) set[f] = value;
  else {
    var on = Object.assign({}, rec.nextOn || {}),
      one = Object.assign({}, on[l.to.ref.id]);
    one[f] = value;
    on[l.to.ref.id] = one;
    set.nextOn = on;
  }
  Promise.resolve()
    .then(function () {
      return opsRun([opUpd(c, rec, set)], wfTitle(l.from) + ' to ' + wfTitle(l.to) + ' saved');
    })
    .catch(handleErr);
}
/* a cell that is typed in: it saves when the person leaves it or presses Enter */
function prType(key, label, value, hint, save, type) {
  var i = h('input', { type: type || 'text', class: 'dt-type', 'aria-label': label, placeholder: hint, 'data-k': key });
  if (type === 'number') i.min = 0;
  i.value = value;
  /* a change from elsewhere waits while there is something typed that is not saved yet */
  var box = h('span', { class: 'pr-cell' }, i),
    go = function () {
      var v = i.value.trim();
      box.removeAttribute('data-pltype');
      if (v === String(value)) return;
      value = v;
      save(v);
    };
  i.addEventListener('input', function () {
    box.setAttribute('data-pltype', plAt());
  });
  i.addEventListener('blur', go);
  i.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') (e.preventDefault(), go());
  });
  plFocus(i, key);
  return box;
}
/* the whole view: a sentence, what it leaves out, the picture with what waits beside it, then the same in words */
function prView(P, o) {
  return sec(
    o.title,
    h('p', {
      class: 'sowhat',
      text: P.steps.length ? o.says : o.none || 'No steps yet. Draw an arrow from one note to the next.',
    }),
    h('p', { class: 'small mute', text: o.leaves }),
    (o.warn || []).map(function (t) {
      return h('p', { class: 'xwarn', text: t });
    }),
    wfSaying(P.rows),
    o.ctl ? h('div', { class: 'row tl-ctl' }, o.ctl) : null,
    plSide(o.picture, o.wait || wfWait(P.rows, P.g, P.scope)),
    P.steps.length ? o.table : null,
  );
}
/* one planning view, with what the gallery says about it */
function regProcess(id, o) {
  PV_ICONS[id] = o.path;
  regPlanView(id, { label: o.label, icon: id, fit: o.fit, render: o.render });
  regView(id, {
    scope: 'page',
    group: o.group || 'Plan',
    about: o.about,
    words: o.words,
    lack: o.lack,
    sketch: o.sketch,
  });
}
function prHas(rows, want) {
  return { ok: rows.some(want) };
}
