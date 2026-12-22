/* ---------- Graph, how much of the workspace it shows (spec/44).
   Four steps, from far to near. They show every page, this page and the pages nearest to it, this page alone, or one
   element with the groups it touches. Each step only chooses the elements and the groups. The drawing, the card and
   linking are the same in all of them. */
var GR_ZOOM = [
  ['all', 'Whole workspace'],
  ['out', 'One step out'],
  ['page', 'This page'],
  ['idea', 'One idea'],
];

/* the elements of several pages, each once. The first page that holds an element keeps it. */
function grUnion(pages) {
  var by = {},
    els = [];
  pages.forEach(function (pg) {
    pageContents(pg.id).els.forEach(function (e) {
      if (by[e.id]) return;
      by[e.id] = e;
      e.on = pg.id;
      els.push(e);
    });
  });
  return { page: pages[0], els: els, by: by, links: grLinks(by) };
}
/* the pages one step away: the page this one is in, its sub-pages, and any page with an element linked to one here */
function grNear(pg) {
  var here = pageContents(pg.id).by,
    all = grUnion([pg].concat(PG)),
    ties = {};
  all.links.forEach(function (l) {
    var a = here[l.a],
      b = here[l.b];
    if (!a === !b) return;
    var p = all.by[a ? l.b : l.a].on;
    ties[p] = (ties[p] || 0) + 1;
  });
  return PG.filter(function (p) {
    return p.id !== pg.id && (ties[p.id] || p.parent === pg.id || p.id === pg.parent);
  });
}
/* a whole page as one group */
function grPageGroup(C, pg, me) {
  return {
    id: 'pg:' + pg.id,
    name: pg.name,
    page: pg,
    sub: pg.id === me.id ? 'This page' : pg.parent === me.id ? 'Sub-page' : pg.id === me.parent ? 'Page above' : 'Page',
    ids: C.els
      .filter(function (e) {
        return e.on === pg.id;
      })
      .map(function (e) {
        return e.id;
      }),
  };
}
function grGrouped(C, list, how, alone) {
  var G = { list: list, of: {}, how: how, deg: grDegree(C.links), alone: alone || [] };
  list.forEach(function (g) {
    g.ids.sort(function (a, b) {
      return (G.deg[b] || 0) - (G.deg[a] || 0);
    });
    g.ids.forEach(function (x) {
      G.of[x] = g.id;
    });
  });
  return G;
}
/* this page keeps its own groups, and each near page is one more */
function grSceneOut(pg) {
  var near = grNear(pg),
    C = grUnion([pg].concat(near)),
    own = graphGroups(pageContents(pg.id), grAlone(pg.id)),
    deg = grDegree(C.links),
    list = [];
  own.list.forEach(function (g) {
    /* an element nothing here links to may still be linked to another page */
    var tied = g.lone
      ? g.ids.filter(function (x) {
          return deg[x];
        })
      : [];
    if (tied.length) {
      list.push({ id: 'away', name: 'Linked only to other pages', ids: tied });
      g.ids = g.ids.filter(function (x) {
        return !deg[x];
      });
    }
    if (g.ids.length) list.push(g);
  });
  near.forEach(function (p) {
    list.push(grPageGroup(C, p, pg));
  });
  return { C: C, G: grGrouped(C, list, 'out', own.alone) };
}
/* every page as a group, and what is on no page */
function grSceneAll(pg) {
  var C = grUnion(PG),
    list = PG.map(function (p) {
      return grPageGroup(C, p, pg);
    }),
    ex = tvDrawing(),
    loose = [],
    take = function (o, coll, full, text, kind) {
      if (C.by[o.id]) return;
      var e = { id: o.id, coll: coll, full: full, name: grShort(full), text: trunc(text, 280), kind: kind, rec: o };
      e.status = coll === 'items' ? o.status || 'not checked' : '';
      C.by[o.id] = e;
      C.els.push(e);
      loose.push(o.id);
    };
  (ex ? tvKeep(ex, I) : I).forEach(function (i) {
    take(i, 'items', i.name, i.definition || i.note, kindName(i.kind));
  });
  (ex ? tvKeep(ex, EL) : EL).forEach(function (n) {
    if (n.type === 'note') take(n, 'boardels', noteText(n), n.text, 'note');
  });
  C.links = grLinks(C.by);
  if (loose.length) list.push({ id: 'nopage', name: 'On no page', ids: loose, lone: true, sub: 'No page holds these' });
  return { C: C, G: grGrouped(C, list, 'all') };
}
/* the groups one element touches, each with all its elements */
function grSceneIdea(st, C, G) {
  var id = st.sel || st.centre,
    near = {};
  if (!G.of[id]) {
    /* nothing is picked yet: start at the best-linked element */
    id = '';
    C.els.forEach(function (e) {
      if (G.of[e.id] && (!id || (G.deg[e.id] || 0) > (G.deg[id] || 0))) id = e.id;
    });
  }
  if (!id) return { C: C, G: G };
  st.centre = id;
  if (!st.road && !st.group) st.sel = id;
  near[G.of[id]] = 1;
  C.links.concat(st.quiet ? [] : grSuggestAll()).forEach(function (l) {
    if (l.a === id && G.of[l.b]) near[G.of[l.b]] = 1;
    if (l.b === id && G.of[l.a]) near[G.of[l.a]] = 1;
  });
  var of = {};
  Object.keys(G.of).forEach(function (x) {
    if (near[G.of[x]]) of[x] = G.of[x];
  });
  return {
    C: Object.assign({}, C, {
      els: C.els.filter(function (e) {
        return of[e.id];
      }),
      links: C.links.filter(function (l) {
        return of[l.a] && of[l.b] && (of[l.a] === of[l.b] || l.a === id || l.b === id);
      }),
    }),
    G: Object.assign({}, G, {
      of: of,
      list: G.list.filter(function (g) {
        return near[g.id];
      }),
    }),
  };
}
function grScene(pg, st) {
  if (st.zoom === 'all') return grSceneAll(pg);
  if (st.zoom === 'out') return grSceneOut(pg);
  var C = pageContents(pg.id),
    G = graphGroups(C, grAlone(pg.id));
  return st.zoom === 'idea' ? grSceneIdea(st, C, G) : { C: C, G: G };
}

