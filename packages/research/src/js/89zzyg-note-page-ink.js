/* Ink on a note goes along when the note opens as a page (spec/54). A highlight over its words becomes part of them, and
   any other drawing moves with the words it is on. */

/* every canvas the note is on */
function niBoards(id) {
  return allCs()
    .filter(function (c) {
      return c.kind === 'board';
    })
    .map(function (c) {
      return { cid: c.id, filter: {} };
    })
    .concat({ cid: 'main', filter: {} })
    .filter(function (c) {
      return EL.some(function (e) {
        return e.id === id && noteOn(e, c);
      });
    });
}
/* strokes of one drawing go together */
function niDrawings(list) {
  var by = {};
  list.forEach(function (e) {
    (by[e.ig || e.id] = by[e.ig || e.id] || []).push(e);
  });
  return Object.keys(by).map(function (k) {
    return by[k];
  });
}
/* ink held to words of the note in a view that is no canvas */
function niHeld(id) {
  return EL.filter(function (e) {
    return isInk(e) && e.at && e.at.k === 'words' && e.at.id === id;
  });
}
/* Highlights that still lie loose over the note: {f, ops}, the note's fields with them in its words. */
function niMarks(rec) {
  var out = { f: {}, ops: [] },
    now_ = function () {
      return Object.assign({}, rec, out.f);
    };
  niBoards(rec.id).forEach(function (c) {
    if (out.f.text) return;
    var list = inksIn(c).filter(function (e) {
        var m = e.hl && inkMarks([e], c);
        return m && m.id === rec.id;
      }),
      m = list.length && inkMarks(list, c);
    if (!m) return;
    out.f = m.f;
    out.ops = list.map(elDel);
  });
  niHeld(rec.id).forEach(function (e) {
    var f = e.at.how === 'mark' && inkMarkedText(now_(), [e]);
    if (!f) return;
    Object.assign(out.f, f);
    out.ops.push(elDel(e));
  });
  return out;
}

/* ---------- drawings move with the words they are on ---------- */
/* where each letter of a note is: [{x, y}] by its number, for the letters that show */
function niLetters(b, md) {
  var lines = markLines(noteG(b, '')),
    out = [];
  if (!markMap(md, lines)) return out;
  lines.forEach(function (l) {
    l.at.forEach(function (k, i) {
      if (k >= 0) out[k] = { x: b.x + l.x + textW(l.text.slice(0, i), 13), y: b.y + l.y - 5 };
    });
  });
  return out;
}
/* the part a letter of the whole note is in now: {p, k}, or null for the first line, which stays */
function niPart(k, first, parts) {
  k -= markBare(mdDom(first).textContent).length;
  if (k < 0) return null;
  for (var i = 0; i < parts.length; i++) {
    var n = markBare(mdDom(parts[i].text).textContent).length;
    if (k < n) return { p: parts[i], k: k };
    k -= n;
  }
  return null;
}
function niMoves(rec, first, parts, cid, gone) {
  var ops = [],
    left = function (e) {
      return gone.indexOf(e.id) < 0;
    };
  niBoards(rec.id).forEach(function (c) {
    var was = null;
    niDrawings(inksIn(c).filter(left)).forEach(function (list) {
      if (inkOverNote(list, c) !== rec.id) return;
      was = was || niLetters(boxOf(rec.id, c), rec.text);
      var mid = inkMid(
          inkBox(
            [].concat.apply(
              [],
              list.map(function (e) {
                return inkPts(e);
              }),
            ),
          ),
        ),
        near = -1,
        far = 1e9;
      /* the line first, then the place on it */
      was.forEach(function (q, k) {
        var d = Math.abs(q.y - mid.y) * 100 + Math.abs(q.x - mid.x);
        if (d < far) {
          far = d;
          near = k;
        }
      });
      var to = near >= 0 && niPart(near, first, parts);
      if (!to) return;
      var p = to.p,
        is = niLetters({ x: p.x, y: p.y, w: noteW(p), h: noteBoxH(p), kind: 'note', o: p }, p.text)[to.k],
        dx = (is ? is.x : p.x + 10) - was[near].x,
        dy = (is ? is.y : p.y + 29) - was[near].y;
      list.forEach(function (e) {
        ops.push(opUpd('boardels', e, { container: cid, pts: inkMoved(e.pts, dx, dy) }));
      });
    });
  });
  var map = markMap(rec.text, []);
  niHeld(rec.id)
    .filter(left)
    .forEach(function (e) {
      var got = {};
      if (!map || !markQuoted(map, e.at, '', got)) return;
      var to = niPart(Math.min.apply(null, Object.keys(got).map(Number)), first, parts);
      if (!to) return;
      var n = markBare(mdDom(to.p.text).textContent).slice(0, to.k).split(markBare(e.at.q)).length - 1;
      ops.push(opUpd('boardels', e, { at: Object.assign({}, e.at, { id: to.p.id, n: n }) }));
    });
  return ops;
}

/* ---------- ink that is part of the note ---------- */
/* Puts each drawing that keeps to a word in the part that word is in. {block id: the part's id, or 'first'} */
function nkSplit(body, first, parts) {
  var out = {},
    texts = [first].concat(
      parts.map(function (p) {
        return p.text;
      }),
    );
  body.forEach(function (b) {
    var n = b.on && b.on.q != null ? b.on.n : -1;
    if (n < 0) return;
    for (var i = 0; i < texts.length; i++) {
      var like = mdPlain(texts[i])
        .split(/\s+/)
        .filter(function (t) {
          return t && nkSame(t) === nkSame(b.on.q);
        }).length;
      if (n < like) {
        out[b.id] = i ? parts[i - 1].id : 'first';
        if (i)
          parts[i - 1].body = (parts[i - 1].body || []).concat([
            Object.assign({}, b, { on: Object.assign({}, b.on, { n: n }) }),
          ]);
        return;
      }
      n -= like;
    }
  });
  return out;
}
