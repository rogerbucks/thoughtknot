/* ---------- the view gallery (spec/43) ----------
   A small picture of this page in every view, grouped by what the person wants to do. A box above them finds a view
   from a question. Resting on a picture shows the page in that view, and leaving it puts the page back. */
var VP = { peek: '', q: '', t: 0, wait: 300, D: null, last: 'rb.pviews', max: 4 };
/* every page view with what the gallery says about it. ok: the page has data for it already. */
function vpViews(pg) {
  var names = {};
  uiModesFor(pg).forEach(function (m) {
    names[m[0]] = m;
  });
  return viewsIn('page').map(function (id) {
    var e = pageViewEntry(id),
      m = names[id],
      ok = viewFits(id, pg.id).ok;
    return {
      id: id,
      label: m[1],
      icon: m[2],
      ok: ok,
      about: (!ok && e.lack) || e.about,
      group: VP_GROUPS.indexOf(e.group) >= 0 ? e.group : 'More',
      words: [e.label, e.about, e.words, e.group].join(' ').toLowerCase(),
      sketch: e.sketch,
    };
  });
}
/* the ways to draw inside another view, as cards */
function vpAlsoViews() {
  return (VP_ALSO || []).map(function (o) {
    return Object.assign({ ok: true }, o, { words: [o.label, o.about, o.words].join(' ').toLowerCase() });
  });
}
/* the views that suit what this page holds, best first: dates and steps, then links, then plenty to read */
function vpGood(pg, D, views) {
  var cur = pageViewOf(pg.id),
    want = views
      .filter(function (v) {
        return v.ok && PMODE_VIEW[v.id];
      })
      .map(function (v) {
        return v.id;
      });
  if (D.links) want.push('graph');
  if (D.kids.length) want.push('slides');
  if (D.names.length) want.push('document');
  if (D.names.length) want.push('outline');
  return want
    .filter(function (id) {
      return id !== cur;
    })
    .slice(0, 3)
    .map(function (id) {
      return views.find(function (v) {
        return v.id === id;
      });
    })
    .filter(Boolean);
}
/* the views that answer a question, best match first. Small words such as "is" are left out. */
function vpFind(views, q) {
  var ws = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(function (w) {
      return (
        w && ['a', 'i', 'is', 'it', 'the', 'to', 'of', 'do', 'me', 'my', 'show', 'see', 'view', 'as', 'what'].indexOf(w) < 0
      );
    });
  return views
    .map(function (v, i) {
      var n = ws.filter(function (w) {
        return (' ' + v.words).indexOf(' ' + w) >= 0;
      }).length;
      return { v: v, n: n + (v.label.toLowerCase().indexOf(q.trim().toLowerCase()) === 0 ? 5 : 0), i: i };
    })
    .filter(function (x) {
      return x.n > 0;
    })
    .sort(function (a, b) {
      return b.n - a.n || a.i - b.i;
    })
    .map(function (x) {
      return x.v;
    });
}
function vpCard(pg, v, D) {
  var cur = !v.use && pageViewOf(pg.id) === v.id,
    pic = s('svg', { viewBox: '0 0 160 100', class: 'tk-vppic', 'aria-hidden': 'true', focusable: 'false' }),
    kids = v.ok && v.sketch ? v.sketch(D).flat().filter(Boolean) : [];
  pic.append.apply(pic, kids);
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-vpcard',
      'data-mode': v.use ? '' : v.id,
      'aria-current': cur ? 'true' : null,
      onclick: function () {
        if (v.use) v.use(pg);
        vpUse(pg, v.id, true);
      },
    },
    kids.length ? pic : h('span', { class: 'tk-vppic' }, icon(v.icon, 32)),
    h('span', { class: 'tk-vpname' }, icon(v.icon, 16), h('b', { text: v.label })),
    !v.use && pageDefault(pg.id) === v.id ? h('span', { class: 'tk-vpfirst', text: 'Default' }) : null,
    v.about ? h('small', { text: v.about }) : null,
  );
}
function vpRow(pg, list, D) {
  return h(
    'div',
    { class: 'tk-vprow' },
    list.map(function (v) {
      return vpCard(pg, v, D);
    }),
  );
}
function vpFill(pg, host) {
  var views = vpViews(pg),
    D = VP.D,
    out = [],
    part = function (name, list) {
      if (!list.length) return;
      out.push(h('section', { 'aria-label': name }, h('h3', { class: 'tk-vphead', text: name }), vpRow(pg, list, D)));
    };
  if (VP.q.trim()) {
    var got = vpFind(views.concat(vpAlsoViews()), VP.q);
    if (got.length) part(nOf(got.length, 'view', 'views') + ' found', got);
    else
      out.push(
        h('p', { class: 'tk-vpnone', role: 'status', text: 'No view matches. Try "when", "compare" or "present".' }),
      );
  } else {
    part('Good for this page', vpGood(pg, D, views));
    VP_GROUPS.forEach(function (g) {
      part(
        g,
        views.filter(function (v) {
          return v.group === g;
        }),
      );
    });
  }
  host.replaceChildren.apply(host, out);
}
/* the foot of the gallery: make the view in use the one this page opens in */
function vpFoot(pg) {
  var id = vpNow(pg),
    m = uiModesFor(pg).find(function (x) {
      return x[0] === id;
    });
  if (!m || pageDefault(pg.id) === id) return null;
  return h(
    'div',
    { class: 'tk-vpfoot' },
    h('button', {
      type: 'button',
      class: 'tk-btn tk-secondary',
      id: 'tkViewDefault',
      text: 'Make ' + m[1] + ' the default for this page',
      onclick: function () {
        vpClose();
        vpDefault(pg, id, m[1]).catch(handleErr);
      },
    }),
  );
}
function vpDefault(pg, id, name) {
  var label = '"' + trunc(pg.name || 'This page', 40) + '" now opens as ' + name;
  return gw.run([opUpd('pages', pg, { view: id })], label, { by: 'you', why: 'Default view' }).then(function (log) {
    WS.last = { label: label, log: log };
    toastUndo(label + '.', undoLast);
  });
}
/* ---------- opening, choosing and closing ---------- */
function vpEl() {
  return document.getElementById('tkViews');
}
function vpIsOpen() {
  var b = vpEl();
  return !!b && (b.open || b.matches(':popover-open'));
}
function vpClose() {
  var b = vpEl();
  if (!b) return;
  if (b.open) b.close();
  else if (b.matches(':popover-open')) b.hidePopover();
}
function vpUse(pg, id, back) {
  clearTimeout(VP.t);
  VP.peek = '';
  vpClose();
  if (pageViewOf(pg.id) === id) render();
  else setPmode(pg.id, id);
  var b = document.getElementById(uiPhone() ? 'tkMenuBtn' : 'tkView');
  if (b && back) b.focus({ preventScroll: true });
}
/* shows the page in a view without choosing it; an empty id puts the page back */
function vpPeek(id) {
  clearTimeout(VP.t);
  if (id === VP.peek) return;
  VP.t = setTimeout(
    function () {
      if (id && !vpIsOpen()) return;
      VP.peek = id;
      render();
    },
    id ? VP.wait : 0,
  );
}
function vpPeeks(box, pg) {
  var at = function (t) {
    var c = t && t.closest && t.closest('.tk-vpcard');
    return c && c.dataset.mode !== pageViewOf(pg.id) ? c.dataset.mode : '';
  };
  box.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'mouse') vpPeek(at(e.target));
  });
  box.addEventListener('pointerleave', function () {
    vpPeek('');
  });
  box.addEventListener('focusin', function (e) {
    if (e.target.matches(':focus-visible')) vpPeek(at(e.target));
  });
}
/* the arrow keys go from picture to picture; up and down go to the nearest one in the next row */
function vpKeys(e) {
  /* one Escape closes the gallery, even with words in the box, which the browser would clear first */
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    return vpClose();
  }
  var cards = [].slice.call(e.currentTarget.querySelectorAll('.tk-vpcard')),
    i = cards.indexOf(document.activeElement),
    to = null;
  if (i < 0) {
    if (e.key === 'ArrowDown') to = cards[0];
    if (e.key === 'Enter' && VP.q.trim()) {
      e.preventDefault();
      if (cards[0]) cards[0].click();
      return;
    }
  } else if (e.key === 'ArrowRight') to = cards[i + 1];
  else if (e.key === 'ArrowLeft') to = cards[i - 1];
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    var down = e.key === 'ArrowDown',
      me = cards[i].getBoundingClientRect(),
      best = Infinity;
    cards.forEach(function (c) {
      var r = c.getBoundingClientRect(),
        dy = down ? r.top - me.top : me.top - r.top,
        far = dy * 10 + Math.abs(r.left - me.left);
      if (dy > 4 && far < best) {
        best = far;
        to = c;
      }
    });
    if (!to && !down) to = e.currentTarget.querySelector('input');
  } else return;
  if (!to) return;
  e.preventDefault();
  to.focus();
}
function vpOpen(pg) {
  var old = vpEl();
  if (old) old.remove();
  VP.q = '';
  VP.D = vpData(pg);
  var phone = uiPhone(),
    q = h('input', {
      type: 'search',
      id: 'tkViewQ',
      placeholder: 'What do you want to see?',
      'aria-label': 'What do you want to see?',
    }),
    list = h('div', { class: 'tk-vplist' }),
    inside = [
      phone ? h('div', { class: 'tk-grab', 'aria-hidden': 'true' }) : null,
      h('div', { class: 'tk-vpq' }, q),
      list,
      vpFoot(pg),
    ],
    box;
  if (phone) {
    box = uiSheet('tkViews', 'Views of this page');
    add(box, inside);
  } else {
    box = h('div', { id: 'tkViews', popover: 'auto', role: 'dialog', 'aria-label': 'Views of this page' }, inside);
    document.body.append(box);
  }
  q.addEventListener('input', function () {
    VP.q = q.value;
    vpPeek('');
    vpFill(pg, list);
  });
  box.addEventListener('keydown', vpKeys);
  /* closing without a choice puts the page back */
  box.addEventListener(phone ? 'close' : 'toggle', function (e) {
    if (e.newState === 'open') return;
    clearTimeout(VP.t);
    var was = VP.peek;
    VP.peek = '';
    if (was) render();
    else if (!phone) uiTop();
  });
  vpFill(pg, list);
  if (phone) box.showModal();
  else {
    var b = document.getElementById('tkView').getBoundingClientRect();
    box.style.left = Math.round(Math.max(8, Math.min(b.left, window.innerWidth - 16 - 560 * uiScale()))) + 'px';
    vpPeeks(box, pg);
    box.showPopover();
    uiTop();
  }
  if (!phone) q.focus();
}
