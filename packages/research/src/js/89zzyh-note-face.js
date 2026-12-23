/* The note as one surface in the editor (spec/56): its words and its drawings together, each where the canvas shows it.
   A pen draws anywhere, also over the words. A mouse or a finger draws in the room under them, or anywhere after Draw.
   What is drawn is kept as on the canvas (88t, 88u): a drawing keeps to its word, or stays below the words. */
/* the surface of the note that is open, or null. It is a sketch (89zzw) as wide and high as the whole surface. */
var FC = null;

/* a note on canvases has a surface; one with a kind, or a shape, keeps its sketches apart */
function fcCan(id) {
  var n = trNote(id);
  return !!n && !itemById(id) && !shapeOf(n);
}
/* a drawing with a place shows on the surface, not in the list of pieces. A replay fades its strokes there. */
function fcRow(b) {
  var v = {
    el: h('div', { class: 'tk-pzon' }),
    set: function (nb) {
      b = nb;
    },
    later: function (is) {
      if (!FC) return;
      FC.fade[b.id] = is;
      fcFade(FC, b);
    },
  };
  return v;
}

function fcFade(w, b) {
  b.s.forEach(function (x) {
    var el = w.fade[b.id] && w.svg && w.svg.querySelector('path.ink[data-id="' + b.id + '~' + x.i + '"]');
    if (el) el.classList.toggle('tk-tllater', !!w.fade[b.id](x));
  });
}

/* ---------- where things are ---------- */
/* The words as they stand in the editor, in the units of the note on the canvas. ox, oy: where its corner would be. */
function fcRoom() {
  var ed = NP.words.R.ed,
    st = getComputedStyle(ed),
    k = parseFloat(st.fontSize) / 13,
    R = FC.el.getBoundingClientRect(),
    e = ed.getBoundingClientRect(),
    ox = e.left + parseFloat(st.paddingLeft) - R.left - 10 * k,
    oy = e.top + parseFloat(st.paddingTop) - R.top - 22 * k,
    walk = document.createTreeWalker(ed, 4),
    at = document.createRange(),
    words = [],
    low = 38,
    n;
  while ((n = walk.nextNode())) {
    var re = /\S+/g,
      m;
    while ((m = re.exec(n.nodeValue))) {
      at.setStart(n, m.index);
      at.setEnd(n, m.index + m[0].length);
      var r = at.getBoundingClientRect(),
        w = { t: m[0], x: (r.left - R.left - ox) / k, y: (r.top - R.top - oy) / k, w: r.width / k, h: r.height / k };
      words.push(w);
      low = Math.max(low, w.y + w.h);
    }
  }
  return { bare: !words.length, words: words, end: low + 8, ox: ox, oy: oy, k: k, wide: R.width, list: [] };
}
/* the pictures with a place, under the ink */
function fcPics(w) {
  var all = nkFrames(
      pzBody(w.id).filter(function (b) {
        return b.t === 'image' && b.on;
      }),
      w.m.words,
      w.m.end,
    ),
    had = w.pics;
  w.pics = {};
  all.forEach(function (f) {
    var el = had[f.b.id] || h('div', { class: 'tk-facepic' }, imgPic(f.b, f.w, f.h));
    w.pics[f.b.id] = el;
    el.style.left = f.x * w.m.k + w.m.ox + 'px';
    el.style.top = f.y * w.m.k + w.m.oy + 'px';
    el.style.width = f.w * w.m.k + 'px';
    el.style.height = f.h * w.m.k + 'px';
    if (!el.isConnected) w.el.append(el);
  });
  Object.keys(had).forEach(function (id) {
    if (!w.pics[id]) had[id].remove();
  });
  return all;
}
function fcPlaced(body) {
  return body.filter(function (b) {
    return b.t === 'sketch' && b.on;
  });
}
/* every stroke of the note, in thousandths of the surface's width, as a sketch has them */
function fcStrokes(m) {
  var u = (m.k * 1000) / m.wide,
    out = [];
  m.list.forEach(function (f) {
    nkUnpack(f).forEach(function (q) {
      out.push(
        Object.assign({}, q.x, {
          i: f.b.id + '~' + q.x.i,
          w: q.w * u,
          p: q.p.map(function (v, i) {
            return v * u + ((i % 2 ? m.oy : m.ox) * 1000) / m.wide;
          }),
        }),
      );
    });
  });
  return out;
}

