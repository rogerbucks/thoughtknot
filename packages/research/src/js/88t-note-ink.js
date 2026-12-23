/* Ink in its place on a note (spec/56): the note is one surface, so its words and its drawings show together on the
   canvas. A drawing is a sketch block of the note's body (89zzw) with `on`, its place: {w, x, y} in the note's own
   units, from the corner where its words begin. With `q` it keeps to a word: the word q, its nth in the note, and dx, dy from there.
   With `b` it is below the words, and y counts from their end. So more words never cover it. */
var NK = { seen: new WeakMap(), pad: 6, min: { w: 48, h: 40 } };

function nkNum(v) {
  return typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e6;
}
function nkCheckOn(on) {
  if (on == null) return;
  var ok = typeof on === 'object' && nkNum(on.x) && nkNum(on.y) && nkNum(on.w) && on.w > 0;
  if (ok && on.q != null)
    ok = typeof on.q === 'string' && on.q.length <= 200 && on.n >= 0 && nkNum(on.n) && nkNum(on.dx) && nkNum(on.dy);
  if (!ok) throw IntegrityError('A drawing on a note has a width and a place.');
}
/* a piece that has no place on the note's face, so the note only says that it holds one */
function nkLoose(b) {
  return !b.on;
}
/* the words the note shows: its own, or the name of its first piece */
function nkSays(n) {
  return String(n.text || '').trim() || nnLead(n);
}

/* ---------- where the words are ---------- */
var nkBase = noteG;
/* every word the note shows, with its frame, from the corner where the words begin */
function nkWords(n) {
  var out = [],
    g = nkBase({ o: n, x: 0, y: 0, w: noteWordsW(n), h: noteWordsH(n), kind: 'note' }, '');
  markLines(g).forEach(function (l) {
    var re = /\S+/g,
      m;
    while ((m = re.exec(l.text)))
      out.push({ t: m[0], x: l.x + textW(l.text.slice(0, m.index), 13), y: l.y - 12, w: textW(m[0], 13), h: 16 });
  });
  return out;
}
/* a word is still that word with a comma after it, or a capital */
function nkSame(t) {
  return t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase() || t;
}
/* the word a drawing keeps to; when some of its like are gone, the last one left */
function nkWord(words, on) {
  var like = words.filter(function (w) {
    return nkSame(w.t) === nkSame(on.q);
  });
  return like[Math.min(on.n, like.length - 1)] || null;
}

/* ---------- the room a note takes ---------- */
/* {bare, l, t, w, h, end, words, list}, or null for a note with no drawing in its place. The words begin at l, t in the
   box. end: where they end. list: each drawing with its frame, and pics: each picture. bare: it has no words. */
function nkRoom(n) {
  if (!n || !Array.isArray(n.body) || !n.body.length) return null;
  var m = NK.seen.get(n);
  if (m === undefined) NK.seen.set(n, (m = nkMeasure(n)));
  return m;
}
/* where each drawing is, among these words that end at `end` */
function nkFrames(placed, words, end) {
  return placed.map(function (b) {
    var on = b.on,
      k = on.q != null && nkWord(words, on);
    return {
      b: b,
      x: k ? k.x + on.dx : on.x,
      y: k ? k.y + on.dy : on.b ? end + on.y : on.y,
      w: on.w,
      h: on.w * nkTall(b),
    };
  });
}
function nkMeasure(n) {
  var placed = n.body.filter(function (b) {
    return (b.t === 'sketch' || b.t === 'image') && b.on;
  });
  if (!placed.length || shapeOf(n)) return null;
  var bare = !nkSays(n),
    W = bare ? 0 : noteWordsW(n),
    H = bare ? 0 : noteWordsH(n),
    words = bare ? [] : nkWords(n),
    end = words.length ? words[words.length - 1].y + 24 : H,
    x0 = bare ? 1e9 : 0,
    y0 = x0,
    x1 = W,
    y1 = H,
    list = nkFrames(placed, words, end);
  list.forEach(function (f) {
    x0 = Math.min(x0, f.x);
    y0 = Math.min(y0, f.y);
    x1 = Math.max(x1, f.x + f.w);
    /* a picture under words keeps clear of the edge */
    y1 = Math.max(y1, f.y + f.h + (bare || f.b.t !== 'image' ? 0 : 8));
  });
  return {
    bare: bare,
    l: Math.round(-x0),
    t: Math.round(-y0),
    w: Math.max(NK.min.w, Math.round(x1 - x0)),
    h: Math.max(NK.min.h, Math.round(y1 - y0)),
    W: W,
    H: H,
    end: end,
    words: words,
    list: list.filter(function (f) {
      return f.b.t === 'sketch';
    }),
    pics: list.filter(function (f) {
      return f.b.t === 'image';
    }),
  };
}
/* What a resize changes in a note with ink. A drawing alone grows and shrinks; words get more or less room. */
function nkSize(b, r, edge) {
  var m = nkRoom(b.o),
    wide = /[lr]/.test(edge),
    tall = /[tb]/.test(edge),
    f = {};
  if (!m.bare) {
    if (wide) f.w = Math.max(MINW.note, Math.round(m.W + r.w - b.w));
    if (tall) f.h = Math.max(MINH.note, Math.round(m.H + r.h - b.h));
    return f;
  }
  var k = wide && tall ? Math.max(r.w / b.w, r.h / b.h) : wide ? r.w / b.w : r.h / b.h;
  k = Math.max(k, 24 / Math.max(m.w, m.h));
  f.body = b.o.body.map(function (x) {
    if (!x.on) return x;
    return Object.assign({}, x, { on: Object.assign({}, x.on, { x: x.on.x * k, y: x.on.y * k, w: x.on.w * k }) });
  });
  return f;
}

/* ---------- drawing it ---------- */
(function () {
  noteG = function (b) {
    var m = b && b.o && nkRoom(b.o);
    if (!m) return nkBase.apply(this, arguments);
    var a = [].slice.call(arguments);
    a[0] = Object.assign({}, b, { tw: m.bare ? b.w : m.W, th: m.bare ? b.h : m.H });
    var g = nkBase.apply(this, a);
    if (m.bare)
      g.querySelectorAll(':scope>text').forEach(function (t) {
        t.remove();
      });
    else if (m.l || m.t)
      g.querySelectorAll(':scope>text,:scope>rect.mark').forEach(function (t) {
        t.setAttribute('x', +t.getAttribute('x') + m.l);
        t.setAttribute('y', +t.getAttribute('y') + m.t);
      });
    var ink = nkG(b, m),
      edge = g.querySelector(':scope>.rsz');
    if (edge) g.insertBefore(ink, edge);
    else g.append(ink);
    return g;
  };
})();
/* the strokes stay in canvas units, as loose ink is, so the eraser and the frame round picked ink work on both */
function nkG(b, m) {
  var g = s('g', { class: 'noteink', transform: 'translate(' + -b.x + ' ' + -b.y + ')' }),
    top = s('g', { class: 'inklayer' }),
    hl = {};
  nkInks(b.o, b, m).forEach(function (e) {
    var ps = inkPts(e),
      col = inkCol(e),
      to = e.hl ? (hl[col] = hl[col] || g.appendChild(s('g', { class: 'inklayer inkhl' }))) : top;
    if (ps.length) to.append(inkStyled(inkPath(ps, col, inkWide(e), e.id), e.hl ? '' : e.tip, g, ps));
  });
  g.append(top);
  return g;
}
