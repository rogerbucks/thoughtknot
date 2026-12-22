/* A tag filter in every view (spec/32). A page, the main canvas and Master data each keep one filter while the app is open.
   Lists, tables, outlines, slides, graphs, Kanban and the planning views show only what matches. A canvas and a
   spatial view keep every box in its place and dim the rest.
   The filter works only while a view is being drawn (TV.on). Outside that, elemsOf and planEls return everything, so
   saving, export and search never see a shortened list. */
var TV = { q: {}, any: false, was: null, on: 0, board: 0 };
ICONS.filter = 'M4 5h16l-6 7.5V19l-4 2v-8.5z';
/* which filter the screen uses now; '' where a view has no tag filter of its own */
function tvKey() {
  if (!T) return '';
  if (S.view === 'pages') return S.page ? 'page:' + S.page : '';
  return S.view === 'map' || S.view === 'data' ? S.view + ':' + T.id : '';
}
function tvText() {
  return TV.q[tvKey()] || '';
}
/* every row asks this, so nothing is read when no filter is set, and one filter is read once */
function tvEx() {
  if (!TV.any) return null;
  var q = tvText();
  if (!TV.was || TV.was.q !== q) TV.was = { q: q, ex: tagParse(q) };
  return TV.was.ex;
}
function tvFits(ex, o) {
  if (!tagTest(ex, tagsOf(o))) return false;
  if (!ex.rest) return true;
  return navMatch(ex.rest.toLowerCase(), [o.name, o.code, o.text, o.action, o.note].filter(Boolean).join(' '));
}
function tvSet(q) {
  var k = tvKey();
  if (!k) return;
  if (tagParse(q)) TV.q[k] = q;
  else delete TV.q[k];
  TV.any = Object.keys(TV.q).length > 0;
  render();
  tvSay();
}
/* run fn with the filter off, for what must see everything even while a view is drawn */
function tvAll(fn, self, args) {
  var was = TV.on;
  TV.on = 0;
  try {
    return fn.apply(self, args || []);
  } finally {
    TV.on = was;
  }
}
function tvDrawing() {
  return TV.on ? tvEx() : null;
}
function tvKeep(ex, list) {
  return list.filter(function (o) {
    return tvFits(ex, o);
  });
}
/* everything the view could show, once each, before the filter */
function tvRecs() {
  return tvAll(function () {
    var pg = S.view === 'pages' && pageById(S.page),
      mode = pg && pmodeOf(pg.id),
      parts = [],
      seen = {};
    var part = function (c) {
      var E = elemsOf(c);
      return c.kind === 'kanban' ? P : E.items.concat(E.notes);
    };
    if (S.view === 'data') parts = I;
    else if (S.view === 'map') parts = itemsIn(MAIN).concat(elemsOf({ id: 'main', kind: 'board' }).notes);
    else if (pg && S.fc && cById(S.fc)) parts = part(cById(S.fc));
    else if (pg) {
      (pg.containers || []).forEach(function (cid) {
        var c = cById(cid);
        if (c && !pHidden(pg.id, cid)) parts = parts.concat(part(c));
      });
      if (mode !== 'whiteboard' && mode !== 'document' && mode !== 'kanban')
        parts = parts.concat(
          planEls({ page: pg.id }).map(function (r) {
            return r.rec;
          }),
        );
    }
    return parts.filter(function (o) {
      if (!o || seen[o.id]) return false;
      seen[o.id] = 1;
      return true;
    });
  });
}
function tvCount() {
  var all = tvRecs(),
    ex = tvEx();
  return { of: all.length, n: ex ? tvKeep(ex, all).length : all.length };
}

