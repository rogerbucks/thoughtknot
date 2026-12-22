/* ---------- board writes keep placements (spec/36) ----------
 Each board change that adds, moves or deletes an element also adds or drops its placements.
 It happens in the same change, so one Undo takes both back. A change to which boards a page shows does the same for
 the elements on those boards. A workspace is set up on its own the first time it opens. The element menu splits
 Remove from this page, which keeps the element, from Delete everywhere. */
var PLF = { auto: {} };

/* a collection as it stands after a change: st holds each touched record's state after it */
function plfAfter(st, c, list) {
  var seen = {},
    out = [];
  (list || []).forEach(function (r) {
    var s = st[c + '/' + r.id];
    seen[r.id] = 1;
    if (!s) out.push(r);
    else if (s.after) out.push(Object.assign({ id: r.id }, s.after));
  });
  Object.keys(st).forEach(function (k) {
    var s = st[k];
    if (s.c === c && !seen[s.id] && s.after) out.push(Object.assign({ id: s.id }, s.after));
  });
  return out;
}
/* each touched record before and after the change. A move writes the new place first, then deletes the old
 one. So a record with a write left in the change still exists after it. */
function plfState(ops) {
  var st = {};
  ops.forEach(function (op) {
    var r = gwPathRec(op.set || op.upd || op.del),
      k = r.c + '/' + r.id;
    if (!st[k]) st[k] = { c: r.c, id: r.id, before: recNow(r.c, r.id) || null, data: null, gone: false };
    var s = st[k];
    if (op.del) s.gone = true;
    else if (op.set) s.data = Object.assign({}, op.data);
    else s.data = Object.assign({}, s.data || (s.before ? bare(s.before) : {}), op.data);
  });
  Object.keys(st).forEach(function (k) {
    var s = st[k];
    s.after = s.data || (s.gone ? null : s.before);
  });
  return st;
}
/* the pages of a workspace that show a board container */
function plfPagesOf(w, tid, cid) {
  var board = w.cns.some(function (c) {
    return c.id === cid && c.topic === tid && c.kind === 'board';
  });
  if (!board) return [];
  return w.pgs.filter(function (p) {
    return p.topic === tid && (p.containers || []).indexOf(cid) >= 0;
  });
}
/* the pages an element sits on, in one state of the store */
function plfElPages(w, el) {
  var out = [],
    add = function (list) {
      list.forEach(function (p) {
        if (out.indexOf(p.id) < 0) out.push(p.id);
      });
    };
  if (el.c === 'boardels') {
    var e = plfNote(w, el.id);
    if (e && PLC.placed[e.type] && e.container) add(plfPagesOf(w, e.topic, e.container));
  }
  /* a note given a kind keeps its id, so an element is whichever of the two holds the id */
  if (plfColl(w, el.id) !== 'items' && !plfNote(w, el.id)) return out;
  w.lay.forEach(function (l) {
    if (l.item === el.id && l.container) add(plfPagesOf(w, l.topic, l.container));
  });
  return out;
}
function plfWorld(st, after) {
  var pick = function (c, list) {
    return after ? plfAfter(st, c, list) : list || [];
  };
  return {
    els: pick('boardels', S.els),
    items: pick('items', S.items),
    lay: pick('layout', S.lay),
    pgs: pick('pages', S.pgs),
    cns: pick('containers', S.cns),
  };
}
/* the elements a change reaches: those it writes, and those on boards a touched page starts or stops showing */
function plfTouched(st, A, B) {
  var els = {},
    add = function (c, id) {
      if (id) els[c + '/' + id] = { c: c, id: id };
    },
    /* a place on a canvas names an item, or a note that is on other canvases too */
    placed = function (id) {
      add(plfColl(A, id) === 'items' || !(plfNote(A, id) || plfNote(B, id)) ? 'items' : 'boardels', id);
    };
  Object.keys(st).forEach(function (k) {
    var s = st[k],
      r = s.after || s.before || {};
    if (s.c === 'boardels') add('boardels', s.id);
    if (s.c === 'items') add('items', s.id);
    if (s.c === 'layout') placed(r.item || (s.before && s.before.item));
    if (s.c !== 'pages') return;
    var was = (s.before && s.before.containers) || [],
      now = (s.after && s.after.containers) || [];
    was.concat(now).forEach(function (cid) {
      if (was.indexOf(cid) >= 0 && now.indexOf(cid) >= 0) return;
      [A, B].forEach(function (w) {
        w.els.forEach(function (e) {
          if (e.container === cid && PLC.placed[e.type]) add('boardels', e.id);
        });
        w.lay.forEach(function (l) {
          if (l.container === cid) placed(l.item);
        });
      });
    });
  });
  return Object.keys(els).map(function (k) {
    return els[k];
  });
}
/* the extra steps that keep placements right after a change: new ones to add, old ones to drop */
var PLF_C = { boardels: 1, items: 1, layout: 1, pages: 1 };
function plfOps(ops) {
  var any = ops.some(function (op) {
    return PLF_C[gwPathRec(op.set || op.upd || op.del).c];
  });
  if (!any) return [];
  var st = plfState(ops);
  var A = plfWorld(st, true),
    B = plfWorld(st, false),
    out = [],
    made = {},
    next = {};
  var plcLive = function (id) {
    var s = st['placements/' + id];
    return s ? !!s.after : !!recNow('placements', id);
  };
  plfTouched(st, A, B).forEach(function (el) {
    var now = plfElPages(A, el),
      was = plfElPages(B, el),
      kept = placementsOf(el.id).filter(function (p) {
        return plcLive(p.id) && now.indexOf(p.page) >= 0;
      }),
      home = kept.some(function (p) {
        return p.home;
      });
    /* when the home page's placement goes, the element's next page becomes its home */
    var hadHome = placementsOf(el.id).some(function (p) {
      return p.home;
    });
    if (!home && hadHome && kept.length) {
      out.push(opUpd('placements', kept[0], { home: true }));
      home = true;
    }
    was.concat(now).forEach(function (pid) {
      var id = plcId(pid, el.id);
      if (made[id]) return;
      made[id] = 1;
      var cur = recNow('placements', id),
        c = plfColl(A, el.id);
      if (now.indexOf(pid) >= 0 && plcLive(id) && cur && cur.el.c !== c && !st['placements/' + id])
        out.push(opUpd('placements', cur, { el: { c: c, id: el.id } }));
      else if (now.indexOf(pid) >= 0 && !plcLive(id)) {
        out.push(opNew('placements', plfPageTopic(A, pid), id, plfData(A, pid, el, !home, next)));
        home = true;
      } else if (now.indexOf(pid) < 0 && plcLive(id) && recNow('placements', id)) {
        out = out.concat(dropOps([{ k: 'plc', o: recNow('placements', id) }]));
      }
    });
  });
  return out;
}
/* a canvas element of any type, in one state of the store */
function plfNote(w, id) {
  return w.els.find(function (e) {
    return e.id === id;
  });
}
function plfColl(w, id) {
  return w.items.some(function (i) {
    return i.id === id;
  })
    ? 'items'
    : 'boardels';
}
function plfPageTopic(w, pid) {
  var p = w.pgs.find(function (x) {
    return x.id === pid;
  });
  return p && p.topic;
}
/* a new placement goes last in the page's reading order, in the section made from its board */
function plfData(w, pid, el, home, next) {
  if (next[pid] == null)
    next[pid] = placementsOn(pid).reduce(function (m, p) {
      return Math.max(m, (p.at || 0) + 1);
    }, 0);
  var rec = el.c === 'boardels' ? plfNote(w, el.id) : null,
    own =
      rec &&
      plfPagesOf(w, rec.topic, rec.container).some(function (p) {
        return p.id === pid;
      }),
    cid = own ? rec.container : plfItemBoard(w, pid, el.id),
    sec = cid && secById(secId(pid, cid)) ? secId(pid, cid) : '';
  return { topic: plfPageTopic(w, pid), page: pid, el: el, section: sec, at: next[pid]++, home: !!home };
}
function plfItemBoard(w, pid, itemId) {
  var l = w.lay.find(function (x) {
    return (
      x.item === itemId &&
      plfPagesOf(w, x.topic, x.container).some(function (p) {
        return p.id === pid;
      })
    );
  });
  return l && l.container;
}

