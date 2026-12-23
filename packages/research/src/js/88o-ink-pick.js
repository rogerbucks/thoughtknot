/* Clicking ink, part 1 of 3 (spec/14): what a press on a pen or highlighter stroke picks, and dragging it.
   Ink stays loose strokes: what is picked is what an action is about, and nothing has to be grouped first. A click
   takes a word, a second one the phrase, and a drag around ink exactly those strokes. Strokes lie over the notes but
   hear no presses themselves, so the nearest stroke is found by measuring. */
var INKP = { c: null, ids: [], hit: '', live: {}, drag: null, tap: null, ate: false, gap: 28, mark: null };

/* what ink can be picked on: {svg, c}. Other views add their own (spec/52). */
function inkBoard() {
  return uiBoard();
}

/* ---------- which stroke, and which sketch ---------- */
var INK_SEEN = new WeakMap();
/* a stroke's points and their frame, worked out once for each record; a moved stroke is a new record */
function inkGeo(e) {
  var g = INK_SEEN.get(e);
  if (!g || g.pts !== e.pts) {
    var ps = inkPts(e),
      step = Math.max(1, Math.ceil(ps.length / 60));
    g = {
      pts: e.pts,
      ps: ps,
      b: inkBox(ps),
      few: ps.filter(function (p, i) {
        return i % step === 0 || i === ps.length - 1;
      }),
    };
    INK_SEEN.set(e, g);
  }
  return g;
}
/* the shortest way from one line to another; stops once it is within near */
function inkApart(a, b, near) {
  var best = 1e9;
  for (var i = 0; i < a.length; i++)
    for (var j = 0; j < b.length; j++) {
      best = Math.min(best, inkSegDist(a[i], a[i + 1] || a[i], b[j], b[j + 1] || b[j]));
      if (best <= near) return best;
    }
  return best;
}
/* the stroke under a point: the nearest one within reach, a finger reaching further than a mouse.
   over: on a note only the stroke itself counts, or the note could not be pressed beside it. */
function inkHit(svg, c, e, over) {
  var far = (over ? 3 : e.pointerType === 'touch' ? 16 : 8) * svgScale(svg),
    near = cvNearInk(svgPt(svg, e), far, c, inksIn(c).concat(nkOpen(c)));
  return near && inkOne(near.id, c);
}
function inkOne(id, c) {
  return inksAll(c).find(function (r) {
    return r.id === id;
  });
}
/* For a press that is beside several things: the nearest stroke within reach of a point, as {id, d}, or null. Both
   are in canvas units, and d is 0 on the stroke itself. list: the strokes to look at, or the loose ones. */
function cvNearInk(p, reach, c, list) {
  var best = null;
  (list || inksIn(c || (inkBoard() || {}).c || MAIN)).forEach(function (r) {
    var g = inkGeo(r),
      half = inkWide(r) / 2;
    if (!g.ps.length || !inkNear(g.b, p, reach + half)) return;
    var d = Math.max(0, inkApart([p], g.ps, 0) - half);
    if (d <= reach && (!best || d < best.d)) best = { id: r.id, d: d };
  });
  return best;
}
/* a stroke that goes round something, however roughly */
function inkClosed(g) {
  if (g.loop === undefined) g.loop = inkLoop(g.ps);
  return g.loop;
}
/* true when b is written inside a, a drawn box */
function inkHolds(a, b) {
  var g = inkGeo(a),
    k = inkGeo(b).b;
  return inkClosed(g) && inkNear(g.b, { x: k.x + k.w / 2, y: k.y + k.h / 2 }, 0);
}
function inkClose(a, b, n) {
  var g = inkGeo(a),
    k = inkGeo(b);
  if (g.b.x > k.b.x + k.b.w + n || k.b.x > g.b.x + g.b.w + n) return false;
  if (g.b.y > k.b.y + k.b.h + n || k.b.y > g.b.y + g.b.h + n) return false;
  return inkApart(g.few, k.few, n) <= n;
}
/* every stroke reached from r, step by step, by the rule joins(from, to) */
function inkSpread(r, list, joins) {
  var left = list.filter(function (e) {
      return e.id !== r.id && !!e.hl === !!r.hl && inkGeo(e).ps.length;
    }),
    out = [r];
  for (var i = 0; i < out.length; i++)
    left = left.filter(function (e) {
      if (!joins(out[i], e)) return true;
      out.push(e);
      return false;
    });
  return out;
}
/* the whole phrase or sketch around a stroke */
function inkSketch(r, c) {
  return inkSpread(r, inksWith(r, c), function (a, b) {
    return inkHolds(a, b) || inkHolds(b, a) || inkClose(a, b, INKP.gap);
  });
}
/* The word around a stroke: strokes closer than the space between words, which grows with the size of the writing.
   A drawn box brings what is written in it. A word in a box does not bring the box. */
