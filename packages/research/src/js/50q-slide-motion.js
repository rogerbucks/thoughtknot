/* ---------- how things come in on a slide (spec/53) ----------
   A slide shows all at once, or one thing after another. One choice covers the whole slide, so a point that is added
   later comes in too. A thing or a part of one can also have its own motion and turn. Both are kept in the layout
   records of the view "slides", apart for wide and phone slides. They name a thing as a place does (50k).
   plays: [{s, n, k: 'press'|'auto'}] on the slide's first element,
   moves: [{s, on, n, j, h?, i?, c?, fx, st, o?}] on each element, o being its turn when a person changed it. */
var MOT = {
  fx: { none: 'No motion', fade: 'Fade', rise: 'Rise', wipe: 'Wipe', grow: 'Grow' },
  starts: { press: 'On a press', with: 'With the one before', after: 'By itself, after it' },
  gos: { cut: 'None', fade: 'Fade', glide: 'Glide' },
  plays: { press: 1, auto: 1 },
};
function motCheck(o) {
  var has = Object.prototype.hasOwnProperty,
    num = function (v, lo, hi) {
      return typeof v === 'number' && v >= lo && v <= hi;
    },
    list = function (a, ok) {
      return Array.isArray(a) && a.length <= SPT.most && a.every(ok);
    },
    slide = function (q) {
      return q && has.call(SLD.sizes, q.s) && num(q.n, 0, 9999);
    };
  var good =
    (!('plays' in o) ||
      list(o.plays, function (q) {
        return slide(q) && has.call(MOT.plays, q.k);
      })) &&
    (!('moves' in o) ||
      list(o.moves, function (q) {
        return (
          slide(q) &&
          has.call(SPT.kinds, q.on) &&
          num(q.j, 0, 9999) &&
          has.call(MOT.fx, q.fx) &&
          has.call(MOT.starts, q.st) &&
          (!('o' in q) || num(q.o, -9999, 9999)) &&
          (!('h' in q) ||
            (typeof q.h === 'string' && q.h.length <= 12 && num(q.i, 0, 9999) && num(q.c, 0, 9999)))
        );
      }));
  if (!good) throw IntegrityError('The motion on a slide must be one the app knows.');
  return o;
}
gw.schema('layouts', motCheck);
function motMoves(pid, id) {
  return (layoutOf(pid, 'slides', id) || {}).moves || [];
}
/* '' all at once, 'press' one by one on a press, 'auto' one by one by itself */
function motPlay(sl, screen) {
  var tried = lookOf(sl);
  if (tried) return tried.play;
  var p = sl.pieces[0],
    r = p && layoutOf(p.page, 'slides', p.id),
    q =
      r &&
      (r.plays || []).find(function (x) {
        return sllOn(x, sl, screen);
      });
  return q ? q.k : '';
}
/* how one slide turns into the next, for the whole deck */
function motGoes(pid) {
  var t = lookTry();
  if (t && t.go) return t.go;
  var g = viewRecipe('page:' + pid, 'slides').go;
  return Object.prototype.hasOwnProperty.call(MOT.gos, g) ? g : 'cut';
}

/* ---------- the order ---------- */
/* What comes in on a drawn slide, in order: {box, part, node, fx, st, o}. The title and the pictures are there from the
   start, unless a person gave them a motion. */
