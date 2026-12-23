/* Brushes (spec/14): what the pen draws with. A stroke keeps the same points with every brush, so erasing, picking and
   Convert treat them alike. `tip` on a stroke says which one; a plain pen has none. wide: how much broader than its size
   a brush draws. */
var INK_TIPS = [
  { id: 'pen', name: 'Fine pen' },
  { id: 'felt', name: 'Felt tip', wide: 1.7 },
  { id: 'marker', name: 'Marker', wide: 1.6 },
  { id: 'brush', name: 'Brush', wide: 2.2 },
  { id: 'pencil', name: 'Pencil' },
  { id: 'chalk', name: 'Chalk', wide: 2.4 },
  { id: 'dash', name: 'Dashed' },
  { id: 'dots', name: 'Dotted', wide: 1.2 },
];
function inkBroad(tip) {
  return (
    INK_TIPS.find(function (t) {
      return t.id === inkTipOf(tip);
    }).wide || 1
  );
}
/* how wide a stroke looks, for the eraser, picking and the glow */
function inkFat(e) {
  return inkWide(e) * (e.hl ? 1 : inkBroad(e.tip));
}
/* only a known style is ever drawn, whatever the data says */
function inkTipOf(v) {
  return INK_TIPS.some(function (t) {
    return t.id === v;
  })
    ? v
    : 'pen';
}
function inkTipNow() {
  try {
    return inkTipOf(localStorage.getItem('rb.tip'));
  } catch (e) {
    return 'pen';
  }
}
function inkTipSet(v) {
  try {
    localStorage.setItem('rb.tip', v);
  } catch (e) {}
}
function inkTipName(v) {
  return INK_TIPS.find(function (t) {
    return t.id === v;
  }).name;
}
/* A marker has a slanted tip: thick one way and thin the other. The outline is one shape for each step, and all go
   round the same way, so where they overlap nothing is cut out. */
function inkNib(ps, w) {
  var n = Math.max(1.5, w) * 0.8,
    r = function (v) {
      return Math.round(v * 10) / 10;
    },
    l = ps.length === 1 ? [ps[0], { x: ps[0].x + 0.5, y: ps[0].y + 0.5 }] : ps;
  return l
    .slice(1)
    .map(function (b, i) {
      var a = l[i],
        q = [
          [a.x - n, a.y + n],
          [a.x + n, a.y - n],
          [b.x + n, b.y - n],
          [b.x - n, b.y + n],
        ];
      if (b.x - a.x + (b.y - a.y) > 0) q.reverse();
      return (
        'M' +
        q
          .map(function (p) {
            return r(p[0]) + ' ' + r(p[1]);
          })
          .join('L') +
        'Z'
      );
    })
    .join('');
}

/* ---------- brush and chalk ---------- */
/* The width of these lines changes along the way. First, the points of a line at even steps, with how far along each is. */
function inkEven(ps, step) {
  var out = [{ x: ps[0].x, y: ps[0].y, d: 0 }],
    d = 0,
    next = step;
  ps.slice(1).forEach(function (b, i) {
    var a = ps[i],
      n = Math.hypot(b.x - a.x, b.y - a.y);
    for (; n && next <= d + n; next += step) {
      var k = (next - d) / n;
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, d: next });
    }
    d += n;
  });
  var z = ps[ps.length - 1];
  if (d > out[out.length - 1].d) out.push({ x: z.x, y: z.y, d: d });
  return out;
}
/* One outline round the line. body.half gives half the width on one side, at a place. d is how far along the place is,
   and all is how long the line is. down is 1 where the pen goes down, and -1 where it goes up. */
