/* ---------- live lists over tables (spec/55) ----------
 A live list can start from a table or a kind of note, and follow links. It keeps the question, never the rows:
 {fromTable or fromKind, show: columns, where: filters, each: a path for one line per match, by, desc, sum}.
 Rows with no match are shown, so a gap is an answer too. A total counts each row once, whatever the list joins, and
 says how many of the rows behind it are not checked. Editing a cell edits the row it came from. */
var TLL = { show: 24, where: 24 };

function tlIs(ll) {
  return !!(ll && (ll.fromTable || ll.fromKind));
}
gw.schema('livelists', function (o) {
  var path = function (p) {
      if (p == null) return;
      if (!Array.isArray(p) || p.length > TLP.max)
        throw IntegrityError('A list follows at most ' + TLP.max + ' links in a row.');
      p.forEach(function (s) {
        if (!s || (!s.col && !(s.back && s.of) && !(s.rel && (s.way === 'to' || s.way === 'from'))))
          throw IntegrityError('Each step of a path names a link.');
      });
    },
    each = function (list, max, what, fn) {
      if (list == null) return;
      if (!Array.isArray(list) || list.length > max) throw IntegrityError('A list has at most ' + max + ' ' + what + '.');
      list.forEach(fn);
    };
  each(o.show, TLL.show, 'columns', function (c) {
    path(c && c.path);
    if (
      c.agg &&
      !TLP_HOW.some(function (x) {
        return x[0] === c.agg;
      })
    )
      throw IntegrityError('Unknown way to add up: ' + c.agg);
  });
  each(o.where, TLL.where, 'filters', function (c) {
    path(c && c.path);
    if (
      c.op !== 'some' &&
      !TLP_OPS.some(function (x) {
        return x[0] === c.op;
      })
    )
      throw IntegrityError('Unknown filter: ' + c.op);
  });
  path(o.each);
  if (o.sum) ['down', 'across', 'val'].forEach(function (k) {
    if (o.sum[k]) path(o.sum[k].path);
  });
  return o;
});

/* the lines of a list: [{id, m}], where m is the matched row when the list has one line per match */
function tlLines(ll) {
  var lines = [];
  tlStarts(ll)
    .filter(function (id) {
      return tlPasses(id, ll.where || []);
    })
    .forEach(function (id) {
      if (!(ll.each || []).length) return lines.push({ id: id });
      var ms = tlWalk([id], ll.each);
      /* a filter on the same path picks the lines too */
      var own = (ll.where || [])
        .filter(function (c) {
          return tlUnder(c.path, ll.each) && !c.not;
        })
        .map(function (c) {
          return Object.assign({}, c, { path: c.path.slice(ll.each.length) });
        })
        .filter(function (c) {
          return c.op !== 'some' || c.path.length;
        });
      ms = ms.filter(function (m) {
        return tlPasses(m, own);
      });
      if (!ms.length) lines.push({ id: id, m: '' });
      ms.forEach(function (m) {
        lines.push({ id: id, m: m });
      });
    });
  if (ll.by == null || !(ll.show || [])[ll.by]) return lines;
  var c = ll.show[ll.by],
    dir = ll.desc ? -1 : 1,
    val = function (l) {
      var v = tlFold(tlEnds(ll, l, c), c);
      return Array.isArray(v) ? v[0] : v;
    };
  return lines
    .map(function (l) {
      return { l: l, v: val(l) };
    })
    .sort(function (a, b) {
      var x = a.v === '' || a.v == null,
        y = b.v === '' || b.v == null;
      if (x || y) return x - y;
      if (typeof a.v === 'number' && typeof b.v === 'number') return (a.v - b.v) * dir;
      return String(a.v).localeCompare(String(b.v)) * dir;
    })
    .map(function (x) {
      return x.l;
    });
}
/* does a path start with another one? */
function tlUnder(path, head) {
  return (
    !!(head || []).length &&
    JSON.stringify((path || []).slice(0, head.length)) === JSON.stringify(head)
  );
}
/* the rows a column reads for one line, each once */
function tlEnds(ll, line, c) {
  if (tlUnder(c.path, ll.each)) return line.m ? tlWalk([line.m], c.path.slice(ll.each.length)) : [];
  return tlWalk([line.id], c.path);
}
/* the total under a column: every row it reads, in all the lines together, counted once */
function tlTotal(ll, lines, c) {
  var seen = {},
    ids = [],
    r = tlSpecRead(ll, c);
  lines.forEach(function (l) {
    tlEnds(ll, l, c).forEach(function (id) {
      if (!seen[id]) ids.push(id);
      seen[id] = 1;
    });
  });
  if (c.agg === 'count') return { how: 'count', v: ids.length };
  if (!r || (r.type !== 'number' && r.type !== 'percent')) return null;
  var how = c.agg || (r.type === 'percent' ? 'avg' : 'sum');
  return { how: how, v: tlFold(ids, Object.assign({}, c, { agg: how })) };
}
/* every row behind a list, and how many of them nobody has checked */
function tlTrust(ll, lines) {
  var seen = {},
    n = 0,
    open = 0,
    add = function (id) {
      if (!id || seen[id]) return;
      seen[id] = 1;
      var i = recNow('items', id);
      if (!i) return;
      n++;
      if ((i.status || 'not checked') === 'not checked') open++;
    };
  lines.forEach(function (l) {
    add(l.id);
    add(l.m);
    (ll.show || []).forEach(function (c) {
      (c.path || []).forEach(function (s, i) {
        tlEnds(ll, l, { path: c.path.slice(0, i + 1) }).forEach(add);
      });
    });
  });
  return { n: n, open: open };
}
function tlTrustSay(t) {
  if (!t.n) return '';
  return t.open
    ? t.open + ' of the ' + nOf(t.n, 'row', 'rows') + ' behind this ' + (t.open === 1 ? 'is' : 'are') + ' not checked.'
    : 'Every row behind this has been checked.';
}

