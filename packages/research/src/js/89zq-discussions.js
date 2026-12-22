/* Discussions (spec/45): every comment thread in the workspace as one list. This file finds the threads, says where each
   one is, and goes there. The list is in 89zr. Closing, summing up and keeping talks with Claude are in 89zs. */
/* A thread is all comments on one element, or one pinned comment with its replies. A talk with Claude about a choice is
   kept as a pinned comment with no place on a canvas, marked with talk. */
function dsThread(key, list) {
  var root = list[0],
    open = list.filter(function (x) {
      return !x.resolved;
    });
  return {
    key: key,
    root: open[0] && !root.pin ? open[0] : root,
    list: list,
    open: open,
    last: list.reduce(function (a, x) {
      return (x.createdAt || 0) >= (a.createdAt || 0) ? x : a;
    }, root),
    pin: !!root.pin,
    talk: root.talk || '',
    target: root.target,
  };
}
/* newest first */
function dsThreads() {
  var on = {},
    under = {},
    out = [],
    byAge = function (a, b) {
      return (a.createdAt || 0) - (b.createdAt || 0);
    };
  CM.forEach(function (x) {
    if (x.parent) (under[x.parent] = under[x.parent] || []).push(x);
    else if (!x.pin) (on[x.target] = on[x.target] || []).push(x);
  });
  CM.forEach(function (x) {
    if (x.pin && !x.parent) out.push(dsThread('p:' + x.id, [x].concat((under[x.id] || []).sort(byAge))));
  });
  Object.keys(on).forEach(function (id) {
    out.push(dsThread('e:' + id, on[id].sort(byAge)));
  });
  return out.sort(function (a, b) {
    return (b.last.createdAt || 0) - (a.last.createdAt || 0) || (a.key < b.key ? -1 : 1);
  });
}
/* the thread that holds a comment */
function dsFind(id) {
  return dsThreads().find(function (t) {
    return t.list.some(function (x) {
      return x.id === id;
    });
  });
}

/* ---------- where a thread is ---------- */
/* {cid: the canvases that show it, pages: the pages, in their order}. where is brWhere(), read once for a list. */
function dsAt(t, where) {
  var id = t.target,
    /* a drawing is an item whose strokes name it, and it is where its strokes are */
    el = EL.find(function (e) {
      return e.id === id || (e.ig === id && !!itemById(id));
    }),
    cid = {};
  if (pageById(id)) return { cid: cid, pages: [id] };
  if (where[id]) return { cid: where[id].cid, pages: where[id].page };
  if (el) cid[el.container || 'main'] = 1;
  else if (cById(id) && !t.talk) cid[id] = 1;
  return {
    cid: cid,
    pages: Object.keys(cid).reduce(function (a, c) {
      return a.concat(
        pagesShowing(c).map(function (p) {
          return p.id;
        }),
      );
    }, []),
  };
}
function dsGone(t) {
  var id = t.target;
  return !(
    t.talk ||
    itemById(id) ||
    pageById(id) ||
    cById(id) ||
    EL.some(function (e) {
      return e.id === id;
    })
  );
}
/* where it is, in words */
function dsWhere(t, at) {
  var names = at.pages.map(function (id) {
    return pageById(id).name;
  });
  if (t.talk) return 'With Claude, about a choice';
  if (dsGone(t)) return 'What it was on was deleted';
  if (pageById(t.target)) return 'On the page ' + names[0];
  var on = 'On ' + ((itemById(t.target) || cById(t.target) || {}).name || cmLabel(t.target));
  return names.length ? on + ', page ' + names.join(', ') : on;
}
function dsTags(t) {
  var id = t.target,
    el =
      itemById(id) ||
      pageById(id) ||
      EL.find(function (e) {
        return e.id === id;
      }) ||
      CN.find(function (c) {
        return c.id === id;
      });
  return t.list.concat(el || []).reduce(function (a, o) {
    return a.concat(
      tagsOf(o).filter(function (g) {
        return a.indexOf(g) < 0;
      }),
    );
  }, []);
}

/* ---------- going to it ---------- */
function dsRead(t) {
  cmOpen(t.pin ? { pin: t.root.id } : { target: t.target });
}
/* the middle of what the open thread leaves in view: it is on the right, or at the bottom of a phone */
function dsMiddle(v) {
  var m = brMiddle(v),
    r = v.wrap.getBoundingClientRect(),
    d = dlg.open ? dlg.getBoundingClientRect() : null;
  if (d && d.left > r.left + 80) m.x = (Math.max(r.left, 0) + d.left) / 2;
  else if (d && d.top > Math.max(r.top, 0) + 40) m.y = (Math.max(r.top, 0) + d.top) / 2;
  return m;
}
function dsCentre(cid, t) {
  var svg = [].find.call(document.querySelectorAll('#view svg.board'), function (x) {
      return (x.__c || MAIN).cid === cid;
    }),
    wrap = svg && uiWrapOf(svg),
    b = !wrap ? null : t.pin ? { x: t.root.x || 0, y: t.root.y || 0, w: 28, h: 28 } : boxOf(t.target, svg.__c || MAIN);
  if (!wrap) return;
  wrap.scrollIntoView({ block: 'nearest' });
  if (!b) return;
  var m = dsMiddle({ svg: svg, wrap: wrap }),
    r = wrap.getBoundingClientRect(),
    k = svgScale(svg);
  cvScrollTo({ svg: svg, wrap: wrap }, { x: b.x + b.w / 2 - (m.x - r.left) * k, y: b.y + b.h / 2 - (m.y - r.top) * k });
}
/* Shows the page and the place on it, then opens the thread there. One that is on no page only opens. */
function dsGo(t) {
  var at = dsAt(t, brWhere()),
    shown = uiPage(),
    page = pageById(t.target),
    pid = shown && at.pages.indexOf(shown.id) >= 0 ? shown.id : at.pages[0];
  if (dlg.open) dlg.close();
  if (t.talk) return dsRead(t);
  if ((itemById(t.target) || {}).kind === 'drawing') {
    /* a drawing can be in any view, and openTarget knows which */
    openTarget(t.target);
    dsRead(t);
    return Object.keys(at.cid).forEach(function (c) {
      dsCentre(c, t);
    });
  }
  if (!pid && !at.cid.main) return dsRead(t);
  if (pid) {
    if (!page && pmodeOf(pid) !== 'whiteboard') setPmode(pid, 'whiteboard');
    if (!shown || shown.id !== pid) openPage(pid);
  } else go('map');
  if (page) return dsRead(t);
  var cid = pid
    ? pageById(pid).containers.find(function (c) {
        return at.cid[c];
      })
    : 'main';
  S.multi = [];
  /* a canvas shown whole cannot scroll, and leaves out a comment pinned far from the notes */
  S.fit = false;
  S.sel = t.pin || cById(t.target) ? '' : t.target;
  draw();
  if (!t.pin && uiNew() && trNote(t.target)) openNoteAt(t.target, 'comments');
  else dsRead(t);
  dsCentre(cid, t);
}
function dsGoTo(commentId) {
  var t = dsFind(commentId);
  if (t) dsGo(t);
  else toast('That discussion is not here any more.');
}
