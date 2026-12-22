/* Canvas, Undo and Redo, part 1 of 2 (spec/40). It turns a kept change back, or makes it again, on top of what is
   there now. The steps, the keys and the buttons are in part 2. */
/* ---------- is it still as the step left it? ---------- */
var CV_META = { rev: 1, updatedAt: 1, _home: 1, id: 1 };
function cvSame(a, b) {
  return (a == null && b == null) || JSON.stringify(a) === JSON.stringify(b);
}
/* the fields two versions of a record differ in */
function cvDiff(a, b) {
  return Object.keys(Object.assign({}, a, b)).filter(function (k) {
    return !CV_META[k] && !cvSame(a[k], b[k]);
  });
}
function cvBefore(op) {
  return (op.undo && op.undo.set && op.undo.data) || null;
}
function cvAfter(op) {
  if (op.del) return null;
  return op.upd ? Object.assign({}, cvBefore(op), op.data) : op.data;
}
/* One write of a step, taken from one version to the other. It touches only the fields the step changed, so a later
   change to another field stays. A record goes only when nothing in it changed since. Null when someone else changed the same field, or the record is not as expected. */
function cvTurn(op, from, to) {
  var path = cvOpPath(op),
    p = binPathParts(path),
    cur = p && recNow(p.c, p.id);
  if (!p || !!cur !== !!from) return null;
  if (!cur) return { set: path, data: Object.assign({}, to) };
  var now_ = bare(cur),
    keys = to ? cvDiff(from, to) : p.c === 'layout' ? ['x', 'y', 'container'] : cvDiff(from, now_);
  if (
    !keys.every(function (k) {
      return cvSame(now_[k], from[k]);
    })
  )
    return null;
  if (!to) return { del: path, old: now_ };
  keys.forEach(function (k) {
    if (to[k] === undefined) delete now_[k];
    else now_[k] = to[k];
  });
  return { set: path, data: now_, old: bare(cur) };
}
/* the recycle bin's copies follow their records by themselves */
function cvReal(ops) {
  return ops.filter(function (op) {
    var p = binPathParts(cvOpPath(op));
    return p && p.c !== 'bin';
  });
}
/* the log of a part, made ready to undo on top of what is there now; null when it cannot be */
function cvBackLog(part) {
  var ok = true,
    out = part.log.map(function (op) {
      var p = binPathParts(cvOpPath(op));
      if (!p || p.c === 'bin') return op;
      var t = cvTurn(op, cvAfter(op), cvBefore(op));
      if (!t) {
        ok = false;
        return op;
      }
      return Object.assign({}, op, { undo: t.del ? { del: t.del } : { set: t.set, data: t.data } });
    });
  return ok ? out : null;
}
/* the writes that make a part again; null when it cannot be */
function cvAgainOps(part) {
  var ok = true,
    out = cvReal(part.ops).map(function (op) {
      var t = cvTurn(op, cvBefore(op), cvAfter(op));
      if (!t) {
        ok = false;
        return op;
      }
      var undo = t.old ? { set: cvOpPath(op), data: t.old } : { del: cvOpPath(op) };
      return t.del ? { del: t.del, undo: undo } : { set: t.set, data: t.data, undo: undo };
    });
  return ok ? out : null;
}
/* what make() gives once this screen has the last save, or null if it never fits */
function cvReady(make) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      var r = make();
      if (r || now() - t0 > CVU.wait) ok(r);
      else setTimeout(look, 40);
    })();
  });
}
