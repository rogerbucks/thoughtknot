/* Ink in every view, part 3 (spec/52): the layer the ink is drawn on, the pen over it, and the eraser. */

/* ---------- the strokes in view ---------- */
/* Every stroke on this sheet as the pen and the eraser know one: its points are where it is drawn now. A stroke drawn
   in several parts comes once for each. raw is the record it was made from. */
function inkListed(sh) {
  INKV.spots = null;
  var spots = inkSpotsNow(sh.host),
    out = [];
  INKV.away = {};
  inksIn({ cid: INK_HOME }).forEach(function (e) {
    var parts = inkLay(e, sh, spots);
    parts.forEach(function (x, i) {
      var pts = inkFlat(inkPts(e).map(x.map.to));
      out.push(Object.assign({}, e, { id: i ? e.id + '~' + i : e.id, pts: pts, w: x.w || e.w, raw: e, lay: x }));
    });
    if (!parts.length) inkAway(e, spots);
  });
  return (INKV.list = out);
}
/* ink that was drawn on an item in another view: the item says so with a dot */
function inkAway(e, spots) {
  var at = e.at || {};
  if (at.k !== 'item' && at.k !== 'set' && at.k !== 'line') return;
  (at.ids || [at.id || at.from, at.to]).forEach(function (id) {
    if (id && spots.by[id]) (INKV.away[id] = INKV.away[id] || []).push(e);
  });
}
var inkOnCanvas = inksIn;
inksIn = function (c) {
  return c && c.sheet ? INKV.list : inkOnCanvas.apply(this, arguments);
};

