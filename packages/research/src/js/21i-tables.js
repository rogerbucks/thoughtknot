/* ---------- tables: an element whose parts are its rows (spec/36) ----------
 A table is a note or item with typed columns. Each row is one of its parts, so a row is an element of its own,
 with its own trust label, comments and history. A row keeps its values in cells, one per column.
 The header row names the columns and is always on. The header column is optional: when on, each row's first
 cell names that row. Both are real table headers, so screen readers announce them (WCAG 2.2 SC 1.3.1).
 Columns use the field types of kinds. Merged cells and formulas are left out on purpose. */
var TBL = { maxCols: 50, maxRows: 500 };

function tblOf(id) {
  var r = partRec(id);
  return r && r.table ? r : null;
}
function tblCols(id) {
  var t = tblOf(id);
  return (t && t.table.cols) || [];
}
function tblRows(id) {
  return elmKids(id).map(function (k) {
    var r = partRec(k) || {};
    return { id: k, cells: r.cells || {}, status: r.status || '' };
  });
}
function tblType(t) {
  return FTYPES.some(function (x) {
    return x[0] === t;
  });
}
/* the column list a table may hold */
function tblCheckCols(tb) {
  if (!tb || typeof tb !== 'object' || !Array.isArray(tb.cols))
    throw IntegrityError('A table needs a list of columns.');
  if (!tb.cols.length || tb.cols.length > TBL.maxCols)
    throw IntegrityError('A table has 1 to ' + TBL.maxCols + ' columns.');
  var seen = {};
  tb.cols.forEach(function (c) {
    if (!c || !/^c[0-9a-z]{1,12}$/.test(c.id || '') || seen[c.id])
      throw IntegrityError('Each column needs its own id.');
    seen[c.id] = 1;
    if (typeof c.label !== 'string' || !c.label.trim() || c.label.length > 80)
      throw IntegrityError('Each column needs a name of up to 80 characters.');
    if (!tblType(c.type)) throw IntegrityError('A column type must be one of the field types.');
    if (c.type === 'select' && (!Array.isArray(c.options) || !c.options.length))
      throw IntegrityError('A choice column needs its choices.');
    if ('to' in c && (c.type !== 'item' || typeof c.to !== 'string' || !c.to))
      throw IntegrityError('A link column names the table it links to.');
  });
}
/* one cell value, by its column's type; empty is always allowed */
function tblCheckCell(col, v) {
  if (v === '' || v == null) return;
  var bad = function () {
    throw IntegrityError('"' + col.label + '" needs ' + col.type + ' values.');
  };
  if (col.type === 'number' && (typeof v !== 'number' || !isFinite(v))) bad();
  if (col.type === 'percent' && (typeof v !== 'number' || v < 0 || v > 100)) bad();
  if (col.type === 'bool' && typeof v !== 'boolean') bad();
  if (col.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) bad();
  if (col.type === 'select' && (col.options || []).indexOf(v) < 0) bad();
  if (col.to) return tlCheckCell(col, v);
  if (/^(text|item)$/.test(col.type) && (typeof v !== 'string' || v.length > 2000)) bad();
  if (col.type === 'long' && (typeof v !== 'string' || v.length > 20000)) bad();
}
function tblCheck(w) {
  if (w.kind === 'del' || (w.c !== 'items' && w.c !== 'boardels')) return;
  var d = w.data || {};
  if (d.table) tblCheckCols(d.table);
  if (!('cells' in d) || d.cells == null) return;
  if (typeof d.cells !== 'object' || Array.isArray(d.cells)) throw IntegrityError('Cells must be a set of values.');
  var me = Object.assign({}, recNow(w.c, w.id) || {}, d),
    links = ctnOn(me.topic),
    t = tblOf(links ? elmParent(w.id) : me.parent);
  if (!t) throw IntegrityError('Only a row of a table has cells.');
  var cols = {};
  t.table.cols.forEach(function (c) {
    cols[c.id] = c;
  });
  Object.keys(d.cells).forEach(function (k) {
    if (!cols[k]) throw IntegrityError('That table has no column ' + k + '.');
    tblCheckCell(cols[k], d.cells[k]);
  });
  /* with contains links, the link's own check counts the rows (21zc) */
  if (!links && !recNow(w.c, w.id) && elmKids(me.parent).length >= TBL.maxRows)
    throw IntegrityError('A table holds up to ' + TBL.maxRows + ' rows. Use a Live list for more.');
}
gw.guard(tblCheck);