/* ---------- a list in words ---------- */
function tlFrom(ll) {
  return ll.fromTable ? tlTableName(ll.fromTable) : 'Every ' + kindName(ll.fromKind);
}
function tlOpSay(c) {
  var op = TLP_OPS.find(function (o) {
    return o[0] === c.op;
  });
  return (op ? op[1] : c.op) + (/^(empty|full)$/.test(c.op) ? '' : ' ' + c.val);
}
/* filters that share their first link are read together, as they ask for one and the same row */
function tlWhereSay(ll, list) {
  list = [].concat(list);
  var c = list[0];
  if (!(c.path || []).length || (list.length < 2 && !c.not && c.op !== 'some')) return tlSpecSay(ll, c) + ' ' + tlOpSay(c);
  var next = tlPlace(ll, [c.path[0]]),
    from = next.table ? { fromTable: next.table } : { fromKind: '' },
    more = list
      .filter(function (x) {
        return x.op !== 'some' || x.path.length > 1;
      })
      .map(function (x) {
        var y = Object.assign({}, x, { path: x.path.slice(1), not: false });
        return x.op === 'some' ? tlPathSay(from, y.path).join(' \u203a ') + ' is there' : tlWhereSay(from, y);
      });
  return (c.not ? 'no ' : 'a ') + tlOne(tlStepSay(tlPlace(ll, []), c.path[0])) + (more.length ? ' where ' + more.join(' and ') : '');
}
function tlSay(ll) {
  var groups = {},
    order = [],
    has = [],
    own = [];
  (ll.where || []).forEach(function (c) {
    if (!(c.path || []).length) return own.push(tlWhereSay(ll, c));
    var k = tlGroupKey(c);
    if (!groups[k]) order.push((groups[k] = []));
    groups[k].push(c);
  });
  order.forEach(function (g) {
    var one = g.length < 2 && !g[0].not && g[0].op !== 'some';
    (one ? own : has).push(tlWhereSay(ll, g));
  });
  return (
    tlFrom(ll) +
    (has.length ? ' with ' + has.join(' and ') : '') +
    (own.length ? ' where ' + own.join(' and ') : '') +
    ((ll.each || []).length
      ? ', one line per ' +
        tlPathSay(ll, ll.each)
          .map(tlOne)
          .join(' \u203a ')
      : '') +
    '.'
  );
}

/* ---------- making and changing one ---------- */
/* a first set of columns: the table's own, its links, and how many rows link to it */
function tlFirst(from) {
  if (from.fromKind) return [{ key: '' }, { key: 'status' }, { key: 'owner' }];
  return tblCols(from.fromTable)
    .map(function (c) {
      return c.to ? { path: [{ col: c.id }] } : { col: c.id };
    })
    .concat(
      tlInto(from.fromTable).map(function (x) {
        return { path: [{ back: x.col.id, of: x.table }] };
      }),
    )
    .slice(0, TLL.show);
}
function tlNew(from, more) {
  var rec = Object.assign({ name: trunc(tlFrom(from) + ' list', 200), show: tlFirst(from), where: [] }, from, more || {});
  return llSave(rec).then(function (id) {
    LL.open = id;
    LL.picked = {};
    return id;
  });
}
/* one change to a list, with Undo */
function tlSave(ll, f, label) {
  return tlRun([opUpd('livelists', recNow('livelists', ll.id), f)], label).catch(handleErr);
}

if (window.__calls && window.__store)
  window.__tll = {
    say: tlSay,
    make: tlNew,
    lines: function (ll) {
      return tlLines(ll).map(function (l) {
        return ll.show
          .map(function (c) {
            var v = tlFold(tlEnds(ll, l, c), c);
            return Array.isArray(v) ? v.join('+') : String(v);
          })
          .join('|');
      });
    },
    totals: function (ll) {
      var lines = tlLines(ll);
      return ll.show.map(function (c) {
        var t = tlTotal(ll, lines, c);
        return t ? t.how + ' ' + t.v : '-';
      });
    },
    trust: function (ll) {
      return tlTrustSay(tlTrust(ll, tlLines(ll)));
    },
  };
