/* Browse, dragging and the ways in (spec/41). The drag uses pointer events, so it can end on any canvas. */
/* ---------- dragging an element onto the canvas ---------- */
function brDropEnd() {
  var d = BR.drag;
  if (!d) return;
  if (d.ghost) d.ghost.remove();
  document.body.classList.remove('tk-brdrag');
  /* the click that follows a drag must not open the row */
  setTimeout(function () {
    if (BR.drag === d) BR.drag = null;
  }, 0);
}
/* the canvas under a point, or null */
function brOver(e) {
  var at = document.elementFromPoint(e.clientX, e.clientY),
    wrap = at && at.closest('#view .boardwrap');
  return wrap && wrap.querySelector('svg.board');
}
function brDragOn(side) {
  var from = null;
  side.addEventListener('pointerdown', function (e) {
    var b = e.target.closest && e.target.closest('[data-drag]');
    /* a finger scrolls the list; it adds with the + button */
    if (b && e.button === 0 && e.pointerType !== 'touch')
      from = { id: b.getAttribute('data-drag'), x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', function (e) {
    if (!from) return;
    if (!BR.drag) {
      if (Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y) < 6) return;
      var it = itemById(from.id) || cvRec(from.id);
      if (!it) {
        from = null;
        return;
      }
      BR.drag = { id: from.id, ghost: h('div', { id: 'tkBrGhost', text: trunc(it.name || brLine(it.text), 60) }) };
      document.body.append(BR.drag.ghost);
      document.body.classList.add('tk-brdrag');
    }
    var g = BR.drag.ghost;
    g.style.left = e.clientX + 'px';
    g.style.top = e.clientY + 'px';
    g.classList.toggle('on', !!brOver(e));
  });
  window.addEventListener('pointerup', function (e) {
    var d = from && BR.drag;
    from = null;
    if (!d) return;
    var svg = brOver(e);
    brDropEnd();
    if (!svg) return;
    var p = svgPt(svg, e),
      z = itemSize({});
    brAdd(d.id, svg.__c || MAIN, { x: p.x - z.w / 2, y: p.y - z.h / 2 });
  });
  var stop = function () {
    from = null;
    brDropEnd();
  };
  window.addEventListener('pointercancel', stop);
  window.addEventListener(
    'keydown',
    function (e) {
      if (e.key !== 'Escape' || !BR.drag) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
    },
    true,
  );
}

/* ---------- the ways in: the rail, the canvas tools, the phone menu, the command list and the B key ---------- */
(function () {
  var rail0 = uiRail;
  uiRail = function () {
    var r = rail0.apply(this, arguments),
      rail = document.getElementById('tkRail');
    if (!rail || !T) return r;
    rail.children[0].after(
      ibtn({
        icon: 'browse',
        label: 'Pages and elements',
        key: 'B',
        cls: 'tk-railbtn',
        expanded: brIsOpen(),
        data: { browse: '1' },
        onclick: brToggle,
      }),
    );
    return r;
  };
  UI_TOOLS.unshift(['browse', 'Add existing', 'browse', 'B']);
  UI_ANYWHERE.unshift('browse');
  var run0 = uiToolRun;
  uiToolRun = function (id) {
    if (id !== 'browse') return run0.apply(this, arguments);
    uiStripClose();
    brShow(true);
  };
  var menu0 = uiMenu;
  uiMenu = function () {
    var r = menu0.apply(this, arguments),
      d = document.getElementById('tkSheet'),
      head =
        d &&
        [].find.call(d.querySelectorAll('.tk-sheethead'), function (x) {
          return x.textContent === 'Go to';
        });
    if (head && T)
      head.before(
        h(
          'button',
          {
            type: 'button',
            class: 'tk-sheetitem',
            id: 'tkMenuBrowse',
            onclick: function () {
              d.close();
              brShow(true);
            },
          },
          icon('browse', 20),
          h('span', { text: 'Pages and elements' }),
        ),
      );
    return r;
  };
  var cmds0 = uiCommands;
  uiCommands = function () {
    var out = cmds0.apply(this, arguments);
    if (T)
      out.unshift({
        label: 'Pages and elements',
        hint: 'Panel',
        icon: 'browse',
        run: function () {
          brShow(true);
        },
      });
    return out;
  };
  var drawn = draw;
  draw = function () {
    var r = drawn.apply(this, arguments);
    brDraw();
    return r;
  };
  /* during a drag, Escape drops nothing; it must not put something else away first */
  var taken0 = escTaken;
  escTaken = function () {
    return !!BR.drag || taken0.apply(this, arguments);
  };
  UI_ESC.push(function () {
    if (!brIsOpen()) return false;
    brShow(false);
    return true;
  });
  document.addEventListener('keydown', function (e) {
    if (!uiNew() || !T || dlg.open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== 'b' && e.key !== 'B') return;
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"],dialog')) return;
    e.preventDefault();
    brToggle();
  });
})();
if (window.__calls && window.__store) window.__br = { where: brWhere, add: brAdd, spot: brSpot, state: BR };
