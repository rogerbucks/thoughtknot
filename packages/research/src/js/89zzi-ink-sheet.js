/* Ink in every view, part 1 (spec/52): what is on the page that ink can hold on to, and where it is now.
   A view other than a canvas is a sheet. Its ink is kept by what it was drawn on: words, an item, several items, a
   line between two, or a place on a picture. So it stays right when the view is sorted, narrowed or opened again. */
var INKV = { list: [], peek: {}, pic: '', words: new WeakMap(), spots: null, layer: null };
/* the container of every stroke that belongs to no canvas */
var INK_HOME = '~ink';
var INK_NOT_HERE = ['home', 'settings', 'how', 'map'];

/* ---------- the sheet ---------- */
/* what the ink lies over: the picture that is open, a slide on the full screen, or the view */
function inkHost() {
  if (!uiNew() || !T) return null;
  if (INKV.pic) return document.getElementById('tkPicBody');
  var view = document.getElementById('view'),
    full = document.fullscreenElement;
  if (!view || INK_NOT_HERE.indexOf(S.view) >= 0 || view.querySelector('svg.board')) return null;
  return full && view.contains(full) ? full : view;
}
/* a page that shows a table or a Kanban in place of its canvas is named for that */
function inkViewName() {
  if (INKV.pic) return 'picture';
  if (S.view !== 'pages') return S.view;
  var mode = pmodeOf(S.page),
    pg = pageById(S.page),
    c = mode === 'whiteboard' && pg && (pg.containers || []).map(cById).filter(Boolean)[0];
  return c ? viewOf(pg, c) : mode;
}
/* the sheet in view, in the shape the pen and the eraser know a canvas by, or null */
function inkSheet() {
  var host = inkHost();
  return host && { cid: '~sheet', sheet: true, host: host, v: inkViewName(), page: S.page || '' };
}
function inkViewLabel(v) {
  var e = typeof pageViewEntry === 'function' && pageViewEntry(v);
  return (e && e.label) || VIEWKINDS[v] || viewLabel(v) || v;
}

