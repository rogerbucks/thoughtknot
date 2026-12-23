/* ---------- Matrix view (spec/38) ----------
   Two forms: a 2 x 2 and a comparison grid.
   The 2 x 2 places things by two of their values, such as impact and effort. A line marks the middle of each
   axis. The dots, and the list of things with no place yet, are in 55b. The comparison grid shows things side by
   side, one column each, with a row per field. It marks values that differ from the rest of the row, and a cell
   can be edited in place. */
/* every field the rows use: own fields, typed fields and properties, each with a reader */
var MX_OWN = [
  ['impact', 'Impact', 'items'],
  ['pri', 'Priority', 'plans'],
  ['owner', 'Owner', ''],
];
/* The typed fields of every kind here, one entry for each field id. Two kinds can share a field and offer different
   choices, so the choices are joined, and kinds keeps each kind's own list. */
function mxTyped(rows) {
  var by = {},
    out = [],
    seen = {};
  rows.forEach(function (r) {
    if (r.ref.c !== 'items' || seen[r.rec.kind]) return;
    seen[r.rec.kind] = 1;
    extraFields(r.rec.kind).forEach(function (f) {
      var o = by[f.id],
        opts = f.type === 'select' ? f.options || [] : [];
      if (!o) out.push((o = by[f.id] = { id: f.id, label: f.label, type: f.type, levels: null, kinds: {} }));
      o.kinds[r.rec.kind] = opts;
      if (f.type !== 'select') return;
      o.levels = (o.levels || []).concat(
        opts.filter(function (x) {
          return (o.levels || []).indexOf(x) < 0;
        }),
      );
    });
  });
  return out;
}
function mxFields(rows) {
  var out = [],
    seen = {};
  var add = function (key, label, get, extra) {
    if (seen[key]) return;
    if (
      rows.filter(function (r) {
        return get(r) !== '' && get(r) != null;
      }).length < 1
    )
      return;
    seen[key] = 1;
    out.push(Object.assign({ key: key, label: label, get: get }, extra || {}));
  };
  MX_OWN.forEach(function (o) {
    add(
      'own:' + o[0],
      o[1],
      function (r) {
        return (!o[2] || r.ref.c === o[2]) && r.rec[o[0]] != null ? r.rec[o[0]] : '';
      },
      { levels: o[0] === 'impact' || o[0] === 'pri' ? ['Low', 'Medium', 'High'] : null },
    );
  });
  mxTyped(rows).forEach(function (f) {
    add(
      'f:' + f.id,
      f.label,
      function (x) {
        return x.rec.f && x.rec.f[f.id] != null ? x.rec.f[f.id] : '';
      },
      { levels: f.levels, type: f.type, kinds: f.kinds },
    );
  });
  rows.forEach(function (r) {
    Object.keys(r.rec.props || {}).forEach(function (k) {
      add('p:' + k, k, function (x) {
        return (x.rec.props || {})[k] != null ? x.rec.props[k] : '';
      });
    });
  });
  return out;
}
/* a value as a position on an axis: numbers as they are, words in a known order, yes and no as 1 and 0 */
var MX_WORDS = ['very low', 'low', 'medium', 'high', 'very high'];
function mxNum(v, fd) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  var s = String(v).trim().toLowerCase();
  if (fd.levels) {
    var i = fd.levels
      .map(function (x) {
        return String(x).toLowerCase();
      })
      .indexOf(s);
    if (i >= 0) return i;
  }
  if (s === 'med') s = 'medium';
  var w = MX_WORDS.indexOf(s);
  if (w >= 0) return w;
  if (s === 'yes' || s === 'no') return s === 'yes' ? 1 : 0;
  return s !== '' && !isNaN(Number(s)) ? Number(s) : null;
}
/* the fields that can be an axis; keep lists chosen ones, which stay even when every value is now the same */
function mxAxes(rows, keep) {
  return mxFields(rows).filter(function (fd) {
    if (typeof CMP_SKIP !== 'undefined' && CMP_SKIP.test(fd.key)) return false;
    var vs = rows
      .map(function (r) {
        return fd.get(r) === '' ? null : mxNum(fd.get(r), fd);
      })
      .filter(function (x) {
        return x != null;
      });
    if (keep && keep.indexOf(fd.key) >= 0) return vs.length > 0;
    return (
      vs.length >= 2 &&
      vs.some(function (x) {
        return x !== vs[0];
      })
    );
  });
}
/* the axis range and, for words, the steps a drag snaps to */
function mxScale(rows, fd) {
  var vs = rows
      .map(function (r) {
        return mxNum(fd.get(r), fd);
      })
      .filter(function (x) {
        return x != null;
      }),
    words =
      fd.levels ||
      (rows.some(function (r) {
        return typeof fd.get(r) === 'string' && MX_WORDS.indexOf(String(fd.get(r)).toLowerCase()) >= 0;
      })
        ? ['Low', 'Medium', 'High']
        : null),
    lo = vs.length ? Math.min.apply(null, vs) : 0,
    hi = vs.length ? Math.max.apply(null, vs) : fd.type === 'bool' ? 1 : 10;
  if (words) ((lo = Math.min(lo, 0)), (hi = Math.max(hi, words.length - 1)));
  if (fd.type === 'percent') ((lo = 0), (hi = 100));
  return {
    ints: vs.every(function (x) {
      return Math.round(x) === x;
    }),
    lo: lo,
    hi: hi === lo ? lo + 1 : hi,
    words: words,
    bool:
      fd.type === 'bool' ||
      (vs.every(function (x) {
        return x === 0 || x === 1;
      }) &&
        rows.some(function (r) {
          return typeof fd.get(r) === 'boolean';
        })),
  };
}
/* the nearest choice that this kind of thing offers */
function mxNearest(fd, kind, i) {
  var own = (fd.kinds && fd.kinds[kind]) || fd.levels,
    best = own[0];
  own.forEach(function (x) {
    if (Math.abs(fd.levels.indexOf(x) - i) < Math.abs(fd.levels.indexOf(best) - i)) best = x;
  });
  return best;
}
/* turn a position back into a value of the field's own sort */
function mxValue(t, sc, fd, kind) {
  var raw = sc.lo + t * (sc.hi - sc.lo);
  if (sc.bool) return raw >= 0.5;
  if (sc.words) {
    var i = Math.max(0, Math.min(sc.words.length - 1, Math.round(raw)));
    return fd.levels ? mxNearest(fd, kind, i) : sc.words[i];
  }
  if (sc.ints) return Math.round(raw);
  return Math.round(raw * 10) / 10;
}
var MX_W = 560,
  MX_VW = 700,
  MX_H = 420,
  MX_PAD = 46;
