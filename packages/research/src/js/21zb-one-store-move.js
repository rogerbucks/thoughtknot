/* ---------- the move into one store, and the way back (spec/36, step 3, stage 2). ---------- */
/* It runs only when the person asks, once every collection has loaded, after a full backup. It is one journaled change.
 Counts of what the person sees are taken before and after; any difference undoes it at once.
 The reverse step puts each kind-less element back among the notes in the same way. */
var ONEM = { wait: 8000 };
function oneLoaded() {
  return Object.keys(COLL).every(function (k) {
    return !SH.raw || !!S.loaded[k];
  });
}
/* what the person sees of a workspace: none of it may change */
function oneCounts(tid) {
  var n = function (a, f) {
    return (a || []).filter(function (o) {
      return o.topic === tid && (!f || f(o));
    }).length;
  };
  return [
    n(S.els, function (o) {
      return o.type === 'note';
    }),
    n(S.items),
    n(S.els, function (o) {
      return o.type === 'link';
    }),
    n(S.rels),
    n(S.cms),
    n(S.lay),
    n(S.lyt),
    n(S.pgs),
  ].join();
}
/* the raw records of tid's notes in one store home: where they live now */
function oneRaw(tid, k, f) {
  var out = [];
  [SH.p, SH.s].forEach(function (src, i) {
    ((src && src[k]) || []).forEach(function (o) {
      if (o.topic === tid && f(o)) out.push(Object.assign({}, o, { _home: i ? 's' : 'p' }));
    });
  });
  return out;
}
/* Each record keeps every field; only where it is stored changes. The copy is written and read back before the old
   record goes. The workspace counts as not moved while the records shift, so 21za keeps each path as written. So
   the flag changes last on the way in, and first on the way out. */
function oneShiftOps(list, from, to) {
  var ops = [];
  list.forEach(function (o) {
    var a = storePath(from, o._home) + '/' + o.id,
      b = storePath(to, o._home) + '/' + o.id,
      d = bare(o);
    ONE.real[b] = 1;
    ops.push({ set: b, data: d, undo: { del: b }, check: true });
    ops.push({ del: a, undo: { set: a, data: d } });
  });
  return ops;
}
function oneMoveOps(tid) {
  var notes = oneRaw(tid, 'els', function (o) {
    return o.type === 'note';
  });
  return notes.length ? oneShiftOps(notes, 'boardels', 'items') : [];
}
function oneBackOps(tid) {
  return oneShiftOps(oneRaw(tid, 'items', oneIsNote), 'items', 'boardels');
}
/* true once the screen shows the change landed, or false after a while */
function oneSettled(test) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      if (test()) ok(true);
      else if (now() - t0 > ONEM.wait) ok(false);
      else setTimeout(look, 50);
    })();
  });
}
/* back = false moves the notes in; true takes them out again. Resolves to the number of notes it moved.
   A change whose counts do not match is reversed at once by the opposite step, not by Undo. Undo reads the lists the
   views see, where a moved note is not an item. */
function oneRun(tid, back) {
  back = !!back;
  if (!oneLoaded()) return Promise.reject(new Error('Wait until everything has loaded, then try again.'));
  if (!oneTopic(tid)) return Promise.reject(new Error('Open the workspace first.'));
  var before = oneCounts(tid);
  return (typeof bkSnapshot === 'function' ? bkSnapshot(false) : Promise.resolve())
    .then(
      function () {
        return oneApply(tid, back);
      },
      function () {
        throw new Error('The backup did not finish, so nothing was moved.');
      },
    )
    .then(function (moved) {
      return oneSettled(function () {
        return oneDone(tid, back) && oneCounts(tid) === before;
      }).then(function (ok) {
        ONEM.last = {
          before: before,
          after: oneCounts(tid),
          left: oneLeft(tid, back),
          flag: !!(oneTopic(tid) || {}).oneStore,
        };
        if (ok) return moved;
        return oneApply(tid, !back).then(function () {
          throw new Error('The counts did not match after the change, so it was put back. Nothing was lost.');
        });
      });
    });
}
function oneTopic(tid) {
  return (S.topics || []).find(function (x) {
    return x.id === tid;
  });
}
function oneLeft(tid, back) {
  return back
    ? oneRaw(tid, 'items', oneIsNote).length
    : oneRaw(tid, 'els', function (o) {
        return o.type === 'note';
      }).length;
}
function oneDone(tid, back) {
  var t = oneTopic(tid);
  return !oneLeft(tid, back) && !!t && !!t.oneStore === !back;
}
/* one journaled change; the canvas's own Undo never counts it as a step */
function oneApply(tid, back) {
  back = !!back;
  var t = oneTopic(tid),
    ops = back ? oneBackOps(tid) : oneMoveOps(tid),
    flag = t && !!t.oneStore === back ? [opUpd('topics', t, { oneStore: !back })] : [];
  var shifts = ops.length;
  ops = back ? flag.concat(ops) : ops.concat(flag);
  if (!ops.length) return Promise.resolve(0);
  var off = typeof CVU !== 'undefined' && CVU.off;
  if (typeof CVU !== 'undefined') CVU.off = true;
  return runOps(ops, back ? 'Keep notes apart from items again' : 'Keep notes with items').then(
    function () {
      if (typeof CVU !== 'undefined') CVU.off = off;
      ONE.real = {};
      return shifts / 2;
    },
    function (e) {
      if (typeof CVU !== 'undefined') CVU.off = off;
      ONE.real = {};
      throw e;
    },
  );
}
if (window.__calls && window.__store)
  window.__onem = {
    topic: oneTopic,
    apply: oneApply,
    counts: oneCounts,
    run: oneRun,
    moveOps: oneMoveOps,
    backOps: oneBackOps,
    cfg: ONEM,
  };