function motList(face, sl) {
  var screen = face.sptScreen,
    play = motPlay(sl, screen),
    drawn = !!face.sllDraw,
    out = [],
    turn = 0;
  face.sptBoxes.forEach(function (box) {
    var kept = motMoves(box.page, box.id),
      add = function (q, part) {
        turn++;
        if (!q && play && box.on !== 'head' && box.on !== 'pic' && box.on !== 'group')
          q = { fx: drawn ? 'grow' : 'rise', st: play === 'auto' ? 'after' : 'press' };
        if (!q || q.fx === 'none') return;
        var o = 'o' in q ? q.o : turn;
        out.push({ box: box, part: part || null, node: (part || box).node, fx: q.fx, st: q.st, o: o });
      },
      whole = sptFind(kept, box, screen);
    if (whole || !box.parts.length) return add(whole);
    box.parts.forEach(function (p) {
      add(sptFind(kept, box, screen, p, box.parts), p);
    });
  });
  return out
    .map(function (x, i) {
      return [x, i];
    })
    .sort(function (a, b) {
      return a[0].o - b[0].o || a[1] - b[1];
    })
    .map(function (x) {
      return x[0];
    });
}
/* The presses: the first group comes by itself, before any press. */
function motSteps(list) {
  var out = [[]];
  list.forEach(function (x) {
    if (x.st === 'press') out.push([x]);
    else out[out.length - 1].push(x);
  });
  return out;
}

/* ---------- saving ---------- */
/* the entry of what is picked; for a whole thing it can be the first of its parts */
function motOf(list, o) {
  return (
    o &&
    list.find(function (x) {
      return x.box === o.box && (!o.part || x.part === o.part);
    })
  );
}
/* gives what is picked its own motion; the parts of a whole thing follow it */
function motPut(sl, data, msg) {
  sptFlush();
  var o = sptNow();
  if (!o) return;
  var b = o.box,
    all = motMoves(b.page, b.id),
    e = motOf(motList(o.face, sl), o),
    was = sptFind(all, b, o.screen, o.part, b.parts),
    q = Object.assign({ s: o.screen, on: b.on, n: b.n, j: b.j }, { fx: 'fade', st: 'press' });
  if (o.part) Object.assign(q, { h: o.part.h, i: o.part.i, c: o.part.c });
  if (e) Object.assign(q, { fx: e.fx, st: e.st });
  if (was && 'o' in was) q.o = was.o;
  Object.assign(q, data);
  var left = all.filter(function (x) {
    if (x === was) return false;
    return !(sptOf(x, b, o.screen) && (o.part ? !x.h : x.h));
  });
  if (q.fx !== 'none' || motPlay(sl, o.screen)) left = left.concat([q]);
  return slidePut(b.page, b.id, { moves: left }, msg).then(function () {
    var at = data.fx && data.fx !== 'none' && sptNow();
    if (at) motCome(at.node, data.fx, 0);
  });
}
/* one turn earlier or later: a number between its new neighbours */
function motTurn(sl, by) {
  var o = sptNow(),
    list = o && motList(o.face, sl),
    e = o && motOf(list, o),
    i = list ? list.indexOf(e) : -1,
    a = list && list[i + by],
    b = list && list[i + 2 * by];
  if (i < 0 || !a) return;
  motPut(sl, { o: b && b.o !== a.o ? (a.o + b.o) / 2 : a.o + by / 2 }, by < 0 ? 'Comes in earlier' : 'Comes in later');
}
/* one choice for the slide; what was set for single things goes back to it */
function motSlide(deck, sl, k) {
  return sldChoose(deck, sl, 'plays', k, 'moves', 'New motion for a slide', {
    '': 'Everything shows at once.',
    press: 'Things come in one by one, on a press.',
    auto: 'Things come in one by one, by themselves.',
  }[k]);
}

/* ---------- the motion itself ---------- */
var MOT_KEYS = {
  fade: [{ opacity: 0 }, { opacity: 1 }],
  rise: [
    { opacity: 0, transform: 'translateY(36px)' },
    { opacity: 1, transform: 'none' },
  ],
  wipe: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
  grow: [
    { opacity: 0, transform: 'scale(.7)' },
    { opacity: 1, transform: 'none' },
  ],
};
/* less motion: it is there at once */
function motCome(node, fx, delay) {
  if (motionStill() || !node.animate) return;
  node.animate(MOT_KEYS[fx], { duration: 480, delay: delay, fill: 'backwards', easing: 'cubic-bezier(.2,.7,.2,1)' });
}
