/* Resizing a note says what it holds (spec/56). Made larger, it takes in the pictures and drawings it now goes round.
   Made smaller, a piece whose middle is outside goes back on the canvas, where it is. The words always stay, and so does
   a drawing on a word. A drawing alone is not a box to fill: it only grows and shrinks (nkSize). */

function nkMid(r, f) {
  var x = f.x + f.w / 2,
    y = f.y + f.h / 2;
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}
function nkInside(r, f) {
  return f.x >= r.x && f.y >= r.y && f.x + f.w <= r.x + r.w && f.y + f.h <= r.y + r.h;
}
/* a note that is only a drawing or a picture, with nothing else known of it, so a note can take it in whole */
function nkOnlyInk(n, c) {
  var m = n.type === 'note' && nkRoom(n);
  return (
    !!m &&
    m.bare &&
    n.body.every(function (x) {
      return x.on;
    }) &&
    !n.kind &&
    !n.title &&
    !(n.tags || []).length &&
    !nkHeld(n, c) &&
    !noteAway(n.id, c)
  );
}
/* is this drawing on the word it keeps to, or only beside it? */
function nkOnWord(m, f) {
  var k = f.b.on.q != null && nkWord(m.words, f.b.on);
  return !!k && nkGap(k, f) <= NK.pad;
}
/* What a new frame r of note b takes in and lets go: {pics, notes, ink, out}, or null when nothing changes hands. */
function nkFramePlan(b, r, c) {
  var n = b.kind === 'note' && b.o,
    m = n && nkRoom(n);
  if (!n || shapeOf(n) || !(m ? !m.bare : nkSays(n)) || noteAway(n.id, c)) return null;
  var fresh = function (f) {
      return f && nkMid(r, f) && !nkMid(b, f);
    },
    plan = {
      pics: imgsIn(c).filter(function (p) {
        return !bHidden(c, p.id) && fresh(boxOf(p.id, c)) && !nkPicHeld(p, c);
      }),
      notes: EL.filter(function (x) {
        return x.id !== n.id && noteOn(x, c) && !bHidden(c, x.id) && fresh(boxOf(x.id, c)) && nkOnlyInk(x, c);
      }),
      /* a ring round the note, or a line that leads out of it, is not in it */
      ink: inksIn(c).filter(function (e) {
        var f = inkGeo(e).b;
        return !e.ig && nkInside(r, f) && !nkInside(b, f);
      }),
      out: !m
        ? []
        : m.list.concat(nkPics(m)).filter(function (f) {
            return !nkOnWord(m, f) && !nkMid(r, { x: b.x + m.l + f.x, y: b.y + m.t + f.y, w: f.w, h: f.h });
          }),
    };
  return plan.pics.length + plan.notes.length + plan.ink.length + plan.out.length ? plan : null;
}
function nkId(x) {
  return x.id;
}
/* said beside the pointer while the note is resized */
function nkFrameSay(d, r, c) {
  var p = nkFramePlan(d.b, r, c),
    say = [];
  if (!p) return '';
  var joins = p.pics.length + p.notes.length + (p.ink.length ? 1 : 0);
  if (joins) say.push(joins + (joins === 1 ? ' piece joins' : ' pieces join'));
  if (p.out.length) say.push(p.out.length + (p.out.length === 1 ? ' piece goes out' : ' pieces go out'));
  var q = nrzPlan(d.b.o.id, c, r, p.notes.map(nkId));
  if (q.join.length) say.push(q.join.length + (q.join.length === 1 ? ' note goes in' : ' notes go in'));
  if (q.leave.length) say.push(q.leave.length + (q.leave.length === 1 ? ' note comes out' : ' notes come out'));
  return ' \u00b7 ' + say.join(', ');
}
/* a drawing of a note as a note by itself, where it is */
function nkInkAlone(f, c, x, y) {
  var k = Object.assign({}, f.b, { on: { x: 0, y: 0, w: f.w } });
  return elAdd(uid(), {
    topic: T.id,
    type: 'note',
    container: c.cid,
    uid: S.me || '',
    text: '',
    x: Math.round(x),
    y: Math.round(y),
    body: [k],
    by: 'you',
    createdAt: now(),
  });
}
/* the steps that give note b the frame r, with what it takes in and lets go */
function nkFrameOps(b, r, edge, c, plan) {
  var n = b.o,
    m = nkRoom(n) || Object.assign({ l: 0, t: 0 }, nkPlain(n)),
    was = { x: b.x + m.l, y: b.y + m.t },
    /* the words follow a side that is dragged over them, or that no piece is in front of */
    at = {
      x: /l/.test(edge) && (!m.l || r.x > was.x) ? r.x : was.x,
      y: /t/.test(edge) && (!m.t || r.y > was.y) ? r.y : was.y,
    },
    dx = at.x - was.x,
    dy = at.y - was.y,
    more = {},
    ops = [];
  if (/[lr]/.test(edge)) more.w = Math.max(MINW.note, Math.round(r.x + r.w - at.x));
  if (/[tb]/.test(edge)) more.h = Math.max(MINH.note, Math.round(r.y + r.h - at.y));
  var gone = plan.out.map(function (f) {
      var to = f.b.t === 'image' ? nkPicAlone : nkInkAlone;
      ops.push(to(f, c, was.x + f.x, was.y + f.y));
      return f.b;
    }),
    body = (Array.isArray(n.body) ? n.body : [])
      .filter(function (x) {
        return gone.indexOf(x) < 0;
      })
      .map(function (x) {
        if (!x.on || (!dx && !dy)) return x;
        /* what is under the words stays under them */
        var y = x.on.b ? Math.max(Math.min(x.on.y, NKP.gap), x.on.y - dy) : x.on.y - dy;
        return Object.assign({}, x, { on: Object.assign({}, x.on, { x: x.on.x - dx, y: y }) });
      }),
    room = function () {
      var next = Object.assign({}, n, more, { body: body });
      return nkRoom(next) || nkPlain(next);
    },
    draw_ = function (strokes) {
      var f = inkBox(
          strokes.reduce(function (all, q) {
            for (var i = 0; i + 1 < q.p.length; i += 2) all.push({ x: q.p[i], y: q.p[i + 1] });
            return all;
          }, []),
        ),
        next = nkAddTo(room(), body, strokes, f);
      if (next) body = next;
      return !!next;
    },
    pic = function (p, f) {
      body = body.concat([nkPicBlock(p, body, room(), f, at)]);
    };
  plan.pics.forEach(function (p) {
    pic(p, boxOf(p.id, c));
    ops.push(elDel(p));
  });
  plan.notes.forEach(function (x) {
    var o = boxOf(x.id, c),
      k = nkRoom(x),
      keep = body,
      ok = k.list.every(function (f) {
        return draw_(
          nkUnpack(f).map(function (q) {
            return Object.assign({}, q, { p: inkMoved(q.p, o.x + k.l - at.x, o.y + k.t - at.y) });
          }),
        );
      });
    if (!ok) {
      body = keep;
      return;
    }
    nkPics(k).forEach(function (f) {
      pic(f.b, { x: o.x + k.l + f.x, y: o.y + k.t + f.y, w: f.w, h: f.h });
    });
    ops.push(elDel(x));
  });
  if (plan.ink.length) {
    var strokes = plan.ink.map(function (e) {
      return nkTake(e, at.x, at.y);
    });
    if (draw_(strokes))
      plan.ink.forEach(function (e) {
        ops.push(elDel(e));
      });
  }
  return nkBodyOps(n, body.length ? body : null, c, more, { x: dx, y: dy }).concat(ops);
}

