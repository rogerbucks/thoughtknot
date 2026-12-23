/* The strokes of a note's own drawings (spec/56), as the pen, the eraser and Convert know strokes: with their points in
   canvas units. `inNote` says which note and block one is in. A change to one is a change to the note's body. It is
   put together here, so that every tool works on both kinds of ink and each change stays one step with one Undo. */

/* ---------- reading ---------- */
/* the strokes of one note, where its box is now */
function nkInks(n, b, m) {
  var x0 = b.x + m.l,
    y0 = b.y + m.t;
  if (m.inks && m.inks.x === x0 && m.inks.y === y0) return m.inks.list;
  var list = [];
  m.list.forEach(function (f) {
    var k = f.w / 1000;
    f.b.s.forEach(function (x) {
      var e = {
        id: n.id + '~' + x.i,
        topic: n.topic,
        type: 'ink',
        container: n.container || 'main',
        uid: n.uid || '',
        pts: x.p.map(function (v, i) {
          return Math.round((v * k + (i % 2 ? y0 + f.y : x0 + f.x)) * 10) / 10;
        }),
        col: x.c,
        w: Math.round(x.w * f.w) / 1000,
        by: n.by || 'you',
        createdAt: x.at || 0,
        inNote: { n: n.id, b: f.b.id, i: x.i, x: x0, y: y0 },
      };
      if (x.h) e.hl = true;
      if (x.tip) e.tip = x.tip;
      if (x.ig) e.ig = x.ig;
      list.push(e);
    });
  });
  m.inks = { x: x0, y: y0, list: list };
  return list;
}
function nkInksOf(id, c) {
  var n = recNow('boardels', id),
    m = n && nkRoom(n),
    b = m && boxOf(id, c);
  return b ? nkInks(n, b, m) : [];
}
/* the loose ink of a canvas, and the ink in its notes */
function inksAll(c) {
  var out = inksIn(c);
  if (!c || c.sheet) return out;
  EL.forEach(function (n) {
    if (n.type === 'note' && nkRoom(n) && noteOn(n, c)) out = out.concat(nkInksOf(n.id, c));
  });
  return out;
}
/* the strokes that r can be one word or drawing with */
function inksWith(r, c) {
  return r.inNote ? nkInksOf(r.inNote.n, c) : inksIn(c);
}
/* The ink in a note is pressed only once some of it is picked. Until then a press is on the note. */
function nkOpen(c) {
  var at = INKP.c && INKP.c.cid === c.cid && INKP.ids.length && String(INKP.ids[0]).split('~');
  return at && at.length === 2 ? nkInksOf(at[0], c) : [];
}
function inkBareId(id) {
  return id.indexOf('~') < 0;
}
/* a stroke's short name in its block, from any id */
function nkShort(id) {
  return (
    String(id)
      .toLowerCase()
      .replace(/[^0-9a-z]/g, '')
      .slice(-16) || skId()
  );
}
/* the ids that copies of these strokes have, once saved */
function nkNames(list, ids) {
  return ids.map(function (id, i) {
    return list[i].inNote ? list[i].inNote.n + '~' + nkShort(id) : id;
  });
}

/* ---------- putting a drawing together ---------- */

/* One block from strokes {x, p, w}, measured from the corner where the words begin. p holds a stroke's points, w is its
   width, and x is what else is known of it. to: 'word', 'end' or 'free', what it keeps to. */
