/* ---------- following links from row to row (spec/55) ----------
 A path is a list of steps, and each step is one link. It goes along a link column, back along another table's link
 column, or along a research link. A path is spelled out and at most four steps long, so it can never run in circles.
 A column of a list is a path and what to read at its end. Where a path ends at several rows, the column lists them
 all or works out one number from them. Each row counts once, however many ways lead to it. */
var TLP = { max: 4 };
var TLP_HOW = [
  ['', 'Show each'],
  ['count', 'How many'],
  ['sum', 'Total'],
  ['avg', 'Average'],
  ['min', 'Lowest'],
  ['max', 'Highest'],
];
/* what can be read from any note, whether or not it is a row */
var TLP_KEYS = [
  ['', 'Name', 'text'],
  ['kind', 'Kind', 'text'],
  ['status', 'Trust', 'text'],
  ['owner', 'Owner', 'text'],
  ['version', 'Version', 'text'],
  ['asOf', 'As of', 'date'],
  ['start', 'Start', 'date'],
  ['due', 'Due', 'date'],
  ['validFrom', 'True from', 'date'],
  ['validTo', 'True until', 'date'],
];
/* the research links of the open workspace: note -> [{rel, way, id, status}] */
var TLP_REL = { list: null, by: {} };
function tlRels() {
  if (TLP_REL.list === R) return TLP_REL.by;
  var by = {};
  (R || []).forEach(function (r) {
    var l = String(r.label || '').toLowerCase();
    if (!l || !r.from || !r.to) return;
    (by[r.from] = by[r.from] || []).push({ rel: l, way: 'to', id: r.to });
    (by[r.to] = by[r.to] || []).push({ rel: l, way: 'from', id: r.from });
  });
  TLP_REL = { list: R, by: by };
  return by;
}
/* the rows one step away, each once. A link to a deleted row leads nowhere. */
function tlStep(id, s) {
  var out = [],
    seen = {},
    add = function (x) {
      if (!seen[x] && partRec(x)) {
        seen[x] = 1;
        out.push(x);
      }
    };
  if (s.back)
    (tlIndex().back[id] || []).forEach(function (b) {
      if (b.table === s.of && b.col === s.back) add(b.row);
    });
  else if (s.rel)
    (tlRels()[id] || []).forEach(function (r) {
      if (r.rel === s.rel && r.way === s.way) add(r.id);
    });
  else (((partRec(id) || {}).cells || {})[s.col] || []).forEach(add);
  return out;
}
function tlWalk(ids, path) {
  (path || []).forEach(function (s) {
    var seen = {},
      next = [];
    ids.forEach(function (id) {
      tlStep(id, s).forEach(function (x) {
        if (!seen[x]) next.push(x);
        seen[x] = 1;
      });
    });
    ids = next;
  });
  return ids;
}
/* where a path ends: {table}, or {any: true} after a research link */
function tlPlace(from, path) {
  var at = from.fromTable ? { table: from.fromTable } : { any: true, kind: from.fromKind };
  (path || []).forEach(function (s) {
    var c = s.col && at.table && tlColIn(at.table, s.col);
    at = s.back ? { table: s.of } : c && c.to ? { table: c.to } : { any: true };
  });
  return at;
}
function tlColIn(table, colId) {
  return tblCols(table).find(function (c) {
    return c.id === colId;
  });
}
/* the columns to read at a place: [{col} or {key}, with label and type] */
function tlReads(place) {
  if (!place.table)
    return TLP_KEYS.map(function (k) {
      return { key: k[0], label: k[1], type: k[2] };
    });
  return tblCols(place.table)
    .filter(function (c) {
      return !c.to;
    })
    .map(function (c) {
      return { col: c.id, label: c.label, type: c.type, options: c.options };
    })
    .concat([{ key: '', label: 'Name', type: 'text' }, { key: 'status', label: 'Trust', type: 'text' }]);
}
/* a research link read from either end, in words */
function tlRelSay(s) {
  if (s.way === 'to') return s.rel;
  var m = VERB_MODEL[s.rel];
  return (m && m.inverse) || 'what ' + s.rel + ' it';
}
/* the steps out of a place: [{step, label, place}] */
function tlWays(place) {
  var out = [],
    seen = {};
  if (place.table) {
    tblCols(place.table).forEach(function (c) {
      if (c.to) out.push({ step: { col: c.id }, label: c.label, table: c.to });
    });
    tlInto(place.table).forEach(function (x) {
      out.push({ step: { back: x.col.id, of: x.table }, label: tlStepSay(place, { back: x.col.id, of: x.table }), table: x.table });
    });
  }
  var by = tlRels();
  tlStarts(place.table ? { fromTable: place.table } : { fromKind: place.kind || '' }).forEach(function (id) {
    (by[id] || []).forEach(function (r) {
      var k = r.rel + '|' + r.way;
      if (seen[k]) return;
      seen[k] = 1;
      out.push({ step: { rel: r.rel, way: r.way }, label: tlRelSay(r), rel: true });
    });
  });
  return out;
}
/* A step in words. Two columns of one table that link here are told apart by their names. */
function tlStepSay(place, s) {
  if (s.rel) return tlRelSay(s);
  if (!s.back) return (tlColIn(place.table, s.col) || { label: 'a removed column' }).label;
  var many = tlInto(place.table).filter(function (x) {
      return x.table === s.of;
    }).length;
  return tlTableName(s.of) + (many > 1 ? ' (' + (tlColIn(s.of, s.back) || { label: '?' }).label + ')' : '');
}
/* "Supplier › Country" */
function tlPathSay(from, path) {
  return (path || []).map(function (s, i) {
    return tlStepSay(tlPlace(from, path.slice(0, i)), s);
  });
}
function tlSpecRead(from, c) {
  return tlReads(tlPlace(from, c.path)).find(function (r) {
    return c.col ? r.col === c.col : r.key === (c.key || '');
  });
}
function tlSpecSay(from, c) {
  var r = tlSpecRead(from, c),
    way = tlPathSay(from, c.path),
    how = c.agg && c.agg !== 'count' ? tlHow(c.agg).toLowerCase() : '';
  if (c.agg === 'count') return 'How many: ' + way.join(' \u203a ');
  /* a link and its own name read as the link alone */
  if (!way.length || !r || c.col || c.key) way.push(r ? r.label : 'Removed column');
  return way.join(' \u203a ') + (how ? ' (' + how + ')' : '');
}
function tlHow(a) {
  return (TLP_HOW.find(function (x) {
    return x[0] === a;
  }) || TLP_HOW[0])[1];
}
/* what one row says for the end of a path */
function tlRead(id, c) {
  if (c.col) {
    var v = ((partRec(id) || {}).cells || {})[c.col];
    return v == null ? '' : v;
  }
  if (!c.key) return tlName(id);
  var r = partRec(id) || {};
  if (c.key === 'status') return recNow('items', id) ? r.status || 'not checked' : '';
  if (c.key === 'kind') return r.kind ? kindName(r.kind) : 'note';
  return llVal(r, c.key);
}
/* can this path end at several rows? */
function tlMany(from, path) {
  return (path || []).some(function (s, i) {
    if (s.back || s.rel) return true;
    var t = tlPlace(from, path.slice(0, i)).table;
    return (tlIndex().rows[t] || []).some(function (r) {
      return (((partRec(r) || {}).cells || {})[s.col] || []).length > 1;
    });
  });
}
/* One value from the rows at the end of a path. The rows are already each there once. */
function tlFold(ids, c) {
  if (c.agg === 'count') return ids.length;
  var vals = ids
    .map(function (id) {
      return tlRead(id, c);
    })
    .filter(function (v) {
      return v !== '' && v != null;
    });
  if (!c.agg) return vals;
  if (!vals.length) return '';
  if (c.agg === 'min' || c.agg === 'max')
    return vals.reduce(function (a, b) {
      return (c.agg === 'min' ? b < a : b > a) ? b : a;
    });
  var nums = vals.filter(function (v) {
    return typeof v === 'number';
  });
  if (!nums.length) return '';
  var sum = nums.reduce(function (a, b) {
    return a + b;
  }, 0);
  return c.agg === 'avg' ? sum / nums.length : sum;
}