/* A picture with a link is not taken in. What a note only goes round is drawn on it and never hidden by it.
   Only a note that was given a size can go round something. */
function nkFrameUnder(svg, c) {
  var wide = EL.filter(function (n) {
    return n.type === 'note' && (n.w || n.h) && noteOn(n, c) && !bHidden(c, n.id);
  });
  if (!wide.length) return;
  var at = {},
    all = allBoxes(null, c);
  svg.querySelectorAll('.drag[data-id]').forEach(function (g) {
    at[g.getAttribute('data-id')] = g;
  });
  wide.forEach(function (n) {
    var b = boxOf(n.id, c),
      g = at[n.id];
    if (!b || !g) return;
    all.forEach(function (o) {
      var k = o.o && o.o.id !== n.id && o.kind !== 'group' && nkInside(b, o) && at[o.o.id];
      if (k && k.parentNode === g.parentNode && k.compareDocumentPosition(g) & 4) k.before(g);
    });
  });
}

(function () {
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector('svg.board');
    if (svg && uiNew()) nkFrameUnder(svg, c || MAIN);
    return st;
  };
  var size = resizeTo;
  resizeTo = function (id, c, r, edge) {
    var b = uiNew() && boxOf(id, c),
      plan = b && nkFramePlan(b, r, c);
    if (!plan) return size.apply(this, arguments);
    var job = PZ.chain.then(function () {
      return elRun(function () {
        var now_ = boxOf(id, c),
          p = now_ && nkFramePlan(now_, r, c);
        /* notes the frame now goes round go in it too (21zv), apart from drawings it takes in as pieces */
        return p ? nkFrameOps(now_, r, edge, c, p).concat(nrzLinkOps(id, c, r, p.notes.map(nkId))) : [];
      }, 'Resize note');
    });
    PZ.chain = job.catch(function () {});
    return job.then(function (log) {
      if (!log.length) return;
      S.sel = id;
      bev('You resized a note, which changed what it holds (note ' + id + ')');
      var in_ = plan.pics.length + plan.notes.length + plan.ink.length;
      toastUndo(
        in_ && plan.out.length
          ? 'The note holds other things now.'
          : in_
            ? 'What the note goes round is part of it.'
            : 'What is outside the note is by itself again.',
        function () {
          return undoOps(log);
        },
      );
      render();
    });
  };
})();
