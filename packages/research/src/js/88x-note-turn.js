/* Changes to a note's words or pieces take turns (spec/56). Each is worked out from the whole note. So one that starts
   from a copy without the change before it would take that change back. The next one waits until the store has sent the
   last one back. When that takes too long, it is refused and nothing is written, so nothing is lost. */
var NKT = { sent: {} };

/* the notes whose last change has not come back yet: {path: {id, rev, at}}, with the copy that change started from */
function nkPending() {
  return Object.keys(NKT.sent).filter(function (path) {
    var k = NKT.sent[path],
      n = recNow('boardels', k.id);
    if (n && n.rev === k.rev && n.updatedAt === k.at) return true;
    delete NKT.sent[path];
    return false;
  });
}
/* waits for them */
function nkArrive() {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      if (nkPending().length && now() - t0 < CVM.wait) setTimeout(look, 30);
      else ok();
    })();
  });
}
/* and then lists what is stored now, also when nothing is drawn meanwhile */
function nkCaughtUp() {
  return nkArrive().then(function () {
    wsLists(T && T.id);
  });
}
/* notes what these steps change, or refuses them. Returns the paths they changed. */
function nkTurn(ops) {
  var late = nkPending(),
    mine = ops.filter(function (o) {
      return o.upd && /\/boardels\/[^/]+$/.test(o.upd) && ('text' in o.data || 'body' in o.data);
    });
  mine.forEach(function (o) {
    if (late.indexOf(o.upd) >= 0) throw new Error('The last change to this note is still being saved. Try again.');
  });
  return mine.map(function (o) {
    var id = o.upd.split('/').pop(),
      n = recNow('boardels', id) || {};
    NKT.sent[o.upd] = { id: id, rev: n.rev, at: n.updatedAt };
    return o.upd;
  });
}
function nkTurnOver(paths) {
  paths.forEach(function (path) {
    delete NKT.sent[path];
  });
}
(function () {
  var run = elRun,
    undo = undoOps;
  elRun = function (build, label, msg) {
    var me = this,
      go = function () {
        var mine = [];
        return run
          .call(
            me,
            function () {
              var ops = nkFold(build());
              mine = nkTurn(ops);
              return ops;
            },
            label,
            msg,
          )
          .then(
            function (log) {
              /* seen as soon as it is back, so a copy that is put back later is not taken for the old one */
              if (mine.length) nkArrive();
              return log;
            },
            function (e) {
              nkTurnOver(mine);
              throw e;
            },
          );
      };
    return nkPending().length ? nkCaughtUp().then(go) : go();
  };
  /* Undo puts the copy from before back, so there is nothing left to wait for */
  undoOps = function (log) {
    nkTurnOver(
      (log || []).map(function (o) {
        return o.upd || '';
      }),
    );
    return undo.apply(this, arguments);
  };
})();
/* the mock runtime's scenarios hold drawing back, as a stroke under way does */
if (window.__calls && window.__store)
  window.__draw = function (on) {
    S.dragging = !on;
    if (on) draw();
  };
