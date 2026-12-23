/* Interface board, part 4 of 5 (spec/30). */
/* zoom in the bottom-right corner on a desktop: −, the size (Actual size), + */
function uiZoom(zoom) {
  if (!zoom) {
    zoom = h('div', { id: 'tkZoom', role: 'group', 'aria-label': 'Zoom' });
    document.body.append(zoom);
  }
  zoom.replaceChildren(
    ibtn({
      icon: 'minus',
      label: 'Zoom out',
      onclick: function () {
        zoomStep(-1);
      },
    }),
    h(
      'button',
      {
        type: 'button',
        class: 'tk-btn tk-quiet tk-zoomval',
        title: 'Actual size',
        onclick: function () {
          S.fit = false;
          setZoom(1);
        },
      },
      S.fit ? 'Fit' : Math.round(bZoom() * 100) + '%',
    ),
    ibtn({
      icon: 'plus',
      label: 'Zoom in',
      onclick: function () {
        zoomStep(1);
      },
    }),
  );
}
function uiDock() {
  var bd = uiBoard(),
    dock = document.getElementById('tkDock'),
    zoom = document.getElementById('tkZoom');
  if (!uiNew() || uiPhone() || !bd) {
    if (dock) dock.remove();
    if (zoom) zoom.remove();
    return;
  }
  if (!dock) {
    dock = h('div', { id: 'tkDock', role: 'toolbar', 'aria-label': 'Canvas tools' });
    document.body.append(dock);
  }
  var c = bd.c,
    ptr =
      UI_POINTERS.find(function (p) {
        return p[0] === (S.btool || 'select');
      }) || UI_POINTERS[0];
  dock.replaceChildren(
    ibtn({
      icon: ptr[2],
      label: 'Pointer: ' + ptr[1],
      key: 'V',
      id: 'tkDockPointer',
      expanded: !!(UIB.strip && UIB.strip.dataset.key === 'pointer'),
      onclick: uiPointerStrip,
    }),
    ibtn({
      icon: 'note',
      label: 'Note',
      key: 'N',
      id: 'tkDockNote',
      onclick: function () {
        cvNewHere(c);
      },
    }),
    ibtn({
      icon: 'shape',
      label: 'Shapes',
      key: 'S',
      id: 'tkDockShapes',
      expanded: !!(UIB.strip && UIB.strip.dataset.key === 'shapes'),
      onclick: shapeTools,
    }),
    ibtn({
      icon: 'draw',
      label: 'Draw',
      key: 'P',
      bar: uiColGet('pen'),
      id: 'tkDockDraw',
      onclick: function () {
        UI.draw(c, 'pen');
      },
    }),
    ibtn({
      icon: 'image',
      label: 'Image',
      key: 'I',
      id: 'tkDockImage',
      onclick: function () {
        imgAddForm(c);
      },
    }),
    ibtn({
      icon: 'connect',
      label: 'Connect',
      key: 'L',
      id: 'tkDockConnect',
      pressed: !!S.connect,
      onclick: function () {
        uiToolRun('connect');
      },
    }),
    h('span', { class: 'tk-docksep' }),
    UI.dockAsk ? UI.dockAsk() : h('span'),
    ibtn({
      icon: 'tools',
      label: 'Tools',
      key: 'T',
      id: 'tkDockTools',
      expanded: !!(UIB.strip && UIB.strip.dataset.key === 'tools'),
      onclick: function () {
        uiTools(this);
      },
    }),
  );
  uiZoom(zoom);
}
/* ---------- the gesture guide: shown once on first use, and again from ? ---------- */
function uiGuide() {
  var rows = [
    ['Note, in Tools', 'New note in the middle of the view'],
    ['Tap a note', 'Its menu'],
    ['Drag a selected note\u2019s dot', 'Link it to another note'],
    ['Drag on empty space', 'Move the canvas'],
    ['Two fingers', 'Move and zoom'],
    ['Lasso, in Tools or the ring', 'Draw around notes to pick them'],
    ['Long-press', 'The tool ring, or a note\u2019s ring'],
    ['Swipe down from the top of the canvas', 'Search'],
    ['Tab, then the arrow keys', 'Go to a box, then from box to box'],
    ['Space or Enter on a box', 'Pick it, or open it'],
  ];
  modal(
    'Gestures',
    h(
      'div',
      { id: 'tkGuide' },
      h(
        'table',
        null,
        h(
          'tbody',
          null,
          rows.map(function (r) {
            return h('tr', null, h('th', { text: r[0] }), h('td', { text: r[1] }));
          }),
        ),
      ),
      h('p', {
        class: 'small mute',
        text: 'Each gesture has a button too: the note menu, Tools and Menu. On a computer, click is a tap and holding the right button is a long-press.',
      }),
    ),
  );
  try {
    localStorage.setItem('rb.guide', '1');
  } catch (e) {}
}
/* ---------- the board: gestures ---------- */
function uiWrapOf(svg) {
  return svg.closest('.boardwrap');
}
/* touch, pen and mouse on the board: g holds the svg, a pending one-finger touch and a two-finger pan */
function uiGDown(g, e) {
  if (!uiNew()) return;
  uiMenuClose();
  UIB.lastType = e.pointerType;
  UIB.down = { x: e.clientX, y: e.clientY, sel: !!(S.sel || S.multi.length || S.from), shut: UIB.shut };
  if (e.pointerType !== 'touch') {
    if (UIB.space && !e.target.closest('.drag')) {
      S.btool = 'pan';
      UIB.spacePan = true;
    }
    return;
  }
  UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (UIB.pts.size === 2) {
    /* g.two fingers: pan and zoom, whatever the first finger started */
    g.pend = null;
    if (S.dropDrag) S.dropDrag();
    var a = Array.from(UIB.pts.values()),
      w = uiWrapOf(g.svg);
    g.two = {
      mid: { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 },
      d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1,
      z: bZoom(),
      sl: w ? w.scrollLeft : 0,
      st: w ? w.scrollTop : 0,
    };
    S.dragging = false;
    e.stopPropagation();
    return;
  }
  if (
    e.target.closest('.drag') ||
    e.target.closest('.bedge') ||
    e.target.closest('.tk-linkdot') ||
    S.btool === 'pan' ||
    inkOn(g.svg.__c)
  )
    return;
  /* empty space, one finger: wait to see whether it is a tap, a drag or a swipe */
  var w0 = uiWrapOf(g.svg),
    top = w0 ? w0.getBoundingClientRect().top : 0;
  g.pend = UIB.pend = {
    g: g,
    e: e,
    x: e.clientX,
    y: e.clientY,
    edge: e.clientY - top < 28,
    t: now(),
    sel: UIB.down.sel,
    shut: UIB.shut,
  };
  /* hold still for half a second: the tool ring. Lasso has none, or a slow start would lose what is being drawn. */
  var mine = g.pend;
  if (S.btool !== 'lasso')
    setTimeout(function () {
      if (g.pend !== mine) return;
      g.pend = null;
      S.skipClick = true;
      uiRing({ kind: 'board', svg: g.svg, x: mine.x, y: mine.y });
    }, 550);
  e.stopPropagation();
}
function uiGMove(g, e) {
  if (!uiNew() || e.pointerType !== 'touch') return;
  if (UIB.pts.has(e.pointerId)) UIB.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (g.two && UIB.pts.size === 2) {
    var a = Array.from(UIB.pts.values()),
      w = uiWrapOf(g.svg),
      mid = { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 },
      d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1;
    if (w) {
      w.scrollLeft = g.two.sl - (mid.x - g.two.mid.x);
      w.scrollTop = g.two.st - (mid.y - g.two.mid.y);
    }
    var z = g.two.z * (d / g.two.d);
    if (Math.abs(z - bZoom()) > 0.08) setZoom(z);
    e.stopPropagation();
    return;
  }
  if (UIB.swipe) {
    UIB.swipe.ly = e.clientY;
    return;
  }
  /* a redraw between the press and the first move made a new canvas: the drag goes on there */
  var held = UIB.pend;
  if (!g.pend && held && held.e.pointerId === e.pointerId && held.g !== g && held.g.pend === held) {
    held.g.pend = null;
    held.g = g;
    g.pend = held;
  }
  if (!g.pend) return;
  var dx = e.clientX - g.pend.x,
    dy = e.clientY - g.pend.y;
  if (Math.abs(dx) + Math.abs(dy) < 8) return;
  var p = g.pend;
  g.pend = null;
  if (p.edge && dy > 0 && Math.abs(dy) > Math.abs(dx)) {
    UIB.swipe = p;
    p.ly = e.clientY;
    return;
  }
  if (S.endEdit) S.endEdit();
  /* a drag on empty space moves the board, unless Lasso is on */
  if (S.btool !== 'lasso') {
    uiPanFrom(g, p, e);
    return;
  }
  bgDown(g.svg, p.e, g.svg.__c);
}
function uiGUp(g, e) {
  if (!uiNew()) return;
  if (UIB.spacePan) {
    UIB.spacePan = false;
    S.btool = UIB.spaceWas || 'select';
  }
  if (e.pointerType !== 'touch') return;
  UIB.pts.delete(e.pointerId);
  if (g.two) {
    if (!UIB.pts.size) g.two = null;
    S.skipClick = true;
    return;
  }
  if (UIB.swipe) {
    var sw = UIB.swipe;
    UIB.swipe = null;
    if (Math.max(sw.ly || 0, e.clientY) - sw.y > 60) uiPalette('');
    return;
  }
  var p = g.pend;
  g.pend = null;
  if (!p || e.type === 'pointercancel' || S.ctxTouch || UIB.ring) return;
  S.skipClick = true;
  /* a tap that closed a strip or a ring only closes it */
  if (p.shut && !p.sel) return;
  if (p.sel || S.connect) {
    S.sel = '';
    S.multi = [];
    S.from = '';
    if (S.connect) S.connect = false;
    render();
  }
}
/* mouse and pen: a click on empty space with nothing selected does nothing, and goes no further (spec/40) */
function uiGClick(g, e) {
  if (!uiNew() || UIB.lastType === 'touch') return;
  if (
    S.skipClick ||
    e.target.closest('.drag') ||
    e.target.closest('.bedge') ||
    e.target.closest('.tk-linkdot') ||
    S.btool === 'pan' ||
    inkOn(g.svg.__c)
  )
    return;
  var d = UIB.down;
  if (!d || d.sel || d.shut || S.connect || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 6) return;
  e.stopPropagation();
}
function uiGestures(svg, c) {
  svg.__c = c;
  if (svg.__tk) return;
  svg.__tk = true;
  var g = { svg: svg, pend: null, two: null },
    on = function (type, fn) {
      svg.addEventListener(
        type,
        function (e) {
          fn(g, e);
        },
        true,
      );
    };
  on('pointerdown', uiGDown);
  on('pointermove', uiGMove);
  on('pointerup', uiGUp);
  on('pointercancel', uiGUp);
  on('click', uiGClick);
  /* a tap makes the note, so a double tap on empty space does not open the old note form too */
  svg.addEventListener(
    'dblclick',
    function (e) {
      if (uiNew() && !e.target.closest('.drag') && !e.target.closest('.bedge')) e.stopPropagation();
    },
    true,
  );
}
