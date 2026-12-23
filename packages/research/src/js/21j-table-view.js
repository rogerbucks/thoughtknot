/* ---------- the table editor ----------
 A table element opens as a real HTML table. The header row uses th with scope col. With the header column on, each
 row's first cell is a th with scope row. Every cell is a labelled input, so a screen reader names its column and
 row. Up and down arrows move between rows in the same column, and Enter saves and moves down.
 A change saves on leaving the cell, as one step with Undo. */
function tblInput(tableId, row, col) {
  if (col.to) return tlCell(tableId, row, col);
  var v = row.cells[col.id],
    label = col.label + ', ' + tblRowName(tableId, row),
    a = { 'aria-label': label, 'data-row': row.id, 'data-col': col.id };
  var inp;
  if (col.type === 'bool') {
    inp = h('input', Object.assign({ type: 'checkbox' }, a));
    inp.checked = v === true;
  } else if (col.type === 'select') {
    inp = h(
      'select',
      a,
      [''].concat(col.options || []).map(function (o) {
        return h('option', { value: o, text: o || '\u2013' });
      }),
    );
    inp.value = v == null ? '' : v;
  } else {
    var t = col.type === 'number' || col.type === 'percent' ? 'number' : col.type === 'date' ? 'date' : 'text';
    inp = h('input', Object.assign({ type: t }, a));
    if (col.type === 'percent') {
      inp.min = 0;
      inp.max = 100;
    }
    inp.value = v == null ? '' : String(v);
  }
  inp.addEventListener('change', function () {
    var nv = tblRead(col, inp);
    if (nv === undefined) return;
    tblSetCell(row.id, col.id, nv).then(
      function () {
        toastUndo('Saved ' + col.label + '.', undoLast);
      },
      function (e) {
        handleErr(e);
        inp.value = v == null ? '' : String(v);
      },
    );
  });
  inp.addEventListener('keydown', tblKey);
  return inp;
}
/* the typed value of an input, or undefined when it does not fit the column */
function tblRead(col, inp) {
  if (col.type === 'bool') return inp.checked;
  var s = inp.value;
  if (s === '') return '';
  if (col.type === 'number' || col.type === 'percent') {
    var n = Number(s);
    return isFinite(n) ? n : undefined;
  }
  return s;
}
function tblKey(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
  if (e.target.tagName === 'SELECT' && e.key !== 'Enter') return;
  var cell = e.target.closest('td,th'),
    tr = cell && cell.parentNode,
    idx = cell ? Array.prototype.indexOf.call(tr.children, cell) : -1,
    next = e.key === 'ArrowUp' ? tr.previousElementSibling : tr.nextElementSibling;
  if (e.key === 'Enter') e.target.dispatchEvent(new Event('change'));
  if (!next || idx < 0 || !next.children[idx]) return;
  var f = next.children[idx].querySelector('input,select');
  if (!f) return;
  e.preventDefault();
  f.focus();
}
function tblGrid(id) {
  var t = tblOf(id),
    cols = tblCols(id),
    hcol = !!(t && t.table.hcol),
    name = elmOf(id) ? elmOf(id).text.split('\n')[0] : 'Table';
  var head = h(
    'tr',
    null,
    cols.map(function (c) {
      return h('th', { scope: 'col', text: c.label });
    }),
  );
  var body = tblRows(id).map(function (r) {
    return h(
      'tr',
      { 'data-row': r.id },
      cols.map(function (c, i) {
        var tag = hcol && i === 0 ? 'th' : 'td',
          a = tag === 'th' ? { scope: 'row' } : null;
        return h(tag, a, tblInput(id, r, c));
      }),
    );
  });
  return h(
    'table',
    { class: 'tktable', 'data-table': id, 'data-sig': tblSig(id) },
    h('caption', { text: name }),
    h('thead', null, head),
    h('tbody', null, body),
  );
}
function tblOpen(id) {
  if (!tblOf(id)) return;
  var after = function (p) {
    return p.catch(handleErr);
  };
  var t = tblOf(id);
  modal(
    'Table',
    h(
      'div',
      { class: 'tkTableBox' },
      h('div', { class: 'tkTableHost' }, h('div', { class: 'tkTableScroll' }, tblGrid(id))),
      h(
        'div',
        { class: 'frow' },
        btn('Add row', function () {
          after(tblAddRow(id));
        }),
        btn('Add column', function () {
          after(tblAddCol(id, 'Column ' + (tblCols(id).length + 1), 'text'));
        }),
        h(
          'label',
          { class: 'chk' },
          h('input', {
            type: 'checkbox',
            checked: !!t.table.hcol,
            onchange: function (e) {
              after(tblSetTable(id, { hcol: e.target.checked }));
            },
          }),
          'First column names each row',
        ),
      ),
    ),
  );
}
/* The open table follows the store, but never while a person is typing in a cell, so no words are lost. */
function tblSig(id) {
  var t = tblOf(id);
  return JSON.stringify([t && t.table, tblRows(id)]);
}
var tblRender = render;
render = function () {
  var r = tblRender.apply(this, arguments),
    g = dlg.open && dlg.querySelector('table.tktable'),
    at = document.activeElement,
    typing = g && g.contains(at) && /^(INPUT|SELECT|TEXTAREA)$/.test(at.tagName);
  if (g && !typing && g.getAttribute('data-sig') !== tblSig(g.dataset.table)) {
    var id = g.dataset.table;
    if (tblOf(id)) {
      var cell = g.contains(at) && at.closest('.tlCell[data-row]'),
        next = tblGrid(id);
      g.replaceWith(next);
      /* a pressed button was in the old table: the focus goes to the same cell of the new one */
      if (cell) {
        var again = next.querySelector(
          '.tlCell[data-row="' + cell.dataset.row + '"][data-col="' + cell.dataset.col + '"] .tlAdd',
        );
        if (again) again.focus();
      }
    }
  }
  return r;
};
/* the actions on a selected element: open a table, or make one */
var tblActs = uiActs;
uiActs = function (id, c) {
  var A = tblActs.apply(this, arguments),
    b = boxOf(id, c);
  if (!b || (b.kind !== 'note' && b.kind !== 'item')) return A;
  var on = !!tblOf(id);
  A.extra = (A.extra || []).concat([
    uiAct('table', on ? 'Open table' : 'Make a table', function () {
      uiMenuClose();
      if (on) tblOpen(id);
      else
        tblMake(id).then(function () {
          tblOpen(id);
        }, handleErr);
    }),
  ]);
  return A;
};

if (window.__calls && window.__store) window.__tblView = { open: tblOpen, grid: tblGrid };
