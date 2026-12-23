/* ---------- which layouts fit a slide (spec/53) ----------
   The cuts come first (50e). Then a slide with a chosen layout is tried on the hidden slide, from the largest letters
   down. When it no longer fits, the slide shows as usual and says so in the Layout tray. */
function sllClass(sl, screen) {
  return 'slide sld-' + screen + ' th-' + (sl.theme || 'plain');
}
/* what the layouts of a section depend on: the choices, and for a map the places on the canvas and the links */
function sllKey(x) {
  var ids = [],
    map = false,
    out = [];
  x.units.forEach(function (u) {
    (u.group || [u]).forEach(function (e) {
      var l = sldLay(x.pg.id, e.id).lays;
      ids.push(e.id);
      if (!l || !l.length) return;
      out.push([e.id, l]);
      map =
        map ||
        l.some(function (q) {
          return q.k === 'map';
        });
    });
  });
  var ctx = map && x.cid && elemsOf(cById(x.cid)).ctx;
  if (ctx) {
    ids.forEach(function (id) {
      var b = boxOf(id, ctx);
      out.push(b && [b.x, b.y, b.w, b.h]);
    });
    sllLinks(ids).forEach(function (l) {
      out.push(l.id);
    });
  }
  return out.length ? JSON.stringify(out) : '';
}
/* the layout with the largest letters that fit, or null */
function sllFit(sl, screen, k) {
  var P0 = SLD.probe,
    over = function (e) {
      return e.scrollWidth > e.clientWidth + 1;
    },
    look = null;
  SLL.zooms.some(function (z) {
    if (z > 1 && (k === 'full' || k === 'flip') && z > 1.4) return false;
    P0.replaceChildren.apply(P0, sldFace(sl, screen));
    P0.className = sllClass(sl, screen) + ' strict';
    P0.removeAttribute('data-em');
    if (!sllDress(P0, sl, screen, { k: k, z: z })) return true;
    var b = P0.querySelector('.sld-body'),
      ok =
        b.clientHeight > 60 &&
        b.scrollHeight <= b.clientHeight + 1 &&
        !over(b) &&
        ![].some.call(b.querySelectorAll('.sld-cell,.sld-el,.sld-text'), over) &&
        P0.scrollHeight <= P0.clientHeight + 1;
    if (ok) look = { k: k, z: z };
    return ok;
  });
  return look;
}
function sldCut(secs, set) {
  var deck = sldMeasure(set.screen, function () {
    var d = sptNumber(sldFlow(secs, set));
    d.slides.forEach(function (sl) {
      var kept = sllKept(sl).find(function (q) {
        return sllOn(q, sl, set.screen);
      });
      sl.look = kept ? sllFit(sl, set.screen, kept.k) : null;
      sl.missed = kept && !sl.look ? kept.k : '';
    });
    return d;
  });
  deck.set = set;
  return deck;
}
function sllOn(q, sl, screen) {
  return q.s === screen && q.n === sl.nth[sl.pieces[0].id];
}
/* the usual arrangement, then each layout that fits; measured once for a slide */
function sllChoices(deck, sl) {
  if (!sl.fits)
    sl.fits = sldMeasure(deck.set.screen, function () {
      return Object.keys(SLL.names)
        .map(function (k) {
          return sllFit(sl, deck.set.screen, k);
        })
        .filter(Boolean);
    });
  return [null].concat(sl.fits);
}
/* A new layout is one change with Undo. What was placed by hand on this slide goes into the new layout too. */
function sllSave(deck, sl, k) {
  var first = sl.pieces[0],
    screen = deck.set.screen,
    lays = sllKept(sl).filter(function (q) {
      return !sllOn(q, sl, screen);
    }),
    placed = sptPlaced(sl, screen),
    own = { lays: lays.concat(k ? [{ s: screen, n: sl.nth[first.id], k: k }] : []) };
  sptFlush();
  return elRun(
    function () {
      var ops = [];
      placed.forEach(function (x) {
        if (x.id === first.id) own.spots = x.left;
        else ops = ops.concat(slidePutOps(x.page, x.id, { spots: x.left }));
        delete SPT.live[x.page + '/' + x.id];
      });
      return ops.concat(slidePutOps(first.page, first.id, own));
    },
    'New layout for a slide',
    (k ? 'Layout: ' + SLL.names[k] : 'The usual layout') +
      (placed.length ? '. What you had placed by hand moved into it.' : '.'),
  )
    .then(render)
    .catch(handleErr);
}
