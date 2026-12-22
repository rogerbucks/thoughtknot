/* Pen styles (spec/14): fine pen, marker, pencil and dashed. A stroke keeps the same points in every style, so
   erasing, picking and Convert treat them alike. `tip` on a stroke says which one; a plain pen has none. */
var INK_TIPS = [
  { id: 'pen', name: 'Fine pen' },
  { id: 'marker', name: 'Marker' },
  { id: 'pencil', name: 'Pencil' },
  { id: 'dash', name: 'Dashed' },
];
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
/* the line of a stroke that is on the canvas, set again as it is drawn, moved or rubbed: lines is one or more parts */
function inkTrace(path, lines) {
  var w = +path.getAttribute('stroke-width');
  path.setAttribute(
    'd',
    lines
      .map(function (ps) {
        return path.classList.contains('marker') ? inkNib(ps, path.__w || w) : inkD(ps);
      })
      .join(' '),
  );
}
/* Pencil is the same line with paper showing through: one small pattern for each colour on this canvas. Its id is new
   each time, because a pattern in a hidden canvas draws nothing. */
var INK_GRAINS = 0;
function inkGrain(svg, col) {
  var all = (svg.__grain = svg.__grain || {});
  if (all[col]) return all[col];
  var id = (all[col] = 'inkgrain' + ++INK_GRAINS),
    defs = svg.querySelector('defs') || svg.insertBefore(s('defs', null), svg.firstChild);
  defs.append(
    s(
      'pattern',
      { id: id, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(38)' },
      s('rect', { width: 7, height: 7, fill: col, opacity: 0.45 }),
      s('path', {
        d: 'M0 1h3M4.5 .6h2M1 2.6h4.5M0 4.2h2M3.4 4.4h3.4M.6 5.9h3M5 6.2h1.6',
        stroke: col,
        'stroke-width': 0.9,
        fill: 'none',
      }),
    ),
  );
  return id;
}
/* gives a stroke its style; svg is where a pencil's pattern is kept */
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
  } else if (tip === 'dash') path.setAttribute('stroke-dasharray', 2.2 * w + 4 + ' ' + (2 * w + 4));
  else path.setAttribute('stroke', 'url(#' + inkGrain(svg, col) + ')');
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
/* the row of styles above the sizes; a press sets the style and leaves the row open, so the size can follow */
function inkTips() {
  var row = h('div', { class: 'tk-tips', role: 'group', 'aria-label': 'Pen style' });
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
