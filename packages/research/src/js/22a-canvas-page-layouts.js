/* ---------- each page keeps its own Canvas arrangement (spec/36, page model step 1) ----------
 A page's Canvas is its first board (pcHome). Where a note or element sits there is a layout record for that page:
 view 'canvas', id lo-<page>-canvas-<element>. With no such record it sits where the board keeps it today, so nothing
 moves when this starts. A move or resize on a page's Canvas writes that page's layout. The same board on another
 page, and on the Main canvas, keeps its own places. Sizes stay with the element, as before.
 The way back: CPL.on = false reads the board's places again, and deleting the 'canvas' layouts that hold x and y
 removes the copies. Nothing else is changed by this module. */
var CPL = { on: true };

/* page id -> element id -> layout, for the layouts that place an element on a page's Canvas. Built once per list. */
function cplIndex() {
  var list = S.lyt || [];
  if (CPL.list === list) return CPL.idx;
  var idx = new Map();
  list.forEach(function (r) {
    if (r.view !== 'canvas' || !r.el || r.el.c === 'pages' || typeof r.x !== 'number' || typeof r.y !== 'number')
      return;
    if (!idx.has(r.page)) idx.set(r.page, new Map());
    idx.get(r.page).set(r.el.id, r);
  });
  CPL.list = list;
  CPL.idx = idx;
  return idx;
}
/* the page whose Canvas board c is; '' anywhere else. A board drawn on a page carries that page as c.page (21).
   So a move keeps the page the person was on, in its save, its held place and its Undo, even after they leave. */
function cplPage(c) {
  if (!CPL.on || !T || !c) return '';
  var pid = c.page;
  if (pid === undefined) pid = S.view === 'pages' && !S.fc ? S.page : '';
  var pg = pid && pageById(pid),
    home = pg && pcHome(pg);
  return home && home.id === c.cid ? pg.id : '';
}
function cplRec(pid, id) {
  var m = pid && cplIndex().get(pid);
  return (m && m.get(id)) || null;
}
/* the change that puts element id at f = {x, y} on page pid's Canvas */
function cplOp(pid, id, f) {
  var old = layoutOf(pid, 'canvas', id),
    at = { x: Math.round(f.x), y: Math.round(f.y), by: 'you' };
  if (old) return opUpd('layouts', old, at);
  var el = { c: itemById(id) ? 'items' : 'boardels', id: id };
  return opNew(
    'layouts',
    T.id,
    lytId(pid, 'canvas', id),
    Object.assign({ topic: T.id, page: pid, view: 'canvas', el: el }, at),
  );
}
function cplMine(kind) {
  return kind === 'item' || kind === 'note';
}

/* ---------- reading: the page's place wins over the board's ---------- */
var cplBoxOf = boxOf;
boxOf = function (id, c) {
  var b = cplBoxOf.apply(this, arguments);
  /* Most draws are on a page with no layouts of its own, so they stop here. This runs for every box on every draw,
     so it calls nothing while the index is current (perf counts calls). */
  if (!b || (b.kind !== 'item' && b.kind !== 'note') || !(CPL.list === S.lyt ? CPL.idx : cplIndex()).size) return b;
  var l = cplRec(cplPage(c || MAIN), id);
  if (l) {
    b.x = l.x;
    b.y = l.y;
  }
  return b;
};

