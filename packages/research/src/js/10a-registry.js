/* ---------- registries: views and Claude tools ----------
   One place to add a view or a tool for Claude. A module registers its own entry next to its code, so adding a
   view or a tool never edits a shared list. The side bar, the labels, the page view switch and the tool list
   Claude sees are all read from here.
   A view entry: { id, label, icon, scope: 'workspace' | 'page' | 'app', place, rank, badge, needs, fits(pageId), render,
   group, about, words, lack, sketch }.
   Workspace and app views draw from VIEWS[id]; page views draw with render(pageId, host).
   A tool entry: { name, description, inputSchema, execute, layer: 'content' | 'placement' | 'presentation' }.
   A presentation tool can only change layout: while it runs, the write gateway refuses a content write. */
// Page views keep their own names: a page view may share an id with a workspace view, such as plan.
var REG = { views: {}, pages: {}, order: [], porder: [], tools: [], edits: [], running: [], layers: {} };

function regView(id, o) {
  o = o || {};
  var scope = o.scope || (REG.views[id] ? REG.views[id].scope : REG.pages[id] ? 'page' : 'workspace');
  var box = scope === 'page' ? REG.pages : REG.views,
    order = scope === 'page' ? REG.porder : REG.order,
    old = box[id] || {};
  var e = {
    id: id,
    label: o.label || old.label || id,
    scope: scope,
    place: o.place || old.place || (scope === 'page' ? 'page' : scope === 'app' ? 'app' : 'side'),
    rank: o.rank != null ? o.rank : old.rank != null ? old.rank : 100 + REG.order.length,
    needs: o.needs || old.needs || [],
    fits: o.fits || old.fits || null,
    render: o.render || old.render || null,
    badge: o.badge || old.badge || null,
    icon: o.icon || old.icon || null,
    /* for the view gallery (89zj): its group, what it is for, words to find it by, what it needs and its picture */
    group: o.group || old.group || '',
    about: o.about || old.about || '',
    words: o.words || old.words || '',
    lack: o.lack || old.lack || '',
    sketch: o.sketch || old.sketch || null,
  };
  box[id] = e;
  if (order.indexOf(id) < 0) order.push(id);
  if (scope !== 'page') {
    if (VIEWNAMES.indexOf(id) < 0) VIEWNAMES.push(id);
    if (o.render) VIEWS[id] = o.render;
  }
  return e;
}
function viewEntry(id) {
  return REG.views[id] || null;
}
function pageViewEntry(id) {
  return REG.pages[id] || null;
}
// The views shown in one place of the side bar ('side', 'tree', 'app' or 'page'), in rank order.
function viewsIn(place) {
  var box = place === 'page' ? REG.pages : REG.views;
  return (place === 'page' ? REG.porder : REG.order)
    .filter(function (id) {
      return box[id].place === place;
    })
    .sort(function (a, b) {
      return box[a].rank - box[b].rank;
    });
}
// Add to what a view draws. fn gets the drawn root and returns it; the view keeps its own code.
function wrapView(id, fn) {
  var e = REG.pages[id];
  if (e && e.render && !VIEWS[id]) {
    var r = e.render;
    e.render = function () {
      return fn(r.apply(this, arguments));
    };
    return;
  }
  var base = VIEWS[id];
  if (!base) return;
  VIEWS[id] = function () {
    return fn(base.apply(this, arguments));
  };
}
// A view's count for its tab, such as thoughts waiting in the Inbox.
function viewBadge(id) {
  var e = REG.views[id],
    n = e && e.badge ? e.badge() : 0;
  return n ? h('span', { class: 'bd', text: n }) : null;
}
/* page views: which fit a page, and which one each person chose for it */
function viewFits(id, pid) {
  var e = REG.pages[id];
  if (!e) return { ok: false, missing: [] };
  var r = e.fits ? e.fits(pid) : null;
  return r && typeof r === 'object' ? { ok: !!r.ok, missing: r.missing || [] } : { ok: r !== false, missing: [] };
}
function pageViews(pid) {
  return viewsIn('page').filter(function (id) {
    return viewFits(id, pid).ok;
  });
}
// The choice is per person and page, kept in this browser, in the same store page modes used.
function viewChoices() {
  try {
    return JSON.parse(localStorage.getItem('rb.pmode') || '{}') || {};
  } catch (e) {
    return {};
  }
}
function pageViewOf(pid) {
  var v = viewChoices()[pid];
  return v && REG.pages[v] && viewFits(v, pid).ok ? v : pageDefault(pid);
}
// The view a page opens in for everyone who has not chosen one. The page's record keeps it, so it goes where the page goes.
function pageDefault(pid) {
  var pg = pageById(pid),
    v = pg && pg.view;
  return v && REG.pages[v] && viewFits(v, pid).ok ? v : viewsIn('page')[0] || '';
}
function setPageViewOf(pid, id) {
  var all = viewChoices();
  if (!id || id === pageDefault(pid)) delete all[pid];
  else all[pid] = id;
  try {
    localStorage.setItem('rb.pmode', JSON.stringify(all));
  } catch (e) {}
}
/* tools for Claude. */
// t is a tool, a list of tools, or a function that returns them when Claude asks (so it can read the workspace).
function regTool(t, o) {
  var layer = (o && o.layer) || '';
  REG.tools.push({ make: t, layer: layer });
  if (typeof t !== 'function')
    [].concat(t || []).forEach(function (x) {
      if (x && x.name) REG.layers[x.name] = x.layer || layer || 'content';
    });
}
// Change one tool by name, for example to add a field to its schema. fn gets the tool and returns it.
function editTool(name, fn) {
  REG.edits.push({ name: name, fn: fn });
}
function toolList(base) {
  var out = (base || []).map(function (t) {
    return { t: t, layer: t.layer || 'content' };
  });
  REG.tools.forEach(function (r) {
    var got = typeof r.make === 'function' ? r.make() : r.make;
    [].concat(got || []).forEach(function (t) {
      if (t) out.push({ t: t, layer: t.layer || r.layer || 'content' });
    });
  });
  return out.map(function (x) {
    var t = x.t;
    REG.edits.forEach(function (ed) {
      if (ed.name === t.name) t = ed.fn(t) || t;
    });
    return toolLayered(t, x.layer);
  });
}
function toolLayer(name) {
  return REG.layers[name] || 'content';
}
// The layer travels with the call: a presentation tool's run is marked until its promise settles.
function toolLayered(t, layer) {
  var run = t.execute;
  REG.layers[t.name] = layer;
  // Claude is sent only the fields a tool needs, so the layer stays in the registry: see toolLayer.
  var out = Object.assign({}, t);
  delete out.layer;
  if (typeof run !== 'function' || layer === 'content') return out;
  out.execute = function () {
    var mark = { layer: layer };
    REG.running.push(mark);
    var done = function () {
      var i = REG.running.indexOf(mark);
      if (i >= 0) REG.running.splice(i, 1);
    };
    var r;
    try {
      r = Promise.resolve(run.apply(this, arguments));
    } catch (e) {
      done();
      throw e;
    }
    return r.then(
      function (v) {
        done();
        return v;
      },
      function (e) {
        done();
        throw e;
      },
    );
  };
  return out;
}
gw.guard(function (w) {
  if (w.layer !== 'content') return;
  if (
    REG.running.some(function (m) {
      return m.layer === 'presentation';
    })
  )
    throw new Error('A layout tool cannot change content: ' + w.c + '.');
});
if (window.__calls && window.__store)
  window.__reg = {
    regView: regView,
    viewsIn: viewsIn,
    sideViews: function () {
      return sideViews();
    },
    viewLabel: function (v) {
      return viewLabel(v);
    },
    viewFits: viewFits,
    pageViews: pageViews,
    pageViewOf: pageViewOf,
    setPageViewOf: setPageViewOf,
    regTool: regTool,
    toolLayer: toolLayer,
    tools: function () {
      return chatTools();
    },
    go: function (v) {
      go(v);
    },
  };
