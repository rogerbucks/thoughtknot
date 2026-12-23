/* Interface board, part 2 of 5 (spec/30). */
function uiPick(A, names) {
  return names
    .map(function (n) {
      return A[n];
    })
    .filter(Boolean);
}
/* the tooltip: the name, its key and the colour it will use */
function uiActTitle(a) {
  return (a.key ? a.label + ' (' + a.key + ')' : a.label) + (a.bar ? ': ' + uiColName(a.bar) : '');
}
/* ---------- the element menu: a small dark bar on the element ---------- */
function uiMenuClose() {
  var m = document.getElementById('tkElMenu');
  if (m) m.remove();
}
function uiElMenu(id, c) {
  uiMenuClose();
  UIB.c = c;
  var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]'),
    g = svg && svg.querySelector('.drag[data-id="' + id + '"]');
  if (!g) return;
  var A = uiActs(id, c),
    phone = uiPhone() || document.body.classList.contains('tk-coarse');
  var list = phone
    ? uiPick(A, ['edit', 'highlight', 'textcol', 'link', 'del'])
    : uiPick(A, ['edit', 'highlight', 'textcol', 'link', 'comment', 'status', 'tags', 'ask', 'details', 'del']);
  var more = {
    icon: 'more',
    label: 'More actions',
    run: function () {
      uiMenuClose();
      uiStripOpen(
        uiPick(A, [
          'edit',
          'highlight',
          'textcol',
          'comment',
          'status',
          'tags',
          'file',
          'details',
          'ask',
          'del',
        ]).concat(A.extra),
        'center',
        'actions',
      );
    },
  };
  var m = h(
    'div',
    { id: 'tkElMenu', role: 'menu', 'aria-label': 'Actions for ' + uiTitleOf(boxOf(id, c)) },
    list.concat([more]).map(function (a) {
      return h(
        'button',
        {
          type: 'button',
          // a menu item that is on or off is a checkbox item: aria-pressed belongs to plain buttons only
          role: a.pressed == null ? 'menuitem' : 'menuitemcheckbox',
          class: 'tk-elbtn' + (a.danger ? ' tk-danger' : ''),
          'aria-label': a.label,
          title: uiActTitle(a),
          'aria-checked': a.pressed == null ? null : a.pressed ? 'true' : 'false',
          onclick: a.run,
        },
        icon(a.icon, 18, a.bar),
        h('span', { class: 'tk-lab', text: a.label }),
      );
    }),
  );
  document.body.append(m);
  var r = g.getBoundingClientRect(),
    mr = m.getBoundingClientRect(),
    top = r.top - mr.height - 10;
  if (top < 120) top = r.bottom + 10;
  // beside the board's edge, never over the rail, so the rail's buttons stay whole targets
  var edge = Math.max(0, svg.parentNode.getBoundingClientRect().left) + 8;
  var left = Math.max(edge, Math.min(window.innerWidth - mr.width - 8, r.left + r.width / 2 - mr.width / 2));
  m.style.left = Math.round(left) + 'px';
  m.style.top = Math.round(top) + 'px';
  m.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      uiMenuClose();
      g.focus && g.focus();
    }
  });
}
/* ---------- rings: a long-press or right-click opens one around the point ---------- */
function uiRingClose() {
  var r = document.getElementById('tkRing');
  if (r) r.remove();
  UIB.ring = null;
}
/* the tool ring's slices on empty board: p is where the ring opened, in board units */
function uiBoardSlices(c, p) {
  return [
    uiAct('note', 'Note', function () {
      uiNewNote(c, p.x, p.y);
    }),
    uiAct(
      'draw',
      'Draw',
      function () {
        UI.draw(c, 'pen');
      },
      { bar: uiColGet('pen') },
    ),
    uiAct(
      'highlighter',
      'Highlighter',
      function () {
        UI.draw(c, 'hl');
      },
      { bar: uiColGet('hl') },
    ),
    uiAct('image', 'Image', function () {
      imgAddForm(c);
    }),
    uiAct('link', 'Link', function () {
      S.connect = true;
      S.from = '';
      toast('Tap two notes to link them.');
      render();
    }),
    uiAct('lasso', 'Lasso', function () {
      uiLassoOn();
    }),
    uiAct('ask', 'Ask Claude', function () {
      if (UI.askOpen) UI.askOpen();
      else UI.ask('');
    }),
    uiAct('tools', 'All tools', function () {
      uiTools();
    }),
  ];
}
function uiRing(t) {
  uiRingClose();
  uiMenuClose();
  var svg = t.svg || (t.el && t.el.closest && t.el.closest('svg.board')),
    c = (svg && svg.__c) || MAIN,
    slices;
  if (t.kind === 'board') {
    slices = uiBoardSlices(c, svg ? svgPt(svg, { clientX: t.x, clientY: t.y }) : { x: 40, y: 40 });
  } else {
    S.sel = t.id;
    var A = uiActs(t.id, c);
    slices = uiPick(A, ['edit', 'highlight', 'textcol', 'link', 'comment', 'status', 'ask', 'del']);
  }
  var R = 78,
    edge = Math.max(96, R + 36) * uiScale(),
    x = Math.max(edge, Math.min(window.innerWidth - edge, t.x)),
    y = Math.max(edge, Math.min(window.innerHeight - edge, t.y));
  var ring = h('div', {
    id: 'tkRing',
    role: 'menu',
    class: 'tk-anim',
    'aria-label': t.kind === 'board' ? 'Tools' : 'Note actions',
    style: 'left:' + x + 'px;top:' + y + 'px',
  });
  /* the finger that opened the ring lifts over it, near a screen edge even over a slice: that lift is not a press */
  var pressed = false;
  ring.addEventListener('pointerdown', function () {
    pressed = true;
  });
  var lifted = function (e) {
    return !pressed && e.detail > 0;
  };
  slices.forEach(function (a, i) {
    var ang = -Math.PI / 2 + (i * 2 * Math.PI) / slices.length;
    ring.append(
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: 'tk-slice' + (a.danger ? ' tk-danger' : ''),
          'aria-label': a.label,
          title: uiActTitle(a),
          style: 'transform:translate(' + Math.round(Math.cos(ang) * R) + 'px,' + Math.round(Math.sin(ang) * R) + 'px)',
          onclick: function (e) {
            if (lifted(e)) return;
            uiRingClose();
            a.run();
          },
        },
        icon(a.icon, 20, a.bar),
        h('span', { class: 'tk-lab', text: a.label }),
      ),
    );
  });
  ring.append(
    h(
      'button',
      {
        type: 'button',
        class: 'tk-ringmid',
        'aria-label': 'Close',
        onclick: function (e) {
          if (!lifted(e)) uiRingClose();
        },
      },
      icon('close', 16),
    ),
  );
  ring.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') uiRingClose();
  });
  document.body.append(ring);
  UIB.ring = ring;
  var first = ring.querySelector('.tk-slice');
  if (first) first.focus({ preventScroll: true });
  return true;
}
/* ---------- the context strip: above the bottom bar, filled from the pressed button, at most 2 rows, then sideways ---------- */
function uiStripClose() {
  var s = document.getElementById('tkStrip');
  if (s) s.remove();
  UIB.strip = null;
  document.querySelectorAll('[aria-expanded="true"].tk-stripper').forEach(function (b) {
    b.setAttribute('aria-expanded', 'false');
  });
}
function uiChip(a, i, reorder) {
  var b = h(
    'button',
    {
      type: 'button',
      class: 'tk-chip' + (a.danger ? ' tk-danger' : '') + (reorder && reorder.at === i ? ' tk-picked' : ''),
      'aria-label': a.label,
      title: uiActTitle(a),
      'aria-pressed': a.pressed == null ? null : a.pressed ? 'true' : 'false',
      'data-tool': a.id || '',
    },
    icon(a.icon, 20, a.bar),
    h('span', { class: 'tk-lab', text: a.label }),
  );
  b.addEventListener('click', function () {
    if (reorder) reorder.pick(i);
    else a.run();
  });
  return b;
}