/* ---------- writing: a move on a page's Canvas goes to its layout ---------- */
/* moveBox is wrapped here. That is under 89v, whose wrappers hold a dropped place until the store has it. */
var cplMove = moveBox;
moveBox = function (id, kind, x, y, c) {
  var pid = cplMine(kind) && cplPage(c);
  if (!pid) return cplMove.apply(this, arguments);
  return runOps([cplOp(pid, id, { x: x, y: y })], 'Move');
};
/* several boxes in one change (89v), and a resize (37), are made after this file, so they are wrapped once all is in */
function cplLater() {
  var ops0 = cvMoveOps;
  cvMoveOps = function (list, c) {
    var pid = cplPage(c);
    if (!pid) return ops0.apply(this, arguments);
    var mine = list.filter(function (m) {
      return cplMine(m.kind);
    });
    return ops0(
      list.filter(function (m) {
        return !cplMine(m.kind);
      }),
      c,
    ).concat(
      mine.map(function (m) {
        return cplOp(pid, m.id, m);
      }),
    );
  };
  /* Every way off a board ends in one of these three. offPlaceOps keeps a place to come back to; itemListOps hides an
     element only listed there; noteLeaveOps takes a note off. cplOffOps gives each drop once. */
  var leave0 = noteLeaveOps;
  noteLeaveOps = function (id, cids) {
    return leave0.apply(this, arguments).concat(cplOffOps([id], cids));
  };
  var off0 = offPlaceOps;
  offPlaceOps = function (id, cids) {
    return off0.apply(this, arguments).concat(cplOffOps([id], cids));
  };
  var list0 = itemListOps;
  itemListOps = function (ids, cid) {
    return list0.apply(this, arguments).concat(cplOffOps(ids, [cid]));
  };
  /* a copy of several notes starts beside the place this page shows, not the board's */
  var copy0 = cvCopyRec;
  cvCopyRec = function (r, c, dx, dy) {
    var l = r && r.type === 'note' && cplRec(cplPage(c), r.id);
    if (!l) return copy0.apply(this, arguments);
    return copy0(r, c, dx + l.x - (r.x || 0), dy + l.y - (r.y || 0));
  };
  var size0 = resizeTo;
  resizeTo = function (id, c, r, edge) {
    var pid = cplPage(c),
      b = pid && boxOf(id, c);
    /* a note that takes in or lets go of pieces is one change of its own (89zzyk) */
    if (!b || !cplMine(b.kind) || nkFramePlan(b, r, c)) return size0.apply(this, arguments);
    return runOps(cplSizeOps(pid, b, c, r, edge), 'Resize').then(function () {
      bev('You resized ' + (b.kind === 'note' ? 'a note (note ' + id + ')' : nameCode(b.o)));
    });
  };
}
/* a resize: the place goes to the page, the size stays the element's. Only the sides dragged change. */
function cplSizeOps(pid, b, c, r, edge) {
  var id = b.o.id,
    f = {};
  if (/[lr]/.test(edge)) f.w = Math.round(r.w);
  if (/[tb]/.test(edge)) f.h = Math.round(r.h);
  if (b.kind === 'note' && nkRoom(b.o)) f = nkSize(b, r, edge);
  var ops = [cplOp(pid, id, r)],
    rec = b.kind === 'note' ? recNow('boardels', id) : layOf(id, c);
  if (!Object.keys(f).length) return ops;
  if (rec) return ops.concat(opUpd(b.kind === 'note' ? 'boardels' : 'layout', rec, f));
  /* an element the board has only placed for now (S.tmpPos) gets its record, at the board's own place */
  var at = cplBoxOf(id, c);
  return ops.concat(
    opNew(
      'layout',
      T.id,
      lkey(id, c),
      Object.assign({ topic: T.id, item: id, container: c.cid, x: at.x, y: at.y, by: 'you' }, f),
    ),
  );
}
/* ---------- leaving a board: its places on that board's pages go too ---------- */
/* They go in the same change. Adding it back puts it where it is dropped, and one Undo brings the places back. */
function cplOffOps(ids, cids) {
  var out = [];
  (PG || []).forEach(function (pg) {
    var home = pcHome(pg);
    if (!home || cids.indexOf(home.id) < 0) return;
    ids.forEach(function (id) {
      var l = layoutOf(pg.id, 'canvas', id);
      if (l && typeof l.x === 'number' && cplOnce(l.id)) out.push({ k: 'lyt', o: l });
    });
  });
  return out.length ? dropOps(out) : [];
}
/* One way off a board can call two of the wrapped helpers for one note, in one go. So a drop is given only once
   until the code that builds the change has finished. */
function cplOnce(id) {
  if (!CPL.gave) {
    CPL.gave = {};
    Promise.resolve().then(function () {
      CPL.gave = null;
    });
  }
  if (CPL.gave[id]) return false;
  return (CPL.gave[id] = 1);
}
Promise.resolve().then(cplLater);
/* the place the store holds for a box on the page shown now, whatever this screen shows meanwhile: for tests */
var cplRead = boxOf;
function cplPlace(id) {
  var pg = S.page && pageById(S.page),
    home = pg && pcHome(pg),
    b = cplRead(id, home ? { cid: home.id, filter: home.filter || {} } : MAIN);
  return b ? [b.x, b.y] : null;
}
if (window.__calls && window.__store)
  window.__cpl = { cfg: CPL, page: cplPage, rec: cplRec, op: cplOp, place: cplPlace, redraw: render };
