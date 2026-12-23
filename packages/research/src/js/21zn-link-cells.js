/* ---------- link columns (spec/55) ----------
 A table's rows can point to rows of another table.
 A link column names the table it links to (`to`), and each of its cells holds the ids of rows there. The link is stored
 once, in the row that has the column. The other table shows it too, worked out each time, so the two never disagree.
 A link is part of its row, not a research claim, so it has the row's trust and none of its own. Link columns stay
 inside one workspace. A row that is deleted leaves a broken link, which mends when the row is restored. */
var TLK = { max: 200, name: 4 };

function tlCheckCell(col, v) {
  var seen = {};
  if (!Array.isArray(v) || v.length > TLK.max)
    throw IntegrityError('"' + col.label + '" links to at most ' + TLK.max + ' rows.');
  v.forEach(function (id) {
    if (typeof id !== 'string' || !id || seen[id]) throw IntegrityError('"' + col.label + '" links to each row once.');
    seen[id] = 1;
  });
}
/* A link goes to a row of the column's own table. One that names nothing is kept: its row may be in the bin. */
gw.guard(function (w) {
  if (w.kind === 'del' || (w.c !== 'items' && w.c !== 'boardels')) return;
  var d = w.data || {},
    me = Object.assign({}, partRec(w.id) || {}, d);
  if (d.table)
    (d.table.cols || []).forEach(function (c) {
      var to = c.to && partRec(c.to);
      if (to && (!to.table || to.topic !== me.topic))
        throw IntegrityError('"' + c.label + '" must link to a table in this workspace.');
    });
  if (!d.cells) return;
  tblCols(ctnOn(me.topic) ? elmParent(w.id) : me.parent).forEach(function (c) {
    if (!c.to || !Array.isArray(d.cells[c.id])) return;
    d.cells[c.id].forEach(function (id) {
      if (partRec(id) && elmParent(id) !== c.to)
        throw IntegrityError('"' + c.label + '" can only link to rows of ' + tlTableName(c.to) + '.');
    });
  });
});

/* ---------- reading: which row is in which table, and what links to what ---------- */
var TL_IX = { items: null, els: null, plc: null };
/* {tables, rows: table -> ids, of: row -> table, back: row -> [{row, table, col}]}, worked out once per load */
function tlIndex() {
  if (TL_IX.items === S.items && TL_IX.els === S.els && TL_IX.plc === S.plc) return TL_IX;
  var ix = { items: S.items, els: S.els, plc: S.plc, tables: [], rows: {}, of: {}, back: {} };
  (S.items || []).concat(S.els || []).forEach(function (r) {
    if (r.table && r.table.cols) ix.tables.push(r.id);
  });
  ix.tables.forEach(function (t) {
    ix.rows[t] = elmKids(t);
    ix.rows[t].forEach(function (r) {
      ix.of[r] = t;
    });
  });
  ix.tables.forEach(function (t) {
    var cols = tblCols(t).filter(function (c) {
      return c.to;
    });
    if (!cols.length) return;
    ix.rows[t].forEach(function (r) {
      var cells = (partRec(r) || {}).cells || {};
      cols.forEach(function (c) {
        (cells[c.id] || []).forEach(function (id) {
          (ix.back[id] = ix.back[id] || []).push({ row: r, table: t, col: c.id });
        });
      });
    });
  });
  return (TL_IX = ix);
}
/* the tables of the open workspace, by name */
function tlTables() {
  return tlIndex()
    .tables.filter(function (t) {
      return T && (partRec(t) || {}).topic === T.id;
    })
    .sort(function (a, b) {
      return tlTableName(a).localeCompare(tlTableName(b));
    });
}
function tlTableName(id) {
  var e = elmOf(id);
  return e ? trunc(e.text.split('\n')[0], 60) || 'Table' : 'a table that is gone';
}
/* the columns of other tables, or of this one, that link here: [{table, col}] */
function tlInto(id) {
  var out = [];
  tlIndex().tables.forEach(function (t) {
    tblCols(t).forEach(function (c) {
      if (c.to === id) out.push({ table: t, col: c });
    });
  });
  return out;
}
/* A row's name. A row whose first column links to others is named after them, and after its next link column. */
function tlName(id, dep) {
  var r = partRec(id),
    t = r && elmParent(id);
  if (!r) return 'Deleted row';
  if (!tblOf(t)) return trunc((elmOf(id) || { text: '' }).text.split('\n')[0], 80) || 'Untitled';
  if (dep > TLK.name) return 'Row';
  TLK.dep = dep || 0;
  try {
    return tblRowName(t, { cells: r.cells || {} });
  } finally {
    TLK.dep = 0;
  }
}
function tlNames(ids) {
  return (ids || []).map(function (id) {
    return tlName(id);
  });
}
function tlRowName(cols, cells) {
  if (!cols[0] || !cols[0].to) return '';
  var dep = (TLK.dep || 0) + 1;
  return cols
    .filter(function (c) {
      return c.to && (cells[c.id] || []).length;
    })
    .map(function (c) {
      return cells[c.id]
        .map(function (id) {
          return tlName(id, dep);
        })
        .join(' and ');
    })
    .join(', ');
}
/* a table's name for one of its rows: Quotes is quote */
function tlOne(name) {
  var n = String(name).trim();
  if (/ies$/i.test(n) && n.length > 4) n = n.slice(0, -3) + 'y';
  else if (/(ss|us|is)$/i.test(n)) n = n + '';
  else if (/(ch|sh|x|s)es$/i.test(n)) n = n.slice(0, -2);
  else if (/s$/i.test(n)) n = n.slice(0, -1);
  return /^[A-Z][a-z]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n;
}
/* what one row stands for, in a sentence, from the table's link columns */
function tlGrain(id) {
  var to = tblCols(id).filter(function (c) {
      return c.to;
    }),
    from = tlInto(id).filter(function (x, i, all) {
      return (
        x.table !== id &&
        all.findIndex(function (y) {
          return y.table === x.table;
        }) === i
      );
    }),
    list = function (a) {
      return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    },
    out = [];
  if (to.length)
    out.push(
      'One row is one ' +
        tlOne(tlTableName(id)) +
        ', for its ' +
        list(
          to.map(function (c) {
            return tlOne(c.label);
          }),
        ) +
        '.',
    );
  if (from.length)
    out.push(
      'Linked from ' +
        list(
          from.map(function (x) {
            return tlTableName(x.table);
          }),
        ) +
        '.',
    );
  return out.join(' ');
}