function nkPack(m, id, strokes, to) {
  var all = [],
    wide = 0;
  strokes.forEach(function (q) {
    wide = Math.max(wide, q.w * (q.x.h ? 1 : inkBroad(q.x.tip)));
    for (var i = 0; i + 1 < q.p.length; i += 2) all.push({ x: q.p[i], y: q.p[i + 1] });
  });
  var f = inkBox(all),
    pad = NK.pad + wide / 2,
    w = Math.max(24, f.w + 2 * pad, (f.h + 2 * pad) / 10),
    tall = Math.max(f.h + 2 * pad, w / 10),
    x = f.x - (w - f.w) / 2,
    y = f.y - (tall - f.h) / 2,
    r = function (v) {
      return Math.round(v * 10) / 10;
    },
    on = { x: r(x), y: r(y), w: r(w) },
    word = to === 'word' && nkNearest(m.words, f);
  if (word) {
    on.q = word.t.slice(0, 200);
    on.n = m.words
      .filter(function (k) {
        return nkSame(k.t) === nkSame(word.t);
      })
      .indexOf(word);
    on.dx = r(x - word.x);
    on.dy = r(y - word.y);
  } else if (to === 'end') {
    on.b = 1;
    on.y = r(y - m.end);
  }
  return {
    id: id,
    t: 'sketch',
    h: Math.round((tall / w) * 1000) / 1000,
    on: on,
    s: strokes.map(function (q) {
      return Object.assign({}, q.x, {
        w: r((q.w * 1000) / w),
        p: q.p.map(function (v, i) {
          return r(((v - (i % 2 ? y : x)) * 1000) / w);
        }),
      });
    }),
  };
}
/* the word a drawing is on: the one it covers most, or else the nearest */
function nkNearest(words, f) {
  var best = null,
    top = -1e9;
  words.forEach(function (k) {
    /* a line under a word is on it */
    var x = Math.min(f.x + f.w, k.x + k.w) - Math.max(f.x, k.x),
      y = Math.min(f.y + f.h, k.y + k.h + 5) - Math.max(f.y - 5, k.y),
      v = x > 0 && y > 0 ? x * y : Math.min(0, x) + 3 * Math.min(0, y);
    if (v > top) {
      top = v;
      best = k;
    }
  });
  return best;
}
/* what a new drawing at f keeps to */
function nkKeeps(m, f) {
  return m.bare || !m.words.length || f.y >= m.end - 3 ? 'end' : 'word';
}
/* the strokes of a placed block, as nkPack takes them */
function nkUnpack(f) {
  return f.b.s.map(function (x) {
    return {
      x: x,
      w: (x.w * f.w) / 1000,
      p: x.p.map(function (v, i) {
        return (v * f.w) / 1000 + (i % 2 ? f.y : f.x);
      }),
    };
  });
}
/* a stroke of the canvas, as nkPack takes them. x0, y0: where the words begin. */
function nkTake(e, x0, y0) {
  var x = { i: nkShort(e.id), c: uiHex(inkCol(e)) || '#1C1C1E', at: e.createdAt || now() };
  if (e.hl) x.h = 1;
  if (e.tip) x.tip = e.tip;
  if (e.ig) x.ig = e.ig;
  return { x: x, w: inkWide(e), p: inkMoved(e.pts, -x0, -y0) };
}
/* room for one more drawing of these strokes? */
function nkFits(strokes) {
  var pts = strokes.reduce(function (a, q) {
    return a + q.p.length / 2;
  }, 0);
  return strokes.length <= SK.strokes && pts <= SK.points;
}
/* The steps that give a note this body, and keep its words, or a drawing alone, where they are on the canvas.
   by: {x, y}, how far the words are to move. */
function nkBodyOps(n, body, c, more, by) {
  var was = nkRoom(n),
    b = boxOf(n.id, c),
    next = nkRoom(Object.assign({}, n, more, { body: body })),
    dx = (was ? was.l : 0) - (next ? next.l : 0) + (by ? by.x : 0),
    dy = (was ? was.t : 0) - (next ? next.t : 0) + (by ? by.y : 0),
    put_ = opUpd('boardels', n, Object.assign({ body: body }, more));
  if ((!dx && !dy) || !b) return [put_];
  var move = cvMoveOps([{ id: n.id, kind: 'note', x: b.x + dx, y: b.y + dy }], c);
  /* its place is in its own record at home, so that is one step */
  move = move.filter(function (o) {
    if (o.upd !== put_.upd) return true;
    put_ = opUpd('boardels', n, Object.assign({ body: body, x: Math.round(b.x + dx), y: Math.round(b.y + dy) }, more));
    return false;
  });
  return [put_].concat(move);
}