function inkWord(r, c) {
  var all = inkSketch(r, c),
    big = function (e) {
      var g = inkGeo(e);
      return inkClosed(g) && g.b.w >= 60;
    },
    tall = all
      .filter(function (e) {
        return !big(e);
      })
      .map(function (e) {
        return Math.max(inkGeo(e).b.h, inkGeo(e).b.w / 2);
      })
      .sort(function (a, b) {
        return a - b;
      }),
    n = Math.max(8, Math.min(INKP.gap, 0.45 * (tall[tall.length >> 1] || 0)));
  return inkSpread(r, all, function (a, b) {
    return inkHolds(a, b) ? big(a) || inkClose(a, b, n) : !big(a) && !big(b) && inkClose(a, b, n);
  });
}
function inkIds(list) {
  return list.map(function (e) {
    return e.id;
  });
}
/* what a first click takes: the group the person made of the stroke, or else its word */
function inkUnit(r, c) {
  return inkIds(
    r.ig
      ? inksWith(r, c).filter(function (e) {
          return e.ig === r.ig;
        })
      : inkWord(r, c),
  );
}
function inkSame(a, b) {
  return (
    a.length === b.length &&
    a.every(function (id) {
      return b.indexOf(id) >= 0;
    })
  );
}

/* ---------- what is picked ---------- */
function inkPicked() {
  if (!INKP.c) return [];
  return inksAll(INKP.c).filter(function (e) {
    return INKP.ids.indexOf(e.id) >= 0;
  });
}
function inkPickBox() {
  var l = inkPicked();
  return l.length ? inkBox([].concat.apply([], l.map(inkPts))) : null;
}
function inkClear() {
  if (!INKP.ids.length) return;
  INKP.ids = [];
  uiMenuClose();
  inkMark();
}
/* these strokes, and nothing else on the canvas, are what the next action is about */
function inkTake(ids, c) {
  INKP.c = c;
  INKP.ids = ids;
  if (ids.indexOf(INKP.hit) < 0) INKP.hit = ids[0] || '';
  if (S.sel || S.multi.length) {
    S.sel = '';
    S.multi = [];
    render();
  }
  inkMark();
  if (ids.length) inkMenu();
  else uiMenuClose();
}
/* hit: the stroke pressed. The first click takes its word, or its group. A click on what is picked goes wider, to the
   whole phrase, and then back. more: Shift adds the word to what is picked, or takes it away. */
function inkPick(hit, c, more) {
  c = c || (inkBoard() || {}).c || MAIN;
  if (typeof hit === 'string') hit = inkOne(hit, c);
  if (!hit) return;
  var had = INKP.c === c ? INKP.ids : [],
    unit = inkUnit(hit, c),
    on = had.indexOf(hit.id) >= 0;
  INKP.hit = hit.id;
  if (more && had.length)
    unit = had
      .filter(function (id) {
        return unit.indexOf(id) < 0;
      })
      .concat(on ? [] : unit);
  else if (on && inkSame(had, unit)) unit = inkIds(hit.ig ? inkWord(hit, c) : inkSketch(hit, c));
  inkTake(unit, c);
}
/* The strokes a drag on empty canvas or the lasso went round: those with at least half their length inside.
   inside(x, y) says whether a point is. True when it picked ink. */
