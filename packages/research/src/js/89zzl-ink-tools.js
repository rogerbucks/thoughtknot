/* Ink in every view, part 4 (spec/52): the way in to Draw, the show-ink switch, and drawing on a picture. */

ICONS.eye = 'M2 12s4-7 10-7s10 7 10 7s-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6';

/* views where the pen has its own button; in the others it is in Tools and on the P key */
function inkHasDock(sh) {
  return S.view === 'pages' || S.view === 'reader' || sh.v === 'picture';
}
function inkEye() {
  var off = inkHidden();
  return ibtn({
    icon: 'eye',
    label: off ? 'Show ink' : 'Hide ink',
    id: 'tkInkEye',
    onclick: function () {
      inkShowSet(off);
      if (S.ink) drawDone();
      render();
    },
  });
}
function inkSheetDraw(tool) {
  var sh = inkSheet();
  if (!sh) return false;
  inkShowSet(true);
  drawEnter(sh, tool || 'pen');
  return true;
}
/* the bar of a view with no canvas: Draw, and the switch once there is ink. While drawing, the draw bar takes its place. */
function inkDock() {
  var sh = inkSheet(),
    on = sh && inkOn(sh),
    phone = uiPhone(),
    dock = document.getElementById('tkDock');
  /* room under the view, so the bar never covers what is last in it */
  document.body.classList.toggle('tk-inkdock', !!sh && !phone && uiNew());
  if (!sh) return;
  if (phone && on) {
    var bar = document.getElementById('tkBottom');
    bar.dataset.own = '1';
    bar.classList.add('tk-drawing');
    bar.replaceChildren();
    add(bar, drawBar(sh));
  }
  if (phone || (!on && !inkHasDock(sh))) return;
  if (!dock) {
    dock = h('div', { id: 'tkDock' });
    document.body.append(dock);
  }
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', on ? 'Drawing' : 'Ink');
  dock.classList.toggle('tk-drawing', !!on);
  dock.replaceChildren();
  add(
    dock,
    on
      ? drawBar(sh)
      : [
          ibtn({
            icon: 'draw',
            label: 'Draw',
            key: 'P',
            bar: uiColGet('pen'),
            id: 'tkDockDraw',
            onclick: function () {
              inkSheetDraw('pen');
            },
          }),
          inkAnyHere() ? inkEye() : null,
        ],
  );
}
function inkAnyHere() {
  return inkHidden() || INKV.list.length > 0 || Object.keys(INKV.away || {}).length > 0;
}

