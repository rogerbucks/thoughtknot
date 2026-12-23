/* Clicking ink, part 3 of 3 (spec/14): the menu for the picked ink, led by Convert, and what else can be done with it. */

/* ---------- the menu ---------- */
function inkMenu() {
  uiMenuClose();
  var bd = inkBoard(),
    b = inkPickBox();
  if (!bd || !b || INKC.on) return;
  UIB.menuFor = null;
  var ways = inkWays(),
    acts = inkActs();
  if (ways.length > 1)
    acts.unshift(
      uiAct(
        'chevron',
        'Other ways to convert',
        function () {
          inkOther(ways);
        },
        { cls: ' tk-other' },
      ),
    );
  if (ways.length)
    acts.unshift(
      uiAct('convert', 'Convert', inkConvertPicked, { first: true, tip: 'Convert: ' + ways[0].label.toLowerCase() }),
    );
  var m = h(
    'div',
    { id: 'tkElMenu', role: 'menu', 'aria-label': 'Actions for this ink' },
    acts.map(function (a) {
      return h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: 'tk-elbtn' + (a.danger ? ' tk-danger' : '') + (a.first ? ' tk-first' : a.cls || ''),
          'aria-label': a.tip || a.label,
          title: a.tip || uiActTitle(a),
          'aria-haspopup': a.cls ? 'menu' : null,
          onclick: a.run,
        },
        icon(a.icon, 18, a.bar),
        h('span', { class: 'tk-lab', text: a.label }),
      );
    }),
  );
  document.body.append(m);
  inkPlaceBy(m, bd.svg, b, true);
}
/* what can be done with picked ink, after Convert */
function inkActs() {
  return [
    uiAct(
      'palette',
      'Colour',
      function () {
        inkColour();
      },
      { bar: uiHex(inkCol(inkPicked()[0])) },
    ),
    uiAct('ask', 'Ask Claude', inkAsk),
    uiAct('delete', 'Delete', inkDelete, { danger: true, key: 'Delete' }),
    uiAct('more', 'More actions', function () {
      inkMore();
    }),
  ];
}
/* puts a bar beside part of the canvas, above it or below, and always inside the canvas in view */
function inkPlaceBy(el, svg, b, above) {
  var m = svg.getScreenCTM(),
    w = uiWrapOf(svg),
    f = w ? w.getBoundingClientRect() : { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
  if (!m) return;
  var r = el.getBoundingClientRect(),
    vv = window.visualViewport,
    foot = Math.min(f.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight),
    x = m.e + (b.x + b.w / 2) * m.a - r.width / 2,
    top = m.f + (b.y - 10) * m.d - r.height - 8,
    under = m.f + (b.y + b.h + 10) * m.d + 8,
    y = above && top >= f.top + 8 ? top : under;
  el.style.left = Math.round(Math.max(f.left + 8, Math.min(f.right - r.width - 8, x))) + 'px';
  el.style.top = Math.round(Math.max(f.top + 8, Math.min(foot - r.height - 8, y))) + 'px';
}
/* the other things the ink could become: a short list in the place of the menu */
function inkOther(ways) {
  var m = document.getElementById('tkElMenu'),
    bd = inkBoard();
  if (!m || !bd) return;
  m.classList.add('tk-ways');
  m.setAttribute('aria-label', 'Convert to');
  m.replaceChildren.apply(
    m,
    ways.map(function (w) {
      return h(
        'button',
        { type: 'button', role: 'menuitem', class: 'tk-elbtn', onclick: w.run },
        h('span', { class: 'tk-lab', text: w.label }),
      );
    }),
  );
  inkPlaceBy(m, bd.svg, inkPickBox(), true);
  m.firstChild.focus();
}
function inkMore() {
  uiMenuClose();
  uiStripOpen(inkMoreChips(), 'center', 'ink');
}
function inkMoreChips() {
  var chip = function (ic, label, run) {
      return {
        icon: ic,
        label: label,
        run: function () {
          uiStripClose();
          run();
        },
      };
    },
    list = [
      chip('plus', 'Copy', inkCopy),
      chip('draw', 'Draw more', function () {
        var e = inkPicked()[0],
          c = INKP.c;
        if (!e) return;
        uiColSet(e.hl ? 'hl' : 'pen', uiHex(inkCol(e)));
        inkClear();
        UI.draw(c, e.hl ? 'hl' : 'pen');
      }),
    ];
  var all = inkIds(inkSketch(inkById(INKP.hit), INKP.c)),
    ig = inkGroupOf();
  if (INKP.ids.length > 1) list.push(ig ? chip('group', 'Ungroup', inkUngroup) : chip('group', 'Group', inkGroup));
  if (!inkSame(all, INKP.ids) && all.length > 1)
    list.push(
      chip('fit', 'Whole phrase', function () {
        inkTake(all, INKP.c);
      }),
    );
  if (INKP.ids.length > 1)
    list.push(
      chip('pen', 'Only this stroke', function () {
        inkTake([INKP.hit], INKP.c);
      }),
    );
  return list;
}

/* ---------- the actions ---------- */
function inkById(id) {
  return inkOne(id, INKP.c);
}
/* the group the picked strokes are, if they are exactly one */
function inkGroupOf() {
  var l = inkPicked(),
    ig = l.length ? l[0].ig : '';
  return ig && inkSame(inkUnit(l[0], INKP.c), INKP.ids) ? ig : '';
}
/* Grouping is never needed to act on ink. It only makes one click take the same strokes together again. */
function inkRegroup(ig, label, msg) {
  return inkRun(
    inkPicked(),
    function (list) {
      return list.map(function (e) {
        return opUpd('boardels', e, { ig: ig });
      });
    },
    label,
    msg,
  )
    .then(inkMenu)
    .catch(handleErr);
}
function inkGroup() {
  return inkRegroup(uid(), 'Group ink', 'Grouped. One click picks it all now.');
}
function inkUngroup() {
  return inkRegroup('', 'Ungroup ink', 'Ungrouped.');
}
function inkDelete() {
  var l = inkPicked();
  if (!l.length) return;
  uiMenuClose();
  return inkRemove(l, 'Ink deleted.')
    .then(function () {
      inkClear();
      bev('You deleted part of a drawing');
    })
    .catch(handleErr);
}
function inkCopy() {
  var ids = [],
    l = inkPicked(),
    ig = inkGroupOf() ? uid() : '';
  if (!l.length) return;
  if (inksIn(INKP.c).length + l.length > INK.maxStrokes) {
    toast('This canvas holds ' + INK.maxStrokes + ' strokes at most. Delete some to copy more.');
    return;
  }
  uiMenuClose();
  return inkRun(
    l,
    function (l) {
      return l.map(function (e, i) {
        var o = copyBare(e);
        ids.push(uid());
        return elAdd(
          ids[i],
          Object.assign(o, { ig: ig, pts: inkMoved(e.pts, 24, 24), uid: S.me || '', by: 'you', createdAt: now() }),
        );
      });
    },
    'Copy ink',
    'Ink copied.',
  )
    .then(function () {
      ids = nkNames(l, ids);
      return cvArrived(ids.filter(inkBareId));
    })
    .then(function () {
      inkTake(ids, INKP.c);
    })
    .catch(handleErr);
}
/* the same colour selector as the pen; each colour pressed is saved on the picked strokes at once */
function inkColour() {
  var l = inkPicked(),
    m = document.getElementById('tkElMenu'),
    r = m && m.getBoundingClientRect();
  if (!l.length) return;
  uiMenuClose();
  uiColours(l[0].hl ? 'hl' : 'pen', {
    now: uiHex(inkCol(l[0])),
    rect: r,
    use: function (hex) {
      if (!uiHex(hex)) return;
      inkRun(
        inkPicked(),
        function (list) {
          return list.map(function (e) {
            return opUpd('boardels', e, { col: hex });
          });
        },
        'Change ink colour',
      ).catch(handleErr);
    },
  });
}
/* Ask, with a picture of the picked ink beside the question */
function inkAsk() {
  uiMenuClose();
  if (S.sample && !(S.limits && S.limits.images)) {
    toast('Claude cannot look at pictures in this view.');
    return;
  }
  ASK.ink = ASK.busy || ASK.plan ? ASK.ink : { c: INKP.c, ids: INKP.ids.slice() };
  uiAskOpen('');
}