/* ---------- changes, each one step with Undo ---------- */
var TBL_HOW = { by: 'you', why: 'Table' };
function tblColl(id) {
  return recNow('items', id) ? 'items' : 'boardels';
}
function tblNewCol(cols, label, type, options) {
  var n = cols.length + 1;
  while (
    cols.some(function (c) {
      return c.id === 'c' + n;
    })
  )
    n++;
  var c = { id: 'c' + n, label: String(label || 'Column ' + n).slice(0, 80), type: type || 'text' };
  if (type === 'select') c.options = (options || []).map(String);
  return c;
}
/* turn an element into a table; its existing parts become rows with empty cells */
function tblMake(id, labels, hcol) {
  var cols = [];
  (labels && labels.length ? labels : ['Name', 'Notes']).forEach(function (l) {
    cols.push(tblNewCol(cols, l, 'text'));
  });
  return gw.patch(tblColl(id), id, { table: { cols: cols, hcol: hcol !== false } }, TBL_HOW);
}
function tblSetTable(id, f) {
  var t = tblOf(id);
  if (!t) return Promise.reject(new Error('That note is not a table.'));
  return gw.patch(tblColl(id), id, { table: Object.assign({}, t.table, f) }, TBL_HOW);
}
function tblAddCol(id, label, type, options) {
  var cols = tblCols(id);
  return tblSetTable(id, { cols: cols.concat([tblNewCol(cols, label, type, options)]) });
}
function tblRenameCol(id, colId, label) {
  return tblSetTable(id, {
    cols: tblCols(id).map(function (c) {
      return c.id === colId ? Object.assign({}, c, { label: String(label).slice(0, 80) }) : c;
    }),
  });
}
/* removing a column clears its cells in every row, in the same change */
function tblDropCol(id, colId) {
  var t = tblOf(id);
  if (!t) return Promise.reject(new Error('That note is not a table.'));
  var ops = [
    opUpd(tblColl(id), t, {
      table: Object.assign({}, t.table, {
        cols: t.table.cols.filter(function (c) {
          return c.id !== colId;
        }),
      }),
    }),
  ];
  tblRows(id).forEach(function (r) {
    if (!(colId in r.cells)) return;
    var cells = Object.assign({}, r.cells);
    delete cells[colId];
    ops.push(opUpd(tblColl(r.id), partRec(r.id), { cells: cells }));
  });
  return gw.run(ops, 'Remove a column', TBL_HOW).then(function (log) {
    WS.last = { label: 'Remove a column', log: log };
    return log;
  });
}
function tblAddRow(id, cells) {
  var row = { cells: cells || {} };
  return elmAddPart(id, tblRowName(id, row) === 'Empty row' ? 'Row' : tblRowName(id, row), row);
}
function tblSetCell(rowId, colId, v) {
  var r = partRec(rowId);
  if (!r) return Promise.reject(new Error('That row is gone.'));
  var cells = Object.assign({}, r.cells || {});
  cells[colId] = v;
  var f = { cells: cells },
    c = tblColl(rowId),
    tid = elmParent(rowId),
    col = tblCols(tid)[0];
  /* an item row's name follows its first cell, so search and lists find it by that */
  if (c === 'items' && col && col.id === colId && v !== '' && v != null)
    f.name = tblRowName(tid, { cells: cells }).slice(0, 300);
  return gw.patch(c, rowId, f, TBL_HOW);
}
/* a row's name, for a screen reader and for search: its header cell, or its first non-empty cell */
function tblRowName(tableId, row) {
  var cols = tblCols(tableId),
    linked = tlRowName(cols, row.cells);
  if (linked) return linked;
  var first = cols[0] && row.cells[cols[0].id];
  if (first !== '' && first != null) return String(first);
  var any = cols
    .map(function (c) {
      return c.to ? '' : row.cells[c.id];
    })
    .filter(function (v) {
      return v !== '' && v != null;
    })[0];
  return any == null ? 'Empty row' : String(any);
}

if (window.__calls && window.__store)
  window.__tbl = {
    make: tblMake,
    cols: tblCols,
    rows: tblRows,
    addCol: tblAddCol,
    renameCol: tblRenameCol,
    dropCol: tblDropCol,
    addRow: tblAddRow,
    set: tblSetCell,
    headers: function (id, hcol) {
      return tblSetTable(id, { hcol: !!hcol });
    },
  };
