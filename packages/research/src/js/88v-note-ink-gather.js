/* New ink becomes part of a note by itself (spec/56). A stroke is saved loose, so none is ever lost, and marked `fresh`.
   Once the pen is put away, the strokes that belong together become one drawing. It goes on the note they touch or are
   right beside, or else on a note of its own. Three things stay loose: a line that joins notes, a ring round notes,
   and ink on a picture or an item. Ink from before has no mark, so it stays as it was. */
var NKG = { on: false, no: {}, near: 28, asked: 0 };

/* ---------- what belongs together ---------- */
/* pieces of one drawing: near each other, or one inside the other, whatever pen drew them */
function nkClusters(list) {
  var left = list.slice(),
    out = [];
  while (left.length) {
    var one = [left.shift()];
    for (var i = 0; i < one.length; i++)
      left = left.filter(function (e) {
        var a = one[i];
        if (!(inkHolds(a, e) || inkHolds(e, a) || inkClose(a, e, INKP.gap))) return true;
        one.push(e);
        return false;
      });
    out.push(one);
  }
  return out;
}
/* how far one frame is from another; below 0 is how much of the first the second covers */
function nkGap(a, b) {
  var x = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w),
    y = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
  if (x < 0 && y < 0) return -(x * y) / Math.max(1, (a.w + 1) * (a.h + 1));
  return Math.hypot(Math.max(0, x), Math.max(0, y));
}
/* {stay: ids, sets: [{list, n}]}. n is the note a drawing goes on, or null for a note of its own. */
function nkPlan(list, c) {
  var an = inkSense(c, inkIds(list)),
    stay = {},
    keep = function (ids) {
      ids.forEach(function (id) {
        stay[id] = 1;
      });
    },
    boxes = allBoxes(null, c).filter(function (b) {
      return b && b.o && b.o.id && b.kind !== 'group' && !bHidden(c, b.o.id);
    }),
    bareNote = function (ref) {
      var b = boxes.find(function (x) {
          return '#' + x.o.id === ref;
        }),
        m = b && b.kind === 'note' && nkRoom(b.o);
      return !!m && m.bare;
    };
  an.links.forEach(function (l) {
    if (l.from[0] === '#' || l.to[0] === '#') keep(l.ids);
  });
  an.holds.forEach(function (o) {
    var refs = o.has.filter(function (x) {
      return typeof x === 'string';
    });
    /* a line drawn round one drawing is more of that drawing */
    if (refs.length && !(refs.length === 1 && bareNote(refs[0]))) keep(o.ids);
  });
  var sets = nkClusters(
    list.filter(function (e) {
      return !stay[e.id] && inkGeo(e).ps.length;
    }),
  ).map(function (one) {
    var f = nkSpan(one),
      best = null,
      far = NKG.near;
    boxes.forEach(function (b) {
      var d = nkGap(f, b);
      if (d > far || (best && d === far)) return;
      far = d;
      best = b;
    });
    /* on a picture, an item or a shape, ink is on that thing; beside one it is a drawing of its own */
    if (best && (best.kind !== 'note' || shapeOf(best.o))) {
      if (far < 0) keep(inkIds(one));
      best = null;
    }
    return { list: one, n: best && best.o };
  });
  return {
    stay: stay,
    sets: sets.filter(function (x) {
      return !stay[x.list[0].id];
    }),
  };
}
function nkSpan(list) {
  return inkBox(
    [].concat.apply(
      [],
      list.map(function (e) {
        return inkGeo(e).ps;
      }),
    ),
  );
}