/* ---------- drawing on a picture ---------- */
/* The picture as large as the window allows, with the pen in hand. Its ink stays with it in every view. */
function inkPicOpen(id, tool) {
  if (dlg.open) dlg.close();
  INKV.pic = id;
  render();
  requestAnimationFrame(function () {
    if (tool && INKV.pic === id && !S.ink) inkSheetDraw(tool);
  });
}
function inkPicClose() {
  if (!INKV.pic) return;
  INKV.pic = '';
  S.ink = null;
  render();
}
function inkPicShow() {
  var box = document.getElementById('tkPic'),
    m = INKV.pic && imgById(INKV.pic);
  if (!m || !uiNew()) {
    INKV.pic = '';
    if (box) box.remove();
    return;
  }
  var room = { w: window.innerWidth - 32, h: window.innerHeight - 56 - 100 },
    w = Math.max(80, Math.min(room.w, room.h * imgAspect(m), 1600)),
    tall = w / imgAspect(m);
  var body = h(
    'div',
    { id: 'tkPicBody', style: 'width:' + Math.round(w) + 'px;height:' + Math.round(tall) + 'px' },
    s(
      'svg',
      { 'data-id': m.id, width: w, height: tall, role: 'img', 'aria-label': m.alt || imgLabel(m) },
      imgPic(m, w, tall),
    ),
  );
  var fresh = h(
    'section',
    { id: 'tkPic', 'aria-label': 'Drawing on ' + imgLabel(m) },
    h(
      'div',
      { class: 'tk-pichead' },
      h('b', { text: imgLabel(m) }),
      ibtn({ icon: 'close', label: 'Close the picture', id: 'tkPicClose', onclick: inkPicClose }),
    ),
    body,
  );
  if (box) box.replaceWith(fresh);
  else document.body.append(fresh);
}
(function () {
  /* Focus, the picture's own window, has a way in */
  var focus = imgFocus;
  imgFocus = function (m) {
    var r = focus.apply(this, arguments),
      stage = m && uiNew() && dlg.querySelector('.imgstage');
    if (stage && !imgBlocked(m))
      stage.after(
        h(
          'div',
          { class: 'row' },
          tbtn('Draw on it', 'secondary', function () {
            inkPicOpen(m.id, 'pen');
          }),
        ),
      );
    return r;
  };
  /* a picture shows its own ink wherever it is drawn as part of a canvas */
  var g = imgG;
  imgG = function (b) {
    var out = g.apply(this, arguments);
    if (!inkHidden() && uiNew()) inkOnPic(out, b);
    return out;
  };
  /* On a canvas, a note or an item with ink from another view says so with a dot. */
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board');
    if (svg && uiNew() && !inkHidden()) inkCanvasDots(svg);
    return st;
  };
  var done = drawDone;
  drawDone = function () {
    done.apply(this, arguments);
    if (INKV.pic) inkPicClose();
  };
  var bar = drawBar;
  drawBar = function (c) {
    var list = bar.apply(this, arguments);
    if (c && c.sheet && !INKV.pic) list.splice(-1, 0, inkEye());
    return list;
  };
  var chips = uiToolChips;
  uiToolChips = function () {
    var list = chips.apply(this, arguments);
    if (uiBoard() || !inkSheet()) return list;
    list.unshift({
      id: 'draw',
      icon: 'draw',
      label: 'Draw',
      key: 'P',
      bar: uiColGet('pen'),
      run: function () {
        uiStripClose();
        inkSheetDraw('pen');
      },
    });
    if (inkAnyHere())
      list.push({
        id: 'eye',
        icon: 'eye',
        label: inkHidden() ? 'Show ink' : 'Hide ink',
        run: function () {
          inkShowSet(inkHidden());
          uiStripClose();
          render();
        },
      });
    return list;
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (S.dragging) return r;
    inkPicShow();
    inkShow();
    inkDock();
    return r;
  };
})();
function inkCanvasDots(svg) {
  var from = {};
  inksIn({ cid: INK_HOME }).forEach(function (e) {
    var at = e.at || {};
    if (at.k === 'place' || at.k === 'view') return;
    (at.ids || [at.id || at.from, at.to]).forEach(function (id) {
      if (id) (from[id] = from[id] || {})[inkViewLabel(at.v)] = 1;
    });
  });
  Object.keys(from).forEach(function (id) {
    var g = svg.querySelector('.drag[data-id="' + id + '"]'),
      r = g && g.querySelector('rect');
    if (!r) return;
    var x = (+r.getAttribute('x') || 0) + (+r.getAttribute('width') || 0),
      y = +r.getAttribute('y') || 0;
    g.append(
      s(
        'circle',
        { class: 'inkaway', cx: x - 4, cy: y + 4, r: 5 },
        s('title', null, 'Ink from ' + inkAnd(Object.keys(from[id]))),
      ),
    );
  });
}
function inkOnPic(g, b) {
  var list = inksIn({ cid: INK_HOME }).filter(function (e) {
    return e.at && e.at.k === 'place' && e.at.id === b.o.id;
  });
  if (!list.length) return;
  var f = inkPicFrame(b.o, { x: 0, y: 0, w: b.w, h: b.h }),
    map = inkByFrame(f),
    clip = s('svg', { class: 'inkpic', x: 0, y: 0, width: b.w, height: b.h, 'pointer-events': 'none' });
  list.forEach(function (e) {
    var ps = inkPts(e).map(map.to),
      p = inkPath(ps, inkCol(e), Math.max(1.2, (inkWide(e) * f.w) / (e.at.w || f.w)), e.id);
    inkStyled(p, e.hl ? '' : e.tip, clip, ps);
    clip.append(e.hl ? s('g', { class: 'inklayer inkhl' }, p) : p);
  });
  g.insertBefore(clip, g.querySelector('.imgerr'));
}
/* the P key, where there is no canvas, and Escape on the way out */
window.addEventListener('keydown', function (e) {
  if (!uiNew() || dlg.open || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !e.key) return;
  if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"],dialog')) return;
  if (e.key.toLowerCase() === 'p' && !uiBoard() && !S.ink && inkSheetDraw('pen')) e.preventDefault();
});
/* the ink keeps to its words when the window, the text or a table's scroll moves them */
(function () {
  var asked = 0,
    again = function () {
      if (asked || S.dragging || (!INKV.layer && !INKV.pic)) return;
      asked = requestAnimationFrame(function () {
        asked = 0;
        inkShow();
      });
    };
  window.addEventListener('resize', again);
  document.addEventListener('fullscreenchange', again);
  document.addEventListener(
    'scroll',
    function (e) {
      if (e.target !== document) again();
    },
    true,
  );
  if (window.ResizeObserver) new ResizeObserver(again).observe(document.getElementById('view'));
  if (document.fonts) document.fonts.ready.then(again);
})();
/* deleting what ink is on deletes that ink with it, as one change; a ring round several stays while one is left */
gw.cascade('boardels', inkOf);
gw.cascade('items', inkOf);
gw.cascade('sources', function (id) {
  return inkOf('d:' + id + ':');
});
function inkOf(id) {
  var doc = id.slice(-1) === ':';
  return (S.els || [])
    .filter(function (e) {
      var at = isInk(e) && e.at;
      if (!at) return false;
      if (doc) return String(at.id || at.from || (at.ids || [])[0]).indexOf(id) === 0;
      return at.id === id || at.from === id || at.to === id || (at.ids && at.ids.length === 1 && at.ids[0] === id);
    })
    .map(function (e) {
      return ['boardels', e.id];
    });
}
/* The same for a delete on a canvas, which is a list of steps. Something moved elsewhere in the same steps stays. */
var inkRunOps = runOps;
runOps = function (ops, label) {
  var last = function (path) {
      return String(path || '')
        .split('/')
        .pop();
    },
    gone = {},
    more = [];
  ops.forEach(function (o) {
    if (o.del) gone[last(o.del)] = 1;
  });
  ops.forEach(function (o) {
    if (o.set) delete gone[last(o.set)];
  });
  Object.keys(gone).forEach(function (id) {
    inkOf(id).forEach(function (d) {
      if (gone[d[1]]) return;
      gone[d[1]] = 1;
      more.push(elDel(recNow('boardels', d[1])));
    });
  });
  return inkRunOps.call(this, more.length ? ops.concat(more) : ops, label);
};