/* ---------- what the views read while they are drawn ---------- */
(function () {
  var elems0 = elemsOf;
  elemsOf = function () {
    var E = elems0.apply(this, arguments),
      ex = tvDrawing();
    return ex ? { ctx: E.ctx, items: tvKeep(ex, E.items), notes: tvKeep(ex, E.notes) } : E;
  };
  var plan0 = planEls;
  planEls = function () {
    var rows = tvAll(plan0, this, arguments),
      ex = tvDrawing();
    return ex
      ? rows.filter(function (r) {
          return tvFits(ex, r.rec);
        })
      : rows;
  };
  /* which views fit a page, and how much a sub-page holds, do not depend on the filter */
  var fits0 = viewFits;
  viewFits = function () {
    return tvAll(fits0, this, arguments);
  };
  var ids0 = pageItemIds;
  pageItemIds = function () {
    return tvAll(ids0, this, arguments);
  };
  /* a graph keeps the links of the items that match, and still names what they link to outside the page */
  var sphere0 = pageSphere;
  pageSphere = function () {
    var G = sphere0.apply(this, arguments),
      ex = tvDrawing(),
      out = {};
    if (!ex) return G;
    G.inside = tvKeep(ex, G.inside);
    G.links = G.links.filter(function (l) {
      return tvFits(ex, l.from);
    });
    G.links.forEach(function (l) {
      out[l.to.id] = 1;
    });
    G.out = G.out.filter(function (i) {
      return out[i.id];
    });
    return G;
  };
  /* pictures carry no tags: a filtered list leaves them out, and a canvas dims them */
  var imgs0 = imgsIn;
  imgsIn = function () {
    return tvDrawing() && !TV.board ? [] : imgs0.apply(this, arguments);
  };
  var svg0 = boardSvg;
  boardSvg = function () {
    TV.board++;
    try {
      return svg0.apply(this, arguments);
    } finally {
      TV.board--;
    }
  };
  var view0 = renderView;
  renderView = function (c, view) {
    var ex = tvDrawing();
    if (!ex || view === 'board' || view === 'spatial' || kbcHere(c, view)) return view0.apply(this, arguments);
    var rows = P,
      depth = TV.board;
    TV.board = 0;
    try {
      if (c.kind === 'kanban') P = tvKeep(ex, P);
      else {
        var E = elemsOf(c);
        if (!E.items.length && !E.notes.length)
          return h('p', { class: 'empty', text: 'Nothing here matches the filter.' });
      }
      return view0.apply(this, arguments);
    } finally {
      P = rows;
      TV.board = depth;
    }
  };
})();
/* a canvas dims, Master data and .Plan filter their rows, and each view gets the line that says a filter is on */
(function () {
  var dim0 = focusDim;
  focusDim = function (o) {
    if (dim0.apply(this, arguments)) return true;
    if (!TV.any) return false;
    var ex = tvEx();
    return !!ex && !!o && !tvFits(ex, o);
  };
  /* a planning view that would fit the page, but not what the filter leaves */
  var nofit0 = noFit;
  noFit = function (label) {
    var pg = tvDrawing() && pageById(S.page);
    return nofit0.call(
      this,
      label,
      pg && viewFits(pmodeOf(pg.id), pg.id).ok ? 'Too little here matches the filter to draw this view.' : arguments[1],
    );
  };
  var rows0 = capRows;
  capRows = function (key, list) {
    var a = [].slice.call(arguments),
      ex = /^data:/.test(key) && tvDrawing();
    if (ex) a[1] = tvKeep(ex, list);
    return rows0.apply(this, a);
  };
  ['pages', 'map', 'data'].forEach(function (id) {
    var base = VIEWS[id];
    VIEWS[id] = function () {
      TV.on++;
      var root;
      try {
        root = base.apply(this, arguments);
      } finally {
        TV.on--;
      }
      if (!tvEx()) return root;
      if (id === 'data')
        root.querySelectorAll('table').forEach(function (t) {
          if (!t.querySelector('td')) t.closest('section').remove();
        });
      root.prepend(tvBar());
      return root;
    };
  });
  /* .Plan has its own filters; its search box takes tags as well */
  var match0 = planMatches;
  planMatches = function (r, f) {
    var ex = f && f.q ? tagParse(f.q) : null;
    if (!ex) return match0.apply(this, arguments);
    return tagTest(ex, tagsOf(r)) && match0.call(this, r, Object.assign({}, f, { q: ex.rest }));
  };
})();

/* ---------- the line that says a filter is on ---------- */
function tvBar() {
  var n = tvCount(),
    canvas = !!tvOnCanvas();
  return h(
    'div',
    { id: 'tkTagBar', class: canvas ? 'tk-over-canvas' : '', role: 'group', 'aria-label': 'Tag filter' },
    icon('filter', 18),
    h(
      'button',
      { type: 'button', class: 'tk-btn tk-quiet', id: 'tkTagBarText', onclick: tvOpen, title: 'Change the filter' },
      tagText(tvEx()) + (tvEx().rest ? ' with "' + tvEx().rest + '"' : ''),
      h('span', { class: 'tk-mute', text: n.n + ' of ' + n.of }),
    ),
    tbtn(
      'Show all',
      'secondary',
      function () {
        tvSet('');
      },
      'tkTagClear',
    ),
  );
}
/* true when the screen is one canvas, where the line floats instead of pushing the canvas down */
function tvOnCanvas() {
  if (S.view === 'map') return true;
  var pg = S.view === 'pages' && pageById(S.page);
  return !!pg && !S.fc && pmodeOf(pg.id) === 'whiteboard' && !!pcHome(pg);
}
/* said once for a screen reader each time the filter changes */
function tvSay() {
  var n = tvCount();
  motionSay(tvEx() ? 'Showing ' + tagText(tvEx()) + ': ' + n.n + ' of ' + n.of + '.' : 'Showing everything.');
}
if (window.__calls && window.__store)
  window.__tv = {
    set: tvSet,
    model: function (q) {
      return tvModel(tagParse(q));
    },
    /* outside drawing, everything is there */
    outside: function (cid) {
      var E = elemsOf(cById(cid));
      return E.items.length + E.notes.length;
    },
  };