function inkCaught(c, inside, more) {
  if (!uiNew()) return false;
  var ids = inkIds(
    inksIn(c).filter(function (e) {
      var spots = inkSpots(inkGeo(e).ps);
      return (
        spots.filter(function (p) {
          return inside(p.x, p.y);
        }).length *
          2 >=
        Math.max(1, spots.length)
      );
    }),
  );
  if (!ids.length) return false;
  if (more && INKP.c === c)
    ids = INKP.ids.concat(
      ids.filter(function (id) {
        return INKP.ids.indexOf(id) < 0;
      }),
    );
  /* the lasso has done its work, so the next press can move what it caught */
  S.btool = 'select';
  inkTake(ids, c);
  return true;
}
/* points evenly along a line: a straight stroke is stored as its two ends only */
function inkSpots(ps) {
  var step = Math.max(2, inkLen(ps) / 24),
    out = ps.slice(0, 1);
  for (var i = 1; i < ps.length; i++) {
    var a = ps[i - 1],
      b = ps[i],
      n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (var k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}
/* the glow and the frame around what is picked. They are not part of the drawing, so no redraw is needed. */
function inkMark() {
  var old = INKP.mark;
  if (old) old.remove();
  INKP.mark = null;
  var bd = INKP.ids.length && inkBoard(),
    b = bd && bd.c.cid === INKP.c.cid && inkPickBox();
  if (!b) return;
  var pad = 10,
    g = s(
      'g',
      { class: 'inkpicked', 'aria-hidden': 'true' },
      inkPicked().map(function (e) {
        return s('path', { class: 'inkglow', d: inkD(inkPts(e)), 'stroke-width': inkWide(e) + 9 });
      }),
      s('rect', { class: 'inkframe', x: b.x - pad, y: b.y - pad, width: b.w + 2 * pad, height: b.h + 2 * pad, rx: 10 }),
    );
  var layer = bd.svg.querySelector(':scope>g.inklayer');
  if (layer) bd.svg.insertBefore(g, layer);
  else bd.svg.append(g);
  INKP.mark = g;
}

/* one change to picked strokes: ops(strokes) lists its steps, once every stroke is saved */
function inkRun(list, ops, label, msg) {
  return inkSaved(inkIds(list)).then(function () {
    return elRun(
      function () {
        return ops(
          list.map(function (e) {
            return recNow('boardels', e.id) || e;
          }),
        );
      },
      label,
      msg,
    );
  });
}

/* ---------- moving ---------- */
/* A dragged stroke shows its new place at once, until its saved record has it too. */
var inkStored = inkPts;
inkPts = function (e) {
  var ps = inkStored.apply(this, arguments),
    v = INKP.live[e.id];
  if (!v) return ps;
  if (e.pts !== v.pts) {
    delete INKP.live[e.id];
    return ps;
  }
  return ps.map(function (p) {
    return { x: p.x + v.dx, y: p.y + v.dy };
  });
};
function inkShift(dx, dy) {
  inkPicked().forEach(function (e) {
    INKP.live[e.id] = { pts: e.pts, dx: dx, dy: dy };
    INK_SEEN.delete(e);
    [].forEach.call(document.querySelectorAll('#view path.ink[data-id="' + e.id + '"]'), function (p) {
      inkTrace(p, [inkPts(e)]);
    });
  });
  inkMark();
}
function inkMoved(pts, dx, dy) {
  return pts.map(function (v, i) {
    return Math.round((v + (i % 2 ? dy : dx)) * 10) / 10;
  });
}
function inkMove(dx, dy) {
  var list = inkPicked();
  if (!list.length || (!dx && !dy)) return Promise.resolve();
  inkShift(dx, dy);
  return inkRun(
    list,
    function (list) {
      return list.map(function (e) {
        return opUpd('boardels', e, { pts: inkMoved(e.pts, dx, dy) });
      });
    },
    'Move ink',
    'Ink moved.',
  )
    .then(function () {
      bev('You moved a drawing');
    })
    .catch(function (er) {
      INKP.live = {};
      list.forEach(function (e) {
        INK_SEEN.delete(e);
      });
      render();
      handleErr(er);
    });
}
