/* Smart templates, what they say (spec/48): the same notes as a table, as headings in Document, and for Claude.
   All of it is worked out from the canvas each time, so moving a note or a link is the only edit there is. */
function smText(id) {
  var e = elmOf(id);
  return e ? brLine(e.text) : '';
}
function smZones(g) {
  return (g.members || []).map(grpById).filter(smZone);
}
/* a tree's links, from its own notes outwards, so a branch added with the link dot counts too */
function smBranches(g) {
  var seen = {},
    out = [],
    todo = leaves(g).slice(),
    from = {};
  EL.forEach(function (e) {
    if (e.type === 'link' && (e.container || 'main') === (g.container || 'main'))
      (from[e.from] = from[e.from] || []).push(e);
  });
  todo.forEach(function (id) {
    seen[id] = 1;
  });
  for (var i = 0; i < todo.length; i++)
    (from[todo[i]] || []).forEach(function (l) {
      if (!elmOf(l.to)) return;
      out.push(l);
      if (!seen[l.to]) {
        seen[l.to] = 1;
        todo.push(l.to);
      }
    });
  return out;
}
/* {title, kind, cols, rows: [{id, cells}]}. Starter notes nobody has typed over are left out. */
function smRead(g) {
  var K = SM[g.smart.k],
    out = { id: g.id, title: g.label || K.title, kind: K.label, cols: K.cols, rows: [] },
    real = function (id) {
      return !!elmOf(id) && !smStarter(cvRec(id));
    };
  if (K.kids) {
    out.cols = ['From', 'When', 'Leads to'];
    smBranches(g).forEach(function (l) {
      if (real(l.from) && real(l.to)) out.rows.push({ id: l.to, cells: [smText(l.from), l.label || '', smText(l.to)] });
    });
    return out;
  }
  if (!K.cols) out.cols = ['Idea', g.smart.x || K.x, g.smart.y || K.y, 'Part'];
  var about = smHub(g),
    hub = about && real(about) ? smText(about) : '';
  smZones(g).forEach(function (z) {
    leaves(z)
      .filter(real)
      .forEach(function (id) {
        var t = smText(id);
        out.rows.push({ id: id, cells: K.cols ? [z.label, t, hub] : [t, z.smart.x || '', z.smart.y || '', z.label] });
      });
  });
  return out;
}
function smOnPage(pg) {
  var on = {};
  ((pg && pg.containers) || []).forEach(function (cid) {
    if (!pHidden(pg.id, cid)) on[cid] = 1;
  });
  return EL.filter(function (e) {
    return smOuter(e) && on[e.container || 'main'];
  });
}

/* ---------- Table ---------- */
function smEditBtn(id) {
  var n = cvRec(id),
    it = itemById(id);
  return docEdit(smText(id), function () {
    if (it) itemForm(it.kind, it);
    else if (n) noteForm(n, 0, 0, { cid: n.container || 'main', filter: {} });
  });
}
function smTable(g) {
  var r = smRead(g);
  return sec(
    r.title,
    r.rows.length
      ? tbl(
          r.cols.concat(['']),
          r.rows.map(function (row) {
            return h(
              'tr',
              { 'data-id': row.id },
              row.cells.map(function (x) {
                return td(x);
              }),
              td(smEditBtn(row.id)),
            );
          }),
        )
      : h('p', { class: 'empty', text: 'Type over the starter notes on the canvas and they show here.' }),
  );
}
regView('smart', {
  label: 'Table',
  icon: 'table',
  scope: 'page',
  rank: 45,
  group: 'Compare and decide',
  about: 'Smart notes side by side, one row each',
  fits: function (pid) {
    return smOnPage(pageById(pid)).length > 0;
  },
  lack: 'Every note in rows',
  render: function (sc, pg) {
    /* with no template on the page, its own notes in rows (58e) */
    if (!smOnPage(pg).length) return ntView(pg);
    return h('div', { class: 'stack tk-smart' }, smOnPage(pg).map(smTable));
  },
});