/* ---------- making links ---------- */
/* Turns names into row ids, and makes a row for a name the table does not have yet. Its ops go in the same change. */
function tlMaker() {
  var made = {},
    count = {},
    M = { ops: [], made: 0 };
  M.row = function (table, name) {
    var key = table + '|' + name.toLowerCase();
    if (!made[key]) {
      var hit = elmKids(table).find(function (r) {
        return tlName(r).toLowerCase() === name.toLowerCase();
      });
      made[key] = hit || M.add(table, name);
    }
    return made[key];
  };
  M.add = function (table, name) {
    var c = tblCols(table)[0],
      cells = {};
    if (!c || !/^(text|long)$/.test(c.type))
      throw new Error('No row called "' + name + '" in ' + tlTableName(table) + ', and its first column is not text.');
    cells[c.id] = name;
    var n = (count[table] = (count[table] || 0) + 1) - 1,
      p = elmPartRec(table, name, { cells: cells, at: elmKids(table).length + n }),
      ref = /^(\D*)(\d+)$/.exec(p.rec.ref || '');
    if (elmKids(table).length + n >= TBL.maxRows)
      throw new Error(tlTableName(table) + ' is full: a table holds up to ' + TBL.maxRows + ' rows.');
    if (p.c === 'boardels') p.rec.y += n * 40;
    if (ref) p.rec.ref = ref[1] + (+ref[2] + n);
    M.ops = M.ops.concat(elmPartOps(p));
    M.made++;
    return p.id;
  };
  /* one text can name several rows, apart by a comma or a semicolon, when at least one of them is there already */
  M.ids = function (col, text) {
    var t = String(text).trim(),
      has = function (x) {
        return elmKids(col.to).some(function (r) {
          return tlName(r).toLowerCase() === x.toLowerCase();
        });
      },
      bits = t.split(/\s*[;,]\s*/).filter(Boolean),
      names = !has(t) && bits.length > 1 && (/;/.test(t) || bits.some(has)) ? bits : [t],
      out = [];
    names.forEach(function (n) {
      var id = M.row(col.to, n);
      if (out.indexOf(id) < 0) out.push(id);
    });
    return out;
  };
  return M;
}
/* a many-record change on tables, with Undo */
function tlRun(ops, label) {
  return gw.run(ops, label, TBL_HOW).then(function (log) {
    WS.last = { label: label, log: log };
    toastUndo(label + '.', undoLast);
    return log;
  });
}
function tlSetLinks(rowId, col, ids) {
  return tblSetCell(rowId, col.id, ids);
}
/* links a cell to a new row, made in the other table in the same change */
function tlAddLinked(rowId, col, name) {
  var r = partRec(rowId),
    m = tlMaker(),
    id = m.row(col.to, name),
    cells = Object.assign({}, r.cells);
  cells[col.id] = (cells[col.id] || []).filter(function (x) {
    return x !== id;
  });
  cells[col.id].push(id);
  return tlRun(m.ops.concat([opUpd(tblColl(rowId), r, { cells: cells })]), 'Add ' + name + ' and link it');
}

