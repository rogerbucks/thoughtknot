/* ---------- link columns in the table editor (spec/55) ----------
 A link cell shows each linked row as a chip. Its button opens a search under the table: a press links or unlinks at
 once, and a name nobody has yet becomes a new row. A heading opens its column's settings in the same place. Rows that
 other tables link to show those links too, in columns that cannot be edited here because the link lives over there. */
var TLV = { open: null };

/* a row as a chip. Pressing it opens its table. */
function tlChip(id, more) {
  var gone = !partRec(id),
    t = elmParent(id);
  return h(
    'span',
    { class: 'tlChip' + (gone ? ' gone' : '') },
    h('button', {
      type: 'button',
      class: 'tlGo',
      'aria-disabled': gone ? 'true' : null,
      title: gone ? 'This row was deleted. Restore it from the recycle bin to mend the link.' : 'Open ' + tlTableName(t),
      text: tlName(id),
      onclick: function (e) {
        e.stopPropagation();
        if (gone) return;
        if (tblOf(t)) tblOpen(t);
        else edOpen(id, recNow('items', id) ? 'items' : 'boardels');
      },
    }),
    more || null,
  );
}
/* the cell of a link column */
function tlCell(tableId, row, col) {
  var ids = row.cells[col.id] || [],
    where = col.label + ' of ' + tblRowName(tableId, row);
  return h(
    'div',
    { class: 'tlCell', 'data-row': row.id, 'data-col': col.id },
    ids.map(function (id) {
      return tlChip(
        id,
        h('button', {
          type: 'button',
          class: 'tlX',
          'aria-label': 'Unlink ' + tlName(id) + ' from ' + where,
          text: '\u00d7',
          onclick: function () {
            tlToggle(row.id, col, id);
          },
        }),
      );
    }),
    h('button', {
      type: 'button',
      class: 'btn small ghost tlAdd',
      'aria-label': 'Link ' + where,
      text: ids.length ? '+' : 'Link\u2026',
      onclick: function (e) {
        tlSide(e.target, { kind: 'cell', table: tableId, row: row.id, col: col.id });
      },
    }),
  );
}
function tlToggle(rowId, col, id) {
  var ids = ((partRec(rowId) || {}).cells || {})[col.id] || [],
    on = ids.indexOf(id) >= 0;
  return tlSetLinks(
    rowId,
    col,
    on
      ? ids.filter(function (x) {
          return x !== id;
        })
      : ids.concat([id]),
  ).then(function () {
    toastUndo((on ? 'Unlinked ' : 'Linked ') + tlName(id) + '.', undoLast);
  }, handleErr);
}

/* ---------- the panel under a table ---------- */
/* o: {kind: 'cell', table, row, col} or {kind: 'col', table, col}. It stays open while links are pressed. */
function tlSide(from, o) {
  TLV.open = o;
  var box = from.closest('.tkTableHost') || document.querySelector('#dlg .tkTableHost');
  if (!box) return;
  var side = box.querySelector('.tlSide');
  if (side) side.remove();
  side = h('div', { class: 'tlSide', role: 'group' });
  box.append(side);
  if (o.kind === 'cell') tlPickRow(side, o);
  else tlColumn(side, o);
  side.append(
    btn('Done', function () {
      tlSideClose(side);
    }),
  );
  var f = side.querySelector('input,select');
  if (f) f.focus();
  if (side.scrollIntoView) side.scrollIntoView({ block: 'nearest' });
}
function tlSideClose(side) {
  var o = TLV.open,
    box = side.closest('.tkTableHost');
  TLV.open = null;
  side.remove();
  var back =
    o &&
    box &&
    [].slice.call(box.querySelectorAll(o.kind === 'cell' ? '.tlCell' : '.tlHead')).find(function (x) {
      return x.getAttribute('data-col') === o.col && (o.kind === 'col' || x.getAttribute('data-row') === o.row);
    });
  if (back) (back.querySelector('.tlAdd') || back).focus();
}
function tlColOf(o) {
  return tblCols(o.table).find(function (c) {
    return c.id === o.col;
  });
}
/* the search for rows to link. Every row is listed; typing narrows it. */
function tlPickRow(side, o) {
  var col = tlColOf(o),
    list = h('div', { class: 'tlFound' }),
    q = h('input', {
      type: 'search',
      'aria-label': 'Find a row in ' + tlTableName(col.to),
      placeholder: 'Find or add in ' + tlTableName(col.to),
    });
  side.setAttribute('aria-label', col.label + ' of ' + tlName(o.row));
  var draw1 = function () {
    var linked = ((partRec(o.row) || {}).cells || {})[o.col] || [],
      text = q.value.trim(),
      ws = text.toLowerCase().split(/\s+/).filter(Boolean),
      exact = false,
      rows = elmKids(col.to).filter(function (id) {
        var n = tlName(id).toLowerCase();
        if (n === text.toLowerCase()) exact = true;
        return ws.every(function (w) {
          return n.indexOf(w) >= 0;
        });
      });
    list.replaceChildren(
      grLazy(h('ul', { class: 'tlRows' }), rows, function (id) {
        var on = linked.indexOf(id) >= 0;
        return h(
          'li',
          null,
          h('button', {
            type: 'button',
            class: 'tlRow',
            'aria-pressed': on ? 'true' : 'false',
            text: (on ? '\u2713 ' : '') + tlName(id),
            onclick: function () {
              tlToggle(o.row, col, id).then(draw1);
            },
          }),
        );
      }),
    );
    if (text && !exact)
      list.append(
        btn('Add \u201c' + trunc(text, 40) + '\u201d to ' + tlTableName(col.to), function () {
          tlAddLinked(o.row, col, text).then(function () {
            q.value = '';
            draw1();
          }, handleErr);
        }),
      );
  };
  q.addEventListener('input', draw1);
  q.addEventListener('keydown', function (e) {
    var hit = list.querySelector('.tlRow') || list.querySelector('.btn');
    if (e.key !== 'Enter' || !hit || !q.value.trim()) return;
    e.preventDefault();
    hit.click();
    q.value = '';
  });
  side.append(h('h3', { text: col.label + ' of ' + tlName(o.row) }), q, list);
  draw1();
}

