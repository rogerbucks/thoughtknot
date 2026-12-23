/* ---------- Kanban, rows and other columns: the picture (spec/62) ---------- */
function kgCard(K, r) {
  var ci = K.cols.indexOf(K.col.get(r)),
    ri = K.lanes.indexOf(K.row.key ? K.row.get(r) : ''),
    move = function (list, i, by, sign, f, go) {
      var to = list[i + by];
      if (to == null) return null;
      var b = btn(sign, function () {
        go(to);
      });
      b.title = to ? 'Move to ' + to : 'Move to: ' + kgNone(f);
      b.setAttribute('aria-label', b.title + ': ' + r.title);
      return b;
    },
    toCol = function (v) {
      kgTry(K, r, v, null);
    },
    toRow = function (v) {
      kgTry(K, r, null, v);
    },
    card = h(
      'div',
      { class: 'kcard', 'data-id': r.ref.id, tabindex: '-1' },
      h('p', null, h('span', { class: 'pl-grip', 'aria-hidden': 'true' }), r.title),
      h(
        'div',
        { class: 'acts' },
        K.col.set && move(K.cols, ci, -1, '\u2190', K.col, toCol),
        K.col.set && move(K.cols, ci, 1, '\u2192', K.col, toCol),
        K.row.set && move(K.lanes, ri, -1, '\u2191', K.row, toRow),
        K.row.set && move(K.lanes, ri, 1, '\u2193', K.row, toRow),
      ),
    );
  card.addEventListener(
    'pointerdown',
    function (e) {
      if (e.target.closest('button')) e.stopImmediatePropagation();
    },
    true,
  );
  plDrag(card, kgDrag(K), r);
  if (S.pvFocus === r.ref.id)
    setTimeout(function () {
      if (card.isConnected && S.pvFocus === r.ref.id && !dlg.open) card.focus({ preventScroll: true });
      S.pvFocus = '';
    }, 0);
  return card;
}
function kgBoard(K) {
  var lanes = K.lanes.map(function (lane) {
    var mine = K.rows.filter(function (r) {
      return !K.row.key || K.row.get(r) === lane;
    });
    return [
      K.row.key ? h('h3', { class: 'kg-lane', text: lane || kgNone(K.row) }) : null,
      K.cols.map(function (c) {
        var list = mine.filter(function (r) {
          return K.col.get(r) === c;
        });
        return h(
          'div',
          { class: 'kcol kg-cell', 'data-col': c, 'data-row': K.row.key ? lane : null },
          h('p', {
            class: 'sr-only',
            text: (K.row.key ? (lane || 'None') + ', ' : '') + c + ': ' + nOf(list.length, 'card', 'cards'),
          }),
          growList(
            'kg:' + K.key + ':' + c + ':' + lane,
            list,
            function (r) {
              return kgCard(K, r);
            },
            { end: h('div') },
          ),
        );
      }),
    ];
  });
  var grid = h(
    'div',
    { class: 'kg' + (K.row.key ? '' : ' plain') },
    K.row.key ? h('span') : null,
    K.cols.map(function (c) {
      return h('h3', {
        class: 'kg-head',
        text:
          c +
          ' (' +
          K.rows.filter(function (r) {
            return K.col.get(r) === c;
          }).length +
          ')',
      });
    }),
    lanes,
  );
  grid.style.setProperty('--kg-n', K.cols.length || 1);
  return h('div', { class: 'kg-wrap kanban kbn', tabindex: '0', role: 'region', 'aria-label': 'Kanban grid' }, grid);
}
function kgAdd(K, f, name, field) {
  if (!f.free) return null;
  return btn('Add a ' + name, function () {
    openForm('Add a ' + name, [{ id: 'v', label: f.label }], 'Add', function (v) {
      var t = String(v.v || '').trim(),
        more = Object.assign({}, K.rc.more || {});
      if (!t) throw new Error('Type a name for the ' + name + '.');
      more[field] = (more[field] || []).concat(t);
      setViewRecipe(K.key, 'kanban', { more: more });
    });
  });
}
function kgView(pg, rc, fields) {
  var key = 'page:' + pg.id,
    rows = kbnRows(pg.id),
    col = kgField(fields, rc.cols) || KG.stage,
    row = kgField(fields, rc.rows) || KG.none,
    more = rc.more || {},
    K = { key: key, rc: rc, rows: rows, col: col, row: row };
  K.cols = kgValues(col, rows, more[col.key]);
  K.lanes = row.key ? kgValues(row, rows, more[row.key]).concat('') : [''];
  /* a kind is never missing, so there is no lane for none */
  if (row.key === 'kind') K.lanes.pop();
  var side = plSide(
    kgBoard(K),
    plWait(
      Object.assign(
        {
          key: 'kg:' + pg.id,
          title: kgNone(col),
          hint: 'Drag one into a column' + (K.cols[0] ? ', or press it to put it in ' + K.cols[0] + '.' : '.'),
          rows: rows.filter(function (r) {
            return !col.get(r);
          }),
          always: true,
          scope: { page: pg.id },
          does: K.cols[0] ? 'Put it in ' + K.cols[0] + '.' : '',
          open: function (r) {
            if (K.cols[0]) kgTry(K, r, K.cols[0], null);
          },
        },
        kgDrag(K),
      ),
    ),
  );
  side.classList.add('kbn-wait');
  return sec(
    'Kanban',
    h('div', { class: 'row tl-ctl' }, kgAdd(K, row, 'row', row.key), kgAdd(K, col, 'column', col.key)),
    side,
  );
}
/* the two choices above every Kanban */
function kgBar(pg, rc, fields) {
  var pick = function (label, k, none) {
    var sel = h(
      'select',
      {
        'data-k': 'kg:' + k,
        onchange: function () {
          var o = {};
          o[k] = sel.value;
          PL.focus = 'kg:' + k;
          setViewRecipe('page:' + pg.id, 'kanban', o);
        },
      },
      none ? h('option', { value: '', text: 'None' }) : null,
      fields.map(function (f) {
        return h('option', { value: f.key, text: f.label });
      }),
    );
    sel.value = kgField(fields, rc[k]) ? rc[k] : none ? '' : 'stage';
    plFocus(sel, 'kg:' + k);
    return h('label', null, label + ' ', sel);
  };
  return h('div', { class: 'row kg-bar' }, pick('Rows', 'rows', true), pick('Columns', 'cols', false));
}
(function () {
  var plain = pageViewEntry('kanban').render;
  regView('kanban', {
    scope: 'page',
    words: 'board stages backlog columns cards lanes lane swimlanes grid rows',
    render: function (sc, pg) {
      var rc = viewRecipe('page:' + pg.id, 'kanban'),
        fields = kgFields(kbnRows(pg.id)),
        col = kgField(fields, rc.cols),
        own = (col && col.key !== 'stage') || kgField(fields, rc.rows);
      return h('div', null, kgBar(pg, rc, fields), own ? kgView(pg, rc, fields) : plain(sc, pg));
    },
  });
  [
    ['Lanes', 'Cards in rows by owner or kind', 'lanes lane swimlanes rows owner kind', 'own:owner', 'stage'],
    ['Grid', 'Rows by one property, columns by another', 'grid cells rows columns property cross', 'kind', 'own:owner'],
  ].forEach(function (x, n) {
    vpAlso({
      id: 'kanban',
      label: x[0],
      icon: 'kanban',
      group: 'Plan',
      about: x[1],
      words: x[2],
      sketch: function () {
        return vpGrid(n ? 4 : 3, n ? 5 : 4, true);
      },
      use: function (pg) {
        setViewRecipe('page:' + pg.id, 'kanban', { rows: x[3], cols: x[4] });
      },
    });
  });
})();
