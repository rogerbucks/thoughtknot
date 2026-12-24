/* ---------- Map (spec/62) ----------
   Notes on a plain map of the world. Drag one to a spot, or type where it is. The picture is drawn at the size of the
   screen, so names stay readable at every zoom. The map moves by a drag, the arrow keys and its buttons. */
var MP = { box: {}, open: {} };
/* the picture's size on this screen */
function mpSize() {
  var v = document.getElementById('view'),
    w = (v && v.clientWidth) || innerWidth,
    W = Math.max(300, Math.round(innerWidth > 900 ? w - 286 : w - 32));
  return { w: W, h: Math.round(Math.max(300, Math.min(600, W * 0.52))) };
}
/* What shows: {x, y, k}, the corner in tenths of a degree, and pixels for each tenth. It never leaves the world. */
function mpFit(b, Z) {
  var least = Math.min(Z.w / 3600, Z.h / 1800);
  b.k = Math.max(least, Math.min(1.6, b.k));
  var room = function (x, span, all) {
    return span >= all ? (all - span) / 2 : Math.max(0, Math.min(all - span, x));
  };
  b.x = room(b.x, Z.w / b.k, 3600);
  b.y = room(b.y, Z.h / b.k, 1800);
  return b;
}
function mpWorld(Z) {
  return mpFit({ x: 0, y: 0, k: 0 }, Z);
}
/* the notes with some room round them; one note alone shows its part of the world */
function mpNear(spots, Z) {
  if (!spots.length) return mpWorld(Z);
  var xs = spots.map(function (p) {
      return p.x;
    }),
    ys = spots.map(function (p) {
      return p.y;
    }),
    lo = [Math.min.apply(null, xs), Math.min.apply(null, ys)],
    hi = [Math.max.apply(null, xs), Math.max.apply(null, ys)],
    k = Math.min(Z.w / (Math.max(400, hi[0] - lo[0]) * 1.35), Z.h / (Math.max(260, hi[1] - lo[1]) * 1.4));
  return mpFit({ k: k, x: (lo[0] + hi[0]) / 2 - Z.w / k / 2, y: (lo[1] + hi[1]) / 2 - Z.h / k / 2 }, Z);
}
function mpZoom(b, Z, by, at) {
  var p = at || [Z.w / 2, Z.h / 2],
    x = b.x + p[0] / b.k,
    y = b.y + p[1] / b.k,
    n = { k: Math.max(Math.min(Z.w / 3600, Z.h / 1800), Math.min(1.6, b.k * by)) };
  n.x = x - p[0] / n.k;
  n.y = y - p[1] / n.k;
  return mpFit(n, Z);
}
function mpRead(scope) {
  var M = { scope: scope, key: scopeKey(scope), rows: planEls(scope), Z: mpSize(), spots: [], wait: [] };
  M.rows.forEach(function (r) {
    var at = mpAt(r);
    if (at) M.spots.push({ r: r, at: at, x: (at.lon + 180) * 10, y: (90 - at.lat) * 10 });
    else M.wait.push(r);
  });
  var b = MP.box[M.key];
  M.box = b ? mpFit(Object.assign({}, b), M.Z) : M.spots.length ? mpNear(M.spots, M.Z) : mpWorld(M.Z);
  return M;
}
/* how a drag finds the place under it. Closer in, it is more exact. */
function mpDrag(M) {
  return {
    touch: true,
    over: function (x, y) {
      var svg = document.querySelector('#view svg.mp'),
        p = svg && plPoint(svg, x, y);
      if (!p) return null;
      var n = M.box.k > 0.5 ? 100 : 10,
        lat = Math.round((90 - (M.box.y + p.y / M.box.k) / 10) * n) / n,
        lon = Math.round(((M.box.x + p.x / M.box.k) / 10 - 180) * n) / n;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return { el: svg, say: mpDegs(lat, lon), lat: lat, lon: lon };
    },
    drop: function (r, hit) {
      MP.box[M.key] = M.box;
      mpSave(r, { lat: hit.lat, lon: hit.lon });
    },
  };
}
/* notes at one spot of the screen share a mark */
function mpPiles(M) {
  var piles = [];
  M.spots.forEach(function (s) {
    var px = (s.x - M.box.x) * M.box.k,
      py = (s.y - M.box.y) * M.box.k,
      p = piles.find(function (q) {
        return Math.hypot(q.x - px, q.y - py) < 20;
      });
    if (p) p.of.push(s);
    else piles.push({ x: px, y: py, of: [s] });
  });
  return piles;
}
/* room for words beside a mark: to the right, the left, or nowhere */
function mpRoom(p, w, hh, taken, r, wide) {
  var clash = function (b) {
      return taken.some(function (t) {
        return b[0] < t[0] + t[2] && t[0] < b[0] + b[2] && b[1] < t[1] + t[3] && t[1] < b[1] + b[3];
      });
    },
    y = p.y - hh / 2,
    spots = [
      [p.x + r + 5, y, w, hh, 1],
      [p.x - r - 5 - w, y, w, hh, -1],
    ],
    got = spots.find(function (b) {
      return b[0] >= 0 && b[0] + w <= wide && !clash(b);
    });
  if (got) taken.push(got);
  return got ? got[4] : 0;
}
function mpMark(M, p, taken) {
  var many = p.of.length > 1,
    s0 = p.of[0],
    r = many ? 12 : 7,
    /* a few notes at one spot are all named; more are counted, and a press lists them */
    lines =
      p.of.length <= 5
        ? p.of.map(function (s) {
            return trunc(s.r.title, 24);
          })
        : [p.of.length + ' notes'],
    w = Math.max.apply(null, lines.map(function (t) { return t.length; })) * 6.8, // prettier-ignore
    side = mpRoom(p, w, lines.length * 15, taken, r, M.Z.w),
    shown = side ? lines : [],
    names = p.of
      .map(function (s) {
        return s.r.title;
      })
      .join(', '),
    said = many ? p.of.length + ' notes here: ' + names : s0.r.title + ', ' + mpSaid(s0.r),
    g = svgEl('g', {
      class: 'mp-mark' + (many ? ' many' : '') + (M.open === s0.r.ref.id ? ' on' : ''),
      tabindex: '0',
      role: 'button',
      'data-id': s0.r.ref.id,
      'data-n': p.of.length,
      'aria-label': shown.filter(function (t) { return said.indexOf(t) < 0; }).concat(said).join(', '), // prettier-ignore
    }),
    tip = svgEl('title', {});
  tip.textContent = said;
  g.append(
    tip,
    svgEl('circle', { cx: p.x, cy: p.y, r: 16, class: 'mp-hit' }),
    svgEl('circle', { cx: p.x, cy: p.y, r: r, class: 'mp-dot' }),
  );
  if (many) g.append(prText(p.x, p.y + 4, String(p.of.length), 'mp-n'));
  shown.forEach(function (t, i) {
    g.append(
      prText(
        p.x + side * (r + 5),
        p.y + 4 + (i - (shown.length - 1) / 2) * 15,
        t,
        'mp-name',
        side > 0 ? 'start' : 'end',
      ),
    );
  });
  mpPress(M, g, p);
  return g;
}
function mpPress(M, g, p) {
  var r = p.of[0].r,
    go = function () {
      if (p.of.length === 1) return mpForm(r);
      MP.open[M.key] = M.open === r.ref.id ? '' : r.ref.id;
      MP.box[M.key] = M.box;
      S.pvFocus = r.ref.id;
      render();
    };
  g.addEventListener('click', function () {
    if (!g._dragged) go();
    g._dragged = false;
  });
  g.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') return (e.preventDefault(), go());
    var m = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!m || p.of.length > 1) return;
    e.preventDefault();
    e.stopPropagation();
    var a = p.of[0].at,
      by = Math.max(0.1, Math.round(8 / M.box.k) / 10),
      near = function (v, most) {
        return Math.round(Math.max(-most, Math.min(most, v)) * 100) / 100;
      };
    MP.box[M.key] = M.box;
    mpSave(r, { lat: near(a.lat + m[1] * by, 90), lon: near(a.lon + m[0] * by, 180) });
  });
  if (p.of.length === 1) plDrag(g, mpDrag(M), r);
  if (S.pvFocus === r.ref.id) mpRefocus(g);
}
/* a redraw drops the focus of what it replaces, so it is given back. Focus that is somewhere else stays there. */
function mpRefocus(el) {
  setTimeout(function () {
    if (el.isConnected && !dlg.open && document.activeElement === document.body) el.focus({ preventScroll: true });
  }, 0);
}