/* ---------- filters ----------
 Filters that follow the same link speak of the same row at its end: "a quote for steel" and "a quote under 50" ask for
 one quote that is both. Marked `not`, they ask that there is no such row. The filter "some" asks only for a row. */
var TLP_OPS = [
  ['=', 'is'],
  ['!=', 'is not'],
  ['has', 'contains'],
  ['<', 'is under'],
  ['>', 'is over'],
  ['<=', 'is at most'],
  ['>=', 'is at least'],
  ['empty', 'is empty'],
  ['full', 'is filled in'],
];
function tlTest(v, op, want) {
  if (op === 'empty') return v === '' || v == null;
  if (op === 'full') return v !== '' && v != null;
  if (op === 'has') return String(v).toLowerCase().indexOf(String(want).toLowerCase()) >= 0;
  if (typeof v === 'boolean') v = v ? 'yes' : 'no';
  return llCmp(v, op, want);
}
function tlPasses(id, conds) {
  var groups = {};
  return (
    conds.every(function (c) {
      if (!(c.path || []).length) return c.op === 'some' || tlTest(tlRead(id, c), c.op, c.val);
      var k = tlGroupKey(c);
      (groups[k] = groups[k] || []).push(Object.assign({}, c, { path: c.path.slice(1), not: false }));
      return true;
    }) &&
    Object.keys(groups).every(function (k) {
      var on = JSON.parse(k),
        hit = tlStep(id, on[0]).some(function (x) {
          return tlPasses(x, groups[k]);
        });
      return on[1] ? !hit : hit;
    })
  );
}
function tlGroupKey(c) {
  return JSON.stringify([c.path[0], c.not ? 1 : 0]);
}
/* where a list starts: every row of a table, or every note of a kind */
function tlStarts(ll) {
  if (ll.fromTable) return (tlIndex().rows[ll.fromTable] || []).slice();
  return I.filter(function (i) {
    return i.kind === ll.fromKind && !tblOf(elmParent(i.id));
  }).map(function (i) {
    return i.id;
  });
}
if (window.__calls && window.__store) window.__tlp = { walk: tlWalk, passes: tlPasses, ways: tlWays, place: tlPlace };