function inkBody(ps, w, body) {
  var l = inkEven(ps, body.step || Math.max(2, w * 0.4)),
    all = l[l.length - 1].d,
    lean = 0,
    there = [],
    back = [],
    dot = w * 0.7,
    r = function (v) {
      return Math.round(v * 10) / 10;
    };
  if (l.length < 2)
    return [
      'M' + r(ps[0].x - dot),
      r(ps[0].y),
      'a',
      dot,
      dot,
      '0 1 0',
      2 * dot,
      '0a',
      dot,
      dot,
      '0 1 0',
      -2 * dot,
      '0Z',
    ].join(' ');
  l.forEach(function (p, i) {
    var a = l[Math.max(0, i - 1)],
      b = l[Math.min(l.length - 1, i + 1)],
      n = Math.hypot(b.x - a.x, b.y - a.y) || 1,
      ux = (b.x - a.x) / n,
      uy = (b.y - a.y) / n;
    lean = i ? lean * 0.85 + uy * 0.15 : uy;
    var f = body.half(w, p.d, all, lean, 1),
      g = body.half(w, p.d, all, lean, 2);
    there.push(r(p.x - uy * f) + ' ' + r(p.y + ux * f));
    back.push(r(p.x + uy * g) + ' ' + r(p.y - ux * g));
  });
  return 'M' + there.concat(back.reverse()).join('L') + 'Z';
}
/* core: the width of the line round the outline, which keeps its corners round and its ends from vanishing */
var INK_BODY = {
  /* a brush starts and ends in a point, and presses harder on the way down */
  brush: {
    core: 0.3,
    half: function (w, d, all, down) {
      var k = Math.min(1, Math.min(d, all - d) / Math.min(all / 2, 5 * w + 8) || 0);
      return w * 0.8 * Math.sin((k * Math.PI) / 2) * (0.75 + 0.4 * down);
    },
  },
  /* chalk crumbles, so its edges are rough: always in the same way for the same stroke */
  chalk: {
    core: 0.3,
    step: 2.5,
    half: function (w, d, all, down, side) {
      var k = Math.sin(d * 12.9 + side * 78.2) * 43758.5;
      return w * 0.95 + (k - Math.floor(k) - 0.6) * (0.8 + w * 0.22);
    },
  },
};
/* the line of a stroke that is on the canvas, set again as it is drawn, moved or rubbed: lines is one or more parts */
function inkTrace(path, lines) {
  var w = +path.getAttribute('stroke-width');
  path.setAttribute(
    'd',
    lines
      .map(function (ps) {
        if (!ps.length) return '';
        if (path.__body) return inkBody(ps, path.__w, path.__body);
        return path.classList.contains('marker') ? inkNib(ps, path.__w || w) : inkD(ps);
      })
      .join(' '),
  );
}
/* Pencil and chalk are the same line with paper showing through: one small pattern for each colour on this canvas. Its id
   is new each time, because a pattern in a hidden canvas draws nothing. */
var INK_GRAINS = 0,
  INK_CHALK = {};
/* Chalk catches the paper in crumbs: dabs of three sizes, always in the same places. One that crosses the side of the
   pattern goes on at the other side, so no seam shows. */
