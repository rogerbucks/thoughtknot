/* One note on several canvases (spec/41). A note has a home canvas, where it was made. A layout record that names the
   note gives it a place on another canvas, as it does for an item. The words, size and links are the note's own, so
   they are the same everywhere. Only its place differs. */

/* the places a note has besides its home, oldest first */
function noteLays(id) {
  return LY.filter(function (l) {
    return l.item === id;
  });
}
/* on how many canvases a note is */
function notePlaces(id) {
  return 1 + noteLays(id).length;
}
/* true when a canvas shows a note whose home is another canvas */
function noteAway(id, c) {
  var n = cvRec(id);
  return !!n && n.type === 'note' && !inC(n, c) && !!layOf(id, c);
}
/* a resize away from home: the size is the note's, the place is this canvas's */
function noteAwaySize(id, c, f) {
  return runOps(
    [
      opUpd('boardels', recNow('boardels', id), f.body ? { body: f.body } : { w: f.w, h: f.h }),
      opUpd('layout', layOf(id, c), { x: f.x, y: f.y, by: 'you' }),
    ],
    'Resize note',
  ).then(function () {
    bev('You resized a note (note ' + id + ')');
  });
}
/* the note's home moves to another canvas it is on, so nothing is lost when it leaves the first one */
function noteRehomeOps(n, l) {
  return [opUpd('boardels', n, { container: l.container || 'main', x: l.x || 0, y: l.y || 0 })].concat(
    dropOps([{ k: 'lay', o: l }]),
  );
}
/* Takes a note off the canvases named. A canvas that is left becomes its home. When none is left, its home becomes the
   Main canvas, which no page shows, so the note stays in the workspace and in the panel. `taken` lists the boxes on the
   Main canvas, so that several notes that leave together do not land on each other. */
function noteLeaveOps(id, cids, taken) {
  var n = cvRec(id),
    here = function (cid) {
      return cids.indexOf(cid || 'main') >= 0;
    },
    lays = noteLays(id),
    drop = lays.filter(function (l) {
      return here(l.container);
    }),
    next = lays.find(function (l) {
      return !here(l.container);
    }),
    ops = dropOps(
      drop.map(function (l) {
        return { k: 'lay', o: l };
      }),
    );
  if (!here(n.container)) return ops;
  if (next) return ops.concat(noteRehomeOps(n, next));
  taken = taken || allBoxes(null, MAIN);
  var p = freeSlot(taken, null);
  taken.push({ x: p.x, y: p.y, w: noteW(n), h: noteBoxH(n) });
  return ops.concat([opUpd('boardels', n, { container: 'main', x: p.x, y: p.y })]);
}
/* a group forgets the boxes that leave its canvas; a group with nothing left goes too */
function groupLeaveOps(ids, cids) {
  var gone = {},
    left = {},
    more = true,
    all = EL.filter(function (g) {
      return g.type === 'group' && cids.indexOf(g.container || 'main') >= 0;
    });
  ids.forEach(function (id) {
    gone[id] = 1;
  });
  while (more) {
    more = false;
    all.forEach(function (g) {
      if (gone[g.id]) return;
      var was = left[g.id] || g.members || [],
        now_ = was.filter(function (m) {
          return !gone[m];
        });
      if (now_.length === was.length) return;
      left[g.id] = now_;
      if (!now_.length) gone[g.id] = more = true;
    });
  }
  return all
    .filter(function (g) {
      return left[g.id];
    })
    .map(function (g) {
      return left[g.id].length ? opUpd('boardels', g, { members: left[g.id] }) : elDel(g);
    });
}
/* the canvases an action on `c` is about: every canvas of the open page that holds the element, or just `c` */
function offCids(id, c) {
  var pg = uiPage(),
    on = ((pg && pg.containers) || []).filter(function (cid) {
      var x = cById(cid);
      if (!x || x.kind !== 'board') return false;
      if (cvRec(id)) return noteOn(cvRec(id), { cid: cid });
      return itemsIn({ cid: cid, filter: x.filter || {} }).some(function (i) {
        return i.id === id;
      });
    });
  return on.length && (!c || on.indexOf(c.cid) >= 0) ? on : c ? [c.cid] : [];
}
/* Where an element was on this page's canvas, kept as a layout record so that adding it back puts it there again. */
function offPlaceOps(id, cids) {
  var pg = uiPage(),
    cid = cids[0],
    b = pg && cid && boxOf(id, { cid: cid });
  if (!b) return [];
  var old = layoutOf(pg.id, 'off', id),
    f = { cid: cid, x: Math.round(b.x), y: Math.round(b.y) };
  if (old) return [opUpd('layouts', old, f)];
  var el = { c: itemById(id) ? 'items' : 'boardels', id: id };
  return [
    opNew(
      'layouts',
      T.id,
      lytId(pg.id, 'off', id),
      Object.assign({ topic: T.id, page: pg.id, view: 'off', el: el, by: 'you' }, f),
    ),
  ];
}
/* that place, while nothing else has taken it */
function offPlace(id, c) {
  var pg = uiPage(),
    r = pg && layoutOf(pg.id, 'off', id);
  if (!r || r.cid !== c.cid) return null;
  var n = cvRec(id),
    z = n ? { w: noteW(n), h: noteBoxH(n) } : itemSize({}),
    hit = allBoxes(id, c).some(function (b) {
      return b.kind !== 'group' && r.x < b.x + b.w && r.x + z.w > b.x && r.y < b.y + b.h && r.y + z.h > b.y;
    });
  return hit ? null : { x: r.x, y: r.y };
}
/* what takes a note off a canvas, or off a list of canvases, with its place in any group there */
function noteOffOps(id, c) {
  var cids = Array.isArray(c) ? c : [c.cid];
  return noteLeaveOps(id, cids).concat(groupLeaveOps([id], cids), offPlaceOps(id, cids));
}
/* True when Delete takes a note off this canvas and keeps it. Three notes are deleted instead: an empty one, one on the
   Main canvas alone, and one in the Inbox. They leave nothing to keep, or have no page to leave. */