/* ---------- showing it ---------- */
function fcDraw(w) {
  if (w.cur || FC !== w || !NP.words || !w.el.isConnected) return;
  var on = npCanEdit() && SK.open === 'face',
    m = fcRoom();
  if (!m.wide) return;
  m.list = nkFrames(fcPlaced(pzBody(w.id)), m.words, m.end);
  /* ink left of the words gets room there */
  var left = Math.max(
    0,
    Math.ceil(
      -Math.min.apply(
        null,
        [0].concat(
          m.list.map(function (f) {
            return f.x * m.k + m.ox - w.left;
          }),
        ),
      ),
    ),
  );
  if (left !== w.left) {
    w.left = left;
    w.el.style.paddingLeft = left + 'px';
    return fcDraw(w);
  }
  w.m = m;
  var low = Math.max.apply(
    null,
    [0].concat(
      m.list.concat(fcPics(w)).map(function (f) {
        return (f.y + f.h) * m.k + m.oy + (on ? 90 : 16);
      }),
    ),
  );
  var top = w.pad.offsetTop,
    high = Math.max(on ? 160 : 72, w.high || 0, low - top);
  w.pad.style.height = Math.round(high) + 'px';
  w.b = { id: 'face', h: (top + high) / m.wide, s: w.busy && w.show ? w.show : fcStrokes(m) };
  var next = skPic(w.b, w.b.s);
  next.classList.add('tk-faceink');
  next.setAttribute('aria-label', 'Drawing on this note, ' + nOf(w.b.s.length, 'stroke', 'strokes'));
  if (!w.b.s.length) next.setAttribute('aria-hidden', 'true');
  if (w.svg) w.svg.replaceWith(next);
  else w.el.append(next);
  w.svg = next;
  w.el.classList.toggle('tk-faceon', on);
  w.el.classList.toggle('tk-faceblank', !w.b.s.length);
  m.list.forEach(function (f) {
    fcFade(w, f.b);
  });
  if (on) skPen(w);
  if (!on) w.el.classList.remove('tk-facehold');
  w.bar.hidden = !on;
  w.bar.replaceChildren.apply(w.bar, on ? skTools(w) : []);
}
/* one look for each frame, however many things changed */
function fcSoon() {
  var w = FC;
  if (!w || w.asked) return;
  w.asked = true;
  requestAnimationFrame(function () {
    w.asked = false;
    if (FC === w) fcDraw(w);
  });
}
function fcOpen(id) {
  FC = null;
  if (!NP.words || !fcCan(id)) return;
  var w = {
    face: true,
    id: id,
    b: null,
    show: null,
    busy: 0,
    cur: null,
    svg: null,
    left: 0,
    high: 0,
    fade: {},
    pics: {},
  };
  w.bar = h('div', { class: 'tk-skbar', role: 'group', 'aria-label': 'Drawing', hidden: true });
  w.pad = h('div', { class: 'tk-facepad' });
  w.el = h('div', { class: 'tk-face', id: 'tkFace' });
  NP.words.el.before(w.el);
  w.el.append(NP.words.el, w.pad);
  /* what the panel says comes under the note, so its words never move while someone draws or types */
  w.el.after(w.bar, document.getElementById('tkNoteSay'), PZ.el);
  if (SK.open === 'face') SK.open = '';
  FC = w;
  w.el.addEventListener('input', fcSoon);
  if (npCanEdit()) fcHands(w);
  if (window.ResizeObserver) {
    w.see = new ResizeObserver(fcSoon);
    w.see.observe(w.el);
  }
  fcDraw(w);
}
/* a new note: room to draw, a part of its width high */
function fcFresh(high) {
  if (!FC) return;
  FC.high = FC.el.clientWidth * high;
  FC.el.classList.add('tk-facefresh');
  fcDraw(FC);
}

