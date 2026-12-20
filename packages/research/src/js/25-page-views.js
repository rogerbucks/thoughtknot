/* ---------- per-page views ---------- */
var VIEWKINDS = {
  spatial: 'Spatial',
  board: 'Board',
  table: 'Table',
  list: 'List',
  outline: 'Indented list',
  graph: 'Graph',
  kanban: 'Kanban',
};
function viewsFor(c) {
  return c.kind === 'kanban'
    ? ['kanban', 'table', 'list']
    : c.kind === 'spatial'
      ? ['spatial', 'table', 'list', 'graph']
      : ['board', 'table', 'list', 'outline', 'graph'];
}
function viewOf(pg, c) {
  var v = ((pg && pg.views) || {})[c.id];
  return viewsFor(c).indexOf(v) >= 0 ? v : c.kind === 'kanban' ? 'kanban' : c.kind;
}
function elemsOf(c) {
  var ctx = { cid: c.id, filter: c.filter || {}, view: c.kind !== 'board' };
  return {
    ctx: ctx,
    items: itemsIn(ctx),
    notes:
      c.kind === 'board'
        ? EL.filter(function (e) {
            return e.type === 'note' && inC(e, ctx);
          })
        : [],
  };
}
function renderView(c, view) {
  var E = elemsOf(c),
    ctx = E.ctx;
  if (c.kind === 'kanban') {
    if (view === 'kanban') return cBody(c);
    var rows = P.slice().sort(function (a, b) {
      return STAGES.indexOf(a.stage || 'Backlog') - STAGES.indexOf(b.stage || 'Backlog');
    });
    if (view === 'list')
      return h(
        'ul',
        null,
        rows.map(function (p) {
          return h('li', null, h('b', { text: (p.stage || 'Backlog') + ': ' }), p.action);
        }),
      );
    return tbl(
      ['Stage', 'Priority', 'Action'],
      rows.map(function (p) {
        return h('tr', null, td(p.stage || 'Backlog'), td(p.pri), td(p.action));
      }),
    );
  }
  if (view === 'board') return cBody(Object.assign({}, c, { kind: 'board' }));
  if (view === 'spatial') return cBody(c);
  var its = E.items,
    ns = E.notes;
  if (view === 'table') return tableView(c, its, ns);
  if (view === 'list') return listView(c, its, ns);
  if (!its.length && !ns.length) return h('p', { class: 'empty', text: 'Nothing here yet.' });
  if (view === 'graph') {
    var ids = {};
    its.forEach(function (i) {
      ids[i.id] = 1;
    });
    var rs = R.filter(function (r) {
      return ids[r.from] && ids[r.to];
    });
    return its.length
      ? h('div', { class: 'gview' }, mapSvg(its, rs))
      : h('p', { class: 'empty', text: 'No items to draw.' });
  }
  if (view === 'outline') {
    return h(
      'ul',
      { class: 'outline' },
      KINDS.map(function (k) {
        var ki = its.filter(function (i) {
          return i.kind === k[0];
        });
        if (!ki.length) return null;
        return h(
          'li',
          null,
          h('b', { text: k[1] }),
          h(
            'ul',
            null,
            ki.map(function (i) {
              var out = R.filter(function (r) {
                  return r.from === i.id && itemById(r.to);
                }),
                nn = ns.filter(function (n) {
                  return n.itemId === i.id;
                });
              return h(
                'li',
                null,
                nameCode(i),
                ' ',
                pill(i.status),
                out.length || nn.length
                  ? h(
                      'ul',
                      null,
                      out.map(function (r) {
                        return h('li', { text: r.label + ' \u2192 ' + itemById(r.to).name });
                      }),
                      nn.map(function (n) {
                        return h('li', { class: 'mute', text: 'Note: ' + n.text });
                      }),
                    )
                  : null,
              );
            }),
          ),
        );
      }),
      ns.filter(function (n) {
        return !n.itemId;
      }).length
        ? h(
            'li',
            null,
            h('b', { text: 'Notes' }),
            h(
              'ul',
              null,
              ns
                .filter(function (n) {
                  return !n.itemId;
                })
                .map(function (n) {
                  return h('li', { text: n.text });
                }),
            ),
          )
        : null,
    );
  }
  if (view === 'list')
    return h(
      'ul',
      null,
      its.map(function (i) {
        return h('li', null, nameCode(i), ' ', pill(i.status));
      }),
      ns.map(function (n) {
        return h('li', { class: 'mute', text: 'Note: ' + n.text });
      }),
    );
  return tbl(
    ['Name', 'Kind', 'Status'],
    its
      .map(function (i) {
        return h('tr', null, td(nameCode(i)), td(i.kind), td(pill(i.status)));
      })
      .concat(
        ns.map(function (n) {
          return h('tr', null, td(n.text), td('note'), td(''));
        }),
      ),
  );
}
