/* ---------- Graph, what a person sees and does (spec/44) ----------
   What is picked and what is collapsed stay with the page while the app is open. Nothing here changes content, except
   the two answers for an element nothing links to: link it, or mark it as fine on its own. */
var GRS = {},
  GR_W = 0;
/* the view gallery (89zj) describes views registered before it, so Graph brings its own description */
regView('graph', {
  label: 'Graph',
  scope: 'page',
  rank: 40,
  group: VP_GROUPS[1],
  about: 'What links to what',
  words: 'related links linked connected connections ideas network',
  sketch: VP_PIC.graph,
  render: function (sc, pg) {
    return graphView(pg);
  },
});
function grState(pid) {
  return (GRS[pid] = GRS[pid] || {
    zoom: 'page',
    quiet: false,
    centre: '',
    shut: {},
    sel: '',
    road: '',
    group: '',
    aim: '',
    q: '',
    only: false,
    made: '',
    edit: '',
    was: null,
  });
}
function grAlone(pid) {
  return viewRecipe('page:' + pid, 'graph').alone || [];
}
/* look: the one look a view of its own draws in (89zpe); Graph itself has none */
function graphView(pg, look) {
  var pic = h('div', { class: 'gr-pic' }),
    card = h('div', { class: 'gr-card' }),
    bar = h('div', { class: 'gr-bar' }),
    root = h('section', { class: 'card gr', 'data-page': pg.id }, bar, h('div', { class: 'gr-work' }, pic, card)),
    v = { pg: pg, root: root, pic: pic, card: card, bar: bar, raf: 0, w: 0, look: look || '' },
    /* a redraw makes a new view: the press or the key that caused it keeps its place */
    act = document.activeElement,
    old = GR_LIVE && GR_LIVE.pg.id === pg.id && GR_LIVE.root.contains(act) ? act.getAttribute('data-k') : '';
  GR_LIVE = v;
  grZoomWheel(v);
  grShow(v);
  /* the width is only known once the view is on the page */
  if (typeof ResizeObserver === 'function')
    new ResizeObserver(function () {
      /* a drag keeps its map; the draw after it looks at the width again */
      if (S.dragging) return void (S.missed = true);
      var w = pic.clientWidth;
      if (w && w !== v.w) grShow(v);
      if (old) grFocus(v, old);
      old = '';
    }).observe(pic);
  return root;
}
/* a press redraws only the graph, so the page's tag filter is switched on for it, as it is when the page is drawn */
function grShow(v) {
  TV.on++;
  try {
    grShow2(v);
  } finally {
    TV.on--;
  }
}
function grShow2(v) {
  var M = (v.M = grModel(v.pg)),
    st = M.st,
    other = glLook(v);
  if (other) M.blocks = false;
  v.w = v.pic.clientWidth || GR_W || 900;
  if (v.pic.clientWidth) GR_W = v.w;
  var act = document.activeElement,
    key = v.root.contains(act) && act.getAttribute('data-k'),
    all = M.G.list.length,
    shut = M.G.list.filter(function (g) {
      return st.shut[g.id];
    }).length;
  v.bar.replaceChildren.apply(
    v.bar,
    [
      grZoomBar(v),
      h('span', {
        class: 'small mute',
        role: 'status',
        text:
          nOf(M.C.els.length, 'note', 'notes') +
          ', ' +
          nOf(M.C.links.length, 'link', 'links') +
          (M.roads.length && !other ? ', ' + nOf(M.roads.length, 'highway', 'highways') : ''),
      }),
      h('span', { class: 'sp' }),
      M.sug.length || st.quiet ? grSugBtn(v) : null,
      M.C.els.length ? grLooks(v) : null,
      all > 1 && !other
        ? h('button', {
            type: 'button',
            class: 'btn small',
            'data-k': 'all',
            text: shut === all ? 'Expand all' : 'Collapse all',
            onclick: function () {
              st.shut = {};
              if (shut < all)
                M.G.list.forEach(function (g) {
                  st.shut[g.id] = 1;
                });
              grShow(v);
            },
          })
        : null,
    ].filter(Boolean),
  );
  /* the card stays as it is while a person is typing in it */
  if (!grBusy(v)) v.card.replaceChildren.apply(v.card, grCard(v).filter(Boolean));
  if (!M.C.els.length) {
    v.pic.replaceChildren(
      h('p', {
        class: 'empty',
        text: tvDrawing()
          ? 'Nothing here matches the filter.'
          : 'Nothing on this page yet. Add a note or an item, and it shows here.',
      }),
    );
    return;
  }
  grMove(v, key);
}
/* glide from where the dots were to where they go; at once when motion is off or nothing was drawn yet */
function grMove(v, key) {
  var M = v.M,
    st = M.st,
    open = M.road ? { a: M.road.a, b: M.road.b, h: 0 } : null,
    pan = null;
  if (open) {
    pan = grPanel(v);
    pan.style.width = grPanW(v.w) + 'px';
    pan.style.visibility = 'hidden';
    v.pic.append(pan);
    open.h = pan.offsetHeight || 90 + M.road.links.length * 40;
    pan.style.visibility = '';
  }
  var to = grLayout(M.G, M.roads, v.w, st.shut, M.keep, open, M.blocks),
    was = st.was;
  st.was = to;
  cancelAnimationFrame(v.raf);
  var end = function () {
    grPaint(v, to, pan);
    if (key && !grBusy(v)) grFocus(v, key);
  };
  if (!was || was.W !== to.W || !v.root.isConnected || grCalm() || !grMoved(was, to)) return end();
  var t0 = performance.now(),
    step = function (t) {
      var k = Math.min(1, Math.max(0, (t - t0) / 260));
      if (k >= 1 || !v.root.isConnected) return end();
      grPaint(v, grBlend(was, to, 1 - Math.pow(1 - k, 3)), pan);
      v.raf = requestAnimationFrame(step);
    };
  v.raf = requestAnimationFrame(step);
}
function grFocus(v, key) {
  var e = [].find.call(v.root.querySelectorAll('[data-k]'), function (x) {
    return x.getAttribute('data-k') === key;
  });
  if (e) e.focus({ preventScroll: true });
}
function grCalm() {
  return motionStill();
}
function grPanW(W) {
  return W < GR.wide ? Math.min(600, W - 56) : Math.min(GR.max + 10, W - 28);
}
/* pick one thing at a time; the same press again lets go */
function grPick(v, what, id) {
  var st = v.M.st;
  /* "Link to" is waiting for the other element */
  if (what === 'sel' && st.aim && st.aim !== id) {
    grLink(v, v.M.C.by[st.aim], v.M.C.by[id]);
    return;
  }
  var same = st[what] === id;
  st.sel = st.road = st.group = '';
  grAim(st, '');
  if (!same) st[what] = id;
  grShow(v);
}
/* Escape lets go of what is picked */
UI_ESC.push(function () {
  if (S.view !== 'pages' || !grIs(pmodeOf(S.page))) return false;
  var st = GRS[S.page];
  var idea = st && st.zoom === 'idea';
  if (!st || !(st.sel || st.road || st.group || idea)) return false;
  grSettle();
  if (st.aim || st.made || st.edit) {
    grAim(st, '');
    render();
    return true;
  }
  /* one idea is always picked, so letting go of it steps back to the page */
  if (idea && !st.road && !st.group) st.zoom = 'page';
  st.sel = st.road = st.group = '';
  render();
  return true;
});

