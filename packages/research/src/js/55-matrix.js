/* ---------- Matrix view (spec/38) ----------
   Two forms: a 2 x 2 and a comparison grid.
   The 2 x 2 places things by two of their values, such as impact and effort. A line marks the middle of each
   axis. Drag a card, or use the arrow keys, to change its values, with Undo. The comparison grid shows things
   side by side, one column each, with a row per field. It marks values that differ from the rest of the row,
   and a cell can be edited in place. */
/* every field the rows use: own fields, typed fields and properties, each with a reader */
var MX_OWN = [
  ['impact', 'Impact', 'items'],
  ['pri', 'Priority', 'plans'],
  ['owner', 'Owner', ''],
];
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
  rows.forEach(function (r) {
    if (r.ref.c === 'items' && typeof extraFields === 'function')
      extraFields(r.rec.kind).forEach(function (f) {
        add(
          'f:' + f.id,
          f.label,
          function (x) {
            return x.rec.f && x.rec.f[f.id] != null ? x.rec.f[f.id] : '';
          },
          { levels: f.type === 'select' ? f.options : null, type: f.type },
        );
      });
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
function mxAxes(rows) {
  return mxFields(rows).filter(function (fd) {
    if (typeof CMP_SKIP !== 'undefined' && CMP_SKIP.test(fd.key)) return false;
    var vs = rows
      .map(function (r) {
        return fd.get(r) === '' ? null : mxNum(fd.get(r), fd);
      })
      .filter(function (x) {
        return x != null;
      });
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
    lo = Math.min.apply(null, vs),
    hi = Math.max.apply(null, vs);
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
      vs.every(function (x) {
        return x === 0 || x === 1;
      }) &&
      rows.some(function (r) {
        return typeof fd.get(r) === 'boolean';
      }),
  };
}
/* turn a position back into a value of the field's own sort */
function mxValue(t, sc, fd) {
  var raw = sc.lo + t * (sc.hi - sc.lo);
  if (sc.bool) return raw >= 0.5;
  if (sc.words) {
    var i = Math.max(0, Math.min(sc.words.length - 1, Math.round(raw)));
    return fd.levels ? fd.levels[i] : sc.words[i];
  }
  if (sc.ints) return Math.round(raw);
  return Math.round(raw * 10) / 10;
}
var MX_W = 560,
  MX_VW = 700,
  MX_H = 420,
  MX_PAD = 46;
function mxCard(r, X, Y, sx, sy) {
  var vx = mxNum(X.get(r), X),
    vy = mxNum(Y.get(r), Y),
    px = MX_PAD + ((vx - sx.lo) / (sx.hi - sx.lo)) * (MX_W - 2 * MX_PAD),
    py = MX_H - MX_PAD - ((vy - sy.lo) / (sy.hi - sy.lo)) * (MX_H - 2 * MX_PAD),
    g = svgEl('g', {
      class: 'mx-card',
      tabindex: '0',
      role: 'button',
      'data-id': r.ref.id,
      'data-x': String(X.get(r)),
      'data-y': String(Y.get(r)),
      'aria-label':
        r.title + ': ' + X.label + ' ' + X.get(r) + ', ' + Y.label + ' ' + Y.get(r) + '. Arrow keys change them.',
    }),
    t = svgEl('text', { x: px + 9, y: py + 4, class: 'tl-label' });
  g.append(svgEl('circle', { cx: px, cy: py, r: 7, class: 'mx-dot' }));
  t.textContent = trunc(r.title, 26);
  g.append(t);
  var save = function (tx, ty) {
    var ch = [];
    var nx = mxValue(tx, sx, X),
      ny = mxValue(ty, sy, Y);
    if (String(nx) !== String(X.get(r))) ch.push({ row: r, role: X.key, src: X.key, value: nx });
    if (String(ny) !== String(Y.get(r))) ch.push({ row: r, role: Y.key, src: Y.key, value: ny });
    if (ch.length) setRoles(ch, '"' + trunc(r.title, 40) + '" moved on the matrix').catch(handleErr);
  };
  var tx0 = (px - MX_PAD) / (MX_W - 2 * MX_PAD),
    ty0 = (MX_H - MX_PAD - py) / (MX_H - 2 * MX_PAD);
  mxDrag(g, function (dx, dy, box) {
    save(Math.max(0, Math.min(1, tx0 + dx / box)), Math.max(0, Math.min(1, ty0 - dy / box)));
  });
  g.addEventListener('focus', function () {
    S.pvFocus = r.ref.id;
  });
  if (S.pvFocus === r.ref.id)
    setTimeout(function () {
      if (g.isConnected) g.focus({ preventScroll: true });
    }, 0);
  g.addEventListener('keydown', function (e) {
    var stx = sx.words ? 1 / Math.max(1, sx.hi - sx.lo) : 0.1,
      sty = sy.words ? 1 / Math.max(1, sy.hi - sy.lo) : 0.1,
      m = { ArrowRight: [stx, 0], ArrowLeft: [-stx, 0], ArrowUp: [0, sty], ArrowDown: [0, -sty] }[e.key];
    if (!m) return;
    e.preventDefault();
    save(Math.max(0, Math.min(1, tx0 + m[0])), Math.max(0, Math.min(1, ty0 + m[1])));
  });
  return g;
}
/* a drag in screen pixels, scaled to the drawing; reports the move on release */
function mxDrag(g, done) {
  g.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    var x0 = e.clientX,
      y0 = e.clientY,
      svg = g.ownerSVGElement,
      k = svg ? svg.getBoundingClientRect().width / MX_VW : 1;
    g.setPointerCapture(e.pointerId);
    var move = function (ev) {
      g.setAttribute('transform', 'translate(' + (ev.clientX - x0) / k + ',' + (ev.clientY - y0) / k + ')');
    };
    var up = function (ev) {
      g.removeEventListener('pointermove', move);
      g.removeEventListener('pointerup', up);
      g.removeAttribute('transform');
      var dx = (ev.clientX - x0) / k,
        dy = (ev.clientY - y0) / k;
      if (Math.abs(dx) + Math.abs(dy) > 4) done(dx, dy, MX_W - 2 * MX_PAD);
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', up);
  });
}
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
  both.forEach(function (r) {
    svg.append(mxCard(r, A.X, A.Y, A.sx, A.sy));
  });
  return svg;
}
/* the two axis pickers and the quarter names */
function mxControls(axes, A, q, key) {
  var pick = function (label, cur, other, k) {
    var s = h(
      'select',
      { 'aria-label': label },
      axes
        .filter(function (a) {
          return a !== other;
        })
        .map(function (a) {
          return h('option', { value: a.key, text: a.label });
        }),
    );
    s.value = cur.key;
    s.addEventListener('change', function () {
      var o = {};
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
  return h('div', { class: 'row tl-ctl' }, pick('Across', A.X, A.Y, 'x'), pick('Up', A.Y, A.X, 'y'), names);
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
function mxQuad(rows, rc, key) {
  var axes = mxAxes(rows),
    X =
      axes.find(function (a) {
        return a.key === rc.x;
      }) || axes[0],
    Y =
      axes.find(function (a) {
        return a.key === rc.y && a !== X;
      }) ||
      axes.find(function (a) {
        return a !== X;
      }),
    both = rows.filter(function (r) {
      return mxNum(X.get(r), X) != null && mxNum(Y.get(r), Y) != null;
    }),
    A = { X: X, Y: Y, sx: mxScale(both, X), sy: mxScale(both, Y) },
    q = rc.q || ['', '', '', ''],
    left = rows.length - both.length;
  return h(
    'div',
    null,
    mxControls(axes, A, q, key),
    h('div', { class: 'tl-wrap' }, mxSvg(both, A, q)),
    left
      ? h('p', {
          class: 'small mute',
          text:
            nOf(left, 'thing lacks', 'things lack') +
            ' one of the two values, so ' +
            (left === 1 ? 'it is' : 'they are') +
            ' left out.',
        })
      : null,
    mxTable(both, A, q),
  );
}