/* every many-record change takes its placement steps along, checked with the rest */
var plfRunOps = runOps;
runOps = function (ops, label) {
  var more;
  try {
    more = plfOps(ops || []);
  } catch (e) {
    return Promise.reject(e);
  }
  return plfRunOps.call(this, more.length ? ops.concat(more) : ops, label);
};
/* A quick test first. Most writes land on a board no page shows, such as the main board. */
function plfShown(tid, cid) {
  return (
    !!cid &&
    (S.pgs || []).some(function (p) {
      return p.topic === tid && (p.containers || []).indexOf(cid) >= 0;
    })
  );
}
/* A new note or item position, or a move to another board, becomes one change with its placements. */
var plfPut = put;
put = function (c, id, o) {
  var mine = (c === 'boardels' || c === 'layout') && o && typeof o === 'object' && o.topic;
  if (mine && plfShown(o.topic, o.container) && !recNow(c, id)) {
    var op = opNew(c, o.topic, id, bare(o));
    if (plfOps([op]).length) return runOps([op], c === 'layout' ? 'Place on canvas' : 'Add to canvas');
  }
  return plfPut.apply(this, arguments);
};
var plfPatch = patch;
patch = function (c, id, f) {
  var old = recNow(c, id),
    moves = c === 'boardels' && f && ('container' in f || 'topic' in f);
  if (old && (moves || (c === 'pages' && f && 'containers' in f))) {
    var op = opUpd(c, old, f);
    if (plfOps([op]).length) return runOps([op], c === 'pages' ? 'Change page canvases' : 'Move on canvas');
  }
  return plfPatch.apply(this, arguments);
};
/* deleting one item position drops its placements on the pages that board is on */
gw.cascade('layout', function (id, rec) {
  if (!rec) return [];
  return plfOps(dropOps([{ k: 'lay', o: rec }])).map(function (op) {
    var r = gwPathRec(op.del || op.set);
    return [r.c, r.id];
  });
});

