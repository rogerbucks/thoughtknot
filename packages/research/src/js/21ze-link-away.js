/* ---------- links that leave their workspace (spec/55) ----------
 Link columns stay inside one workspace. When rows are copied or moved to another one, the links between rows that go
 together go with them. A column whose table stays behind becomes text, with the names it showed. */

/* the ops of a copy or a move to workspace tid, with every link that would leave it turned into words */
function tlStay(ops, tid) {
  var here = {},
    lost = {},
    up = {};
  ops.forEach(function (op) {
    if (!op.set) return;
    here[gwPathRec(op.set).id] = 1;
    /* a row's table is its parent field, or the contains link that goes with it (21zc) */
    if (op.data && op.data.in) (up[ctnPart(op.data)] = up[ctnPart(op.data)] || []).push(op.data.in);
  });
  var inside = function (id) {
    return here[id] || (partRec(id) || {}).topic === tid;
  };
  ops.forEach(function (op) {
    var t = op.set && op.data && op.data.table;
    if (!t || !Array.isArray(t.cols)) return;
    var cut = {};
    t.cols.forEach(function (c) {
      if (c.to && !inside(c.to)) cut[c.id] = 1;
    });
    if (!Object.keys(cut).length) return;
    lost[gwPathRec(op.set).id] = cut;
    op.data.table = Object.assign({}, t, {
      cols: t.cols.map(function (c) {
        return cut[c.id] ? { id: c.id, label: c.label, type: 'text' } : c;
      }),
    });
  });
  ops.forEach(function (op) {
    var d = op.set && op.data;
    if (!d || !d.cells) return;
    var cut = Object.assign.apply(
        null,
        [{}].concat(
          (up[gwPathRec(op.set).id] || [d.parent]).map(function (t) {
            return lost[t] || {};
          }),
        ),
      ),
      cells = Object.assign({}, d.cells);
    Object.keys(cells).forEach(function (k) {
      if (!Array.isArray(cells[k])) return;
      if (cut[k]) cells[k] = tlNames(cells[k]).join('; ').slice(0, 2000);
      else cells[k] = cells[k].filter(inside);
    });
    d.cells = cells;
  });
  return ops;
}
var tlUseOps0 = tplUseOps;
tplUseOps = function (t, target) {
  var made = tlUseOps0.apply(this, arguments);
  tlStay(made.ops, target.topic);
  return made;
};
var tlMoveOps0 = moveOps;
moveOps = function (list, fromT, toT) {
  var ops = tlMoveOps0.apply(this, arguments);
  return fromT === toT ? ops : tlStay(ops, toT);
};
