/* Ink in every view, part 2 (spec/52): what a new stroke holds on to, and drawing it there again.
   Each stroke keeps `at`, which says what it is on, and its points measured from that. at.k is the kind. Words,
   item and place (on a picture) are one thing. Set is one ring round several items. Line joins two items. View is a
   place in the view, for ink that was near nothing. */

/* ---------- points on the sheet, and points as kept ---------- */
function inkNum(v, d) {
  var k = Math.pow(10, d);
  return Math.round(v * k) / k;
}
/* measured as parts of a frame, so they grow and shrink with it */
function inkByFrame(b) {
  var w = b.w || 1,
    h = b.h || 1;
  return {
    to: function (p) {
      return { x: b.x + p.x * w, y: b.y + p.y * h };
    },
    from: function (p) {
      return { x: inkNum((p.x - b.x) / w, 4), y: inkNum((p.y - b.y) / h, 4) };
    },
  };
}
/* measured from a corner, so they keep their size */
function inkByCorner(x, y) {
  return {
    to: function (p) {
      return { x: p.x + x, y: p.y + y };
    },
    from: function (p) {
      return { x: inkNum(p.x - x, 1), y: inkNum(p.y - y, 1) };
    },
  };
}
/* A line keeps its shape between two ends that move: turned and stretched from the ends e to the ends a and z. */
function inkByEnds(e, a, z) {
  var dx = e[2] - e[0],
    dy = e[3] - e[1],
    q = dx * dx + dy * dy || 1,
    ex = z.x - a.x,
    ey = z.y - a.y,
    c = (ex * dx + ey * dy) / q,
    s0 = (ey * dx - ex * dy) / q,
    k = c * c + s0 * s0 || 1;
  return {
    to: function (p) {
      var x = p.x - e[0],
        y = p.y - e[1];
      return { x: a.x + c * x - s0 * y, y: a.y + s0 * x + c * y };
    },
    from: function (p) {
      var x = p.x - a.x,
        y = p.y - a.y;
      return { x: inkNum(e[0] + (c * x + s0 * y) / k, 1), y: inkNum(e[1] + (c * y - s0 * x) / k, 1) };
    },
  };
}
function inkFlat(ps, map) {
  return [].concat.apply(
    [],
    ps.map(function (p) {
      var q = map ? map.from(p) : p;
      return [q.x, q.y];
    }),
  );
}
function inkPartOf(r, p) {
  return [inkNum((p.x - r.x) / (r.w || 1), 3), inkNum((p.y - r.y) / (r.h || 1), 3)];
}
function inkAtPart(r, a) {
  return { x: r.x + a[0] * r.w, y: r.y + a[1] * r.h };
}

/* ---------- where kept ink is on this sheet ---------- */
/* A list with one entry for each time the stroke is drawn. It is empty when what it is on is not in view. In an
   entry, map goes from its kept points to the sheet, and w is a width of its own. words are the words this part lies
   on. id is the one item a ring is for. */
function inkLay(e, sh, spots) {
  var at = e.at || {},
    by = spots.by,
    one = by[at.id],
    here = at.v === sh.v || INKV.peek[e.id];
  if (at.k === 'words')
    return !one
      ? []
      : inkLinesOf(inkFind(inkWordsIn(one), at.q, at.n)).map(function (l) {
          var r = inkSpan(
            l.map(function (w) {
              return w.r;
            }),
          );
          return { map: inkByFrame(r), w: at.how === 'mark' ? r.h : 0, words: l };
        });
  if (at.k === 'place') {
    var pic = one && inkPicAt(one);
    return pic ? [{ map: inkByFrame(pic.f), w: Math.max(1.2, (inkWide(e) * pic.f.w) / (at.w || pic.f.w)) }] : [];
  }
  if (at.k === 'view') return at.v === sh.v && (at.page || '') === sh.page ? [{ map: inkByView(sh, at) }] : [];
  if (!here) return [];
  if (at.k === 'item') return one ? [{ map: inkByCorner(one.r.x + (at.right ? one.r.w : 0), one.r.y) }] : [];
  if (at.k === 'line') {
    var a = by[at.from],
      z = by[at.to];
    return a && z ? [{ map: inkByEnds(at.e, inkAtPart(a.r, at.a), inkAtPart(z.r, at.z)) }] : [];
  }
  return at.k === 'set' ? inkRings(at, spots) : [];
}
function inkByView(sh, at) {
  var w = INKV.origin.width;
  return inkByCorner(at.right ? w : 0, 0);
}
/* One ring round all of them while they are together, or a ring round each once something else has come between. */
function inkRings(at, spots) {
  var mine = spots.list.filter(function (s0) {
    return at.ids.indexOf(s0.id) >= 0;
  });
  if (!mine.length) return [];
  var all = inkSpan(
      mine.map(function (s0) {
        return s0.r;
      }),
    ),
    parted = spots.list.some(function (s0) {
      return at.ids.indexOf(s0.id) < 0 && inkNear(all, inkMid(s0.r), 0) && s0.r.w < all.w * 1.5;
    });
  if (!parted) return [{ map: inkByFrame(all) }];
  return mine.map(function (s0) {
    return { map: inkByFrame(s0.r), id: s0.id };
  });
}

