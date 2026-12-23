/* ---------- Graph, the workspace's tables (spec/55) ----------
   One group per table. Its rows are dots and the links in its cells are lines. It starts as the
   table map, every group folded, so highways say how many links join two tables; a group opens to its rows. A table
   that joins two others can be drawn as lines instead, such as quotes between suppliers and products. Each row is then
   a line that carries its numbers. Rows come from the tables and nothing here is saved. */
/* the number and choice cells of a row, in words, to stand on a line */
function gtSay(table, id) {
  var say = tblCols(table)
    .filter(function (c) {
      return !c.to && /^(number|percent|select|date|bool)$/.test(c.type) && tlRead(id, { col: c.id }) !== '';
    })
    .map(function (c) {
      return c.label + ' ' + tlShown(tlRead(id, { col: c.id })) + (c.type === 'percent' ? '%' : '');
    })
    .join(', ');
  return say || tlOne(tlTableName(table));
}
/* a table can be lines when its rows link to two tables and nothing links to them */
function gtTwo(table) {
  var cols = tblCols(table).filter(function (c) {
    return c.to;
  });
  return cols.length > 1 && !tlInto(table).length ? cols.slice(0, 2) : null;
}
/* one link per pair of rows. A second link between the same two adds its words. */
function gtLinks(C, lines) {
  var by = {},
    list = grLinks(C.by),
    putLink = function (a, b, verb, row) {
      if (!C.by[a] || !C.by[b] || a === b) return;
      var k = grKey(a, b);
      if (by[k]) {
        if (by[k].verb.split('; ').indexOf(verb) < 0) by[k].verb += '; ' + verb;
        return;
      }
      by[k] = { k: k, a: a, b: b, verb: verb, two: false, coll: 'cells', id: row };
      by[k].heads = { from: false, to: true };
      by[k].flow = { from: false, to: false };
      list.push(by[k]);
    };
  list.forEach(function (l) {
    by[l.k] = l;
  });
  tlTables().forEach(function (t) {
    var two = lines[t] && gtTwo(t);
    (tlIndex().rows[t] || []).forEach(function (row) {
      var cells = (partRec(row) || {}).cells || {};
      if (two)
        return (cells[two[0].id] || []).forEach(function (a) {
          (cells[two[1].id] || []).forEach(function (b) {
            putLink(a, b, gtSay(t, row), row);
          });
        });
      tblCols(t).forEach(function (c) {
        if (c.to)
          (cells[c.id] || []).forEach(function (x) {
            putLink(row, x, c.label, row);
          });
      });
    });
  });
  return list;
}
function gtScene(st) {
  var C = { page: null, els: [], by: {}, links: [] },
    ex = tvDrawing(),
    lines = (st.lines = st.lines || {}),
    list = [];
  tlTables().forEach(function (t) {
    if (lines[t] && gtTwo(t)) return;
    var ids = tlIndex().rows[t] || [],
      recs = ids.map(partRec);
    (ex ? tvKeep(ex, recs) : recs).forEach(function (r) {
      var item = !!recNow('items', r.id),
        name = tlName(r.id);
      C.by[r.id] = {
        id: r.id,
        coll: item ? 'items' : 'boardels',
        full: name,
        name: grShort(name),
        text: gtSay(t, r.id),
        kind: tlOne(tlTableName(t)),
        status: item ? r.status || 'not checked' : '',
        rec: recNow(item ? 'items' : 'boardels', r.id) || r,
      };
      C.els.push(C.by[r.id]);
    });
    list.push({
      id: 'tb:' + t,
      name: tlTableName(t),
      table: t,
      ids: ids.filter(function (x) {
        return C.by[x];
      }),
    });
  });
  C.links = gtLinks(C, lines);
  /* an empty table has no group: it has nothing to draw, and the card still lists it */
  return {
    C: C,
    G: grGrouped(
      C,
      list.filter(function (g) {
        return g.ids.length;
      }),
      'tables',
    ),
  };
}
var gtScene0 = grScene;
grScene = function (pg, st) {
  return st.zoom === 'tables' ? gtScene(st) : gtScene0.apply(this, arguments);
};