/* ---------- what is on it ---------- */
/* a rectangle on the sheet, from its top left corner */
function inkRect(el) {
  var r = el.getBoundingClientRect(),
    o = INKV.origin;
  return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
}
/* A paragraph of a document is known by its document, page and place in the text. The rest have an id of their own. */
function inkIdOf(el) {
  if (!el.classList.contains('rdp')) return el.dataset.id || el.dataset.row || '';
  return 'd:' + RD.id + ':' + el.closest('.rdpage').dataset.page + ':' + el.dataset.o;
}
/* Everything in view that ink can hold on to: [{id, el, r}], and {id: spot}. Read once for each drawing of the sheet. */
function inkSpotsNow(host) {
  if (INKV.spots) return INKV.spots;
  INKV.origin = host.getBoundingClientRect();
  var list = [],
    by = {};
  host.querySelectorAll('[data-id],[data-row],.rdp').forEach(function (el) {
    if (/^(page|container|topic)$/.test(el.dataset.ctx || '') || el.closest('.inkover')) return;
    var id = inkIdOf(el),
      r = id && inkRect(el);
    if (!r || !r.w || !r.h || by[id] || !inkInSight(el, host)) return;
    list.push((by[id] = { id: id, el: el, r: r }));
  });
  return (INKV.spots = { list: list, by: by });
}
/* false for what has been scrolled out of a table or a board of columns, which scroll by themselves */
function inkInSight(el, host) {
  var box = el.getBoundingClientRect(),
    x = box.left + box.width / 2,
    y = box.top + box.height / 2;
  for (var p = el.parentElement; p && p !== host; p = p.parentElement) {
    if (p.scrollWidth <= p.clientWidth + 1 && p.scrollHeight <= p.clientHeight + 1) continue;
    if (!/auto|scroll|hidden/.test(getComputedStyle(p).overflow)) continue;
    var r = p.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
  }
  return true;
}
/* The words an element shows, in order: [{t, r, at}]. at: where the word starts in the element's text. */
function inkWordsIn(spot) {
  var had = INKV.words.get(spot);
  if (had) return had;
  var out = [],
    at = 0,
    n,
    range = document.createRange(),
    o = INKV.origin,
    walk = document.createTreeWalker(spot.el, NodeFilter.SHOW_TEXT, function (x) {
      return x.parentElement.closest('button,select,.rh,.acts') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    });
  while ((n = walk.nextNode())) {
    var re = /\S+/g,
      m;
    while ((m = re.exec(n.data))) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      var r = range.getClientRects()[0];
      if (r && r.width)
        out.push({ t: m[0], at: at + m.index, r: { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height } });
    }
    at += n.data.length;
  }
  INKV.words.set(spot, out);
  return out;
}
/* Where a run of words is now: the same words, the n-th time they come. When there are fewer, the first. */
function inkFind(words, q, n) {
  var want = q.split(' '),
    got = [];
  for (var i = 0; i + want.length <= words.length; i++)
    if (
      want.every(function (w, k) {
        return words[i + k].t === w;
      })
    )
      got.push(i);
  var at = got.length ? got[Math.min(n || 0, got.length) % got.length] : -1;
  return at < 0 ? [] : words.slice(at, at + want.length);
}
/* the same words as they are kept: {q, n} */
function inkQuote(words, from, to) {
  var q = words
      .slice(from, to)
      .map(function (w) {
        return w.t;
      })
      .join(' '),
    n = 0;
  for (var i = 0; i < from; i++) if (inkFind(words.slice(i, i + to - from), q).length) n++;
  return { q: q, n: n };
}
/* the words line by line */
function inkLinesOf(words) {
  var out = [];
  words.forEach(function (w) {
    var l = out[out.length - 1];
    if (l && Math.abs(l[0].r.y - w.r.y) < l[0].r.h / 2) l.push(w);
    else out.push([w]);
  });
  return out;
}
function inkSpan(rects) {
  return inkBox(
    [].concat.apply(
      [],
      rects.map(function (r) {
        return [
          { x: r.x, y: r.y },
          { x: r.x + r.w, y: r.y + r.h },
        ];
      }),
    ),
  );
}
function inkPad(r, x, y) {
  return { x: r.x - x, y: r.y - y, w: r.w + 2 * x, h: r.h + 2 * y };
}
/* The part of a picture's own frame that shows here, and where: its crop, fitted into the space it has. */
function inkPicFrame(m, r) {
  var c = imgCrop(m),
    k = Math.min(r.w / imgAspect(m), r.h),
    w = k * imgAspect(m);
  return {
    x: r.x + (r.w - w) / 2 - (c.x / c.w) * w,
    y: r.y + (r.h - k) / 2 - (c.y / c.h) * k,
    w: w / c.w,
    h: k / c.h,
  };
}
/* a picture in view, large enough to draw on: its whole frame on the sheet, and the part that shows */
function inkPicAt(spot) {
  var m = imgById(spot.id),
    svg =
      m && (spot.el.matches('svg') ? spot.el : spot.el.querySelector(':scope > svg') || spot.el.querySelector('svg'));
  if (!svg) return null;
  var r = inkRect(svg);
  return r.w < 80 ? null : { r: r, f: inkPicFrame(m, r) };
}

/* ---------- a small picture of some ink ---------- */
/* list: strokes whose points share one frame */
function inkThumb(list, w, tall) {
  var b = inkPad(inkBox([].concat.apply([], list.map(inkPts))), 8, 8),
    k = Math.min(w / b.w, tall / b.h, 2),
    svg = s('svg', {
      class: 'inksmall',
      viewBox: [b.x, b.y, b.w, b.h].map(Math.round).join(' '),
      width: Math.round(b.w * k),
      height: Math.round(b.h * k),
      role: 'img',
      'aria-label': 'The drawing',
    });
  list.forEach(function (e) {
    var ps = inkPts(e),
      p = inkStyled(inkPath(ps, inkCol(e), inkWide(e), null), e.hl ? '' : e.tip, svg, ps);
    svg.append(e.hl ? s('g', { class: 'inklayer inkhl' }, p) : p);
  });
  return svg;
}
/* A drawing's strokes in one frame. Strokes kept as parts of a frame are given a frame of an ordinary shape. */
function inkFramed(list) {
  return list.map(function (e) {
    var at = e.at;
    if (!at || at.k === 'item' || at.k === 'line' || at.k === 'view') return e;
    var box = at.k === 'place' ? { x: 0, y: 0, w: 320, h: 200 } : { x: 0, y: 0, w: 160, h: at.k === 'set' ? 80 : 20 };
    return Object.assign({}, e, { pts: inkFlat(inkPts(e).map(inkByFrame(box).to)) });
  });
}
/* where a drawing is on a canvas: round its strokes there */
var inkBoxAny = boxOf;
boxOf = function (id, c) {
  var it = itemById(id),
    l = inkIsDrawing(it)
      ? inksIn(c).filter(function (e) {
          return e.ig === id;
        })
      : [];
  if (!l.length) return inkBoxAny.apply(this, arguments);
  return Object.assign(inkBox([].concat.apply([], l.map(inkPts))), { kind: 'drawing', o: it });
};
