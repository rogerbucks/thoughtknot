/* ---------- All pages: every page at once, in any view (spec/57) ----------
   "Pages" can be picked like a page. It stands for every page of the workspace, in the order of the page list.
   It is a stand-in that is worked out each time and never stored, so nothing may be saved on it. Every change made
   here goes to the real page or note it was made on. Each view keeps its own code. This module only tells it
   which pages and rows the stand-in has, and draws the two views that need a shape of their own. */
var ALLP = { id: 'allpages', name: 'All pages', all: true, containers: [], parent: '' },
  /* at: the page a press landed on. as: what uiPage answers while one action runs. */
  ALLS = { at: '', as: undefined };
function allOn() {
  return !!T && S.view === 'pages' && S.page === ALLP.id;
}
/* [{pg, trail}]: every page once, sub-pages after their page. A page whose parent is gone comes last. */
function allPages() {
  var seen = {},
    out = [],
    walk = function (p, trail) {
      if (seen[p.id]) return;
      seen[p.id] = 1;
      out.push({ pg: p, trail: trail });
      kidsOf(p.id).forEach(function (k) {
        walk(k, trail.concat(p.name));
      });
    };
  kidsOf('')
    .concat(PG)
    .forEach(function (p) {
      walk(p, []);
    });
  return out;
}
/* runs fn with uiPage answering `pg`: a page, or null for none */
function allAs(pg, fn, self, args) {
  var was = ALLS.as;
  ALLS.as = pg;
  try {
    return fn.apply(self, args || []);
  } finally {
    ALLS.as = was;
  }
}

