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
      opUpd('boardels', recNow('boardels', id), { w: f.w, h: f.h }),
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
/* takes a note off one canvas. It stays on the others. */
function noteOffOps(id, c) {
  var n = cvRec(id),
    away = layOf(id, c);
  if (!inC(n, c)) return away ? dropOps([{ k: 'lay', o: away }]) : [];
  var next = noteLays(id)[0];
  return next ? noteRehomeOps(n, next) : [];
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
  uiMenuClose();
  return elRun(
    function () {
      return noteOffOps(id, c);
    },
    'Remove from this canvas',
    'Removed from this canvas. The note stays on its other pages.',
  )
    .then(function () {
      S.sel = '';
      S.multi = [];
      bev('You removed a note from canvas "' + cName(c.cid) + '" (note ' + id + ')');
      render();
    })
    .catch(handleErr);
}
/* the note, its links and every place it has, as one change with one Undo */
function noteDeleteAll(id) {
  uiMenuClose();
  return elRun(
    function () {
      return EL.filter(function (e) {
        return e.type === 'link' && (e.from === id || e.to === id);
      })
        .map(elDel)
        .concat(
          dropOps(
            noteLays(id).map(function (l) {
              return { k: 'lay', o: l };
            }),
          ),
          [elDel(cvRec(id))],
        );
    },
    'Delete everywhere',
    'Note deleted everywhere.',
  )
    .then(function () {
      S.sel = '';
      S.multi = [];
      bev('You deleted a note everywhere');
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
  /* the Delete key takes a note off this canvas while it is on another one, as it does with an item */
  var del0 = uiDelete;
  uiDelete = function (id) {
    var bd = uiBoard(),
      n = cvRec(id);
    if (!bd || !n || n.type !== 'note' || notePlaces(id) < 2) return del0.apply(this, arguments);
    return noteOff(id, bd.c);
  };
  var acts0 = uiActs;
  uiActs = function (id, c) {
    var A = acts0.apply(this, arguments),
      n = cvRec(id);
    if (!n || n.type !== 'note' || notePlaces(id) < 2 || !A.del) return A;
    A.del = uiAct('delete', 'Remove from this canvas', function () {
      noteOff(id, c);
    });
    A.extra = (A.extra || []).concat([
      uiAct(
        'delete',
        'Delete everywhere',
        function () {
          uiMenuClose();
          askConfirm(
            'Delete everywhere',
            'Delete "' +
              trunc(brLine(n.text), 80) +
              '" from the ' +
              notePlaces(id) +
              ' canvases it is on, with its links?',
            'Delete',
            function () {
              return noteDeleteAll(id);
            },
          );
        },
        { danger: true },
      ),
    ]);
    return A;
  };
})();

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