/* the picture: frame, middle lines, axis names, quarter names and one dot per thing */
function mxSvg(both, A, q) {
  var svg = svgEl('svg', {
      class: 'mx',
      viewBox: '0 0 ' + MX_VW + ' ' + MX_H,
      width: MX_VW,
      height: MX_H,
      role: 'group',
      'aria-label': A.Y.label + ' against ' + A.X.label,
    }),
    mid = [MX_PAD + (MX_W - 2 * MX_PAD) / 2, MX_PAD + (MX_H - 2 * MX_PAD) / 2];
  svg.append(
    svgEl('rect', { x: MX_PAD, y: MX_PAD, width: MX_W - 2 * MX_PAD, height: MX_H - 2 * MX_PAD, class: 'mx-frame' }),
    svgEl('line', { x1: mid[0], y1: MX_PAD, x2: mid[0], y2: MX_H - MX_PAD, class: 'mx-mid' }),
    svgEl('line', { x1: MX_PAD, y1: mid[1], x2: MX_W - MX_PAD, y2: mid[1], class: 'mx-mid' }),
  );
  var lab = function (x, y, t, cls, anchor) {
    var e = svgEl('text', { x: x, y: y, class: cls, 'text-anchor': anchor || 'start' });
    e.textContent = t;
    svg.append(e);
    return e;
  };
  lab(MX_W / 2, MX_H - 12, A.X.label + ' \u2192', 'mx-axis', 'middle');
  lab(14, MX_H / 2, A.Y.label + ' \u2192', 'mx-axis', 'middle').setAttribute(
    'transform',
    'rotate(-90 14 ' + MX_H / 2 + ')',
  );
  [
    [MX_PAD + 6, MX_PAD + 16],
    [mid[0] + 6, MX_PAD + 16],
    [MX_PAD + 6, mid[1] + 16],
    [mid[0] + 6, mid[1] + 16],
  ].forEach(function (p, i) {
    if (q[i]) lab(p[0], p[1], q[i], 'mx-qname');
  });
  mxDots(both, A).forEach(function (g) {
    svg.append(g);
  });
  return svg;
}
/* the two axis pickers, the swap between them and the quarter names. Picking the field the other axis shows swaps
   the two. A field that shares no thing with the other axis says so, because that pair would show nothing. */