/* ---------- Canvas: a picture of each page's canvas ---------- */
/* Canvases keep their own places, so they are not laid over each other. Each page is a card, and a press opens it. */
function allPicture(pg) {
  var c = ordSections(pg).find(function (x) {
      return x.kind === 'board';
    }),
    boxes = c
      ? allBoxes(null, { cid: c.id, filter: c.filter || {} }).filter(function (b) {
          return b.kind !== 'group' && b.kind !== 'card';
        })
      : [],
    svg = s('svg', { class: 'allpic', 'aria-hidden': 'true', focusable: 'false' });
  if (!boxes.length) return svg;
  var x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  boxes.forEach(function (b) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  });
  /* a page with one note does not fill the card with it */
  var w = Math.max(x1 - x0, 480) + 32,
    hh = Math.max(y1 - y0, 300) + 32;
  svg.setAttribute('viewBox', [(x0 + x1 - w) / 2, (y0 + y1 - hh) / 2, w, hh].join(' '));
  boxes.forEach(function (b) {
    var o = b.o || {},
      words = o.kind ? itemLabel(o) : isImg(o) ? imgLabel(o) : brLine(o.text),
      room = Math.max(1, Math.floor((b.h - 14) / 17));
    svg.append(s('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 8, class: o.kind ? 'allitem' : 'allnote' }));
    cutLines(wrapPx(words, b.w - 20, 13), room).forEach(function (l, i) {
      svg.append(s('text', { x: b.x + 10, y: b.y + 21 + i * 17, 'font-size': 13 }, truncPx(l, b.w - 20, 13)));
    });
  });
  return svg;
}
function allCard(x) {
  var pg = x.pg,
    n = 0;
  pageParts(pg).forEach(function (p) {
    /* a Kanban holds to-dos, not notes */
    if (p.c.kind !== 'kanban') n += p.items.length + p.notes.length;
  });
  return h(
    'li',
    { class: 'allcard', 'data-ctx': 'page', 'data-id': pg.id },
    h(
      'button',
      {
        type: 'button',
        onclick: function () {
          openPage(pg.id);
        },
      },
      allPicture(pg),
      h('b', { text: pg.name }),
      h('small', {
        text: (x.trail.length ? 'In ' + x.trail[x.trail.length - 1] + ' \u00b7 ' : '') + nOf(n, 'note', 'notes'),
      }),
    ),
  );
}
/* Draws one page of a long list. The list grows as it is scrolled, after the view is drawn, so each part switches
   the tag filter on for itself. */
function allEach(fn) {
  return function (x) {
    TV.on++;
    try {
      return fn(x);
    } finally {
      TV.on--;
    }
  };
}
function allCanvas() {
  return h(
    'ul',
    { class: 'allcards', 'aria-label': 'All pages' },
    growList('allcards', allPages(), allEach(allCard), { first: 40 }),
  );
}

/* ---------- Document: the pages one after another ---------- */
function allDocPage(x) {
  var pg = x.pg,
    art = docView(pg),
    subs = art.querySelector(':scope > .tk-dockids');
  /* its sub-pages follow in full, so the list of them is left out */
  if (subs) {
    subs.previousElementSibling.remove();
    subs.remove();
  }
  art.setAttribute('data-page', pg.id);
  art.prepend(
    h(
      'div',
      { class: 'row allhead' },
      h('span', { class: 'small mute', text: x.trail.join(' \u203a ') }),
      h('span', { class: 'sp' }),
      h('button', {
        type: 'button',
        class: 'btn small ghost',
        text: 'Open page',
        'aria-label': 'Open page ' + pg.name,
        onclick: function () {
          openPage(pg.id);
        },
      }),
    ),
  );
  return art;
}
function allDoc() {
  var at = function (e) {
      var a = e.target.closest && e.target.closest('.tk-doc[data-page]');
      if (a) ALLS.at = a.getAttribute('data-page');
    },
    root = h(
      'div',
      { class: 'stack alldoc' },
      growList('alldoc', allPages(), allEach(allDocPage), { first: 8, end: h('div') }),
    );
  root.addEventListener('pointerdown', at, true);
  root.addEventListener('focusin', at, true);
  root.addEventListener('click', at, true);
  return root;
}

/* ---------- what the other views read ---------- */
(function () {
  var byId = pageById,
    kids = kidsOf,
    shown = uiPage,
    pages = slidePages,
    parts = pageParts,
    rows = planEls,
    recs = tvRecs,
    boards = kbcShown,
    smart = smOnPage,
    outline = outlineOf,
    document_ = docView,
    first = pageDefault,
    graph = grState,
    zoom = grZoomBar,
    step = grZoomTo,
    ask = slideAsk,
    foot = vpFoot,
    seen = uiSeeBoard,
    cids = offCids,
    place = offPlaceOps;
  pageById = function (id) {
    return id === ALLP.id ? ALLP : byId.apply(this, arguments);
  };
  kidsOf = function (id) {
    return id === ALLP.id ? kids('') : kids.apply(this, arguments);
  };
  uiPage = function () {
    return ALLS.as !== undefined ? ALLS.as : shown.apply(this, arguments);
  };
  slidePages = function (pg) {
    return pg.all ? allPages() : pages.apply(this, arguments);
  };
  /* each section once, however many pages show it */
  var each = function (list, idOf) {
    var had = {},
      out = [];
    allPages().forEach(function (x) {
      list(x.pg).forEach(function (o) {
        var id = idOf(o);
        if (!had[id]) out.push(o);
        had[id] = 1;
      });
    });
    return out;
  };
  pageParts = function (pg) {
    if (!pg.all) return parts.apply(this, arguments);
    return each(parts, function (p) {
      return p.c.id;
    });
  };
  kbcShown = function (pg) {
    if (!pg.all) return boards.apply(this, arguments);
    return each(boards, function (c) {
      return c.id;
    });
  };
  smOnPage = function (pg) {
    if (!pg || !pg.all) return smart.apply(this, arguments);
    return each(smart, function (e) {
      return e.id;
    });
  };
  /* planning views take the whole workspace, so a to-do or a note on no page is there too */
  planEls = function (scope) {
    return scope && scope.page === ALLP.id ? rows.call(this, {}) : rows.apply(this, arguments);
  };
  tvRecs = function () {
    if (!allOn()) return recs.apply(this, arguments);
    return tvAll(function () {
      return planEls({ page: ALLP.id }).map(function (r) {
        return r.rec;
      });
    });
  };
  outlineOf = function (pg) {
    if (!pg.all) return outline.apply(this, arguments);
    return h(
      'li',
      null,
      h('strong', { text: pg.name }),
      h(
        'ul',
        null,
        allPages()
          .filter(function (x) {
            return !x.trail.length;
          })
          .map(function (x) {
            /* Outline stops at a depth; this starts far above it, so no page is left out */
            return outlineOf(x.pg, -50);
          }),
      ),
    );
  };
  docView = function (pg) {
    return pg.all ? allDoc() : document_.apply(this, arguments);
  };
  pageDefault = function (pid) {
    return pid === ALLP.id ? 'whiteboard' : first.apply(this, arguments);
  };
  /* Graph has a step that shows every page, and here it stays on it */
  grState = function (pid) {
    var st = graph.apply(this, arguments);
    if (pid === ALLP.id) st.zoom = 'all';
    return st;
  };
  grZoomBar = function (v) {
    return v.pg.all ? '' : zoom.apply(this, arguments);
  };
  grZoomTo = function (v) {
    return v.pg.all ? undefined : step.apply(this, arguments);
  };
  /* a suggestion for every page at once is more than one question can hold: it is asked page by page */
  slideAsk = function (pg) {
    return pg.all ? { button: null, note: null } : ask.apply(this, arguments);
  };
  vpFoot = function (pg) {
    return pg.all ? null : foot.apply(this, arguments);
  };
  uiSeeBoard = function (pg) {
    return pg.all ? undefined : seen.apply(this, arguments);
  };
  /* taking a note off "this page" in Document means the page it was pressed on */
  var here = function (fn) {
    return function () {
      return allOn() && byId(ALLS.at) ? allAs(byId(ALLS.at), fn, this, arguments) : fn.apply(this, arguments);
    };
  };
  offCids = here(cids);
  offPlaceOps = here(place);
  var kb = pageViewEntry('kanban').render;
  regView('kanban', {
    scope: 'page',
    render: function (sc, pg) {
      if (!pg.all || !kbcSections(pg).length) return kb.apply(this, arguments);
      return h(
        'div',
        { class: 'stack' },
        kbcSections(pg).map(function (c) {
          return h(
            'section',
            { class: 'card', 'data-ctx': 'container', 'data-id': c.id },
            h('h3', { text: c.name }),
            renderView(c, 'kanban'),
          );
        }),
      );
    },
  });
  /* nothing is ever stored on the stand-in, whatever asks for it */
  gw.guard(function (w) {
    var d = w.data || {};
    if ((w.c === 'pages' && w.id === ALLP.id) || d.page === ALLP.id || d.parent === ALLP.id)
      throw new Error('This shows every page. Open one page to change it.');
  });
  var view = VIEWS.pages;
  VIEWS.pages = function () {
    if (!allOn()) return view.apply(this, arguments);
    S.fc = '';
    var mode = pmodeOf(ALLP.id),
      e = pageViewEntry(mode),
      root = h('div', { class: 'stack' });
    root.append(
      h('div', { class: 'row' }, h('h2', { text: ALLP.name, style: 'margin:0' })),
      h(
        'div',
        { class: 'seg pmodes', role: 'group', 'aria-label': 'Show all pages as' },
        pageModesFor(ALLP).map(function (m) {
          return h('button', {
            type: 'button',
            class: 'btn small' + (m[0] === mode ? ' primary' : ''),
            'aria-pressed': m[0] === mode ? 'true' : 'false',
            text: m[1],
            onclick: function () {
              setPmode(ALLP.id, m[0]);
            },
          });
        }),
      ),
      !PG.length
        ? h('p', { class: 'empty', text: 'No pages yet. Start a thread of thought.' })
        : e && e.render
          ? e.render({ page: ALLP.id }, ALLP)
          : allCanvas(),
    );
    return root;
  };
})();