/* ---------- the switch, and the cards ---------- */
function gtOpen(v) {
  var st = v.M.st;
  grZoomTo(v, 'tables');
  /* the map first: tables folded, joined by highways */
  if (!st.mapped)
    tlTables().forEach(function (t) {
      st.shut['tb:' + t] = 1;
    });
  st.mapped = true;
  grShow(v);
}
var gtShow0 = grShow2;
grShow2 = function (v) {
  gtShow0.apply(this, arguments);
  var on = v.M.st.zoom === 'tables';
  if (!on && !tlTables().length) return;
  var had = document.activeElement === document.body && v.gtAt;
  var b = h('button', {
    type: 'button',
    class: 'btn small gr-tables',
    'data-k': 'tables',
    'aria-pressed': on ? 'true' : 'false',
    text: 'Tables',
    onclick: function () {
      v.gtAt = true;
      if (on) grZoomTo(v, 'page');
      else gtOpen(v);
      v.gtAt = false;
    },
  });
  v.bar.insertBefore(b, v.bar.children[1] || null);
  if (had) b.focus();
};
/* a link that lives in a cell is changed in its table */
var gtEdit0 = grEditLink;
grEditLink = function (v, l) {
  return l.coll === 'cells' ? null : gtEdit0.apply(this, arguments);
};
var gtCard0 = grCard;
grCard = function (v) {
  var st = v.M.st,
    g = v.M.by[st.group];
  if (st.zoom !== 'tables') return gtCard0.apply(this, arguments);
  if (!st.sel && !v.M.road) return g ? gtCardTable(v, g) : gtCardAll(v);
  var card = gtCard0.apply(this, arguments),
    of = st.sel && elmParent(st.sel);
  /* what is not a row here may be on any page, or on none */
  card.forEach(function (x) {
    if (x && x.tagName === 'H4' && x.textContent === 'On other pages') x.textContent = 'Outside the tables';
  });
  if (of && tblOf(of))
    card.splice(
      card.findIndex(function (x) {
        return x && x.tagName === 'H3';
      }) + 1,
      0,
      gtOpenBtn(of),
    );
  return card;
};
function gtOpenBtn(t) {
  return btn('Open ' + tlTableName(t), function () {
    tblOpen(t);
  });
}
function gtLinesBtn(v, t) {
  if (!gtTwo(t)) return null;
  var st = v.M.st,
    on = !!st.lines[t],
    b = btn(on ? 'Draw rows as dots' : 'Draw rows as lines', function () {
      if (on) delete st.lines[t];
      else st.lines[t] = 1;
      if (st.group === 'tb:' + t) st.group = '';
      grShow(v);
    });
  b.setAttribute('data-k', 'lines:' + t);
  return b;
}
function gtCardTable(v, g) {
  var links = v.M.C.links.filter(function (l) {
    return v.M.G.of[l.a] === g.id || v.M.G.of[l.b] === g.id;
  });
  return [
    h('h3', { text: g.name }),
    h('p', { class: 'small mute', text: nOf(g.ids.length, 'row', 'rows') + ', ' + nOf(links.length, 'link', 'links') }),
    tlGrain(g.table) ? h('p', { text: tlGrain(g.table) }) : null,
    h('div', { class: 'row' }, gtOpenBtn(g.table), gtLinesBtn(v, g.table)),
    links.length ? h('h4', { text: 'Links' }) : null,
    links.length
      ? grList(
          links.map(function (l) {
            return grLinkRow(v, l);
          }),
        )
      : null,
  ];
}
function gtCardAll(v) {
  return [
    h('h3', { text: 'Tables in this workspace' }),
    h('p', { text: 'Each table is a group and each row a dot. A highway says how many links join two tables.' }),
    h('p', { class: 'small mute', text: 'Open a group to see its rows. Press a row to see what it touches.' }),
    grList(
      tlTables().map(function (t) {
        return h(
          'li',
          null,
          h('span', null, h('b', { text: tlTableName(t) }), h('span', { class: 'small mute', text: ' ' + nOf(elmKids(t).length, 'row', 'rows') })),
          h('p', { class: 'small', text: tlGrain(t) }),
          gtLinesBtn(v, t),
        );
      }),
    ),
    grSugSec(v, v.M.sug),
  ];
}
