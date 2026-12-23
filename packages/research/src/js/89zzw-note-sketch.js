/* A sketch inside a note (spec/47): a piece to draw on, among the note's words and recordings. Its strokes are kept in
   the piece itself, so it is copied, moved, binned and backed up with the note. Points are thousandths of the sketch's
   width, so it looks the same at any size. A stroke drawn while the note listens keeps the time. */
var SK = { strokes: 200, points: 20000, h: 0.5, open: '', tool: 'pen', was: [] };
/* a stroke: {i: id, c: colour, w: width, p: [x, y, …], at: when}, with h for the highlighter, tip for a pen style and cue */
function skPoints(b) {
  return b.s.reduce(function (n, x) {
    return n + x.p.length / 2;
  }, 0);
}
cardKind('sketch', {
  check: function (b) {
    var num = function (v) {
      return typeof v === 'number' && isFinite(v);
    };
    if (!num(b.h) || b.h < 0.1 || b.h > 10)
      throw IntegrityError('A sketch is between a tenth and ten times as high as it is wide.');
    if (!Array.isArray(b.s) || b.s.length > SK.strokes)
      throw IntegrityError('A sketch holds up to ' + SK.strokes + ' strokes.');
    b.s.forEach(function (x) {
      if (
        !x ||
        !/^[0-9a-z]{1,16}$/.test(x.i || '') ||
        !uiHex(x.c) ||
        !num(x.w) ||
        !Array.isArray(x.p) ||
        x.p.length % 2 ||
        !x.p.every(num) ||
        (x.at != null && !num(x.at)) ||
        (x.ig != null && typeof x.ig !== 'string')
      )
        throw IntegrityError('A stroke has an id, a colour, a width, points and a time.');
      cardCheckCue(x.cue);
    });
    nkCheckOn(b.on);
    if (skPoints(b) > SK.points) throw IntegrityError('That sketch is full. Start another one under it.');
  },
  text: function () {
    return 'A sketch';
  },
  edit: function (b) {
    return h('div', { class: 'tkCardEl' }, skPic(b));
  },
});

/* ---------- drawing it ---------- */
function skPath(x, svg) {
  var ps = inkPts({ pts: x.p });
  return inkStyled(inkPath(ps, uiHex(x.c), x.w, x.i), x.h ? '' : x.tip, svg, ps);
}
/* Highlighter strokes of one colour are one layer under the pen's, so a second pass is no darker. shown: strokes to
   show in place of the saved ones. */
function skPic(b, shown) {
  var list = shown || b.s,
    about = pzMeta(b).about,
    svg = s('svg', {
      class: 'inksheet tk-sk',
      viewBox: '0 0 1000 ' + Math.round(1000 * b.h),
      role: 'img',
      'aria-label': (about ? 'Sketch: ' + about + ', ' : 'Sketch, ') + nOf(list.length, 'stroke', 'strokes'),
    }),
    top = s('g', { class: 'inklayer' }),
    hl = {};
  list.forEach(function (x) {
    var to = x.h ? (hl[x.c] = hl[x.c] || svg.appendChild(s('g', { class: 'inklayer inkhl' }))) : top;
    to.append(skPath(x, svg));
  });
  svg.append(top);
  return svg;
}
/* a pen's width is chosen in screen dots, and kept in thousandths */
function skWide(tool, svg) {
  return Math.round((inkSize(tool) * 10000) / (svg.clientWidth || 600)) / 10;
}
function skRound(ps) {
  return [].concat.apply(
    [],
    ps.map(function (p) {
      return [Math.round(p.x), Math.round(p.y)];
    }),
  );
}

/* ---------- saves ---------- */
/* One change to a sketch's strokes, on its newest copy. A sketch that was never saved is saved with its first stroke. */
function skEdit(id, b, change) {
  var d = PZ.draft && PZ.draft.id === b.id ? PZ.draft : null;
  if (d && !d.sent) {
    d.s = change([]);
    var rec = Object.assign({}, d);
    if (rec.first) {
      var q = voCue(id);
      delete rec.first;
      rec.at = now();
      if (q) rec.cue = q;
    }
    d.sent = true;
    /* it stays a draft until its first save is here, so the pen never loses the sketch it is on */
    return pzPut(id, rec).then(
      function () {
        if (PZ.draft === d) PZ.draft = null;
      },
      function (e) {
        d.sent = false;
        throw e;
      },
    );
  }
  return pzEdit(id, function (body) {
    var i = cardAt(body, b.id),
      next = i >= 0 && change(body[i].s.slice());
    if (!next) return null;
    body[i] = Object.assign({}, body[i], { s: next });
    return body;
  });
}