function mxControls(axes, A, q, key, rows) {
  var swap = function () {
    setViewRecipe(key, 'matrix', { x: A.Y.key, y: A.X.key, q: [q[3] || '', q[1] || '', q[2] || '', q[0] || ''] });
  };
  var pick = function (label, cur, other, k) {
    var s = h(
      'select',
      { 'aria-label': label },
      axes.map(function (a) {
        return h('option', {
          value: a.key,
          text: a.label + (a !== other && a !== cur ? mxHint(rows, a, other) : ''),
        });
      }),
    );
    s.value = cur.key;
    s.addEventListener('change', function () {
      if (s.value === other.key) return swap();
      var o = { x: A.X.key, y: A.Y.key };
      o[k] = s.value;
      setViewRecipe(key, 'matrix', o);
    });
    return h('label', { class: 'small' }, label + ' ', s);
  };
  var names = btn('Name the quarters', function () {
    openForm(
      'Name the quarters',
      ['Top left', 'Top right', 'Bottom left', 'Bottom right'].map(function (t, i) {
        return { id: 'q' + i, label: t, value: q[i] || '' };
      }),
      'Save',
      function (v) {
        setViewRecipe(key, 'matrix', { q: [v.q0, v.q1, v.q2, v.q3] });
      },
    );
  });
  var turn = btn('\u21c4 Swap', swap, 'mx-swap');
  turn.setAttribute('aria-label', 'Swap across and up');
  turn.title = 'Swap across and up';
  return h(
    'div',
    { class: 'row tl-ctl' },
    pick('Across', A.X, A.Y, 'x'),
    turn,
    pick('Up', A.Y, A.X, 'y'),
    mxNewField(A, key),
    names,
  );
}
/* the same in words: each thing, its two values and its quarter */
function mxTable(both, A, q) {
  var X = A.X,
    Y = A.Y;
  return tbl(
    ['What', X.label, Y.label, 'Quarter'],
    both.map(function (r) {
      var hiX = mxNum(X.get(r), X) - A.sx.lo > (A.sx.hi - A.sx.lo) / 2,
        hiY = mxNum(Y.get(r), Y) - A.sy.lo > (A.sy.hi - A.sy.lo) / 2,
        qi = (hiY ? 0 : 2) + (hiX ? 1 : 0),
        named = [
          'High ' + Y.label + ', low ' + X.label,
          'High ' + Y.label + ', high ' + X.label,
          'Low ' + Y.label + ', low ' + X.label,
          'Low ' + Y.label + ', high ' + X.label,
        ][qi];
      return h(
        'tr',
        { 'data-id': r.ref.id },
        td(r.title),
        td(String(X.get(r))),
        td(String(Y.get(r))),
        td(q[qi] || named),
      );
    }),
  );
}
function mxQuad(rows, rc, key, scope) {
  var axes = mxOffer(rows, rc),
    A = mxPair(axes, rows, rc),
    X = A.X,
    Y = A.Y,
    both = rows.filter(function (r) {
      return mxAt(r, X) != null && mxAt(r, Y) != null;
    }),
    q = rc.q || ['', '', '', ''];
  A.sx = mxScale(both.length ? both : rows, X);
  A.sy = mxScale(both.length ? both : rows, Y);
  return h(
    'div',
    null,
    mxControls(axes, A, q, key, rows),
    both.length ? null : mxNone(mxAxes(rows, [rc.x, rc.y]), A, rows, key),
    plSide(plFrame('Matrix', mxSvg(both, A, q)), mxTray(rows, A, key, scope)),
    both.length ? mxTable(both, A, q) : null,
  );
}