/* everything one drawing needs, worked out once per redraw */
function grModel(pg) {
  var st = grState(pg.id),
    scene = grScene(pg, st),
    C = scene.C,
    G = scene.G,
    roads = graphRoads(C, G),
    by = {};
  G.list.forEach(function (g) {
    by[g.id] = g;
  });
  var M = grSugModel({ pg: pg, C: C, G: G, by: by, roads: roads, st: st, blocks: grBlocks(pg.id) });
  if (!G.of[st.sel]) st.sel = '';
  if (!by[st.group]) st.group = '';
  var road = roads.find(function (r) {
    return r.k === st.road;
  });
  if (!road) st.road = '';
  var keep = null;
  if (st.sel) {
    keep = {};
    keep[st.sel] = 1;
    C.links.forEach(function (l) {
      if (l.a === st.sel) keep[l.b] = 1;
      if (l.b === st.sel) keep[l.a] = 1;
    });
  } else if (road) {
    keep = {};
    road.links.forEach(function (l) {
      keep[l.a] = keep[l.b] = 1;
    });
  }
  M.road = road;
  M.keep = keep && grSugKeep(M, keep, road);
  return M;
}

/* ---------- moving between the steps ---------- */
function grZoomTo(v, to) {
  var st = v.M.st,
    near = to === 'page' || to === 'idea';
  if (st.zoom === to) return;
  grSettle();
  if (to === 'idea') st.centre = st.sel || '';
  /* one element stays picked between the two near steps */
  var sel = near && (st.zoom === 'page' || st.zoom === 'idea') ? st.sel : '';
  st.sel = st.road = st.group = '';
  grAim(st, '');
  st.sel = sel;
  st.zoom = to;
  grShow(v);
}
function grZoomStep(v, by) {
  var at = GR_ZOOM.findIndex(function (z) {
      return z[0] === v.M.st.zoom;
    }),
    to = GR_ZOOM[at + by];
  if (to) grZoomTo(v, to[0]);
}
/* minus, the four steps by name, plus. Plus goes right and closer. */
function grZoomBar(v) {
  var now = v.M.st.zoom,
    step = function (sign, by, label, end) {
      return h('button', {
        type: 'button',
        class: 'btn small gr-step',
        'data-k': 'zoom' + sign,
        'aria-label': label,
        title: label,
        'aria-disabled': now === end ? 'true' : null,
        text: sign,
        onclick: function () {
          grZoomStep(v, by);
        },
      });
    };
  return h(
    'div',
    { class: 'gr-seg gr-zoom', role: 'group', 'aria-label': 'How much to show' },
    step('\u2212', -1, 'Zoom out to see more', 'all'),
    GR_ZOOM.map(function (z) {
      return h('button', {
        type: 'button',
        class: 'btn small',
        'data-k': 'zoom:' + z[0],
        'aria-pressed': now === z[0] ? 'true' : 'false',
        text: z[1],
        onclick: function () {
          grZoomTo(v, z[0]);
        },
      });
    }),
    step('+', 1, 'Zoom in to get closer', 'idea'),
  );
}
/* a pinch on a trackpad, or Ctrl and the wheel, takes one step at a time */
function grZoomWheel(v) {
  var sum = 0,
    last = 0;
  v.pic.addEventListener(
    'wheel',
    function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.timeStamp - last < 350) return;
      sum += e.deltaY;
      if (Math.abs(sum) < 25) return;
      grZoomStep(v, sum > 0 ? -1 : 1);
      sum = 0;
      last = e.timeStamp;
    },
    { passive: false },
  );
}

