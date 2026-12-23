/* ---------- the views used last (spec/43) ----------
   They sit in the top bar and in the phone's menu, one press each, with "All views" beside them. The keys 1 to 4
   press them, and G opens the gallery (89zk). */
/* Up to four views of a page stay one press away. Each keeps its place, so a button never moves under the hand.
   A new view takes the place of the one used longest ago. Kept per page in this browser: s is the places, u the
   order of use. */
function vpLastAll() {
  try {
    return JSON.parse(localStorage.getItem(VP.last) || '{}') || {};
  } catch (e) {
    return {};
  }
}
/* the view the page is saved in, whatever is being peeked at */
function vpNow(pg) {
  var peek = VP.peek;
  VP.peek = '';
  var v = pageViewOf(pg.id);
  VP.peek = peek;
  return v;
}
function vpPlace(rec, id) {
  if (rec.s.indexOf(id) >= 0) return;
  if (rec.s.length < VP.max) return rec.s.push(id);
  var age = rec.s.map(function (x) {
    var i = rec.u.indexOf(x);
    return i < 0 ? 99 : i;
  });
  rec.s[age.lastIndexOf(Math.max.apply(null, age))] = id;
}
function vpRecent(pg) {
  var ok = uiModesFor(pg).map(function (m) {
      return m[0];
    }),
    was = vpLastAll()[pg.id] || {},
    good = function (id, i, all) {
      return ok.indexOf(id) >= 0 && all.indexOf(id) === i;
    },
    rec = { s: [].concat(was.s || []).filter(good), u: [].concat(was.u || []).filter(good) };
  vpPlace(rec, vpNow(pg));
  [pageDefault(pg.id), 'whiteboard', 'document'].concat(planShown(pg, ok), ok).forEach(function (id) {
    if (good(id, 0, [id]) && rec.s.length < VP.max) vpPlace(rec, id);
  });
  return rec;
}
/* the planning views the page has data for come before the plain ones, and the others after those */
function planShown(pg, ok) {
  var has = ok.filter(function (id) {
      return viewFits(id, pg.id).ok;
    }),
    plan = has.filter(function (id) {
      return PMODE_VIEW[id];
    });
  return plan.concat(has);
}
function vpKeep(pg, id) {
  var all = vpLastAll(),
    rec = vpRecent(pg);
  vpPlace(rec, id);
  rec.u = [id].concat(
    rec.u.filter(function (x) {
      return x !== id;
    }),
  );
  all[pg.id] = rec;
  try {
    localStorage.setItem(VP.last, JSON.stringify(all));
  } catch (e) {}
}
/* the top bar: the views used last, then the way to all of them */
function uiViewBtns(pg) {
  var now_ = vpNow(pg),
    names = {};
  uiModesFor(pg).forEach(function (m) {
    names[m[0]] = m;
  });
  return h(
    'div',
    { class: 'tk-views', role: 'group', 'aria-label': 'View this page as' },
    h(
      'div',
      { class: 'tk-seg tk-recent' },
      vpRecent(pg).s.map(function (id, i) {
        var m = names[id];
        return h(
          'button',
          {
            type: 'button',
            class: 'tk-btn tk-segbtn',
            'data-mode': id,
            'aria-pressed': id === now_ ? 'true' : 'false',
            'aria-label': m[1],
            'aria-keyshortcuts': String(i + 1),
            title: m[1] + ' (' + (i + 1) + ')',
            onclick: function () {
              vpUse(pg, id);
              var b = document.querySelector('#tkTop .tk-recent [data-mode="' + id + '"]');
              if (b) b.focus({ preventScroll: true });
            },
          },
          icon(m[2], 18),
          h('span', { text: m[1] }),
        );
      }),
    ),
    vpAllBtn(pg),
  );
}
function vpAllBtn(pg) {
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-btn tk-quiet tk-view',
      id: 'tkView',
      'aria-haspopup': 'dialog',
      'aria-expanded': vpIsOpen() ? 'true' : 'false',
      'aria-label': 'All views',
      'aria-keyshortcuts': 'G',
      title: 'All views, as pictures (G)',
      /* the press that closes an open gallery must not open it again */
      onpointerdown: function () {
        VP.shut = vpIsOpen();
      },
      onclick: function () {
        var shut = VP.shut;
        VP.shut = false;
        if (shut || vpIsOpen()) vpClose();
        else vpOpen(pg);
      },
    },
    h('span', { text: 'All views' }),
    icon('chevron', 16),
  );
}
/* the phone menu: the same views as pictures, and the way to all of them */
function uiViewStrip(pg, close) {
  var views = vpViews(pg),
    row = vpRow(
      pg,
      vpRecent(pg)
        .s.map(function (id) {
          return views.find(function (v) {
            return v.id === id;
          });
        })
        .filter(Boolean),
      (VP.D = vpData(pg)),
    );
  row.classList.add('tk-vpstrip');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'View this page as');
  row.addEventListener('click', function (e) {
    if (e.target.closest('.tk-vpcard')) close();
  });
  return [
    h('div', { class: 'tk-sheethead', text: 'View this page as' }),
    row,
    h('button', {
      type: 'button',
      class: 'tk-btn tk-secondary tk-vpall',
      id: 'tkViewAll',
      text: 'All views',
      onclick: function () {
        close();
        vpOpen(pg);
      },
    }),
  ];
}
(function () {
  /* a peek is drawn like a choice, and is saved nowhere */
  var mode = pmodeOf,
    set = setPmode;
  pmodeOf = function (pid) {
    return VP.peek && pid === S.page ? VP.peek : mode(pid);
  };
  setPmode = function (pid, m) {
    var pg = pageById(pid);
    if (pg) vpKeep(pg, m);
    return set(pid, m);
  };
  document.addEventListener('keydown', function (e) {
    if (!uiNew() || dlg.open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    var n = ['1', '2', '3', '4'].indexOf(e.key);
    if (n < 0 && e.key.toLowerCase() !== 'g') return;
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"],dialog')) return;
    var pg = uiPage();
    if (!pg) return;
    e.preventDefault();
    if (n >= 0) {
      if (vpRecent(pg).s[n]) vpUse(pg, vpRecent(pg).s[n]);
    } else if (vpIsOpen()) vpClose();
    else vpOpen(pg);
  });
})();