function noteCanLeave(id, c) {
  var n = cvRec(id);
  if (!n || n.type !== 'note' || !c || (UI.scratch && T && UI.scratch.is(T.id))) return false;
  return notePlaces(id) > 1 || (c.cid !== 'main' && !!String(n.text || '').trim());
}
function offLabel() {
  return uiPage() ? 'Remove from this page' : 'Remove from this canvas';
}
/* before a canvas is deleted: its notes that are on another canvas too move their home there */
function noteKeepOps(cid) {
  var ops = [];
  EL.forEach(function (n) {
    if (n.type !== 'note' || n.container !== cid) return;
    var next = noteLays(n.id).find(function (l) {
      var to = l.container || 'main';
      return to !== cid && !!cById(to);
    });
    if (next) ops = ops.concat(noteRehomeOps(n, next));
  });
  return ops;
}
function noteOff(id, c) {
  var cids = offCids(id, c),
    page = !!uiPage();
  uiMenuClose();
  return elRun(
    function () {
      return noteOffOps(id, cids);
    },
    offLabel(),
    'Taken off this ' + (page ? 'page' : 'canvas') + '. It stays in Pages and notes.',
  )
    .then(function () {
      S.sel = '';
      S.multi = [];
      bev('You removed a note from ' + cids.map(cName).join(', ') + ' (note ' + id + ')');
      render();
    })
    .catch(handleErr);
}
(function () {
  /* a note deleted by any other way takes its places with it */
  gw.cascade('boardels', function (id) {
    return noteLays(id)
      .filter(function () {
        return !recNow('items', id);
      })
      .map(function (l) {
        return ['layout', l.id];
      });
  });
  /* Delete takes a note or an item off the page and keeps it. Deleting for good is in the panel (89zw). */
  var del0 = uiDelete;
  uiDelete = function (id) {
    var bd = uiBoard(),
      n = cvRec(id),
      cids = offCids(id, bd && bd.c);
    if (!itemById(id) && !(n && n.type === 'note')) return del0.apply(this, arguments);
    if (!cids.length) toast('It is not on this page. To delete it, open Pages and notes.');
    else if (itemById(id)) return offItem(id, { cid: cids[0], filter: (cById(cids[0]) || {}).filter || {} });
    else if (noteCanLeave(id, { cid: cids[0] })) return noteOff(id, { cid: cids[0] });
    else return del0.apply(this, arguments);
    return Promise.resolve();
  };
  var acts0 = uiActs;
  uiActs = function (id, c) {
    var A = acts0.apply(this, arguments);
    if (itemById(id) ? itemCanLeave(id, c) : noteCanLeave(id, c))
      A.del = uiAct(
        'delete',
        offLabel(),
        function () {
          uiDelete(id);
        },
        { key: 'Delete' },
      );
    return A;
  };
})();
/* An item brought here by hand loses its place. One that a filter or its note shows here is listed as taken off. */
function itemCanLeave(id, c) {
  return !!c && c.cid !== 'main' && !c.view && !!itemById(id) && !!recNow('containers', c.cid);
}
function itemListOps(ids, cid) {
  var r = recNow('containers', cid);
  return [opUpd('containers', r, { hidden: (r.hidden || []).concat(ids) })];
}
function offItem(id, c) {
  uiMenuClose();
  if (plfOwnBoard(id, c)) return plfRemove(id, c);
  if (!itemCanLeave(id, c)) {
    toast('Every item is on this canvas, so it stays. To delete it, open Pages and notes.');
    return Promise.resolve();
  }
  return elRun(
    function () {
      return itemListOps([id], c.cid);
    },
    offLabel(),
    'Taken off this ' + (uiPage() ? 'page' : 'canvas') + '. It stays in Pages and notes.',
  )
    .then(function () {
      S.sel = '';
      bev('You removed ' + nameCode(itemById(id)) + ' from canvas "' + cName(c.cid) + '"');
      render();
    })
    .catch(handleErr);
}

/* the mock runtime's scenarios reach what sharing, splitting and the orphan list make of such a note */
if (window.__calls && window.__store)
  window.__many = {
    orphans: orFind,
    share: function (page) {
      return partDocs('page', page);
    },
    split: function (page) {
      return splitPlan({ pages: [page], containers: [], items: [], notes: [] }, {});
    },
    drop: function (cid) {
      return orDelOps([{ k: 'cns', o: cById(cid) }]);
    },
  };
