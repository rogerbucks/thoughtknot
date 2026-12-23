/* Making sense of picked ink, part 2 of 2 (spec/14): what the strokes are to each other. */
function inkSmallest(list, p, pad) {
  return list
    .filter(function (x) {
      return inkNear(x.b, p, pad);
    })
    .sort(function (a, b) {
      return inkArea(a.b) - inkArea(b.b);
    })[0];
}

/* ---------- the whole pick ---------- */
/* {shapes, holds, links, free, out, count}. holds: loops around other boxes. out: strokes scratched out, with the
   scratch itself. Everything is named by the ids of its strokes. */
function inkSense(c, only) {
  var parts = inkThese(c, only)
      .filter(function (e) {
        return !e.hl;
      })
      .map(function (e) {
        var g = inkGeo(e);
        return { id: e.id, at: e.createdAt || 0, ps: g.ps, b: g.b, len: inkLen(g.ps) };
      })
      .filter(function (x) {
        return x.ps.length;
      }),
    an = { shapes: [], holds: [], links: [], free: [], out: inkScratched(parts), count: parts.length };
  parts = parts.filter(function (x) {
    return an.out.indexOf(x.id) < 0;
  });
  var open = [],
    shapes = [];
  parts.forEach(function (x) {
    if (inkLoop(x.ps)) shapes.push({ ids: [x.id], b: x.b, kind: inkShapeKind(x.ps) });
    else open.push(x);
  });
  inkJoined(open).forEach(function (j) {
    shapes.push({
      ids: j.parts.map(function (x) {
        return x.id;
      }),
      b: inkSpanOf(j.parts),
      kind: inkShapeKind(j.ps),
    });
  });
  shapes = shapes.filter(function (s0) {
    return !inkLetter(s0, parts, shapes);
  });
  var used = {};
  shapes.forEach(function (s0) {
    s0.ids.forEach(function (id) {
      used[id] = 1;
    });
  });
  /* a note that holds some of these strokes is not something they go round or point at */
  var own = {};
  inkThese(c, only).forEach(function (e) {
    if (e.inNote) own[e.inNote.n] = 1;
  });
  var boxes = allBoxes(null, c)
    .filter(function (x) {
      return x && x.o && x.o.id && x.kind !== 'group' && !own[x.o.id];
    })
    .map(function (x) {
      return { ref: '#' + x.o.id, b: { x: x.x, y: x.y, w: x.w, h: x.h } };
    });
  inkNest(an, shapes, boxes);
  var rest = inkLines(
    an,
    parts.filter(function (x) {
      return !used[x.id];
    }),
    boxes,
  );
  inkWords(an, rest, c);
  return an;
}
/* the strokes a to-and-fro scribble covers, if they were there before it */
function inkScratched(parts) {
  var out = [];
  parts.forEach(function (x) {
    if (x.b.w + x.b.h < 24 || inkSwings(x.ps) < 4 || inkLoop(x.ps)) return;
    var under = parts.filter(function (y) {
      if (y === x || y.at > x.at) return false;
      var spots = inkSpots(y.ps);
      return (
        spots.filter(function (p) {
          return inkNear(x.b, p, 4);
        }).length >=
        0.6 * spots.length
      );
    });
    if (!under.length) return;
    [x].concat(under).forEach(function (y) {
      if (out.indexOf(y.id) < 0) out.push(y.id);
    });
  });
  return out;
}
/* a loop around another loop, or around notes that are on the canvas already, holds them */
function inkNest(an, shapes, boxes) {
  shapes.sort(function (a, b) {
    return inkArea(a.b) - inkArea(b.b);
  });
  shapes.forEach(function (s0) {
    s0.has = [];
    s0.words = false;
  });
  var into = function (b, ref) {
    var s0 = shapes.find(function (o) {
      return (
        o.b !== b &&
        inkArea(o.b) > inkArea(b) &&
        inkNear(o.b, { x: b.x, y: b.y }, 6) &&
        inkNear(o.b, { x: b.x + b.w, y: b.y + b.h }, 6)
      );
    });
    if (s0) s0.has.push(ref);
  };
  shapes.forEach(function (s0) {
    into(s0.b, s0);
  });
  boxes.forEach(function (x) {
    into(x.b, x.ref);
  });
  shapes.forEach(function (s0) {
    if (s0.has.length) an.holds.push(s0);
    else an.shapes.push(s0);
  });
  an.shapes.forEach(function (s0, i) {
    s0.ref = 'B' + (i + 1);
  });
}
/* Lines from one box to another, and the arrowheads at their ends. Returns the strokes that are neither. */
function inkLines(an, parts, boxes) {
  var ends = an.shapes.concat(boxes),
    at = function (p) {
      return inkSmallest(ends, p, INKS.snap) || inkSmallest(ends, p, INKS.far);
    },
    lines = [],
    rest = [];
  parts.forEach(function (x) {
    if (x.len < 40 || Math.max(x.b.w, x.b.h) < 36) return rest.push(x);
    var z = inkTip(x.ps),
      a = inkTip(x.ps.slice().reverse()),
      f = at(a),
      t = at(z);
    if (!f || !t || f === t || x.len > 4 * Math.hypot(z.x - a.x, z.y - a.y)) return rest.push(x);
    lines.push({
      ids: [x.id],
      a: a,
      z: z,
      from: f.ref,
      to: t.ref,
      heads: [!!a.head, !!z.head],
      mid: inkHalf(x.ps),
      b: x.b,
    });
  });
  rest = rest.filter(function (m) {
    if (Math.max(m.b.w, m.b.h) > 34) return true;
    return !lines.some(function (l) {
      return [l.a, l.z].some(function (p, i) {
        /* a letter just inside a box is not a head: one touches the end of the line */
        if (inkApart([p], m.ps, 0) > 9) return false;
        l.heads[i] = true;
        l.ids.push(m.id);
        return true;
      });
    });
  });
  an.links = lines.map(function (l) {
    var turn = l.heads[0] && !l.heads[1];
    return {
      ids: l.ids,
      from: turn ? l.to : l.from,
      to: turn ? l.from : l.to,
      arrow: l.heads[0] && l.heads[1] ? 'both' : l.heads[0] || l.heads[1] ? 'to' : 'none',
      mid: l.mid,
      b: l.b,
    };
  });
  return rest;
}
/* writing goes to the smallest box around it, else to the line beside it, else it stands on its own */
function inkWords(an, rest, c) {
  var free = [];
  rest.forEach(function (m) {
    var p = inkMid(m.b),
      s0 = inkSmallest(an.shapes, p, 0),
      l =
        !s0 &&
        an.links.find(function (x) {
          return Math.hypot(x.mid.x - p.x, x.mid.y - p.y) <= 50;
        });
    if (s0) s0.ids.push(m.id);
    else if (l) {
      l.ids.push(m.id);
      l.hasLabel = true;
      s0 = l;
    } else free.push({ ids: [m.id], b: m.b, hold: inkSmallest(an.holds, p, 0) });
    if (s0) s0.words = true;
  });
  /* a plain line that joins nothing says nothing, so it is left out */
  an.free = inkClusters(free).filter(function (f) {
    var m =
      f.ids.length === 1 &&
      rest.find(function (x) {
        return x.id === f.ids[0];
      });
    return !m || m.len < 40 || m.len > 1.3 * Math.hypot(m.b.w, m.b.h);
  });
  /* the topmost writing in a box around things, above what it holds, is its name */
  an.holds.forEach(function (o) {
    var top = Math.min.apply(
      null,
      o.has.map(function (x) {
        return typeof x === 'string' ? (boxOf(x.slice(1), c) || { y: 1e9 }).y : x.b.y;
      }),
    );
    o.name = an.free
      .filter(function (f) {
        return f.hold === o && inkMid(f.b).y < top;
      })
      .sort(function (a, b) {
        return a.b.y - b.b.y;
      })[0];
    if (o.name) o.name.names = true;
  });
}
/* Pieces of writing near each other are one. The space between words grows with the size of the writing. */
function inkClusters(free) {
  var out = free.slice(),
    again = true,
    tall = free
      .map(function (f) {
        return f.b.h;
      })
      .sort(function (a, b) {
        return a - b;
      }),
    gap = Math.max(30, Math.min(60, 1.3 * (tall[tall.length >> 1] || 0)));
  while (again) {
    again = false;
    for (var i = 0; i < out.length && !again; i++)
      for (var j = i + 1; j < out.length && !again; j++) {
        var a = out[i].b,
          b = out[j].b;
        if (out[i].hold !== out[j].hold) continue;
        if (a.x - gap > b.x + b.w || b.x - gap > a.x + a.w || a.y - 20 > b.y + b.h || b.y - 20 > a.y + a.h) continue;
        var x0 = Math.min(a.x, b.x),
          y0 = Math.min(a.y, b.y);
        out[i] = {
          ids: out[i].ids.concat(out[j].ids),
          hold: out[i].hold,
          b: { x: x0, y: y0, w: Math.max(a.x + a.w, b.x + b.w) - x0, h: Math.max(a.y + a.h, b.y + b.h) - y0 },
        };
        out.splice(j, 1);
        again = true;
      }
  }
  return out;
}