/* ---------- Document ---------- */
/* what goes under a group's heading: a template's parts get headings of their own, and a tree says where each answer leads */
function docInGroup(g, els, draw1) {
  if (!smOuter(g)) return els.map(draw1);
  var by = {},
    out = [];
  els.forEach(function (e) {
    by[e.id] = e;
  });
  var take = function (ids) {
    ids.forEach(function (id) {
      if (by[id]) out.push(draw1(by[id]));
      delete by[id];
    });
  };
  if (SM[g.smart.k].kids) {
    var next = {};
    smBranches(g).forEach(function (l) {
      (next[l.from] = next[l.from] || []).push(l);
    });
    els.forEach(function (e) {
      out.push(draw1(e));
      if (next[e.id])
        out.push(
          h(
            'ul',
            { class: 'tk-smbranch' },
            next[e.id].map(function (l) {
              return h('li', null, h('b', { text: (l.label || 'Then') + ': ' }), smText(l.to));
            }),
          ),
        );
    });
    return out;
  }
  take([smHub(g)]);
  smZones(g).forEach(function (z) {
    out.push(h('h4', { text: z.label }));
    take(leaves(z));
  });
  /* anything dropped in the frame but in no part */
  take(Object.keys(by));
  return out;
}

/* ---------- Claude reads the meaning too ---------- */
var smState = boardState;
boardState = function () {
  var st = smState.apply(this, arguments),
    all = EL.filter(smOuter);
  if (all.length)
    st.templates = all.map(function (g) {
      var r = smRead(g);
      return {
        name: r.title,
        kind: r.kind,
        columns: r.cols,
        rows: r.rows.map(function (x) {
          return x.cells;
        }),
      };
    });
  return st;
};

/* ---------- on the canvas: the names of the two questions, and the next-step button ---------- */
function smButton(gid, label, x, run) {
  var w = Math.ceil(textW('+ ' + label, 12, true)) + 20,
    b = s(
      'g',
      {
        class: 'sm-add',
        role: 'button',
        tabindex: '0',
        'aria-label': label,
        transform: 'translate(' + (x - w - 6) + ' 3)',
      },
      s('rect', { x: 0, y: 0, width: w, height: 26, rx: 13 }),
      s('text', { x: w / 2, y: 17, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 600 }, '+ ' + label),
    ),
    go = function (e) {
      e.stopPropagation();
      e.preventDefault();
      run();
    };
  b.setAttribute('data-sm', gid);
  b.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
  });
  b.addEventListener('click', go);
  b.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') go(e);
  });
  return b;
}
function smDress(svg, g, c) {
  var box = groupBox(g, c),
    at = box && svg.querySelector('.grp[data-id="' + g.id + '"]'),
    top = smOuter(g) ? g : smTopOf(g.id);
  if (!at || !top) return;
  var K = SM[top.smart.k];
  if (smOuter(g) && g.smart.x)
    at.append(
      s('text', { class: 'sm-axis', x: box.w / 2, y: box.h - 5, 'text-anchor': 'middle' }, g.smart.x + ' \u2192'),
      s(
        'text',
        { class: 'sm-axis', 'text-anchor': 'middle', transform: 'translate(12 ' + box.h / 2 + ') rotate(-90)' },
        g.smart.y + ' \u2192',
      ),
    );
  if (smZone(g) || K.kids)
    at.append(
      smButton(g.id, K.add, box.w, function () {
        var pick = K.kids && S.sel && leaves(g).indexOf(S.sel) >= 0 ? S.sel : '';
        smAdd(g.id, c, pick).catch(handleErr);
      }),
    );
}
var smSvg = boardSvg;
boardSvg = function (c) {
  var st = smSvg.apply(this, arguments),
    svg = st.querySelector('svg.board');
  c = c || MAIN;
  if (svg)
    EL.forEach(function (g) {
      if (g.type === 'group' && g.smart && inC(g, c)) smDress(svg, g, c);
    });
  return st;
};
