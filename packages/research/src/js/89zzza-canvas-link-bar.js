/* Canvas, the bar of a link (spec/40): its label, which end has an arrow, its flow (89zzze), Make a relation (21x)
   and Delete. The bar of any object goes beside it and never on top of it. */
Object.assign(ICONS, {
  linenone: 'M4 12h16',
  lineleft: 'M20 12H4M10 6l-6 6l6 6',
  lineright: 'M4 12h16M14 6l6 6l-6 6',
  lineup: 'M12 20V4M6 10l6-6l6 6',
  linedown: 'M12 4v16M6 14l6 6l6-6',
  lineboth: 'M4 12h16M8 8l-4 4l4 4M16 8l4 4l-4 4',
  linetall: 'M12 4v16M8 8l4-4l4 4M8 16l4 4l4-4',
  linestand: 'M12 4v16',
});

/* ---------- arrow heads on the drawing ---------- */
/* the class a link's line gets for its heads. No class means one at its end. */
function cvHeads(l) {
  var on = linkHeads(l);
  return on.to ? (on.from ? ' twohead' : '') : ' nohead';
}

/* ---------- where a bar goes ---------- */
/* Above what it is for, or else below, or beside it. It stays on the canvas and clear of the dock. */
function cvBarPlace(m, r, svg) {
  var w = svg.parentNode.getBoundingClientRect(),
    dock = document.getElementById(uiPhone() ? 'tkBottom' : 'tkDock'),
    low = Math.min(window.innerHeight, dock ? dock.getBoundingClientRect().top : window.innerHeight) - 8,
    edge = Math.max(0, w.left) + 8,
    top0 = Math.max(0, w.top) + 8,
    b = m.getBoundingClientRect(),
    most = Math.max(edge, window.innerWidth - b.width - 8),
    left = Math.max(edge, Math.min(most, r.left + r.width / 2 - b.width / 2)),
    top = r.top - b.height - 10;
  if (top < top0) top = r.bottom + 10;
  if (top + b.height > low) {
    top = Math.max(top0, Math.min(low - b.height, r.top));
    if (r.right + 24 + b.width < window.innerWidth) left = r.right + 24;
    else if (r.left - 12 - b.width > edge) left = r.left - 12 - b.width;
    else top = top0;
  }
  m.style.left = Math.round(left) + 'px';
  m.style.top = Math.round(top) + 'px';
}
/* a bar of actions: [{icon, label, run, pressed, danger}] */
function cvBar(name, acts) {
  uiMenuClose();
  UIB.menuFor = '';
  var m = h(
    'div',
    { id: 'tkElMenu', role: 'menu', 'aria-label': name },
    acts.map(function (a) {
      return h(
        'button',
        {
          type: 'button',
          role: a.pressed == null ? 'menuitem' : 'menuitemradio',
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
  return m;
}

/* ---------- a link ---------- */
/* {k, l} of a drawn link: its store and its record. key starts with l: for a link, r: for a relation. */
function cvLinkRec(key) {
  var rel = key.slice(0, 2) === 'r:',
    l = (rel ? R : EL).find(function (x) {
      return x.id === key.slice(2);
    });
  return l ? { k: rel ? 'rels' : 'els', l: l } : null;
}
/* The four choices as they lie on the screen now. An end is left or right, or up or down for a link that stands. */
function cvLinkWays(l, c) {
  var a = boxOf(l.from, c),
    b = boxOf(l.to, c);
  if (!a || !b) return [];
  var dx = b.x + b.w / 2 - a.x - a.w / 2,
    dy = b.y + b.h / 2 - a.y - a.h / 2,
    flat = Math.abs(dx) >= Math.abs(dy),
    first = flat ? dx >= 0 : dy >= 0,
    on = linkHeads(l);
  return [
    { want: 'none', icon: flat ? 'linenone' : 'linestand', label: 'No arrow', on: !on.from && !on.to },
    {
      want: first ? 'from' : 'to',
      icon: flat ? 'lineleft' : 'lineup',
      label: flat ? 'Arrow on the left' : 'Arrow at the top',
      on: first ? on.from && !on.to : on.to && !on.from,
    },
    {
      want: first ? 'to' : 'from',
      icon: flat ? 'lineright' : 'linedown',
      label: flat ? 'Arrow on the right' : 'Arrow at the bottom',
      on: first ? on.to && !on.from : on.from && !on.to,
    },
    { want: 'both', icon: flat ? 'lineboth' : 'linetall', label: 'Arrows on both ends', on: on.from && on.to },
  ];
}
/* x is the link as the bar shows it, which can be newer than the last word from the store */
function cvLinkTurn(key, x, want, c) {
  var f = linkTurn(x.l, want);
  if (!Object.keys(f).length) return Promise.resolve();
  return elRun(
    function () {
      return patchOps([{ k: x.k, o: x.l, f: f }]);
    },
    'Arrow',
    'Arrow changed.',
  )
    .then(function () {
      bev('You changed which way a link points');
      cvLinkBar(key, c, { k: x.k, l: Object.assign({}, x.l, f) });
    })
    .catch(handleErr);
}
function cvLinkBar(key, c, x) {
  var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]'),
    g = svg && svg.querySelector('.bedge[data-id="' + key + '"]');
  x = x || cvLinkRec(key);
  if (!g || !x) return uiMenuClose();
  var rel = x.k === 'rels',
    acts = [
      {
        icon: 'edit',
        label: rel ? 'Edit' : 'Label',
        run: function () {
          uiMenuClose();
          if (rel) relForm(x.l);
          else edgeEdit(x.l.id, c);
        },
      },
    ].concat(
      cvLinkWays(x.l, c).map(function (w) {
        return {
          icon: w.icon,
          label: w.label,
          pressed: w.on,
          run: function () {
            cvLinkTurn(key, x, w.want, c);
          },
        };
      }),
      flowBarAct(key, x, c),
      rel
        ? []
        : [
            mkRelBarAct(x.l.id),
            {
              icon: 'delete',
              label: 'Delete',
              danger: true,
              key: 'Delete',
              run: function () {
                cvLinkDelete(key);
              },
            },
          ].filter(Boolean),
    ),
    m = cvBar('Actions for a link' + (x.l.label ? ': ' + x.l.label : ''), acts),
    r = g.getBoundingClientRect(),
    at = CVN.at && CVN.at.id === key ? CVN.at : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  /* a long link is wide: the bar goes near the click, clear of the line and its label */
  cvBarPlace(m, { left: at.x - 20, right: at.x + 20, width: 40, top: at.y - 14, bottom: at.y + 14 }, svg);
}
function cvLinkDelete(key) {
  var x = cvLinkRec(key);
  uiMenuClose();
  if (!x || x.k === 'rels') return Promise.resolve();
  return elRun(
    function () {
      return [elDel(x.l)];
    },
    'Delete link',
    'Link deleted.',
  )
    .then(function () {
      S.sel = '';
      bev('You removed a link between two boxes');
      render();
    })
    .catch(handleErr);
}
/* a link was clicked: it is selected, and its bar opens */
function cvLinkPick(key, c) {
  S.sel = key;
  S.multi = [];
  render();
  requestAnimationFrame(function () {
    if (S.sel === key) cvLinkBar(key, c);
  });
}
(function () {
  var menu = uiElMenu;
  uiElMenu = function (id, c) {
    menu.apply(this, arguments);
    var m = document.getElementById('tkElMenu'),
      svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]'),
      g = svg && svg.querySelector('.drag[data-id="' + id + '"]');
    if (m && g) cvBarPlace(m, g.getBoundingClientRect(), svg);
  };
  window.addEventListener(
    'keydown',
    function (e) {
      var t = e.target;
      if (!uiNew() || !/^l:/.test(S.sel || '') || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
      if (e.metaKey || e.ctrlKey || e.altKey || dlg.open || !uiBoard()) return;
      if (t.closest && t.closest('input,textarea,select,[contenteditable="true"],[popover]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      cvLinkDelete(S.sel);
    },
    true,
  );
})();