/* ---------- the drawing ---------- */
function grPaint(v, L, pan) {
  var M = v.M,
    st = M.st,
    keep = M.keep,
    at = function (id) {
      return L.dots[id] || L.fold[id];
    },
    svg = s('svg', {
      class: 'gr-map' + (L.blocks ? ' blocks' : ''),
      viewBox: '0 0 ' + L.W + ' ' + L.H,
      width: L.W,
      height: L.H,
      role: 'group',
      'aria-label': 'Graph of ' + M.pg.name,
    }),
    lines = s('g'),
    marks = s('g'),
    far = 0,
    way = {};
  M.G.list.forEach(function (g, n) {
    svg.append(grBox(v, L, g, n));
  });
  M.roads.forEach(function (r) {
    var d = Math.abs(L.place[r.a].row - L.place[r.b].row);
    way[r.k] = grWay(r, L, d > 1 ? far++ : 0);
    grRoad(v, L, r, way[r.k], lines, marks, pan);
  });
  /* a list shows its links by lighting up lines and highways */
  (L.blocks ? [] : M.C.links).forEach(function (l) {
    var a = M.G.of[l.a],
      b = M.G.of[l.b],
      on = st.sel ? l.a === st.sel || l.b === st.sel : a !== b && st.road === grKey(a, b);
    if (!a || !b) return;
    if (a !== b) {
      var w = way[grKey(a, b)];
      if (on) grLinkLine(lines, l, 'gr-l on', grRoute(l, w, M.G, at), a !== w.p);
      return;
    }
    var p = L.dots[l.a],
      q = L.dots[l.b];
    if (p && q)
      grLinkLine(
        lines,
        l,
        'gr-l' + (on ? ' on' : keep ? ' dim' : ''),
        'M' + p + ' ' + grBend(p, q, L.dots[M.by[a].ids[0]]),
        false,
      );
  });
  lines.append.apply(lines, grSugLines(v, L, way, at));
  if (lines.querySelectorAll('.tkflow').length > FLOW.many) svg.classList.add('tk-manyflow');
  svg.append(lines);
  M.G.list.forEach(function (g, n) {
    grName(v, L, g, svg);
    g.ids.forEach(function (id) {
      if (L.dots[id]) svg.append(grDot(v, L, M.C.by[id], L.dots[id], g.lone ? -1 : n % 6));
    });
  });
  svg.append(marks);
  grDrag(v, L, svg);
  if (pan && L.pan) {
    pan.style.top = L.pan.y + 'px';
    pan.style.left = (L.one ? 8 : (L.W - L.pan.w) / 2) + 'px';
  }
  v.pic.replaceChildren.apply(v.pic, [svg, pan].filter(Boolean));
}
/* One link's line, with its flow when a person asked for it. A highway never flows, as its links point different ways.
   back = the line was drawn from the link's second end to its first. */