/* ---------- the card at the two far steps ---------- */
function grCardFar(v) {
  var M = v.M,
    out = M.st.zoom === 'out',
    pages = M.G.list.filter(function (g) {
      return g.page;
    });
  return [
    h('h3', { text: out ? 'One step out from ' + M.pg.name : 'Whole workspace' }),
    h('p', {
      text: out
        ? 'This page in its groups, with the pages nearest to it: the page above, its sub-pages, and pages that link here.'
        : 'Every page as one group, and what is on no page. An element on several pages shows on the first one.',
    }),
    grLookBtn(v),
    pages.length ? h('h4', { text: 'Pages' }) : null,
    pages.length
      ? grList(
          pages.map(function (g) {
            return h(
              'li',
              null,
              h('button', {
                type: 'button',
                class: 'gr-go',
                'data-k': 'c:' + g.id,
                text: g.name,
                onclick: function () {
                  grPick(v, 'group', g.id);
                },
              }),
              h('span', { class: 'small mute', text: g.sub + ', ' + nOf(g.ids.length, 'element', 'elements') }),
            );
          }),
        )
      : h('p', { class: 'mute', text: 'No other page is linked to this one yet.' }),
    grSugSec(v, M.sug),
  ];
}
/* one page, picked at a far step: open it, and what its links reach */
function grCardOther(v, g) {
  var M = v.M,
    links = M.C.links.filter(function (l) {
      return (M.G.of[l.a] === g.id) !== (M.G.of[l.b] === g.id);
    });
  return [
    h('h3', { text: g.name }),
    h('p', { class: 'small mute', text: g.sub + ', ' + nOf(g.ids.length, 'element', 'elements') }),
    g.page.id === M.pg.id
      ? btn('Show this page only', function () {
          grZoomTo(v, 'page');
        })
      : btn('Open page', function () {
          openPage(g.page.id);
        }),
    links.length ? h('h4', { text: 'Links to the other groups' }) : null,
    links.length
      ? grList(
          links.map(function (l) {
            return grLinkRow(v, l);
          }),
        )
      : h('p', { class: 'mute', text: 'Nothing here links to the other groups yet.' }),
    grSugSec(v, grSugIn(M, g)),
  ];
}