/* ---------- a column's settings: its name, its type and what it links to. Each choice is saved at once. ---------- */
function tlColumn(side, o) {
  var col = tlColOf(o);
  side.setAttribute('aria-label', 'Column ' + col.label);
  var name = h('input', { type: 'text', value: col.label, maxlength: 80 }),
    now1 = col.to ? 'to:' + col.to : col.type,
    others = tlTables(),
    type = h(
      'select',
      null,
      h(
        'optgroup',
        { label: 'Holds' },
        FTYPES.filter(function (t) {
          return t[0] !== 'item' || now1 === 'item';
        }).map(function (t) {
          return h('option', { value: t[0], text: t[1], selected: now1 === t[0] });
        }),
      ),
      h(
        'optgroup',
        { label: 'Links to rows of' },
        others.map(function (t) {
          return h('option', {
            value: 'to:' + t,
            text: tlTableName(t) + (t === o.table ? ' (this table)' : ''),
            selected: now1 === 'to:' + t,
          });
        }),
        col.to ? null : h('option', { value: 'to:new', text: 'A new table, made from these values' }),
      ),
    );
  name.addEventListener('change', function () {
    var v = name.value.trim();
    if (!v || v === col.label) return void (name.value = col.label);
    tblRenameCol(o.table, o.col, v).then(function () {
      toastUndo('Column renamed.', undoLast);
    }, handleErr);
  });
  type.addEventListener('change', function () {
    var v = type.value,
      to = /^to:/.test(v) ? v.slice(3) : '';
    tlSetType(o.table, o.col, to ? { type: 'item', to: to } : { type: v }).then(
      function () {
        tlAgain(o);
      },
      function (e) {
        handleErr(e);
        type.value = now1;
      },
    );
  });
  side.append(
    h('h3', { text: 'Column ' + col.label }),
    h(
      'div',
      { class: 'tlForm' },
      h('label', null, 'Name', name),
      h('label', null, 'What it holds', type),
      tblCols(o.table).length > 1
        ? btn(
            'Remove column',
            function () {
              tblDropCol(o.table, o.col).then(function () {
                TLV.open = null;
                toastUndo('Removed ' + col.label + '.', undoLast);
                if (side.isConnected) side.remove();
              }, handleErr);
            },
            'danger',
          )
        : null,
    ),
  );
}
/* the open panel is drawn again, for a column that just changed */
function tlAgain(o) {
  var host = document.querySelector('#dlg .tkTableHost');
  if (host && TLV.open === o && tlColOf(o)) tlSide(host, o);
}

/* ---------- the table: headings that open, and the links that come in ---------- */
var tlGrid0 = tblGrid;
tblGrid = function (id) {
  var g = tlGrid0.apply(this, arguments),
    into = tlInto(id),
    back = tlIndex().back,
    say = tlGrain(id);
  [].slice.call(g.tHead.rows[0].cells).forEach(function (th, i) {
    var c = tblCols(id)[i];
    th.replaceChildren(
      h('button', {
        type: 'button',
        class: 'tlHead',
        'data-col': c.id,
        title: 'Change this column',
        text: c.label,
        onclick: function (e) {
          tlSide(e.target, { kind: 'col', table: id, col: c.id });
        },
      }),
    );
  });
  into.forEach(function (x) {
    g.tHead.rows[0].append(
      h('th', { scope: 'col', class: 'tlIn', text: tlTableName(x.table) + ' (' + x.col.label + ')' }),
    );
  });
  if (into.length)
    [].slice.call(g.tBodies[0].rows).forEach(function (tr) {
      into.forEach(function (x) {
        var hits = (back[tr.getAttribute('data-row')] || []).filter(function (b) {
          return b.table === x.table && b.col === x.col.id;
        });
        tr.append(
          h(
            'td',
            { class: 'tlIn' },
            h(
              'div',
              { class: 'tlCell' },
              hits.map(function (b) {
                return tlChip(b.row);
              }),
            ),
          ),
        );
      });
    });
  if (say) g.caption.append(h('span', { class: 'tlGrain', text: ' ' + say }));
  return g;
};
/* a change in a linked table redraws this one too */
var tlSig0 = tblSig;
tblSig = function (id) {
  var ix = tlIndex(),
    rows = ix.rows[id] || [];
  return (
    tlSig0.apply(this, arguments) +
    JSON.stringify([
      tlInto(id).map(function (x) {
        return [x.table, tlTableName(x.table), x.col.label];
      }),
      rows.map(function (r) {
        return [
          (ix.back[r] || []).map(function (b) {
            return b.row + tlName(b.row);
          }),
          tblCols(id).map(function (c) {
            return c.to ? tlNames(((partRec(r) || {}).cells || {})[c.id]) : '';
          }),
        ];
      }),
    ])
  );
};

if (window.__calls && window.__store)
  window.__tl = {
    stay: tlStay,
    type: tlSetType,
    name: tlName,
    names: tlNames,
    into: tlInto,
    grain: tlGrain,
    link: function (row, col, ids) {
      return tblSetCell(row, col, ids);
    },
    index: tlIndex,
    one: tlOne,
  };