/* ---------- what a new stroke holds on to ---------- */
/* o: the record of a stroke, its points on the sheet. Returns it with `at`, and its points as they are kept. */
function inkHold(o, sh) {
  INKV.spots = null;
  var spots = inkSpotsNow(sh.host),
    ps = inkPts(o),
    b = inkBox(ps),
    near = spots.list.filter(function (s0) {
      return inkMeets(b, inkPad(s0.r, 12, 12));
    }),
    got =
      inkHeadOf(ps, b) ||
      inkOnPicture(ps, b, near) ||
      inkOnWords(o, ps, b, near) ||
      inkRinged(ps, b, near) ||
      inkBetween(ps, near) ||
      inkBeside(b, spots.list) ||
      inkLoose(b, sh);
  got.at.v = sh.v;
  if (sh.v !== 'reader' && sh.v !== 'picture' && sh.page) got.at.page = sh.page;
  return Object.assign(o, { container: INK_HOME, at: got.at, pts: inkFlat(ps, got.map) });
}
function inkMeets(a, b) {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}
function inkIsLoop(ps, b) {
  var a = ps[0],
    z = ps[ps.length - 1];
  return inkLen(ps) > 90 && Math.hypot(a.x - z.x, a.y - z.y) < 0.35 * Math.hypot(b.w, b.h);
}
/* is a point inside a drawn loop? */
function inkIn(ps, p) {
  var inside = false;
  for (var i = 0, j = ps.length - 1; i < ps.length; j = i++) {
    var a = ps[i],
      c = ps[j];
    if (a.y > p.y !== c.y > p.y && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/* A small stroke at the end of a line is its arrowhead. It moves with the line, and gives the line its direction. */
function inkHeadOf(ps, b) {
  if (Math.max(b.w, b.h) > 40) return null;
  for (var i = INKV.list.length - 1; i >= 0; i--) {
    var e = INKV.list[i],
      at = e.at || {};
    if (at.k !== 'line' || at.of) continue;
    var l = inkPts(e),
      end = ['a', 'z'].filter(function (k) {
        var p = k === 'a' ? l[0] : l[l.length - 1];
        return inkApart([p], ps, 0) <= 14;
      })[0];
    if (end) return { at: Object.assign({}, at, { of: e.raw.id, end: end }), map: e.lay.map };
  }
  return null;
}
function inkOnPicture(ps, b, near) {
  for (var i = 0; i < near.length; i++) {
    var pic = inkPicAt(near[i]);
    if (!pic || !inkNear(pic.r, inkMid(b), 0)) continue;
    return { at: { k: 'place', id: near[i].id, w: Math.round(pic.f.w) }, map: inkByFrame(pic.f) };
  }
  return null;
}
/* A line along words, or a highlighter over them. Its two halves are measured from the words, so on another line of
   text it is drawn again to their length. */
function inkOnWords(o, ps, b, near) {
  var flat = b.w > 14 && b.h < 24 && b.w > 1.5 * b.h && !inkIsLoop(ps, b);
  if (!o.hl && !flat) return null;
  var best = null;
  near.forEach(function (s0) {
    var words = inkWordsIn(s0),
      on = words.map(function (w) {
        return o.hl ? inkMarked(w.r, ps, inkWide(o)) : inkLined(w.r, b);
      });
    var run = inkLongest(words, on, o.hl);
    if (run && (!best || run.far < best.far)) best = Object.assign(run, { spot: s0, words: words });
  });
  if (!best) return null;
  var ws = best.words.slice(best.from, best.to),
    r = inkSpan(
      ws.map(function (w) {
        return w.r;
      }),
    ),
    mid = (b.y + b.h / 2 - r.y) / (r.h || 1),
    how = o.hl ? 'mark' : mid < 0.74 ? 'strike' : 'under',
    at = Object.assign({ k: 'words', id: best.spot.id, how: how }, inkQuote(best.words, best.from, best.to));
  if (!o.hl) return { at: at, map: inkByFrame(r) };
  /* a mark is as high as its words, whatever the size of the pen */
  return {
    at: at,
    map: {
      from: function (p) {
        return { x: p === ps[0] ? 0 : p === ps[ps.length - 1] ? 1 : inkNum((p.x - r.x) / (r.w || 1), 4), y: 0.5 };
      },
    },
  };
}
function inkMarked(r, ps, w) {
  var mid = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  return inkApart([mid], ps, 0) <= Math.max(w / 2, r.h * 0.45);
}
function inkLined(r, b) {
  var y = b.y + b.h / 2,
    over = Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x);
  return over >= r.w * 0.5 && y > r.y + r.h * 0.2 && y < r.y + r.h + 10;
}
/* the longest run of words that count, on one line of text for a pen. far: how far down it is. */
function inkLongest(words, on, any) {
  var best = null;
  for (var i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    var j = i + 1;
    while (j < on.length && on[j] && (any || Math.abs(words[j].r.y - words[i].r.y) < words[i].r.h / 2)) j++;
    /* a line between two lines of text belongs to the upper one */
    if (!best || j - i > best.to - best.from) best = { from: i, to: j, far: any ? -(j - i) : words[i].r.y };
    i = j - 1;
  }
  return best;
}
/* a ring: round items when it holds more than one, else round the words inside it */
function inkRinged(ps, b, near) {
  if (!inkIsLoop(ps, b)) return null;
  var held = near
    .map(function (s0) {
      var words = inkWordsIn(s0),
        on = words.map(function (w) {
          return inkIn(ps, inkMid(w.r));
        });
      return { s: s0, words: words, on: on, all: inkIn(ps, inkMid(s0.r)) };
    })
    .filter(function (x) {
      return x.on.indexOf(true) >= 0 || x.all;
    });
  if (held.length > 1) {
    var r = inkSpan(
      held.map(function (x) {
        return x.s.r;
      }),
    );
    return {
      at: {
        k: 'set',
        ids: held.slice(0, 60).map(function (x) {
          return x.s.id;
        }),
      },
      map: inkByFrame(r),
    };
  }
  var x = held[0],
    run = x && inkLongest(x.words, x.on, true);
  if (!run) return null;
  var span = inkSpan(
    x.words.slice(run.from, run.to).map(function (w) {
      return w.r;
    }),
  );
  return {
    at: Object.assign({ k: 'words', id: x.s.id, how: 'ring' }, inkQuote(x.words, run.from, run.to)),
    map: inkByFrame(span),
  };
}
/* the item a point is on, the smallest first */
function inkItemAt(p, near) {
  return near
    .filter(function (s0) {
      return inkNear(s0.r, p, 8);
    })
    .sort(function (a, b) {
      return inkArea(a.r) - inkArea(b.r);
    })[0];
}
/* a line that starts on one item and ends on another */
function inkBetween(ps, near) {
  var a = ps[0],
    z = ps[ps.length - 1],
    f = inkItemAt(a, near),
    t = inkItemAt(z, near),
    straight = Math.hypot(a.x - z.x, a.y - z.y);
  if (!f || !t || f === t || straight < 12 || inkLen(ps) > 2.5 * straight) return null;
  return {
    at: {
      k: 'line',
      from: f.id,
      to: t.id,
      a: inkPartOf(f.r, a),
      z: inkPartOf(t.r, z),
      e: [a.x, a.y, z.x, z.y].map(function (v) {
        return inkNum(v, 1);
      }),
    },
    map: inkByCorner(0, 0),
  };
}
/* anything else goes with the item it is nearest to, measured from the edge it is nearer */
function inkBeside(b, list) {
  var c = inkMid(b),
    far = function (r) {
      return Math.hypot(Math.max(r.x - c.x, 0, c.x - r.x - r.w), Math.max(r.y - c.y, 0, c.y - r.y - r.h));
    },
    s0 = list.slice().sort(function (p, q) {
      return far(p.r) - far(q.r) || inkArea(p.r) - inkArea(q.r);
    })[0];
  if (!s0 || far(s0.r) > 160) return null;
  var right = c.x > s0.r.x + s0.r.w / 2,
    at = { k: 'item', id: s0.id };
  if (right) at.right = 1;
  return { at: at, map: inkByCorner(s0.r.x + (right ? s0.r.w : 0), s0.r.y) };
}
function inkLoose(b, sh) {
  var at = { k: 'view' };
  if (inkMid(b).x > INKV.origin.width / 2) at.right = 1;
  return { at: at, map: inkByView(sh, at) };
}