function inkCrumbs(n, long, seed) {
  var d = '',
    k = seed,
    rnd = function (m) {
      k = (k * 16807) % 2147483647;
      return Math.round((k / 2147483647) * m * 10) / 10;
    };
  while (n--) {
    var x = rnd(32),
      y = rnd(30),
      go = 'l' + rnd(long) + ' ' + (rnd(1.6) - 0.8).toFixed(1);
    d += 'M' + x + ' ' + y + go;
    if (x > 28) d += 'M' + (x - 32).toFixed(1) + ' ' + y + go;
    if (y < 2 || y > 28) d += 'M' + x + ' ' + (y < 2 ? y + 30 : y - 30).toFixed(1) + go;
  }
  return d;
}
function inkGrainOf(tip, id, col) {
  if (tip !== 'chalk')
    return s(
      'pattern',
      { id: id, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(38)' },
      s('rect', { width: 7, height: 7, fill: col, opacity: 0.45 }),
      s('path', {
        d: 'M0 1h3M4.5 .6h2M1 2.6h4.5M0 4.2h2M3.4 4.4h3.4M.6 5.9h3M5 6.2h1.6',
        stroke: col,
        'stroke-width': 0.9,
        fill: 'none',
      }),
    );
  INK_CHALK.d = INK_CHALK.d || [inkCrumbs(420, 1, 7), inkCrumbs(230, 1.8, 11), inkCrumbs(46, 2.6, 23)];
  return s(
    'pattern',
    { id: id, width: 32, height: 30, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(-24)' },
    s('rect', { width: 32, height: 30, fill: col, opacity: 0.1 }),
    INK_CHALK.d.map(function (d, i) {
      return s('path', {
        d: d,
        stroke: col,
        'stroke-width': [0.6, 1, 1.6][i],
        'stroke-linecap': 'round',
        fill: 'none',
      });
    }),
  );
}
function inkGrain(svg, col, tip) {
  var all = (svg.__grain = svg.__grain || {}),
    key = tip + col;
  if (all[key]) return all[key];
  var id = (all[key] = 'inkgrain' + ++INK_GRAINS),
    defs = svg.querySelector('defs') || svg.insertBefore(s('defs', null), svg.firstChild);
  defs.append(inkGrainOf(tip, id, col));
  return id;
}
/* gives a stroke its style; svg is where the pattern of a pencil or chalk is kept */
function inkStyled(path, tip, svg, ps) {
  tip = inkTipOf(tip);
  if (tip === 'pen') return path;
  var w = +path.getAttribute('stroke-width'),
    col = path.getAttribute('stroke');
  path.classList.add(tip);
  if (tip === 'marker') {
    path.__w = w;
    path.setAttribute('fill', col);
    path.setAttribute('stroke-width', 0.8);
    inkTrace(path, [ps]);
  } else if (INK_BODY[tip]) {
    path.__w = w;
    path.__body = INK_BODY[tip];
    col = tip === 'chalk' ? 'url(#' + inkGrain(svg, col, tip) + ')' : col;
    path.setAttribute('fill', col);
    path.setAttribute('stroke', col);
    path.setAttribute('stroke-width', INK_BODY[tip].core * w);
    inkTrace(path, [ps]);
  } else if (tip === 'dash') path.setAttribute('stroke-dasharray', 2.2 * w + 4 + ' ' + (2 * w + 4));
  else if (tip === 'dots') {
    path.setAttribute('stroke-width', inkBroad(tip) * w);
    path.setAttribute('stroke-dasharray', '0.1 ' + (2.4 * w + 3));
  } else if (tip === 'felt') path.setAttribute('stroke-width', inkBroad(tip) * w);
  else path.setAttribute('stroke', 'url(#' + inkGrain(svg, col, tip) + ')');
  return path;
}
/* a short wave in this style, for the buttons */
function inkSample(tip) {
  var ps = [],
    v = s('svg', { viewBox: '0 0 48 24', 'aria-hidden': 'true', class: 'tk-tip' });
  for (var i = 0; i <= 24; i++) ps.push({ x: 5 + i * 1.6, y: 12 + 6 * Math.sin(i / 2.6) });
  v.append(inkStyled(inkPath(ps, 'currentColor', 2.5), tip, v, ps));
  return v;
}
/* the brushes above the sizes; a press sets the brush and leaves the row open, so the size can follow */
function inkTips() {
  var row = h('div', { class: 'tk-tips', role: 'group', 'aria-label': 'Brush' });
  INK_TIPS.forEach(function (t) {
    row.append(
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': t.id === inkTipNow() ? 'true' : 'false',
          onclick: function () {
            inkTipSet(t.id);
            row.querySelectorAll('button').forEach(function (b) {
              b.setAttribute('aria-pressed', b === this ? 'true' : 'false');
            }, this);
            var b = document.getElementById('tkInkSize');
            if (b) b.replaceWith(inkSizeBtn());
          },
        },
        inkSample(t.id),
        t.name,
      ),
    );
  });
  return row;
}