/* ---------- the layer ---------- */
function inkHidden() {
  try {
    return localStorage.getItem('rb.inkoff') === '1';
  } catch (e) {
    return false;
  }
}
function inkShowSet(on) {
  try {
    if (on) localStorage.removeItem('rb.inkoff');
    else localStorage.setItem('rb.inkoff', '1');
  } catch (e) {}
}
/* draws the sheet's ink where its words and items are now */
function inkShow() {
  if (S.dragging) return;
  var sh = inkSheet(),
    old = INKV.layer;
  if (old && (!sh || old.parentNode !== sh.host)) {
    old.remove();
    old = INKV.layer = null;
  }
  if (!sh) {
    INKV.list = [];
    return;
  }
  var on = inkOn(sh),
    list = inkHidden() && !on ? [] : inkListed(sh);
  if (!list.length && !on && !(INKV.away && Object.keys(INKV.away).length)) {
    if (old) old.remove();
    INKV.layer = null;
    return;
  }
  if (!old) {
    old = INKV.layer = h('div', { class: 'inkover' });
    /* the click after a stroke means nothing here, so the next press anywhere else must count */
    old.addEventListener(
      'pointerup',
      function () {
        setTimeout(function () {
          S.skipClick = false;
        });
      },
      true,
    );
    sh.host.append(old);
  }
  var o = INKV.origin || sh.host.getBoundingClientRect(),
    high = Math.max(sh.host.getBoundingClientRect().height, INKV.pic ? 0 : window.innerHeight - Math.max(0, o.top) - 80),
    svg = s('svg', {
      class: 'inksheet',
      width: Math.round(o.width),
      height: Math.round(high),
      viewBox: '0 0 ' + Math.round(o.width) + ' ' + Math.round(high),
      role: 'img',
      'aria-label': 'Ink on this view: ' + nOf(list.length, 'stroke', 'strokes'),
    });
  old.replaceChildren(svg);
  inkDraw(svg, sh);
  list.forEach(function (e) {
    var c = e.at.how === 'mark' ? 'onwords' : e.at.k === 'place' ? 'onpic' : '';
    if (c) svg.querySelector('path[data-id="' + e.id + '"]').classList.add(c);
  });
  if (on) {
    inkPen(svg, sh);
    inkGlide(svg);
  } else inkDots(old);
  svg.__c = sh;
  inkSheetPicked(sh);
}
/* A dot on each item with ink from another view. A press shows that ink here, on the item. */
function inkDots(layer) {
  if (inkHidden()) return;
  Object.keys(INKV.away).forEach(function (id) {
    var r = INKV.spots.by[id].r,
      list = INKV.away[id],
      from = list
        .map(function (e) {
          return inkViewLabel(e.at.v);
        })
        .filter(function (v, i, a) {
          return a.indexOf(v) === i;
        }),
      say = 'Ink from ' + inkAnd(from) + '. Show it here';
    layer.append(
      h(
        'button',
        {
          type: 'button',
          class: 'inkdot',
          'aria-label': say,
          title: say,
          style: 'left:' + Math.round(r.x + r.w - 14) + 'px;top:' + Math.round(r.y) + 'px',
          onclick: function () {
            list.forEach(function (e) {
              INKV.peek[e.id] = 1;
            });
            inkShow();
          },
        },
        h('i'),
      ),
    );
  });
}
/* While drawing, two fingers and the wheel still move the page. */
function inkGlide(svg) {
  var was = null,
    mid = function () {
      var x = 0,
        y = 0,
        n = 0;
      UIB.pts.forEach(function (p) {
        x += p.x;
        y += p.y;
        n++;
      });
      return n > 1 ? { x: x / n, y: y / n } : null;
    };
  svg.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'touch') return;
    var m = mid();
    if (m && was) inkScroll(svg, was.x - m.x, was.y - m.y);
    was = m;
  });
  ['pointerup', 'pointercancel'].forEach(function (k) {
    svg.addEventListener(k, function (e) {
      was = null;
      UIB.pts.delete(e.pointerId);
    });
  });
  svg.addEventListener(
    'pointerdown',
    function (e) {
      if (e.pointerType === 'touch') UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    },
    true,
  );
  svg.addEventListener(
    'wheel',
    function (e) {
      var over = inkScroller(svg, e.clientX, e.clientY, e.deltaX, e.deltaY);
      if (!over) return;
      over.scrollBy(e.deltaX, e.deltaY);
      e.preventDefault();
    },
    { passive: false },
  );
}
function inkScroll(svg, dx, dy) {
  window.scrollBy(0, dy);
  var box = svg.getBoundingClientRect(),
    over = dx && inkScroller(svg, box.left + box.width / 2, window.innerHeight / 2, dx, 0);
  if (over) over.scrollBy(dx, 0);
}
/* the table or board of columns under a point, when it can still scroll that way */
function inkScroller(svg, x, y, dx, dy) {
  var under = document.elementsFromPoint(x, y).find(function (el) {
    return !el.closest('.inkover');
  });
  for (var p = under; p && !p.contains(svg); p = p.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(p).overflow)) continue;
    if (dx && p.scrollWidth > p.clientWidth + 1) return p;
    if (dy && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/* ---------- a new stroke ---------- */
var inkMadeNew = inkNew;
inkNew = function (o) {
  var r = inkMadeNew.apply(this, arguments),
    sh = r.container === '~sheet' && inkSheet();
  return sh ? inkHold(r, sh) : r;
};
/* The highlighter over a document's words makes one of its highlights, so it is listed and can become a claim. */
var inkSaveAny = inkSaveNew;
inkSaveNew = function (o) {
  var at = o.at,
    s0 = at && at.v === 'reader' && at.how === 'mark' && rdSrc(RD.id);
  if (!s0) return inkSaveAny.apply(this, arguments);
  var id = at.id.split(':'),
    spot = inkSpotsNow(inkSheet().host).by[at.id],
    ws = inkFind(inkWordsIn(spot), at.q, at.n),
    last = ws[ws.length - 1],
    page = +id[2],
    from = +id[3] + ws[0].at;
  var a = rdAnchor(RD.cache[RD.id].pages[page - 1], from, +id[3] + last.at + last.t.length);
  return rdHighlight(s0, Object.assign({ page: page }, a), '');
};
/* a stroke goes back to the record it came from before it is removed, so that Undo brings that back */
var inkRemoveAny = inkRemove;
inkRemove = function (list, msg) {
  return inkRemoveAny(
    list
      .map(function (e) {
        return e.raw || e;
      })
      .filter(function (e, i, a) {
        return a.indexOf(e) === i;
      }),
    msg,
  );
};

/* ---------- the eraser ---------- */
var inkRubbedAny = inkRubbed;
inkRubbed = function (ids, left, c, trail, size) {
  if (!c.sheet) return inkRubbedAny.apply(this, arguments);
  var hit = INKV.list.filter(function (e) {
      return left[e.id];
    }),
    raws = hit
      .map(function (e) {
        return e.raw;
      })
      .filter(function (e, i, a) {
        return a.indexOf(e) === i;
      }),
    kept = raws.map(function (e) {
      return inkRest(e, left);
    });
  return inkSaved(inkIds(raws)).then(function () {
    return elRun(
      function () {
        return inkUnmarkOps(c, trail, size).concat(
          [].concat.apply(
            [],
            raws.map(function (e, i) {
              return inkRestOps(recNow('boardels', e.id) || e, kept[i]);
            }),
          ),
        );
      },
      'Erase ink',
      'Erased.',
    );
  });
};
/* What is left of one stroke, as a list of the fields to keep. A line along words keeps the words it still covers. A
   ring that has come apart lets go of the item it was rubbed from. The rest are cut like any line. */
function inkRest(raw, left) {
  var parts = INKV.list.filter(function (e) {
      return e.raw === raw;
    }),
    at = raw.at;
  if (at.k === 'words' && at.how !== 'ring') {
    var words = inkWordsIn(INKV.spots.by[at.id]),
      on = words.map(function (w) {
        return parts.some(function (e) {
          return (
            e.lay.words.indexOf(w) >= 0 &&
            (!left[e.id] ||
              left[e.id].some(function (l) {
                var b = inkBox(l);
                return b.x <= w.r.x + w.r.w * 0.5 && b.x + b.w >= w.r.x + w.r.w * 0.5;
              }))
          );
        });
      });
    return inkRuns(on).map(function (r) {
      return { at: Object.assign({}, at, inkQuote(words, r[0], r[1])) };
    });
  }
  if (at.k === 'set' && parts[0].lay.id) {
    var ids = at.ids.filter(function (id) {
      return !parts.some(function (e) {
        return e.lay.id === id && left[e.id];
      });
    });
    return ids.length ? [{ at: Object.assign({}, at, { ids: ids }) }] : [];
  }
  var e = parts.find(function (x) {
    return left[x.id];
  });
  return left[e.id].map(function (l) {
    return { pts: inkFlat(inkSimplify(l, 0.3), e.lay.map) };
  });
}
/* the runs of true in a list, as [from, to] */
function inkRuns(on) {
  var out = [];
  on.forEach(function (v, i) {
    if (!v) return;
    if (i && on[i - 1]) out[out.length - 1][1] = i + 1;
    else out.push([i, i + 1]);
  });
  return out;
}
function inkRestOps(e, kept) {
  if (!kept.length) return [elDel(e)];
  return [opUpd('boardels', e, kept[0])].concat(
    kept.slice(1).map(function (f) {
      return elAdd(uid(), Object.assign(copyBare(e), f));
    }),
  );
}