/* ---------- writing ---------- */
(function () {
  var add_ = elAdd,
    del_ = elDel,
    upd = opUpd,
    run = elRun;
  elAdd = function (id, o) {
    return o && o.inNote ? { nk: o.inNote, add: o, id: id } : add_.apply(this, arguments);
  };
  elDel = function (r) {
    return r && r.inNote ? { nk: r.inNote, gone: true } : del_.apply(this, arguments);
  };
  opUpd = function (c, old, f) {
    return old && old.inNote ? { nk: old.inNote, f: f } : upd.apply(this, arguments);
  };
  elRun = function (build, label, msg) {
    return run.call(
      this,
      function () {
        return nkFold(build());
      },
      label,
      msg,
    );
  };
})();
/* the steps on strokes in notes become one step for each note */
function nkFold(ops) {
  var by = {},
    out = [];
  ops.forEach(function (o) {
    if (!o.nk) out.push(o);
    else (by[o.nk.n] = by[o.nk.n] || []).push(o);
  });
  Object.keys(by).forEach(function (id) {
    var n = recNow('boardels', id);
    if (!n) return;
    var c = { cid: (INKP.ids.length && INKP.c && INKP.c.cid) || (uiBoard() || { c: MAIN }).c.cid, filter: {} };
    if (!noteOn(n, c)) c.cid = n.container || 'main';
    /* another step on the same note is part of this one */
    var path = opUpd('boardels', n, {}).upd,
      more = {};
    out = out.filter(function (o) {
      if (o.upd !== path) return true;
      Object.assign(more, o.data);
      return false;
    });
    delete more.rev;
    delete more.updatedAt;
    out = out.concat(nkNoteOps(n, by[id], c, more));
  });
  return out;
}
function nkNoteOps(n, steps, c, more) {
  var m = nkRoom(n),
    body = n.body
      .map(function (b) {
        var mine = steps.filter(function (o) {
            return o.nk.b === b.id;
          }),
          f =
            mine.length &&
            m &&
            m.list.find(function (x) {
              return x.b === b;
            });
        if (!f) return b;
        var list = nkUnpack(f);
        mine.forEach(function (o) {
          var i = list.findIndex(function (q) {
            return q.x.i === o.nk.i;
          });
          if (o.add) list.push(nkTake(Object.assign({}, o.add, { id: o.id }), o.nk.x, o.nk.y));
          else if (i < 0) return;
          else if (o.gone) list.splice(i, 1);
          else list[i] = nkChange(list[i], o.f, o.nk);
        });
        if (!list.length) return null;
        if (!nkFits(list)) throw IntegrityError('That drawing is full.');
        var to = b.on.q != null ? 'word' : b.on.b ? 'end' : 'free';
        return Object.assign({}, b, nkPack(m, b.id, list, to));
      })
      .filter(Boolean);
  /* a drawing alone goes with its last stroke */
  if (!body.length && !String(n.text || '').trim() && !(n.itemIds || []).length && !n.itemId)
    return EL.filter(function (e) {
      return e.type === 'link' && (e.from === n.id || e.to === n.id);
    })
      .map(elDel)
      .concat([elDel(n)], groupLeaveOps([n.id], [c.cid]));
  return nkBodyOps(n, body, c, more);
}
function nkChange(q, f, at) {
  var x = Object.assign({}, q.x),
    out = { x: x, w: q.w, p: f.pts ? inkMoved(f.pts, -at.x, -at.y) : q.p };
  if ('col' in f) x.c = uiHex(f.col) || x.c;
  if ('ig' in f) {
    if (f.ig) x.ig = f.ig;
    else delete x.ig;
  }
  return out;
}
/* the note whose only content is these strokes, or null */
function nkWhole(ids) {
  var id = String(ids[0] || '').split('~')[0],
    n = recNow('boardels', id),
    m = n && nkRoom(n),
    all = m && m.bare ? nkInksOf(id, INKP.c) : [];
  return all.length && inkSame(inkIds(all), ids) ? n : null;
}
/* what changes in it when its drawing becomes words */
function nkTyped(n, to, down) {
  var rest = n.body.filter(nkLoose),
    b = boxOf(n.id, INKP.c),
    f = { text: to.text, body: rest.length ? rest : null, w: Math.max(MINW.note, Math.min(420, Math.round(b.w))) };
  if (to.box) f.h = Math.max(MINH.note, Math.round(b.h));
  if (to.shape) f.shape = to.shape;
  if (down) f.y = Math.round((n.y || 0) + down);
  return f;
}