/* ---------- the piece ---------- */
/* w is one sketch on the panel. b: its saved copy. show: strokes not saved yet. cur: the stroke under the pen. */
function skPiece(id, b) {
  var w = { id: id, b: b, show: null, busy: 0, cur: null, svg: null };
  w.bar = h('div', { class: 'tk-skbar', role: 'group', 'aria-label': 'Drawing' });
  w.el = h('div', { class: 'tk-skbox' }, w.bar);
  w.set = function (nb) {
    if (w.svg && JSON.stringify(nb) === JSON.stringify(w.b)) return;
    w.b = nb;
    skDraw(w);
  };
  /* a replay fades the strokes that come later */
  w.later = function (is) {
    skShown(w).forEach(function (x) {
      var el = w.svg.querySelector('path.ink[data-id="' + x.i + '"]');
      if (el) el.classList.toggle('tk-tllater', !!is(x));
    });
  };
  return w;
}
function skShown(w) {
  return w.show || w.b.s;
}
function skDraw(w) {
  if (w.face) return fcDraw(w);
  if (w.cur) return;
  var can = npCanEdit(),
    on = can && SK.open === w.b.id,
    next = skPic(w.b, skShown(w));
  if (w.svg) w.svg.replaceWith(next);
  else w.el.prepend(next);
  w.svg = next;
  if (on) skPen(w);
  w.bar.replaceChildren.apply(w.bar, on ? skTools(w) : can ? [skOpenBtn(w)] : []);
}
/* Shows a new list of strokes at once, and saves it. Only the strokes that differ are changed in the newest copy, so
   one drawn elsewhere meanwhile stays. */
function skPut(w, list) {
  if (w.face) return fcPut(w, list);
  var had = skShown(w),
    gone = {},
    more = list.filter(function (x) {
      return had.indexOf(x) < 0;
    });
  had.forEach(function (x) {
    if (list.indexOf(x) < 0) gone[x.i] = 1;
  });
  w.show = list;
  if (PZ.draft && PZ.draft.id === w.b.id) PZ.draft.s = list;
  w.busy++;
  skDraw(w);
  var end = function () {
    if (--w.busy) return;
    w.show = null;
    w.b = pzBlock(w.id, w.b.id) || w.b;
    skDraw(w);
  };
  return skEdit(w.id, w.b, function (now_) {
    return now_
      .filter(function (x) {
        return !gone[x.i];
      })
      .concat(more);
  }).then(end, function (e) {
    end();
    handleErr(e);
    npSay('Not saved: ' + ((e && e.message) || 'try again') + '.');
  });
}
/* the same, with what was there before kept for Undo */
function skAct(w, list) {
  SK.was.push({ bid: w.b.id, s: skShown(w) });
  if (SK.was.length > 40) SK.was.shift();
  return skPut(w, list);
}
function skUndo(w) {
  for (var i = SK.was.length - 1; i >= 0; i--) if (SK.was[i].bid === w.b.id) return skPut(w, SK.was.splice(i, 1)[0].s);
  npSay('Nothing to undo in this sketch.');
}

