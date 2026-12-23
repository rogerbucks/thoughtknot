/* Canvas, everything by keyboard (spec/40, WCAG 2.1.1). Tab reaches one box, and the arrow keys go from box to box.
   Space picks, Enter opens or edits, and Tab from a picked box goes to its actions. A picked box moves with the arrow
   keys, as before (89w). */
/* at: the box or line the keyboard is on. inside: the keyboard is working on the canvas, so a redraw gives the focus
   back. keys: the last thing used was the keyboard and not the pointer, so Space still moves the canvas for a mouse. */
var CVK = { at: '', cid: '', box: null, inside: false, keys: false, tip: false };
var CVK_HELP =
  ' Tab goes to a box, and the arrow keys go from box to box. Space picks a box, and Enter opens or edits it.';

/* ---------- the boxes ---------- */
/* Every box shown on this canvas, in reading order. A group counts as its title, so it is above what it holds. */
function cvkBoxes(c) {
  return allBoxes(null, c)
    .concat(
      groupsIn(c).map(function (g) {
        var b = groupBox(g, c);
        return b && { x: b.x, y: b.y, w: b.w, h: 34, kind: 'group', o: g };
      }),
    )
    .filter(function (b) {
      return b && b.o && b.o.id && !bHidden(c, b.o.id);
    })
    .sort(function (a, b) {
      return a.y - b.y || a.x - b.x;
    });
}
/* the closest box in a direction; one straight ahead wins over one to the side */
function cvkNext(list, from, dx, dy) {
  var best = null,
    least = Infinity;
  list.forEach(function (b) {
    if (b.o.id === from.o.id) return;
    var x = b.x + b.w / 2 - from.x - from.w / 2,
      y = b.y + b.h / 2 - from.y - from.h / 2,
      ahead = dx ? x * dx : y * dy,
      side = dx
        ? Math.max(0, b.y - from.y - from.h, from.y - b.y - b.h)
        : Math.max(0, b.x - from.x - from.w, from.x - b.x - b.w),
      far = ahead + 3 * side + Math.abs(dx ? y : x) / 8;
    if (ahead > 0 && far < least) {
      best = b;
      least = far;
    }
  });
  return best;
}
function cvkName(id, c) {
  var b = boxOf(id, c),
    o = b && b.o,
    kind = String((o && o.kind) || 'item'),
    what =
      b &&
      {
        note: shapeOf(o) ? 'Shape' : 'Note',
        image: 'Picture',
        group: 'Group',
        item: kind.charAt(0).toUpperCase() + kind.slice(1),
        card: o && o.k === 'p' ? 'Sub-page' : 'Section',
      }[b.kind];
  if (!what) return '';
  var on = S.multi.indexOf(id) >= 0 || (S.sel === id && !S.multi.length);
  return what + ': ' + uiTitleOf(b) + (S.connect && S.from === id ? ', linking from here' : on ? ', picked' : '');
}