/* ---------- the set-up runs on its own when a private workspace first opens ---------- */
var plfRender = render;
render = function () {
  var r = plfRender.apply(this, arguments);
  if (typeof T !== 'undefined' && T && SH.ready && !PLF.auto[T.id]) plfAuto(T.id);
  return r;
};
function plfAuto(tid, force) {
  PLF.auto[tid] = 1;
  var tp = (S.topics || []).find(function (t) {
    return t.id === tid;
  });
  var mock = window.__calls && window.__store;
  if (!force && (mock || !tp || shareState(tp) !== 'private')) return Promise.resolve({ made: 0 });
  if (!plcSetUpOps(tid).length) return Promise.resolve({ made: 0 });
  return plcSetUp(tid, true).catch(function (e) {
    if (window.console) console.warn('placements set-up', e && e.message);
    return { made: 0 };
  });
}

/* ---------- Remove from this page, or Delete everywhere ---------- */
/* An item brought onto this board by hand can leave it. The main board and filtered boards show every match. */
function plfOwnBoard(id, c) {
  if (!c || c.cid === 'main' || c.view) return false;
  var f = c.filter || {},
    it = itemById(id);
  if (f.kind || f.status || !it || !layOf(id, c)) return false;
  return !(
    it.fromNote &&
    EL.some(function (e) {
      return e.id === it.fromNote && inC(e, c);
    })
  );
}
function plfPageCount(id) {
  var seen = {};
  placementsOf(id).forEach(function (p) {
    seen[p.page] = 1;
  });
  return Object.keys(seen).length;
}
function plfDone(label, msg, log) {
  WS.last = { label: label, log: log };
  toastUndo(msg, function () {
    return undoOps(log);
  });
  render();
  return log;
}
/* the item stays in the workspace and on every other board */
function plfRemove(id, c) {
  var l = layOf(id, c);
  if (!l) return Promise.resolve([]);
  var many = plfPageCount(id) > 1,
    label = many ? 'Remove from this canvas' : 'Remove from this page';
  delete S.tmpPos[lkey(id, c)];
  return runOps(dropOps([{ k: 'lay', o: l }]), label)
    .then(function (log) {
      bev('You removed ' + nameCode(itemById(id)) + ' from canvas "' + cName(c.cid) + '"');
      return plfDone(label, 'Removed from the canvas. It stays in the workspace.', log);
    })
    .catch(handleErr);
}
/* the item, its relationships, its board positions and its placements go as one change with one Undo */
function plfDeleteAll(id) {
  var it = itemById(id);
  if (!it) return Promise.resolve([]);
  var list = [{ k: 'items', o: it }];
  (S.rels || []).forEach(function (r) {
    if (r.from === id || r.to === id) list.push({ k: 'rels', o: r });
  });
  (S.lay || []).forEach(function (l) {
    if (l.item === id) list.push({ k: 'lay', o: l });
  });
  var label = 'Delete everywhere';
  return runOps(dropOps(list), label).then(function (log) {
    S.sel = '';
    bev('You deleted ' + nameCode(it) + ' everywhere');
    return plfDone(label, 'Deleted everywhere. You can also restore it from the recycle bin.', log);
  });
}
function plfDeleteAsk(id) {
  var it = itemById(id);
  if (!it) return;
  askConfirm(
    'Delete everywhere',
    'Delete "' + trunc(it.name || '', 80) + '" from every page and canvas, with its relationships?',
    'Delete',
    function () {
      return plfDeleteAll(id);
    },
  );
}
var plfActs = uiActs;
uiActs = function (id, c) {
  var A = plfActs.apply(this, arguments),
    b = boxOf(id, c);
  if (b && b.kind === 'item') {
    if (plfOwnBoard(id, c))
      A.del = uiAct('delete', plfPageCount(id) > 1 ? 'Remove from this canvas' : 'Remove from this page', function () {
        uiMenuClose();
        plfRemove(id, c);
      });
    A.extra = (A.extra || []).concat([
      uiAct(
        'delete',
        'Delete everywhere',
        function () {
          uiMenuClose();
          plfDeleteAsk(id);
        },
        { danger: true },
      ),
    ]);
  } else if (A.del && plfPageCount(id) > 1) A.del.label = 'Delete everywhere';
  return A;
};

/* the mock runtime's scenarios reach the follow-up steps and the actions */
if (window.__calls && window.__store)
  window.__plf = { ops: plfOps, auto: plfAuto, acts: uiActs, remove: plfRemove, deleteAll: plfDeleteAll };