function grLinkLine(lines, l, cls, d, back) {
  var dots = d && l.flow && !/ dim/.test(cls) ? flowPaths(d, l.flow) : [];
  lines.append(s('path', { class: cls + (dots.length ? ' hasflow' : ''), d: d }));
  dots.forEach(function (p) {
    if (!(l.flow.from && l.flow.to) && l.flow.from !== back) p.style.animationDirection = 'reverse';
    lines.append(p);
  });
}
function grBox(v, L, g, n) {
  var b = L.box[g.id],
    M = v.M,
    off =
      M.keep &&
      !g.ids.some(function (x) {
        return M.keep[x];
      }),
    e = grBtn(
      'gr-g' + (g.lone ? ' lone' : ' c' + (n % 6)) + (g.page ? ' page' : '') + (off ? ' dim' : ''),
      'g:' + g.id,
      g.name + ', ' + nOf(g.ids.length, 'note', 'notes'),
      function () {
        grPick(v, 'group', g.id);
      },
    );
  if (M.st.group === g.id) e.setAttribute('aria-pressed', 'true');
  e.append(s('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: L.blocks || g.page ? 14 : 40 }));
  return e;
}
function grTitle(t, max) {
  return trunc(t.length > max ? t.replace(/^Around /, '') : t, Math.floor(max));
}
/* a group's name and size, and the button that folds it away */
function grName(v, L, g, svg) {
  var b = L.box[g.id],
    M = v.M,
    st = M.st,
    shut = !!st.shut[g.id],
    off =
      M.keep &&
      !g.ids.some(function (x) {
        return M.keep[x];
      }),
    x = b.x + b.w - 28,
    y = b.y + 28;
  svg.append(
    s(
      'g',
      { class: 'gr-t' + (off ? ' dim' : ''), 'aria-hidden': 'true' },
      grText('gr-ti', b.cx, b.y + 26, grTitle(g.name, (b.w - 96) / 7.8)),
      grText(
        'gr-su',
        b.cx,
        b.y + 44,
        (g.page ? g.sub + ', ' : '') +
          nOf(g.ids.length, 'note', 'notes') +
          (g.lone ? ', ' + (g.sub ? 'on no page' : 'nothing links here') : '') +
          (g.sug ? ', +' + g.sug + ' suggested' : ''),
      ),
    ),
  );
  var t = grBtn('gr-fold', 'f:' + g.id, (shut ? 'Expand ' : 'Collapse ') + g.name, function () {
    if (shut) delete st.shut[g.id];
    else st.shut[g.id] = 1;
    grShow(v);
  });
  t.setAttribute('aria-expanded', shut ? 'false' : 'true');
  t.append(
    s('title', null, shut ? 'Expand' : 'Collapse'),
    s('rect', { class: 'gr-hit', x: x - 22, y: y - 22, width: 44, height: 44 }),
    s('circle', { cx: x, cy: y, r: 12 }),
    s('path', { d: 'M' + (x - 5) + ' ' + y + 'h10' + (shut ? 'M' + x + ' ' + (y - 5) + 'v10' : '') }),
  );
  svg.append(t);
}
function grDot(v, L, e, p, n) {
  var M = v.M,
    deg = M.G.deg[e.id] || 0,
    r = deg ? 6 + Math.min(8, deg * 0.9) : 6.5,
    on = M.st.sel === e.id,
    lines = L.blocks ? [trunc(e.name, Math.floor((L.line[M.G.of[e.id]] - 44) / 7.2))] : grWrap(e.name, 18),
    /* a name cut short on the map is read out as it is shown, so speech control can press it; the card has it whole */
    shown = lines.join(' '),
    g = grBtn(
      'gr-n' +
        (n < 0 ? '' : ' c' + n) +
        (deg ? '' : ' free') +
        (on ? ' on' : M.keep ? (M.keep[e.id] ? ' hit' : ' dim') : ''),
      'n:' + e.id,
      (e.full.indexOf(shown) < 0 ? shown : e.full) + ', ' + (deg ? nOf(deg, 'link', 'links') : 'no links'),
      function () {
        grPick(v, 'sel', e.id);
      },
    );
  /* ink drawn on the map holds on to the element, as it does in every other view */
  g.setAttribute('data-id', e.id);
  if (on) g.setAttribute('aria-pressed', 'true');
  if (L.blocks) return grLine(g, p, L.line[M.G.of[e.id]], lines[0]);
  g.append(
    s('rect', { class: 'gr-hit', x: p[0] - 58, y: p[1] - 18, width: 116, height: GR.row - 8 }),
    s('circle', { cx: p[0], cy: p[1], r: r }),
  );
  lines.forEach(function (t, i) {
    g.append(i ? ' ' : '', grText('gr-lb', p[0], p[1] + r + 14 + i * 14, t));
  });
  return g;
}
