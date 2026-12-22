/* ---------- recipes (spec/36) ----------
 A recipe keeps a page's instructions for one view, such as a timeline's lanes or a matrix's question. It is a record
 in the workspace, so everyone who opens the page sees the same view set-up. Recipes belong to the presentation
 layer, so a tool that only arranges views may write them. Settings for a whole workspace or the to-do list stay
 with each person, in this browser. A page's settings kept in this browser move into its recipes, once per
 workspace, after a backup. */
COLL.rcp = 'recipes';
S.rcp = S.rcp || [];
gw.layer('recipes', 'presentation');
var RCP = { moved: {}, max: 20000 };

/* a recipe names its page and view, and its settings are a small object */
function rcpCheck(o, partial) {
  if (!partial || 'page' in o) {
    if (typeof o.page !== 'string' || !o.page) throw IntegrityError('A recipe must name its page.');
  }
  if (!partial || 'view' in o) {
    if (typeof o.view !== 'string' || !/^[a-z0-9-]{1,40}$/.test(o.view))
      throw IntegrityError('A recipe must name its view.');
  }
  if (!partial || 'settings' in o) {
    var s = o.settings;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw IntegrityError('Recipe settings must be an object.');
    if (JSON.stringify(s).length > RCP.max) throw IntegrityError('Recipe settings are too large.');
  }
  return o;
}
gw.schema('recipes', rcpCheck);

function rcpId(pageId, view) {
  return 'rc-' + pageId + '-' + view;
}
function rcpOf(pageId, view) {
  var id = rcpId(pageId, view);
  return (S.rcp || []).find(function (r) {
    return r.id === id;
  });
}
function rcpOn(pageId) {
  return (S.rcp || []).filter(function (r) {
    return r.page === pageId;
  });
}
function rcpPage(key) {
  var m = /^page:(.+)$/.exec(key || '');
  if (!m) return null;
  return (
    (S.pgs || []).find(function (p) {
      return p.id === m[1];
    }) || null
  );
}
/* a deleted page takes its recipes with it */
gw.cascade('pages', function (id) {
  return rcpOn(id).map(function (r) {
    return ['recipes', r.id];
  });
});

/* Reading: a page's recipe first, then this browser's settings. Writing a page's settings saves its recipe. */
var rcpLocalGet = viewRecipe,
  rcpLocalSet = setViewRecipe;
viewRecipe = function (key, view) {
  var pg = rcpPage(key),
    r = pg && rcpOf(pg.id, view);
  if (r) return Object.assign({}, r.settings || {});
  return rcpLocalGet.apply(this, arguments);
};
setViewRecipe = function (key, view, o) {
  var pg = rcpPage(key);
  if (!pg || !S.db) return rcpLocalSet.apply(this, arguments);
  var id = rcpId(pg.id, view),
    old = rcpOf(pg.id, view),
    settings = Object.assign({}, old ? old.settings : rcpLocalGet(key, view), o),
    how = { by: 'you', route: 'view', why: 'View settings' };
  var job = old
    ? gw.patch('recipes', id, { settings: settings }, how)
    : gw.put('recipes', id, { topic: pg.topic, page: pg.id, view: view, settings: settings, by: 'you' }, how);
  return job.then(render, handleErr);
};

/* ---------- moving this browser's page settings into recipes ---------- */
function rcpLocalPages() {
  try {
    return JSON.parse(localStorage.getItem('rb.vrecipe') || '{}') || {};
  } catch (e) {
    return {};
  }
}
/* the steps that make a recipe for each page setting in this browser that has none yet */
function rcpMoveOps(tid) {
  var all = rcpLocalPages(),
    ops = [];
  Object.keys(all).forEach(function (key) {
    var pg = rcpPage(key);
    if (!pg || pg.topic !== tid) return;
    Object.keys(all[key] || {}).forEach(function (view) {
      var s = all[key][view];
      if (!s || typeof s !== 'object' || rcpOf(pg.id, view) || !/^[a-z0-9-]{1,40}$/.test(view)) return;
      ops.push(
        opNew('recipes', tid, rcpId(pg.id, view), { topic: tid, page: pg.id, view: view, settings: s, by: 'you' }),
      );
    });
  });
  return ops;
}
/* one change after a backup; the moved settings leave this browser only once the store has them */
function rcpMove(tid) {
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  var ops = rcpMoveOps(tid);
  if (!ops.length) return Promise.resolve({ made: 0 });
  var backup = typeof bkSnapshot === 'function' ? Promise.resolve(bkSnapshot(true)) : Promise.resolve();
  return backup
    .then(function () {
      return gw.run(ops, 'Move view settings into recipes', {
        by: 'you',
        route: 'migrate',
        why: 'Page model: recipes',
      });
    })
    .then(function () {
      var all = rcpLocalPages();
      Object.keys(all).forEach(function (key) {
        var pg = rcpPage(key);
        if (pg && pg.topic === tid) delete all[key];
      });
      try {
        localStorage.setItem('rb.vrecipe', JSON.stringify(all));
      } catch (e) {}
      return { made: ops.length };
    });
}
/* it runs once per workspace and session, on the person's own private workspaces only */
function rcpAuto(tid, force) {
  if (RCP.moved[tid] && !force) return Promise.resolve({ made: 0 });
  RCP.moved[tid] = 1;
  var tp = (S.topics || []).find(function (t) {
    return t.id === tid;
  });
  var mock = window.__calls && window.__store;
  if (!force && (mock || !tp || shareState(tp) !== 'private')) return Promise.resolve({ made: 0 });
  return rcpMove(tid).catch(function (e) {
    if (window.console) console.warn('recipes move', e && e.message);
    return { made: 0 };
  });
}
var rcpRender = render;
render = function () {
  var r = rcpRender.apply(this, arguments);
  if (typeof T !== 'undefined' && T && SH.ready && !RCP.moved[T.id]) rcpAuto(T.id);
  return r;
};

/* a shared page takes its recipes along */
var rcpPartDocs = partDocs;
partDocs = function (kind, id) {
  var out = rcpPartDocs.apply(this, arguments);
  if (kind !== 'page') return out;
  var seen = {};
  out.forEach(function (x) {
    seen[x.c + '/' + x.o.id] = 1;
  });
  rcpOn(id).forEach(function (o) {
    if (!seen['recipes/' + o.id]) out.push({ c: 'recipes', o: o });
  });
  return out;
};

/* the mock runtime's scenarios reach the move and the readers */
if (window.__calls && window.__store) window.__rcp = { auto: rcpAuto, of: rcpOf, get: viewRecipe, set: setViewRecipe };