/* ---------- the pen ---------- */
function skId() {
  return uid().replace(/[^0-9a-z]/g, '');
}
function skAt(w, e) {
  var r = w.svg.getBoundingClientRect(),
    k = 1000 / r.width;
  return {
    x: Math.max(0, Math.min(1000, (e.clientX - r.left) * k)),
    y: Math.max(0, Math.min(1000 * w.b.h, (e.clientY - r.top) * k)),
  };
}
function skPen(w) {
  var svg = w.svg;
  svg.classList.add('inking');
  svg.addEventListener('pointerdown', function (e) {
    /* a second finger or a palm draws nothing */
    if (e.button > 0 || w.cur) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    w.cur = SK.tool === 'eraser' ? skRubStart(w) : skStroke(w, skAt(w, e));
    w.cur.at = e.pointerId;
    w.cur.to(skAt(w, e));
  });
  svg.addEventListener('pointermove', function (e) {
    if (!w.cur || e.pointerId !== w.cur.at) return;
    inkEvents(e).forEach(function (ev) {
      w.cur.to(skAt(w, ev));
    });
  });
  var end = function (e) {
    if (!w.cur || e.pointerId !== w.cur.at) return;
    var list = e.type === 'pointerup' && w.cur.done();
    w.cur = null;
    if (list) skAct(w, list);
    else skDraw(w);
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
}
function skStroke(w, p) {
  var tool = SK.tool,
    ps = [p],
    q = typeof voCue === 'function' ? voCue(w.id) : null,
    x = { i: skId(), c: uiHex(uiColGet(tool)), w: skWide(tool, w.svg), p: skRound([p, p]), at: now() };
  if (tool === 'hl') x.h = 1;
  else if (inkTipNow() !== 'pen') x.tip = inkTipNow();
  if (q) x.cue = q;
  var path = skPath(x, w.svg);
  w.svg.append(tool === 'hl' ? s('g', { class: 'inklayer inkhl' }, path) : path);
  return {
    to: function (z) {
      ps.push(z);
      inkTrace(path, [ps]);
    },
    done: function () {
      var list = skShown(w);
      if (list.length >= SK.strokes) {
        npSay('That sketch is full. Start another one under it.');
        return null;
      }
      var l = inkSimplify(ps, 1.2);
      x.p = skRound(l.length > 1 ? l : [ps[0], ps[0]]);
      return list.concat([x]);
    },
  };
}
/* The eraser takes away only what it touches. Each part of a line that is left is a stroke of its own. */
function skRubStart(w) {
  var r = skWide('eraser', w.svg) / 2,
    was = null,
    left = {},
    list = skShown(w),
    ring = w.svg.appendChild(s('circle', { class: 'inkrub', r: r }));
  return {
    to: function (z) {
      var a = was || z;
      was = z;
      ring.setAttribute('cx', z.x);
      ring.setAttribute('cy', z.y);
      list.forEach(function (x) {
        var l = left[x.i] || [inkPts({ pts: x.p })],
          far = r + x.w / 2,
          hit = l.some(function (ps) {
            return ps.some(function (p, i) {
              return inkSegDist(a, z, p, ps[i + 1] || p) <= far;
            });
          });
        if (!hit) return;
        left[x.i] = [].concat.apply(
          [],
          l.map(function (ps) {
            return inkCut(ps, a, z, far);
          }),
        );
        inkTrace(w.svg.querySelector('path.ink[data-id="' + x.i + '"]'), left[x.i]);
      });
    },
    done: function () {
      if (!Object.keys(left).length) return null;
      return [].concat.apply(
        [],
        list.map(function (x) {
          if (!left[x.i]) return [x];
          return left[x.i].map(function (ps) {
            return Object.assign({}, x, { i: skId(), p: skRound(inkSimplify(ps, 0.6)) });
          });
        }),
      );
    },
  };
}

/* A new sketch opens ready to draw on. It is kept once it has a stroke. */
/* High is its height as a part of its width. */
function skNew(id, high) {
  var d = { id: cardNewId(pzBody(id)), t: 'sketch', at: now(), h: high || SK.h, s: [] },
    q = typeof voCue === 'function' ? voCue(id) : null;
  if (q) d.cue = q;
  PZ.draft = d;
  SK.open = d.id;
  pzDraw();
  var row = PZ.rows[d.id];
  if (row) row.el.scrollIntoView({ block: 'nearest' });
}

(function () {
  pieceKind('sketch', function (id, b) {
    return b.on && fcCan(id) ? fcRow(b) : skPiece(id, b);
  });
  var name = pzName;
  pzName = function (id, b) {
    if (b.t !== 'sketch') return name.apply(this, arguments);
    var all = pzBody(id).filter(function (x) {
        return x.t === 'sketch';
      }),
      i = cardAt(all, b.id);
    return 'Sketch ' + ((i < 0 ? all.length : i) + 1);
  };
  var adds = pzAdds;
  pzAdds = function (id) {
    return adds.apply(this, arguments).concat([
      {
        id: 'tkPzSketch',
        icon: 'draw',
        label: fcCan(id) ? 'Draw' : 'Sketch',
        run: function () {
          if (fcCan(id) && FC && FC.id === id) fcStart(true);
          else skNew(id);
        },
      },
    ]);
  };
  /* the Document view shows the drawing itself */
  var note = docNote;
  docNote = function (n) {
    var el = note.apply(this, arguments),
      words = el.querySelector('.tk-doctext');
    (Array.isArray(n.body) ? n.body : []).forEach(function (b) {
      if (b.t !== 'sketch' || !words) return;
      var pic = skPic(b);
      /* a drawing with a place on the note is no larger here than there */
      if (b.on) pic.style.maxWidth = b.on.w + 'px';
      words.append(pic);
    });
    return el;
  };
})();
