/* ---------- Decision table view (spec/38) ----------
   Rules as rows: conditions on the left, outcomes on the right, in the style of a DMN decision table. A rule is
   any element with properties named "if <input>" or "when <input>" (its conditions) and "then <output>" (its
   outcomes). An empty condition matches anything. The table checks itself: rules that overlap with different
   outcomes, and cases no rule covers. A Try row shows which rule a case meets. Editing a cell edits that
   property, with Undo. */
var DT_IF = /^(if|when)\s+(.+)$/i,
  DT_THEN = /^then\s+(.+)$/i;
function dtParts(r) {
  var c = {},
    o = {};
  Object.keys(r.rec.props || {}).forEach(function (k) {
    var a = DT_IF.exec(k),
      b = DT_THEN.exec(k),
      v = r.rec.props[k];
    if (a) c[a[2].trim().toLowerCase()] = { key: k, v: v };
    else if (b) o[b[1].trim().toLowerCase()] = { key: k, v: v };
  });
  return { c: c, o: o };
}
/* every thing with a condition or an outcome; ok says it has both. n is its number in the table. */
function dtAll(rows) {
  return rows
    .map(function (r) {
      var p = dtParts(r);
      return { row: r, c: p.c, o: p.o };
    })
    .filter(function (x) {
      return Object.keys(x.c).length || Object.keys(x.o).length;
    })
    .sort(function (a, b) {
      return (
        (a.row.order == null ? 1e9 : a.row.order) - (b.row.order == null ? 1e9 : b.row.order) ||
        String(a.row.title).localeCompare(String(b.row.title))
      );
    })
    .map(function (x, i) {
      x.n = i + 1;
      x.ok = !!(Object.keys(x.c).length && Object.keys(x.o).length);
      return x;
    });
}
function dtRules(rows) {
  return dtAll(rows).filter(function (x) {
    return x.ok;
  });
}
function dtCols(rules, part) {
  var out = [];
  rules.forEach(function (x) {
    Object.keys(x[part]).forEach(function (k) {
      if (out.indexOf(k) < 0) out.push(k);
    });
  });
  return out;
}
/* a condition is a value, a list of values ("a, b") or "-" / empty for any; "not x" excludes */
function dtAllows(cond, val) {
  if (!cond || cond.v === '' || cond.v === '-' || cond.v == null) return true;
  var list = Array.isArray(cond.v) ? cond.v : String(cond.v).split(',');
  list = list.map(function (s) {
    return String(s).trim().toLowerCase();
  });
  var v = String(val).trim().toLowerCase();
  if (list.length === 1 && /^not\s+/.test(list[0])) return v !== list[0].replace(/^not\s+/, '');
  return list.indexOf(v) >= 0;
}
function dtMatches(rule, inputs, cs) {
  return cs.every(function (k) {
    return dtAllows(rule.c[k], inputs[k]);
  });
}
/* the values each input takes anywhere in the table, for the checks and the Try row */
function dtValues(rules, cs) {
  var vals = {};
  cs.forEach(function (k) {
    var s = {};
    rules.forEach(function (x) {
      var c = x.c[k];
      if (!c || c.v === '' || c.v === '-') return;
      (Array.isArray(c.v) ? c.v : String(c.v).split(',')).forEach(function (v) {
        var t = String(v)
          .trim()
          .replace(/^not\s+/i, '');
        if (t) s[t.toLowerCase()] = t;
      });
    });
    vals[k] = Object.keys(s).map(function (x) {
      return s[x];
    });
    if (
      rules.some(function (x) {
        return x.c[k] && /^not\s+/i.test(String(x.c[k].v));
      })
    )
      vals[k].push('(other)');
  });
  return vals;
}
function dtSame(a, b, os) {
  return os.every(function (k) {
    return String((a.o[k] || {}).v || '') === String((b.o[k] || {}).v || '');
  });
}
/* every case built from the known values, up to a limit; each lists the rules it meets */
var DT_CASES = 400;
function dtCheck(rules, cs, os, policy) {
  var vals = dtValues(rules, cs),
    cases = [{}];
  cs.forEach(function (k) {
    var next = [];
    cases.forEach(function (c) {
      (vals[k].length ? vals[k] : ['(any)']).forEach(function (v) {
        if (next.length < DT_CASES)
          next.push(
            Object.assign(
              {},
              c,
              (function () {
                var o = {};
                o[k] = v;
                return o;
              })(),
            ),
          );
      });
    });
    cases = next;
  });
  var gaps = [],
    clash = {};
  cases.forEach(function (c) {
    var hit = rules.filter(function (x) {
      return dtMatches(x, c, cs);
    });
    if (!hit.length) gaps.push(c);
    else if (policy !== 'first' && hit.length > 1)
      hit.slice(1).forEach(function (x) {
        if (!dtSame(hit[0], x, os)) clash[hit[0].row.ref.id + '|' + x.row.ref.id] = [hit[0], x];
      });
  });
  return {
    gaps: gaps,
    clash: Object.keys(clash).map(function (k) {
      return clash[k];
    }),
    capped: cases.length >= DT_CASES,
  };
}
function dtCaseText(c, cs) {
  return cs
    .map(function (k) {
      return k + ' = ' + c[k];
    })
    .join(', ');
}
function dtEdit(x, name, part) {
  var cur = x[part][name],
    key = cur ? cur.key : (part === 'c' ? 'if ' : 'then ') + name;
  openForm(
    (part === 'c' ? 'If ' : 'Then ') + name + ': ' + trunc(x.row.title, 40),
    [
      {
        id: 'v',
        label: part === 'c' ? 'Condition (a value, a list "a, b", "not a", or empty for any)' : 'Outcome',
        value: cur ? cmpText(cur.v) : '',
      },
    ],
    'Save',
    function (v) {
      return setRoles(
        [{ row: x.row, role: key, src: 'p:' + key, value: v.v === '' || v.v === '\u2013' ? '' : v.v }],
        (part === 'c' ? 'Condition' : 'Outcome') + ' of "' + trunc(x.row.title, 40) + '" changed',
      );
    },
  );
}
