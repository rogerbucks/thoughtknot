/* ---------- tables in and out as text: CSV and Markdown (spec/36). ----------
 A table copies out as Markdown or CSV, and rows paste in from either, or from a spreadsheet's tab-separated text.
 The first pasted line names the columns. A name that matches a column fills it, and a new name adds a column.
 A paste is one change with Undo. A CSV cell that starts with = + - or @ gets a ' in front, so a spreadsheet never
 runs it as a formula. */

/* split text into rows of cells: a Markdown table, tab-separated text, or CSV with quotes */
function tbtParse(text) {
  var s = String(text || '').replace(/\r\n?/g, '\n');
  var lines = s.split('\n').filter(function (l) {
    return l.trim();
  });
  if (!lines.length) return [];
  if (/^\s*\|/.test(lines[0])) return tbtMd(lines);
  return tbtDelim(s, lines[0].indexOf('\t') >= 0 ? '\t' : ',');
}
function tbtMd(lines) {
  return lines
    .filter(function (l) {
      return !/^\s*\|?[\s:|-]+\|?\s*$/.test(l) || !/-/.test(l);
    })
    .map(function (l) {
      var cells = [],
        cur = '',
        t = l.trim().replace(/^\|/, '');
      for (var i = 0; i < t.length; i++) {
        if (t[i] === '\\' && (t[i + 1] === '|' || t[i + 1] === '\\')) cur += t[++i];
        else if (t[i] === '|') {
          cells.push(cur.trim());
          cur = '';
        } else cur += t[i];
      }
      if (cur.trim()) cells.push(cur.trim());
      return cells;
    });
}
function tbtDelim(s, sep) {
  var rows = [],
    row = [],
    cur = '',
    q = false;
  for (var i = 0; i < s.length; i++) {
    var ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') cur += s[++i];
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === sep) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter(function (r) {
    return r.some(function (c) {
      return String(c).trim();
    });
  });
}
/* the table as rows of text: the header row first */
function tbtGrid(id) {
  var cols = tblCols(id);
  var shown = function (v) {
    return v === true ? 'yes' : v === false ? 'no' : v == null ? '' : String(v);
  };
  return [
    cols.map(function (c) {
      return c.label;
    }),
  ].concat(
    tblRows(id).map(function (r) {
      return cols.map(function (c) {
        return c.to ? tlNames(r.cells[c.id]).join('; ') : shown(r.cells[c.id]);
      });
    }),
  );
}
function tblToMarkdown(id) {
  var g = tbtGrid(id),
    line = function (r) {
      return '| ' + r.map(xCell).join(' | ') + ' |';
    };
  return [
    line(g[0]),
    line(
      g[0].map(function () {
        return '---';
      }),
    ),
  ]
    .concat(g.slice(1).map(line))
    .join('\n');
}
function tbtCsvCell(v) {
  var s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n']/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function tblToCsv(id) {
  return tbtGrid(id)
    .map(function (r) {
      return r.map(tbtCsvCell).join(',');
    })
    .join('\r\n');
}
/* a pasted value in a column's type; a value that does not fit stays text in a new text column */
function tbtValue(col, v) {
  v = String(v).trim();
  if (v === '') return '';
  if (col.type === 'number' || col.type === 'percent') return isFinite(+v) ? +v : v;
  if (col.type === 'bool') return /^(yes|true|1|x|✓)$/i.test(v) ? true : /^(no|false|0)$/i.test(v) ? false : v;
  return v;
}
/* Paste rows into a table, making the element a table first if it is not one. One change, with Undo. */
function tblPaste(id, text) {
  var g = tbtParse(text);
  if (g.length < 2) return Promise.reject(new Error('Paste a header line and at least one row.'));
  var head = g[0].map(function (x, i) {
    return String(x).trim().slice(0, 80) || 'Column ' + (i + 1);
  });
  var el = partRec(id);
  if (!el) return Promise.reject(new Error('That element is gone.'));
  var t = tblOf(id),
    cols = t ? t.table.cols.slice() : [];
  var map = head.map(function (l) {
    var c = cols.find(function (x) {
      return x.label.toLowerCase() === l.toLowerCase();
    });
    if (!c) {
      c = tblNewCol(cols, l, 'text');
      cols.push(c);
    }
    return c;
  });
  var have = tblRows(id).length;
  if (cols.length > TBL.maxCols) return Promise.reject(new Error('A table holds at most ' + TBL.maxCols + ' columns.'));
  if (have + g.length - 1 > TBL.maxRows)
    return Promise.reject(new Error('A table holds at most ' + TBL.maxRows + ' rows.'));
  var c = tblColl(id),
    table = { cols: cols, hcol: t ? !!t.table.hcol : true },
    ops = [opUpd(c, el, { table: table })],
    links = tlMaker(),
    kidC = null;
  for (var i = 1; i < g.length; i++) {
    var cells = {};
    map.forEach(function (col, k) {
      var v = tbtValue(col, g[i][k] == null ? '' : g[i][k]);
      if (col.to && v !== '') {
        /* a pasted name links to the row of that name, and gets a new row when there is none */
        cells[col.id] = links.ids(col, v);
        return;
      }
      try {
        tblCheckCell(col, v);
      } catch (e) {
        v = String(v);
        tblCheckCell({ label: col.label, type: 'text' }, v);
        if (col.type !== 'text') throw e;
      }
      if (v !== '') cells[col.id] = v;
    });
    var p = elmPartRec(id, tblRowName(id, { cells: cells }) === 'Empty row' ? 'Row' : String(g[i][0] || 'Row'), {
      cells: cells,
      at: have + i - 1,
    });
    kidC = p.c;
    if (p.c === 'items') {
      var base = /^(\D*)(\d+)$/.exec(elmRef(el.topic, el.kind));
      p.rec.ref = base ? base[1] + (+base[2] + i - 1) : p.rec.ref;
    }
    ops.push(opNew(p.c, p.rec.topic, p.id, p.rec));
  }
  ops = ops.concat(links.ops);
  var label = 'Paste ' + nOf(g.length - 1, 'row', 'rows');
  return gw.run(ops, label, TBL_HOW).then(function (log) {
    WS.last = { label: label, log: log };
    toastUndo(label + '.', function () {
      return undoOps(log).catch(handleErr);
    });
    return kidC;
  });
}
function tbtCopy(text, what) {
  var done = function () {
    toast(what + ' copied.');
  };
  try {
    navigator.clipboard.writeText(text).then(done, function () {
      toast('Copy is blocked here.');
    });
  } catch (e) {
    toast('Copy is blocked here.');
  }
}
/* the paste box: one labelled text area and a Paste button */
function tblPasteOpen(id) {
  var ta = h('textarea', { rows: 8, class: 'tbtPaste', 'aria-label': 'Rows to paste, with a header line first' });
  modal(
    'Paste rows',
    h(
      'div',
      null,
      h('p', {
        class: 'small mute',
        text: 'Paste from a spreadsheet, a CSV file or a Markdown table. The first line names the columns.',
      }),
      ta,
      h(
        'div',
        { class: 'frow' },
        btn(
          'Paste',
          function () {
            tblPaste(id, ta.value).then(function () {
              closeModal();
              tblOpen(id);
            }, handleErr);
          },
          'primary',
        ),
      ),
    ),
  );
  ta.focus();
}
/* the open table gets Copy as Markdown, Copy as CSV and Paste rows */
var tbtOpen0 = tblOpen;
tblOpen = function (id) {
  var r = tbtOpen0.apply(this, arguments),
    row = document.querySelector('#dlg .tkTableBox > .frow');
  if (row)
    row.append(
      btn('Copy as Markdown', function () {
        tbtCopy(tblToMarkdown(id), 'Markdown table');
      }),
      btn('Copy as CSV', function () {
        tbtCopy(tblToCsv(id), 'CSV');
      }),
      btn('Paste rows\u2026', function () {
        tblPasteOpen(id);
      }),
    );
  return r;
};
if (window.__calls && window.__store)
  window.__tbt = {
    parse: tbtParse,
    md: tblToMarkdown,
    csv: tblToCsv,
    paste: tblPaste,
    pasteOpen: tblPasteOpen,
    open: function (id) {
      return tblOpen(id);
    },
  };