/* ---------- the pen, a finger, a mouse ---------- */
function fcStart(focus) {
  var w = FC;
  if (!w || !npCanEdit()) return;
  SK.open = 'face';
  if (w.svg && w.svg.classList.contains('inking')) return;
  /* the words are saved, and a phone puts its keyboard away. Their buttons stay, so nothing moves under the pen. */
  w.el.classList.toggle('tk-facehold', NP.words.el.matches(':focus-within'));
  NP.words.R.ed.blur();
  fcDraw(w);
  if (focus) w.bar.querySelector('button').focus();
}
/* a press that turned out to be a stroke goes on as one, from where it began */
function fcPass(w, e) {
  w.svg.dispatchEvent(
    new PointerEvent('pointerdown', {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      isPrimary: e.isPrimary,
      clientX: e.clientX,
      clientY: e.clientY,
      button: 0,
      buttons: 1,
      bubbles: true,
      cancelable: true,
    }),
  );
}
function fcHands(w) {
  var from = null;
  w.el.addEventListener(
    'pointerdown',
    function (e) {
      if (SK.open === 'face' || e.button > 0) return;
      from = null;
      if (e.pointerType === 'pen') {
        e.preventDefault();
        e.stopPropagation();
        fcStart();
        fcPass(w, e);
      } else if (e.target === w.pad) from = e;
    },
    true,
  );
  w.el.addEventListener('pointermove', function (e) {
    if (!from || e.pointerId !== from.pointerId || Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < 4)
      return;
    var first = from;
    from = null;
    fcStart();
    fcPass(w, first);
  });
  /* a press without a stroke is for typing */
  w.el.addEventListener('pointerup', function () {
    if (!from) return;
    from = null;
    NP.words.R.ed.focus();
    richCaret(NP.words.R.ed, true);
  });
  w.el.addEventListener('pointercancel', function () {
    from = null;
  });
}

/* ---------- saves ---------- */
/* Shows the new strokes at once, and saves only what differs, on the newest copy of the note. */
function fcPut(w, list) {
  var had = skShown(w),
    m = w.m,
    u = m.wide / 1000 / m.k,
    gone = {},
    more = list
      .filter(function (x) {
        return had.indexOf(x) < 0;
      })
      .map(function (x) {
        return {
          x: Object.assign({}, x, { i: nkShort(x.i), p: null, w: 0 }),
          w: x.w * u,
          p: x.p.map(function (v, i) {
            return v * u - (i % 2 ? m.oy : m.ox) / m.k;
          }),
        };
      });
  had.forEach(function (x) {
    if (list.indexOf(x) < 0) gone[x.i] = 1;
  });
  w.show = list;
  w.busy++;
  fcDraw(w);
  var full = false,
    q = typeof voCue === 'function' ? voCue(w.id) : null,
    end = function () {
      if (--w.busy) return;
      w.show = null;
      fcDraw(w);
    };
  return pzEdit(w.id, function (body) {
    body = fcLess(body, m, gone);
    nkClusters(more.map(fcInk)).forEach(function (one) {
      var had_ = body,
        next = nkAddTo(
          Object.assign({}, m, { list: nkFrames(fcPlaced(body), m.words, m.end) }),
          body,
          one.map(function (e) {
            return e.q;
          }),
          nkSpan(one),
        );
      if (!next) full = true;
      /* a new drawing keeps the moment of its first stroke, while the note listens */
      else
        body = next.map(function (b) {
          return q && cardAt(had_, b.id) < 0 ? Object.assign({ cue: q }, b) : b;
        });
    });
    return body;
  }).then(
    function () {
      end();
      if (full) npSay('That drawing is full, so the last stroke was not kept.');
    },
    function (e) {
      end();
      handleErr(e);
      npSay('Not saved: ' + ((e && e.message) || 'try again') + '.');
    },
  );
}
/* a stroke as the rules for loose ink take it */
function fcInk(q) {
  return { id: q.x.i, pts: q.p, w: q.w, q: q };
}
function fcLess(body, m, gone) {
  if (!Object.keys(gone).length) return body;
  return body
    .map(function (b) {
      if (b.t !== 'sketch' || !b.on) return b;
      var f = nkFrames([b], m.words, m.end)[0],
        left = nkUnpack(f).filter(function (q) {
          return !gone[b.id + '~' + q.x.i];
        });
      if (left.length === b.s.length) return b;
      if (!left.length) return null;
      return Object.assign({}, b, nkPack(m, b.id, left, b.on.q != null ? 'word' : b.on.b ? 'end' : 'free'));
    })
    .filter(Boolean);
}

(function () {
  var open = npOpen;
  npOpen = function (ids) {
    if (FC && FC.see) FC.see.disconnect();
    FC = null;
    var r = open.apply(this, arguments);
    if (ids.length === 1) fcOpen(ids[0]);
    return r;
  };
  var drawn = npDraw;
  npDraw = function () {
    var r = drawn.apply(this, arguments);
    if (FC && npOn()) fcDraw(FC);
    return r;
  };
})();
