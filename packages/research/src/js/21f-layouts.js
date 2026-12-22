/* ---------- layouts (spec/36) ----------
 A layout keeps where or how one element sits in one view of one page. Today it holds how a sub-page shows on its
 parent page: as a card, a canvas, an outline, slides or a graph. It is a record in the workspace, so everyone who
 opens the page sees the same arrangement. Layouts belong to the presentation layer and never change content.
 Sub-page formats kept in this browser move into layouts once per workspace, after a backup. */
COLL.lyt = 'layouts';
S.lyt = S.lyt || [];
gw.layer('layouts', 'presentation');
var LYT = { moved: {}, kinds: { boardels: 1, items: 1, pages: 1 } };
function lytPage(id) {
  return (S.pgs || []).find(function (p) {
    return p.id === id;
  });
}

/* a layout names its page, its view and the element it places */
function lytCheck(o, partial) {
  if (!partial || 'page' in o) {
    if (typeof o.page !== 'string' || !o.page) throw IntegrityError('A layout must name its page.');
  }
  if (!partial || 'view' in o) {
    if (typeof o.view !== 'string' || !/^[a-z0-9-]{1,40}$/.test(o.view))
      throw IntegrityError('A layout must name its view.');
  }
  if (!partial || 'el' in o) {
    var el = o.el;
    if (!el || typeof el !== 'object' || !LYT.kinds[el.c] || typeof el.id !== 'string' || !el.id)
      throw IntegrityError('A layout must name a note, item or page.');
  }
  if (
    'fmt' in o &&
    !SUBFMTS.some(function (x) {
      return x[0] === o.fmt;
    })
  )
    throw IntegrityError('A layout format must be one of the page formats.');
  return o;
}
gw.schema('layouts', lytCheck);

function lytId(pageId, view, elId) {
  return 'lo-' + pageId + '-' + view + '-' + elId;
}
function layoutOf(pageId, view, elId) {
  var id = lytId(pageId, view, elId);
  return (S.lyt || []).find(function (r) {
    return r.id === id;
  });
}
function layoutsOf(elId) {
  return (S.lyt || []).filter(function (r) {
    return r.el && r.el.id === elId;
  });
}
function layoutsOn(pageId) {
  return (S.lyt || []).filter(function (r) {
    return r.page === pageId;
  });
}
/* A deleted page takes its layouts and the layouts that place it. A deleted element takes its layouts. */
function lytPairs(list) {
  return list.map(function (r) {
    return ['layouts', r.id];
  });
}
gw.cascade('pages', function (id) {
  return lytPairs(layoutsOn(id).concat(layoutsOf(id)));
});
['boardels', 'items'].forEach(function (c) {
  gw.cascade(c, function (id) {
    return lytPairs(layoutsOf(id));
  });
});

/* How a sub-page shows on its parent: its layout first, then this browser's setting. */
var lytSubGet = subFmt,
  lytSubSet = setSubFmt;
subFmt = function (pid, kid) {
  var r = layoutOf(pid, 'canvas', kid);
  if (r && r.fmt) return r.fmt;
  return lytSubGet.apply(this, arguments);
};
setSubFmt = function (pid, kid, m) {
  var pg = lytPage(pid);
  if (!pg || !S.db) return lytSubSet.apply(this, arguments);
  var id = lytId(pid, 'canvas', kid),
    old = layoutOf(pid, 'canvas', kid),
    how = { by: 'you', route: 'view', why: 'Sub-page format' };
  var job = old
    ? gw.patch('layouts', id, { fmt: m }, how)
    : gw.put(
        'layouts',
        id,
        { topic: pg.topic, page: pid, view: 'canvas', el: { c: 'pages', id: kid }, fmt: m, by: 'you' },
        how,
      );
  return job.then(render, handleErr);
};

/* ---------- moving this browser's sub-page formats into layouts ---------- */
function lytLocal() {
  try {
    return JSON.parse(localStorage.getItem('rb.subfmt') || '{}') || {};
  } catch (e) {
    return {};
  }
}
function lytMoveOps(tid) {
  var all = lytLocal(),
    ops = [];
  Object.keys(all).forEach(function (pid) {
    var pg = lytPage(pid);
    if (!pg || pg.topic !== tid) return;
    Object.keys(all[pid] || {}).forEach(function (kid) {
      var m = all[pid][kid],
        ok = SUBFMTS.some(function (x) {
          return x[0] === m;
        });
      if (!ok || !lytPage(kid) || layoutOf(pid, 'canvas', kid)) return;
      var data = { topic: tid, page: pid, view: 'canvas', el: { c: 'pages', id: kid }, fmt: m, by: 'you' };
      ops.push(opNew('layouts', tid, lytId(pid, 'canvas', kid), data));
    });
  });
  return ops;
}
/* One change after a backup. The moved formats leave this browser only once the store has them. */
function lytMove(tid) {
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  var ops = lytMoveOps(tid);
  if (!ops.length) return Promise.resolve({ made: 0 });
  var backup = typeof bkSnapshot === 'function' ? Promise.resolve(bkSnapshot(true)) : Promise.resolve();
  return backup
    .then(function () {
      return gw.run(ops, 'Move sub-page formats into layouts', {
        by: 'you',
        route: 'migrate',
        why: 'Page model: layouts',
      });
    })
    .then(function () {
      var all = lytLocal();
      Object.keys(all).forEach(function (pid) {
        var pg = lytPage(pid);
        if (pg && pg.topic === tid) delete all[pid];
      });
      try {
        localStorage.setItem('rb.subfmt', JSON.stringify(all));
      } catch (e) {}
      return { made: ops.length };
    });
}
/* It runs once per workspace and session, on the person's own private workspaces only. */
function lytAuto(tid, force) {
  if (LYT.moved[tid] && !force) return Promise.resolve({ made: 0 });
  LYT.moved[tid] = 1;
  var tp = (S.topics || []).find(function (t) {
    return t.id === tid;
  });
  var mock = window.__calls && window.__store;
  if (!force && (mock || !tp || shareState(tp) !== 'private')) return Promise.resolve({ made: 0 });
  return lytMove(tid).catch(function (e) {
    if (window.console) console.warn('layouts move', e && e.message);
    return { made: 0 };
  });
}
var lytRender = render;
render = function () {
  var r = lytRender.apply(this, arguments);
  if (typeof T !== 'undefined' && T && SH.ready && !LYT.moved[T.id]) lytAuto(T.id);
  return r;
};

/* a shared page takes its layouts along */
var lytPartDocs = partDocs;
partDocs = function (kind, id) {
  var out = lytPartDocs.apply(this, arguments);
  if (kind !== 'page') return out;
  var seen = {};
  out.forEach(function (x) {
    seen[x.c + '/' + x.o.id] = 1;
  });
  layoutsOn(id).forEach(function (o) {
    if (!seen['layouts/' + o.id]) out.push({ c: 'layouts', o: o });
  });
  return out;
};

/* the mock runtime's scenarios reach the move and the readers */
if (window.__calls && window.__store)
  window.__lyt = {
    auto: lytAuto,
    of: layoutOf,
    fmt: subFmt,
    setFmt: setSubFmt,
    loaded: function (v, key) {
      if (key) S.loaded[key] = v ? 1 : 0;
      else SH.ready = v;
    },
  };
