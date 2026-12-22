/* ---------- roll-ups (spec/36) ----------
 A parent shows what its parts add up to. It counts its parts, the ticked ones and the ones not yet official.
 A table adds a totals row. Number columns add up and percent columns average, over the rows that have a value.
 The totals row is a table footer, never a data row, so it never moves with the rows.
 Confirming a parent whose parts are not all official says so, and still leaves each part as it is. */
function elmRollup(id) {
  var kids = elmKids(id).map(partRec).filter(Boolean),
    out = { parts: kids.length, ticked: 0, open: 0, cols: {} };
  kids.forEach(function (k) {
    if (k.done === true) out.ticked++;
    if (recNow('items', k.id) && k.status !== 'official') out.open++;
  });
  tblCols(id).forEach(function (c) {
    if (c.type !== 'number' && c.type !== 'percent') return;
    var vals = kids
      .map(function (k) {
        return (k.cells || {})[c.id];
      })
      .filter(function (v) {
        return typeof v === 'number' && isFinite(v);
      });
    var sum = vals.reduce(function (a, b) {
      return a + b;
    }, 0);
    out.cols[c.id] = {
      n: vals.length,
      sum: sum,
      avg: vals.length ? sum / vals.length : null,
      show: c.type === 'percent' ? 'avg' : 'sum',
    };
  });
  return out;
}
/* one plain line for a parent, such as "5 parts · 2 ticked · 3 not official" */
function elmRollupText(id) {
  var r = elmRollup(id);
  if (!r.parts) return '';
  var bits = [r.parts + (r.parts === 1 ? ' part' : ' parts')];
  if (r.ticked) bits.push(r.ticked + ' ticked');
  if (r.open) bits.push(r.open + ' not official');
  return bits.join(' \u00b7 ');
}
function rlNum(v) {
  return Math.round(v * 100) / 100 + '';
}
/* the totals row under a table, when it has number or percent columns */
function tblFoot(id) {
  var t = tblOf(id),
    cols = tblCols(id),
    r = elmRollup(id);
  if (
    !cols.some(function (c) {
      return r.cols[c.id];
    })
  )
    return null;
  var cells = cols.map(function (c, i) {
    var x = r.cols[c.id];
    if (i === 0) return h('th', { scope: 'row', text: x ? 'Total ' + rlNum(x.sum) : 'Totals' });
    if (!x || !x.n) return h('td', { text: '' });
    return h('td', { text: x.show === 'avg' ? 'Average ' + rlNum(x.avg) : 'Total ' + rlNum(x.sum) });
  });
  return h('tfoot', { 'data-hcol': t && t.table.hcol ? '1' : '' }, h('tr', null, cells));
}
var rlGrid = tblGrid;
tblGrid = function (id) {
  var g = rlGrid.apply(this, arguments),
    f = tblFoot(id),
    line = elmRollupText(id);
  if (f) g.append(f);
  if (line) g.caption.append(h('span', { class: 'tkRollup', text: ' (' + line + ')' }));
  return g;
};
/* a Confirm on a parent says how many parts are still not official */
gw.guard(function (w) {
  if (w.kind === 'del' || w.c !== 'items' || !w.data || w.data.status !== 'official') return;
  var n = elmRollup(w.id).open;
  if (n)
    setTimeout(function () {
      toast(
        'Confirmed. ' +
          n +
          (n === 1 ? ' part is' : ' parts are') +
          ' not official yet: each part needs its own Confirm.',
      );
    }, 0);
});

if (window.__calls && window.__store) window.__rollup = { of: elmRollup, text: elmRollupText };