/* ---------- the steps ---------- */
/* a note's body with these strokes on it: as part of the drawing they touch, or as one more */
function nkJoined(n, body, list, c) {
  var now_ = Object.assign({}, n, { body: body }),
    m = nkRoom(now_) || nkPlain(n),
    b = boxOf(n.id, c),
    was = nkRoom(n) || { l: 0, t: 0 },
    x0 = b.x + was.l,
    y0 = b.y + was.t,
    more = list.map(function (e) {
      return nkTake(e, x0, y0);
    }),
    f = nkSpan(list);
  return nkAddTo(m, body, more, { x: f.x - x0, y: f.y - y0, w: f.w, h: f.h });
}
/* A body with these strokes added, or null when they are too many for one drawing. m: the note's room. at: their frame. */
function nkAddTo(m, body, more, at) {
  var to = nkKeeps(m, at),
    old = m.list.find(function (x) {
      var same = m.bare || (x.b.on.q != null ? 'word' : x.b.on.b ? 'end' : 'free') === to;
      return same && nkGap(at, x) <= NKG.near && nkFits(nkUnpack(x).concat(more));
    });
  if (old) {
    var all = nkUnpack(old).concat(more);
    return body.map(function (x) {
      return x.id === old.b.id ? Object.assign({}, x, nkPack(m, x.id, all, to)) : x;
    });
  }
  return nkFits(more) ? body.concat([Object.assign({ at: now() }, nkPack(m, cardNewId(body), more, to))]) : null;
}
/* the room of a note with no drawing on it yet */
function nkPlain(n) {
  var bare = !nkSays(n),
    words = bare ? [] : nkWords(n);
  return { bare: bare, words: words, list: [], end: words.length ? words[words.length - 1].y + 24 : 0 };
}
function nkGatherOps(list, c) {
  /* a highlight that could not be saved in the words when it was drawn is tried once more */
  var hl = list.filter(function (e) {
      return e.hl && inkMarks([e], c);
    }),
    mark = hl.length ? inkMarks(hl, c) : null;
  if (!mark) hl = [];
  var plan = nkPlan(
      list.filter(function (e) {
        return hl.indexOf(e) < 0;
      }),
      c,
    ),
    ops = [],
    by = {},
    made = [],
    gone = hl.slice();
  plan.sets.forEach(function (x) {
    if (x.n) {
      var o = (by[x.n.id] = by[x.n.id] || { n: recNow('boardels', x.n.id), body: null }),
        body = nkJoined(o.n, o.body || (Array.isArray(o.n.body) ? o.n.body : []), x.list, c);
      if (body) {
        o.body = body;
        gone = gone.concat(x.list);
      }
      return;
    }
    var f = nkSpan(x.list),
      more = x.list.map(function (e) {
        return nkTake(e, 0, 0);
      });
    if (!nkFits(more)) return;
    var block = nkPack({ bare: true, words: [], list: [], end: 0 }, cardNewId([]), more, 'end'),
      id = uid();
    ops.push(
      elAdd(id, {
        topic: T.id,
        type: 'note',
        container: c.cid,
        uid: S.me || '',
        text: '',
        x: Math.round(block.on.x),
        y: Math.round(block.on.y),
        body: [Object.assign({ at: now() }, block, { on: Object.assign({}, block.on, { x: 0, y: 0 }) })],
        by: 'you',
        createdAt: now(),
      }),
    );
    made.push({ id: id, f: f });
    gone = gone.concat(x.list);
  });
  Object.keys(by).forEach(function (id) {
    var more = mark && mark.id === id ? mark.f : {};
    if (!by[id].body) return;
    if (more.text) mark = null;
    ops = ops.concat(nkBodyOps(by[id].n, by[id].body, c, more));
  });
  if (mark) ops.push(opUpd('boardels', recNow('boardels', mark.id), mark.f));
  gone.forEach(function (e) {
    ops.push(elDel(e));
  });
  list.forEach(function (e) {
    if (gone.indexOf(e) < 0) ops.push(opUpd('boardels', e, { fresh: false }));
  });
  /* ink that Undo brings back stays loose */
  ops.forEach(function (o) {
    if (o.undo && o.undo.data) delete o.undo.data.fresh;
  });
  return { ops: ops, made: made.length, joined: Object.keys(by).length };
}

/* ---------- when ---------- */
/* the new strokes of a canvas nobody is drawing on now, or null */
function nkWaiting() {
  if (!T || NKG.on || S.dragging || INKC.on || !uiNew()) return null;
  var cid = '',
    list = [];
  for (var i = 0; i < EL.length; i++) {
    var e = EL[i];
    if (!e.fresh || e.type !== 'ink' || e.uid !== (S.me || '') || NKG.no[e.id]) continue;
    var at = e.container || 'main';
    if ((S.ink && S.ink.cid === at) || (cid && cid !== at) || at[0] === '~') continue;
    cid = at;
    list.push(e);
  }
  return cid ? { c: { cid: cid, filter: {} }, list: list } : null;
}
function nkGather() {
  var w = nkWaiting();
  if (!w) return Promise.resolve();
  /* all of it at once: strokes and highlights still on their way are waited for */
  var late = Object.keys(INK_WAIT).filter(function (id) {
    return (INK_WAIT[id].o.container || 'main') === w.c.cid;
  });
  if (late.length || INKE.left) {
    NKG.on = true;
    return Promise.all([inkSaved(late), INKE.run])
      .catch(function () {})
      .then(function () {
        NKG.on = false;
        late.forEach(function (id) {
          if (recNow('boardels', id)) delete INK_WAIT[id];
        });
        return new Promise(function (ok) {
          setTimeout(ok, 30);
        }).then(nkGather);
      });
  }
  NKG.on = true;
  var said = {};
  w.list.forEach(function (e) {
    NKG.no[e.id] = 1;
  });
  var job = PZ.chain.then(function () {
    return elRun(function () {
      said = nkGatherOps(
        w.list.filter(function (e) {
          return recNow('boardels', e.id);
        }),
        w.c,
      );
      return said.ops;
    }, 'Drawing on a note');
  });
  PZ.chain = job.catch(function () {});
  return job
    .then(function (log) {
      NKG.on = false;
      if (!said.made && !said.joined) return;
      bev('You drew on ' + (said.joined ? 'a note' : 'the canvas'));
      toastUndo(
        said.joined
          ? 'Your drawing is part of the note.'
          : said.made > 1
            ? 'Your drawings are notes now.'
            : 'Your drawing is a note now.',
        function () {
          return undoOps(log);
        },
      );
    })
    .catch(function (e) {
      NKG.on = false;
      handleErr(e);
    });
}
(function () {
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (!NKG.asked && nkWaiting()) {
      NKG.asked = 1;
      Promise.resolve().then(function () {
        NKG.asked = 0;
        nkGather();
      });
    }
    return r;
  };
  /* the menu of a note with ink leads to what can be done with that ink */
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      ink = nkInksOf(id, c),
      m = ink.length && nkRoom(recNow('boardels', id));
    if (!m || !uiIsEl(id)) return A;
    var pick = function () {
        uiMenuClose();
        uiStripClose();
        inkTake(inkIds(ink), c);
      },
      turn = uiAct('convert', 'Convert', function () {
        pick();
        if (inkWays().length) inkConvertPicked();
        else toast('There is no writing or shape here to convert.');
      });
    /* a drawing has no words to colour */
    if (m.bare) A.textcol = turn;
    A.extra = [uiAct('draw', 'Pick the ink', pick)].concat(m.bare ? [] : [turn], A.extra || []);
    return A;
  };
})();