/* ---------- changing a column's type ---------- */
/* a value as it reads in the new type, or undefined when it does not fit */
function tlFit(was, col, v, maker) {
  if (v === '' || v == null) return '';
  var text = was.to ? tlNames(v).join('; ') : v === true ? 'yes' : v === false ? 'no' : String(v);
  if (!text.trim()) return '';
  if (col.to) return maker.ids(col, text);
  var x = tbtValue(col, text);
  try {
    tblCheckCell(col, x);
    return x;
  } catch (e) {
    return undefined;
  }
}
/* {type, to, options}: every cell is read again in the new type, in one change. Values that do not fit stop it. */
function tlTypeOps(id, colId, f) {
  var t = tblOf(id),
    was = tblCols(id).find(function (c) {
      return c.id === colId;
    }),
    col = { id: was.id, label: was.label, type: f.type },
    rows = tblRows(id),
    maker = tlMaker(),
    ops = [],
    bad = [];
  if (f.to) col.to = f.to;
  if (f.type === 'select') {
    var seen = {};
    rows.forEach(function (r) {
      var v = r.cells[colId];
      if (v !== '' && v != null) seen[was.to ? tlNames(v).join('; ') : String(v)] = 1;
    });
    col.options = f.options || Object.keys(seen).sort();
    if (!col.options.length) col.options = ['Yes', 'No'];
  }
  rows.forEach(function (r) {
    if (!(colId in r.cells)) return;
    var v = tlFit(was, col, r.cells[colId], maker),
      cells = Object.assign({}, r.cells);
    if (v === undefined) return bad.push(tblRowName(id, r));
    if (v === '') delete cells[colId];
    else cells[colId] = v;
    ops.push(opUpd(tblColl(r.id), partRec(r.id), { cells: cells }));
  });
  if (bad.length)
    throw new Error(
      nOf(bad.length, 'value does', 'values do') + ' not fit that type, so nothing changed: ' + trunc(bad.join(', '), 120),
    );
  var cols = tblCols(id).map(function (c) {
    return c.id === colId ? col : c;
  });
  return maker.ops.concat([opUpd(tblColl(id), t, { table: Object.assign({}, t.table, { cols: cols }) })], ops);
}
function tlSetType(id, colId, f) {
  var ops;
  try {
    ops = f.to === 'new' ? tlSplitOps(id, colId) : tlTypeOps(id, colId, f);
  } catch (e) {
    return Promise.reject(e);
  }
  return tlRun(ops, 'Change the column');
}
/* a new table made from a column's own values: each name becomes a row there, and the column links to it */
function tlSplitOps(id, colId) {
  var col = tblCols(id).find(function (c) {
      return c.id === colId;
    }),
    me = partRec(id),
    c = tblColl(id),
    tid = uid(),
    name = /s$/i.test(col.label) ? col.label : col.label + 's',
    rec = { topic: me.topic, table: { cols: [{ id: 'c1', label: 'Name', type: 'text' }], hcol: true }, createdAt: now() },
    ops = [],
    rest = [],
    ids = {},
    n = 0;
  if (c === 'items') {
    var ref = /^(\D*)(\d+)$/.exec(elmRef(me.topic, me.kind));
    Object.assign(rec, { kind: me.kind, ref: ref[1] + ref[2], name: name, status: 'not checked' });
    (S.lay || []).some(function (l) {
      if (l.item !== id || l.topic !== me.topic) return false;
      var lay = Object.assign(bare(l), { item: tid, x: (l.x || 0) + 340 });
      ops.push(opNew('layout', me.topic, l.id.slice(0, l.id.length - id.length) + tid, lay));
      return true;
    });
  } else
    Object.assign(rec, { type: 'note', container: me.container || 'main', text: name, x: (me.x || 0) + 260, y: me.y || 0, by: 'you' });
  ops.unshift(opNew(c, me.topic, tid, rec));
  tblRows(id).forEach(function (r) {
    var v = r.cells[colId],
      text = v === '' || v == null ? '' : String(v).trim(),
      k = text.toLowerCase(),
      cells = Object.assign({}, r.cells);
    if (!text) delete cells[colId];
    else {
      if (!ids[k]) {
        ids[k] = uid();
        var row = { topic: me.topic, cells: { c1: text }, createdAt: now() };
        if (!ctnOn(me.topic)) Object.assign(row, { parent: tid, at: n });
        if (c === 'items')
          Object.assign(row, { kind: me.kind, ref: ref[1] + (+ref[2] + n + 1), name: text.slice(0, 300), status: 'not checked' });
        else Object.assign(row, { type: 'note', container: rec.container, text: text, x: rec.x + 20, y: rec.y + 80 + n * 40, by: 'you' });
        ops.push(opNew(c, me.topic, ids[k], row));
        if (ctnOn(me.topic)) {
          var link = { topic: me.topic, in: tid, el: { c: c, id: ids[k] }, at: n, by: 'you', createdAt: now() };
          ops.push(opNew('placements', me.topic, ctnId(tid, ids[k]), link));
        }
        n++;
      }
      cells[colId] = [ids[k]];
    }
    if (colId in r.cells) rest.push(opUpd(tblColl(r.id), partRec(r.id), { cells: cells }));
  });
  var t = Object.assign({}, me.table, {
    cols: me.table.cols.map(function (x) {
      return x.id === colId ? { id: x.id, label: x.label, type: 'item', to: tid } : x;
    }),
  });
  /* the new rows first, then the column, then the cells that need both */
  return ops.concat([opUpd(c, me, { table: t })], rest);
}