/* Undo in the drawing bar takes back the last thing done with a tool, so an erase or a highlight as well as a stroke. */
(function () {
  var rubs = [],
    rub = inkRubbed,
    embed = inkEmbed,
    undo = drawUndo;
  inkRubbed = function () {
    return rub.apply(this, arguments).then(function (log) {
      if (log && log.length) rubs.push({ at: now(), log: log });
      return log;
    });
  };
  /* a highlight that stayed ink has no steps of its own */
  inkEmbed = function (o) {
    return embed.apply(this, arguments).then(function (log) {
      if (!recNow('boardels', o.id) && Array.isArray(log) && log.length) rubs.push({ at: o.createdAt, log: log });
      return log;
    });
  };
  drawUndo = function (c) {
    var me = this,
      a = arguments;
    if (INKE.left)
      return INKE.run.then(function () {
        return drawUndo.apply(me, a);
      });
    var last = rubs[rubs.length - 1],
      newer = drawMine(c).some(function (e) {
        return last && (e.createdAt || 0) > last.at;
      });
    if (!last || newer) return undo.apply(this, arguments);
    rubs.pop();
    return undoOps(last.log)
      .then(function () {
        toast('Undone.');
      })
      .catch(handleErr);
  };
  var close = drawDone;
  drawDone = function () {
    rubs = [];
    return close.apply(this, arguments);
  };
})();