/* ---------- where the keyboard is ---------- */
function cvkSvg() {
  return document.querySelector('#view svg.board');
}
function cvkEl(svg, id) {
  return svg && id ? svg.querySelector('.drag[data-id="' + id + '"],.bedge[data-id="' + id + '"]') : null;
}
/* the one box that Tab goes to: where the keyboard was, or else the first one drawn */
function cvkStop(svg, c) {
  var all = svg.querySelectorAll('.drag[data-id]:not(.pcard)'),
    want = CVK.cid === c.cid ? CVK.at : '',
    y0 = Infinity,
    x0 = Infinity,
    best = null;
  for (var i = 0; i < all.length; i++) {
    var id = all[i].getAttribute('data-id'),
      m = /translate\(([-\d.]+)[ ,]([-\d.]+)/.exec(all[i].getAttribute('transform')) || [0, 0, 0];
    if (id === want || id === S.sel) best = all[i];
    if (id === want) break;
    if (best && best.getAttribute('data-id') === S.sel) continue;
    if (+m[2] < y0 || (+m[2] === y0 && +m[1] < x0)) {
      best = all[i];
      y0 = +m[2];
      x0 = +m[1];
    }
  }
  if (best) cvkReady(best, c);
}
/* a relationship is a line that can be reached too, as a link is */
function cvkLine(g) {
  g.setAttribute('tabindex', '0');
  g.setAttribute('role', 'button');
  g.setAttribute('aria-label', 'Relationship ' + g.textContent + ': press Enter for its actions');
}
function cvkReady(g, c) {
  if (g.classList.contains('bedge')) return;
  var svg = g.closest('svg.board');
  svg.querySelectorAll('.drag[tabindex="0"]:not(.pcard)').forEach(function (x) {
    if (x !== g) x.setAttribute('tabindex', '-1');
  });
  g.setAttribute('tabindex', '0');
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', cvkName(g.getAttribute('data-id'), c));
}
/* puts the keyboard on a box, and brings the box into view */
function cvkGo(b, c) {
  var id = b.o.id,
    v = cvFirst();
  CVK.at = id;
  CVK.cid = c.cid;
  CVK.box = b;
  CVK.inside = CVK.keys = true;
  if (!v) return;
  var g = cvkEl(v.svg, id);
  if (!S.fit && (!g || !cvkSeen(g, v.wrap))) {
    var k = svgScale(v.svg),
      w = v.wrap.clientWidth * k,
      hh = v.wrap.clientHeight * k,
      p = { x: b.x + Math.min(0, (b.w - w) / 2 + 24) - 24, y: b.y - Math.max(60 * k, (hh - b.h) / 2) };
    cvScrollTo(v, p);
    if (!g) {
      CULL.view[cullKey(c)] = { x: p.x, y: p.y, w: w, h: hh };
      draw();
      return;
    }
  }
  if (g) cvkFocus(g, c);
}
function cvkFocus(g, c) {
  cvkReady(g, c);
  g.focus({ preventScroll: true });
}
/* in view, and clear of the bars at the top and the bottom */
function cvkSeen(g, wrap) {
  var r = g.getBoundingClientRect(),
    w = wrap.getBoundingClientRect();
  return r.left >= w.left + 8 && r.right <= w.right - 8 && r.top >= w.top + 56 && r.bottom <= w.bottom - 88;
}
/* the keyboard goes back to its box when what it was on is gone, such as after a redraw or a closed menu */
function cvkBack() {
  var a = document.activeElement,
    svg = CVK.inside && cvkSvg();
  if (!svg || (a && a !== document.body && a !== document.documentElement) || dlg.open) return;
  var c = svg.__c || MAIN,
    g = cvkEl(svg, CVK.at) || svg.querySelector('.drag[tabindex="0"]');
  if (g) cvkFocus(g, c);
}

/* ---------- picking ---------- */
function cvkPick(id, c, add) {
  if (S.connect) return clickBox(id, c);
  if (add) {
    if (S.sel && !/^[lr]:/.test(S.sel) && S.multi.indexOf(S.sel) < 0) S.multi.push(S.sel);
    var i = S.multi.indexOf(id);
    if (i >= 0) S.multi.splice(i, 1);
    else S.multi.push(id);
    S.sel = '';
    uiMenuClose();
    render();
    return;
  }
  if (S.sel === id && !S.multi.length) {
    S.sel = '';
    uiMenuClose();
    render();
    return;
  }
  S.multi = [];
  clickBox(id, c);
  if (!CVK.tip) toast('Picked. The arrow keys move it, Tab goes to its actions, and Escape lets it go.');
  CVK.tip = true;
}
function cvkOpen(id, c) {
  uiMenuClose();
  var b = boxOf(id, c),
    svg = cvkSvg();
  if (b && b.kind === 'item') uiDetails(id, c);
  else if (b && svg) inlineEdit(svg, id, c);
}

/* ---------- keys ---------- */
/* e on a box or a line of the canvas. True when the key was for it. */
function cvkBoxKey(e, g, c) {
  var id = g.getAttribute('data-id'),
    line = g.classList.contains('bedge'),
    k = e.key,
    d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k],
    step = { PageDown: 1, PageUp: -1 }[k],
    card = g.classList.contains('pcard');
  if (k === ' ' && CVK.keys && !line) return (cvkPick(id, c, e.shiftKey && !S.connect), true);
  if (k === 'Enter' && line && /^r:/.test(id)) return (cvLinkPick(id, c), true);
  if ((k === 'Enter' || k === 'F2') && !line && (!card || S.connect))
    return (S.connect ? cvkPick(id, c) : cvkOpen(id, c), true);
  if (!d && !step && k !== 'Home' && k !== 'End') return false;
  var list = cvkBoxes(c),
    at = list.findIndex(function (b) {
      return b.o.id === id;
    }),
    to;
  if (line && d) {
    var x = cvLinkRec(id);
    to = x && boxOf(d[0] < 0 || d[1] < 0 ? x.l.from : x.l.to, c);
  } else if (d) to = at < 0 ? list[0] : cvkNext(list, list[at], d[0], d[1]);
  else to = k === 'Home' ? list[0] : k === 'End' ? list[list.length - 1] : list[at + step];
  if (to && to.o.id !== id) {
    uiMenuClose();
    cvkGo(to, c);
  }
  return true;
}
/* Tab between a picked box and its actions, and the arrow keys inside them */
function cvkBarKey(e, bar) {
  var all = [].slice.call(bar.querySelectorAll('button:not([disabled])')),
    i = all.indexOf(document.activeElement),
    step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (step) all[(i + step + all.length) % all.length].focus();
  else if (e.key === 'Tab' && CVK.inside && (e.shiftKey ? i === 0 : i === all.length - 1)) {
    document.activeElement.blur();
    cvkBack();
  } else return false;
  return true;
}
function cvkKey(e) {
  var t = e.target,
    bd = uiNew() && uiBoard();
  if (e.key === 'Tab') CVK.keys = true;
  if (!bd || e.altKey || e.ctrlKey || e.metaKey || dlg.open || S.dragging || !t.closest) return false;
  var bar = t.closest('#tkElMenu,#tkMany,#tkStrip');
  if (bar) return cvkBarKey(e, bar);
  if (t === document.body && CVK.inside) {
    cvkBack();
    t = document.activeElement;
  }
  if (!t.matches('svg.board .drag[data-id],svg.board .bedge[data-id]') || inkOn(bd.c) || UIB.ring) return false;
  if (e.key !== 'Tab') return cvkBoxKey(e, t, bd.c);
  if (e.shiftKey) return false;
  var id = t.getAttribute('data-id'),
    find = '#tkElMenu button,#tkMany button';
  /* moving a box puts its actions away */
  if (S.sel === id && !document.querySelector(find))
    if (cvLinkRec(id)) cvLinkBar(id, bd.c);
    else uiElMenu(id, bd.c);
  bar = document.querySelector(find);
  if (!bar) return false;
  bar.focus();
  return true;
}
(function () {
  window.addEventListener(
    'keydown',
    function (e) {
      if (!cvkKey(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    function () {
      CVK.keys = CVK.inside = false;
    },
    true,
  );
  document.addEventListener('focusin', function (e) {
    var t = e.target,
      g = t.matches && t.matches('#view svg.board .drag[data-id],#view svg.board .bedge[data-id]') && t;
    if (!g) {
      if (!t.closest('#tkElMenu,#tkMany,#tkStrip,#toast,dialog,[popover],svg.board')) CVK.inside = false;
      return;
    }
    var c = g.closest('svg.board').__c || MAIN;
    CVK.at = g.getAttribute('data-id');
    CVK.cid = c.cid;
    CVK.inside = CVK.keys;
    cvkReady(g, c);
  });
  dlg.addEventListener('close', function () {
    requestAnimationFrame(cvkBack);
  });
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board');
    if (!svg || !uiNew()) return st;
    var lines = svg.querySelectorAll('.bedge[data-id^="r:"]');
    for (var i = 0; i < lines.length; i++) cvkLine(lines[i]);
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', (svg.getAttribute('aria-label') || 'Canvas.') + CVK_HELP);
    cvkStop(svg, c || MAIN);
    return st;
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    if (CVK.inside) cvkBack();
    return r;
  };
  var shut = uiMenuClose,
    away = uiStripClose,
    strip = uiStripOpen,
    /* the keyboard was in the part that closes, so it goes back to its box */
    from = function (id, close) {
      var m = document.getElementById(id),
        had = CVK.inside && m && m.contains(document.activeElement);
      close();
      if (had) cvkBack();
    };
  uiMenuClose = function () {
    from('tkElMenu', shut);
  };
  uiStripClose = function () {
    from('tkStrip', away);
  };
  /* More actions, opened from the keyboard */
  uiStripOpen = function () {
    var r = strip.apply(this, arguments),
      b = CVK.inside && CVK.keys && document.querySelector('#tkStrip button');
    if (b) b.focus();
    return r;
  };
})();
