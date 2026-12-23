/* ---------- page views in the gallery (spec/43) ----------
   Every page view has a group and a few words on what it is for. It has the words people may type to find it, and
   a small picture of this page in it. A new view gives these to regView itself. One that gives none still shows,
   under More, with its icon as its picture. */
var VP_GROUPS = ['Read and write', 'See connections', 'Plan', 'Compare and decide', 'More'];
/* a way to draw that is part of another view, such as Tree in Graph. The gallery's box finds it by name.
   o: {id: the view it is in, label, icon, about, words, sketch, use(page)} */
var VP_ALSO;
function vpAlso(o) {
  (VP_ALSO = VP_ALSO || []).push(o);
}
/* the page in brief: enough to draw every small picture, read once each time the gallery opens. The pictures follow
   the page's tag filter, as the views do. */
function vpData(pg) {
  TV.on++;
  try {
    return vpRead(pg);
  } finally {
    TV.on--;
  }
}
function vpRead(pg) {
  var parts = pageParts(pg),
    D = { pg: pg, names: [], heads: [], boxes: [], kids: kidsOf(pg.id), rows: [], links: 0, sheets: 1 },
    ids = {};
  parts.forEach(function (p) {
    var ctx = { cid: p.c.id, filter: p.c.filter || {} };
    if (parts.length > 1) D.heads.push(p.c.name);
    p.notes.concat(p.items).forEach(function (e) {
      if (D.names.length < 60) D.names.push(e.kind ? itemLabel(e) : noteText(e));
      if (e.kind) ids[e.id] = 1;
      if (p.c.kind !== 'board' || p !== parts[0] || D.boxes.length >= 40) return;
      var b = boxOf(e.id, ctx);
      if (b) D.boxes.push({ x: b.x, y: b.y, w: b.w, h: b.h, item: !!e.kind, id: e.id });
    });
  });
  R.forEach(function (r) {
    if (ids[r.from] || ids[r.to]) D.links++;
  });
  D.rows = planEls({ page: pg.id });
  D.sheets = slidePages(pg).length;
  return D;
}
/* the parts of a small picture, on a sheet 160 by 100 */
function vpBox(x, y, w, hh, cls) {
  return s('rect', { x: x, y: y, width: Math.max(1, w), height: Math.max(1, hh), rx: 2, class: cls || 'vp-a' });
}
function vpLine(x1, y1, x2, y2) {
  return s('line', { x1: x1, y1: y1, x2: x2, y2: y2, class: 'vp-l' });
}
function vpText(x, y, t, n, big) {
  var e = s('text', { x: x, y: y, class: big ? 'vp-t' : 'vp-s' });
  e.textContent = trunc(String(t || ''), n || 26);
  return e;
}
function vpList(list, n, fn) {
  return list.slice(0, n).map(fn);
}
/* a day as a number, or nothing */
function vpDay(v) {
  return isoOk(v) ? Date.parse(v) / 864e5 : NaN;
}
/* the dated rows, each placed from 0 to 1 between the first day and the last */
function vpDated(D) {
  var out = [];
  D.rows.forEach(function (r) {
    var a = vpDay(r.start),
      b = vpDay(r.end),
      d = vpDay(r.date),
      from = isNaN(a) ? (isNaN(d) ? b : d) : a;
    if (!isNaN(from)) out.push({ t: r.title, a: from, b: isNaN(b) ? from : Math.max(from, b) });
  });
  if (!out.length) return out;
  out.sort(function (p, q) {
    return p.a - q.a;
  });
  var lo = out[0].a,
    hi = Math.max.apply(
      null,
      out.map(function (r) {
        return r.b;
      }),
    ),
    span = Math.max(1, hi - lo);
  return out.map(function (r) {
    return { t: r.t, a: (r.a - lo) / span, b: (r.b - lo) / span };
  });
}
function vpGrid(rows, cols, head) {
  var out = [],
    w = 144 / cols,
    t = 80 / rows;
  for (var r = 0; r < rows; r++)
    for (var c = 0; c < cols; c++)
      out.push(vpBox(8 + c * w, 10 + r * t, w - 2, t - 2, r === 0 && head ? 'vp-a' : c === 0 ? 'vp-b' : 'vp-c'));
  return out;
}
var VP_PIC = {
  whiteboard: function (D) {
    if (!D.boxes.length) return [];
    var x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    D.boxes.forEach(function (b) {
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    });
    var k = Math.min(144 / (x1 - x0), 84 / (y1 - y0), 0.35),
      dx = (160 - (x1 - x0) * k) / 2,
      dy = (100 - (y1 - y0) * k) / 2;
    return D.boxes.map(function (b) {
      return vpBox(dx + (b.x - x0) * k, dy + (b.y - y0) * k, b.w * k, b.h * k, b.item ? 'vp-b' : 'vp-a');
    });
  },
  document: function (D) {
    return [vpText(12, 18, D.pg.name, 20, true)].concat(
      vpList(D.names, 4, function (t, i) {
        return [vpText(12, 33 + i * 17, t, 34), vpLine(12, 38 + i * 17, 148, 38 + i * 17)];
      }),
    );
  },
  outline: function (D) {
    return [vpText(12, 16, D.pg.name, 22, true)].concat(
      vpList(D.names, 6, function (t, i) {
        return [vpLine(18, 24 + i * 12, 23, 24 + i * 12), vpText(27, 27 + i * 12, t, 28)];
      }),
    );
  },
  slides: function (D) {
    var n = Math.min(8, D.sheets);
    return [vpBox(20, 8, 120, 72, 'vp-c'), vpText(28, 24, D.pg.name, 18, true)].concat(
      vpList(D.names, 4, function (t, i) {
        return vpText(30, 38 + i * 11, t, 26);
      }),
      vpList([1, 1, 1, 1, 1, 1, 1, 1], n, function (_, i) {
        return s('circle', { cx: 80 + (i - (n - 1) / 2) * 8, cy: 90, r: 2, class: 'vp-d' });
      }),
    );
  },
  graph: function (D) {
    var n = Math.min(8, D.names.length + D.kids.length),
      out = [];
    for (var i = 0; i < n; i++) {
      var a = (i / n) * 2 * Math.PI - Math.PI / 2,
        x = 80 + 52 * Math.cos(a),
        y = 50 + 34 * Math.sin(a);
      out.push(vpLine(80, 50, x, y), s('circle', { cx: x, cy: y, r: 5, class: i % 2 ? 'vp-b' : 'vp-a' }));
    }
    return out.concat(s('circle', { cx: 80, cy: 50, r: 9, class: 'vp-d' }));
  },
  timeline: function (D) {
    return [vpLine(8, 52, 152, 52)].concat(
      vpList(vpDated(D), 7, function (r, i) {
        var x = 10 + r.a * 118,
          y = i % 2 ? 62 + (i % 3) * 8 : 32 - (i % 3) * 8;
        return [
          vpLine(x + 2, 52, x + 2, y + 4),
          vpBox(x, y, Math.max(18, (r.b - r.a) * 118), 8, i % 2 ? 'vp-b' : 'vp-a'),
        ];
      }),
    );
  },
  plan: function (D) {
    return vpList(vpDated(D), 6, function (r, i) {
      return [
        vpText(6, 19 + i * 14, r.t, 11),
        vpBox(56 + r.a * 90, 12 + i * 14, (r.b - r.a) * 90, 8, i % 2 ? 'vp-b' : 'vp-a'),
      ];
    });
  },
  matrix: function (D) {
    return [vpBox(12, 8, 136, 84, 'vp-c'), vpLine(80, 8, 80, 92), vpLine(12, 50, 148, 50)].concat(
      vpList(D.names, 7, function (_, i) {
        return s('circle', { cx: 28 + ((i * 47) % 108), cy: 20 + ((i * 29) % 62), r: 4, class: 'vp-d' });
      }),
    );
  },
  decision: function () {
    return vpGrid(4, 3, true).concat(vpText(12, 22, 'If'), vpText(108, 22, 'Then'));
  },
  /* the page's cards, in a column for each stage */
  kanban: function (D) {
    var cols = STAGES.map(function () {
      return [];
    });
    D.rows.forEach(function (r) {
      var at = STAGES.indexOf(kbnStage(r));
      if (at >= 0) cols[at].push(r);
    });
    return cols.map(function (list, i) {
      return [vpBox(6 + i * 30, 8, 28, 84, 'vp-c')].concat(
        vpList(list, 5, function (r, k) {
          return vpBox(8 + i * 30, 12 + k * 15, 24, 11, i % 2 ? 'vp-b' : 'vp-a');
        }),
      );
    });
  },
  workflow: function (D) {
    return vpList(D.rows, 4, function (r, i) {
      return [
        i ? vpLine(2 + i * 40, 50, 8 + i * 40, 50) : null,
        vpBox(8 + i * 38, 38, 30, 24, i % 2 ? 'vp-b' : 'vp-a'),
      ];
    });
  },
};
/* what the built-in views are for. `lack` says how to start one on a page that has no data for it yet. */
[
  ['whiteboard', 0, 'Place ideas freely', 'draw move sketch board whiteboard freely'],
  ['document', 0, 'Read it from top to bottom', 'read text write article report full'],
  ['outline', 0, 'See the structure', 'list structure headings contents overview'],
  ['slides', 0, 'Present it', 'present show talk meeting deck powerpoint'],
  ['graph', 1, 'What links to what', 'related links linked connected connections ideas network'],
  ['timeline', 2, 'When things happen', 'when due date dates time late', 'Drag notes onto dates'],
  ['plan', 2, 'What runs from when to when', 'when due gantt schedule start finish long', 'Draw a bar for each note'],
  ['workflow', 2, 'Steps, and who does each', 'steps process who next flow', 'Draw arrows between notes'],
  ['matrix', 3, 'Weigh things side by side', 'compare best options score choose priority', 'Drag notes into place'],
  ['decision', 3, 'If this, then that', 'rules rule decide choose if then', 'Type your first rule'],
].forEach(function (v) {
  if (pageViewEntry(v[0]))
    regView(v[0], {
      scope: 'page',
      group: VP_GROUPS[v[1]],
      about: v[2],
      words: v[3],
      lack: v[4],
      sketch: VP_PIC[v[0]],
    });
});
/* a view another module describes takes its picture from here when it brings none */
Object.keys(VP_PIC).forEach(function (id) {
  var e = pageViewEntry(id);
  if (e && !e.sketch) regView(id, { scope: 'page', sketch: VP_PIC[id] });
});
