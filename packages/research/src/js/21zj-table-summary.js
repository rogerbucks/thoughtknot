/* ---------- the summary of a list (spec/55) ----------
 Two choices make a summary: what goes down, and what goes across. Each cell counts or adds up the rows behind it, each
 row once, and a press shows those rows. A group rolls up along a link, such as Supplier to
 its Country. A date rolls up to its month, quarter and year. Both drill down again the same way. Nothing is stored but the two choices.
 A row linked to two groups is in both of them, so the totals are counted from the rows and not from the cells. */
var TLS = {
  parts: [
    ['day', 'Day', 10],
    ['month', 'Month', 7],
    ['quarter', 'Quarter', 0],
    ['year', 'Year', 4],
  ],
};

function tlSumFirst(ll) {
  var place = tlPlace(ll, []),
    link = tlWays(place).find(function (w) {
      return w.step.col;
    }),
    /* a column that names every row makes no groups */
    other = tlReads(place).find(function (r, i) {
      return i && r.type !== 'number' && r.type !== 'long';
    });
  return {
    down: link ? { path: [link.step], key: '' } : other ? tlSpecOf([], other) : { path: [], key: 'status' },
    across: null,
    val: { path: [], agg: 'count' },
  };
}
function tlSpecOf(path, r) {
  var c = { path: path };
  if (r.col) c.col = r.col;
  else c.key = r.key;
  return c;
}
/* Every way one line fills the wanted paths, as [end, end, end]. Paths that share a link share the row at its end, so
 a price is set against the product of its own quote. An end that is missing is ''. */
function tlJoin(id, paths) {
  var groups = {},
    sets = [
      paths.map(function (p) {
        return p && !p.length ? id : '';
      }),
    ];
  paths.forEach(function (p, i) {
    if (!p || !p.length) return;
    var k = JSON.stringify(p[0]);
    (groups[k] = groups[k] || []).push(i);
  });
  Object.keys(groups).forEach(function (k) {
    var at = groups[k],
      rest = paths.map(function (p, i) {
        return at.indexOf(i) >= 0 ? p.slice(1) : null;
      }),
      got = [];
    tlStep(id, JSON.parse(k)).forEach(function (x) {
      got = got.concat(tlJoin(x, rest));
    });
    if (!got.length) return;
    var next = [];
    sets.forEach(function (a) {
      got.forEach(function (b) {
        next.push(
          a.map(function (v, i) {
            return at.indexOf(i) >= 0 ? b[i] : v;
          }),
        );
      });
    });
    sets = next;
  });
  return sets;
}
/* the group a row falls in: {k: to compare, say: to read} */
function tlGroup(end, c) {
  if (!end) return { k: '', say: 'None' };
  if (!c.col && !c.key) return { k: end, say: tlName(end) };
  var v = tlRead(end, c);
  if (v === '' || v == null) return { k: '', say: 'Not filled in' };
  if (c.part && /^\d{4}-\d{2}/.test(v)) {
    if (c.part === 'quarter') v = v.slice(0, 4) + ' Q' + Math.ceil(+v.slice(5, 7) / 3);
    else
      v = v.slice(
        0,
        TLS.parts.find(function (p) {
          return p[0] === c.part;
        })[2],
      );
  }
  return { k: String(v), say: tlShown(v), n: typeof v === 'number' ? v : null };
}
/* {down: groups, across: groups, cells: {down|across: ids}, rows: {down: ids}, cols: {across: ids}, all: ids} */
function tlPivot(ll, lines) {
  var sum = ll.sum,
    specs = [sum.down, sum.across, sum.val],
    P = { down: [], across: [], cells: {}, rows: {}, cols: {}, all: [] },
    had = { d: {}, a: {}, ids: {} },
    putRow = function (k, box, id) {
      var h1 = (had.ids[k] = had.ids[k] || {});
      box = box || [];
      if (id && !h1[id]) {
        h1[id] = 1;
        box.push(id);
      }
      return box;
    },
    from = lines.map(function (l) {
      /* a line that stands for one match reads that match, not all of them */
      var under = specs.map(function (c) {
        return !!c && tlUnder(c.path, ll.each);
      });
      var a = tlJoin(
        l.id,
        specs.map(function (c, i) {
          return c && !under[i] ? c.path : null;
        }),
      );
      if (!under.some(Boolean)) return a;
      var b = l.m
        ? tlJoin(
            l.m,
            specs.map(function (c, i) {
              return under[i] ? c.path.slice(ll.each.length) : null;
            }),
          )
        : [['', '', '']];
      var out = [];
      a.forEach(function (x) {
        b.forEach(function (y) {
          out.push(
            x.map(function (v, i) {
              return under[i] ? y[i] : v;
            }),
          );
        });
      });
      return out;
    });
  from.forEach(function (sets) {
    sets.forEach(function (t) {
      var d = tlGroup(t[0], sum.down),
        a = sum.across ? tlGroup(t[1], sum.across) : { k: '', say: '' };
      if (!had.d['k' + d.k]) had.d['k' + d.k] = P.down.push(d);
      if (!had.a['k' + a.k]) had.a['k' + a.k] = P.across.push(a);
      var k = JSON.stringify([d.k, a.k]);
      P.cells[k] = putRow('c' + k, P.cells[k], t[2]);
      P.rows['k' + d.k] = putRow('d' + d.k, P.rows['k' + d.k], t[2]);
      P.cols['k' + a.k] = putRow('a' + a.k, P.cols['k' + a.k], t[2]);
      putRow('all', P.all, t[2]);
    });
  });
  /* a column that no row falls in says nothing; an empty line does, as it shows a gap */
  P.across = P.across.filter(function (a) {
    return a.k || P.cols['k'].length || !sum.across;
  });
  [P.down, P.across].forEach(function (g) {
    g.sort(function (x, y) {
      if (!x.k || !y.k) return !x.k - !y.k;
      return x.n != null && y.n != null ? x.n - y.n : x.say.localeCompare(y.say, undefined, { numeric: true });
    });
  });
  return P;
}
function tlSumVal(ids, c) {
  if (!ids || !ids.length) return '';
  var v = tlFold(ids, c);
  return Array.isArray(v) ? v.length : v;
}

/* ---------- rolling up and drilling down ---------- */
/* the coarser groups: along a link of the group's own row, or a longer stretch of time */
function tlUps(ll, c) {
  var place = tlPlace(ll, c.path),
    read = tlSpecRead(ll, c);
  if (read && read.type === 'date') {
    var i = TLS.parts.findIndex(function (p) {
      return p[0] === (c.part || 'day');
    });
    return TLS.parts.slice(i + 1).map(function (p) {
      return { label: p[1], to: Object.assign({}, c, { part: p[0] }) };
    });
  }
  if (c.col || c.key || !place.table) return [];
  var own = tlReads(place)
    .filter(function (r, i) {
      return i && r.col && /^(select|bool|text|date)$/.test(r.type);
    })
    .map(function (r) {
      return { label: r.label, to: tlSpecOf(c.path, r) };
    });
  return (c.path.length < TLP.max ? tlWays(place) : [])
    .filter(function (w) {
      return w.step.col;
    })
    .map(function (w) {
      return { label: w.label, to: { path: c.path.concat([w.step]), key: '' } };
    })
    .concat(own);
}
/* the finer group one step down, or null */
function tlDown(ll, c) {
  if (c.part && c.part !== 'day') {
    var i = TLS.parts.findIndex(function (p) {
      return p[0] === c.part;
    });
    return { label: TLS.parts[i - 1][1], to: Object.assign({}, c, { part: TLS.parts[i - 1][0] }) };
  }
  var path = c.path || [];
  if (!path.length) return null;
  var to = { path: c.col || c.key ? path : path.slice(0, -1), key: '' };
  return to.path.length ? { label: tlSpecSay(ll, to), to: to } : null;
}

if (window.__calls && window.__store)
  Object.assign(window.__tll, {
    sum: function (ll) {
      var P = tlPivot(ll, tlLines(ll)),
        v = function (ids) {
          return tlShown(tlSumVal(ids, ll.sum.val)) || '-';
        };
      return P.down
        .map(function (d) {
          return (
            d.say +
            ': ' +
            (ll.sum.across
              ? P.across
                  .map(function (a) {
                    return a.say + ' ' + v(P.cells[JSON.stringify([d.k, a.k])]);
                  })
                  .join(', ') + ', '
              : '') +
            'all ' +
            v(P.rows['k' + d.k])
          );
        })
        .concat(['All ' + v(P.all)]);
    },
    ups: function (ll, c) {
      return tlUps(ll, c);
    },
    down: tlDown,
    first: tlSumFirst,
  });
