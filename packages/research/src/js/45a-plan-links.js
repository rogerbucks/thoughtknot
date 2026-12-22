/* ---------- a card and what it is about (spec/06) ----------
 A .Plan card attached to an element opens that element, and the element opens the card. This works from a Kanban, from
 the .Plan view, from the element's row and from its panel. It works when the card is done, and when several elements
 share one card.
 Elements share a card when they are of one kind and each "is part of" the one the card is attached to. So ten points
 of feedback can lead to one card. Nothing here is stored: it is read from the card's place and the links. */
var PLK = { rels: null, up: {}, down: {}, flash: '', seen: '' };
/* the links between elements of one kind, both ways, built once for each set of relationships */
function plkIndex() {
  if (PLK.rels === R && PLK.items === I) return PLK;
  PLK.rels = R;
  PLK.items = I;
  PLK.up = {};
  PLK.down = {};
  R.forEach(function (r) {
    var l = String(r.label || '').toLowerCase(),
      part = l === 'is part of' ? r.from : l === 'contains' ? r.to : '',
      whole = part === r.from ? r.to : r.from,
      a = part && itemById(part),
      b = part && itemById(whole);
    if (!a || !b || a.kind !== b.kind) return;
    (PLK.up[part] = PLK.up[part] || []).push(whole);
    (PLK.down[whole] = PLK.down[whole] || []).push(part);
  });
  return PLK;
}
function plkOnEl(a) {
  return !!a && (a.k === 'el' || a.k === 'row');
}
/* every element a card is about: the one it is attached to first, then those that share it */
function planAbout(r) {
  if (!plkOnEl(r.at)) return [];
  return [r.at.id].concat(plkIndex().down[r.at.id] || []).filter(function (id, i, all) {
    return all.indexOf(id) === i && elLabel(id) !== '(removed element)';
  });
}
/* a shared card covers each element that shares it, so every badge, count and panel includes it */
var plkCovers = covers;
covers = function (a, pl) {
  if (plkCovers.apply(this, arguments)) return true;
  if (!plkOnEl(a) || !plkOnEl(pl)) return false;
  return (plkIndex().up[pl.id] || []).indexOf(a.id) >= 0;
};
function planDoneAt(pl) {
  return plkOnEl(pl)
    ? plansAt(pl, true).filter(function (r) {
        return !planOpen(r);
      })
    : [];
}

/* ---------- opening one from the other ---------- */
/* the page to show, and the thing on it to point at once it is drawn */
function plkGo(pid, id, view) {
  PLK.flash = id;
  PLK.seen = '';
  if (dlg.open) dlg.close();
  if (view && pageViewOf(pid) !== view) setPageViewOf(pid, view);
  openPage(pid);
}
function plkPage(test) {
  var here = pageById(S.page),
    has = function (p) {
      return (p.containers || []).some(function (cid) {
        var c = cById(cid);
        return c && !pHidden(p.id, cid) && test(c);
      });
    };
  return here && has(here) ? here : pageOrder().find(has);
}
/* an element opens on the page whose table or list shows it, or else on its canvas */
function planGoEl(id) {
  var pg =
    itemById(id) &&
    plkPage(function (c) {
      return (
        c.kind !== 'board' &&
        c.kind !== 'kanban' &&
        elemsOf(c).items.some(function (i) {
          return i.id === id;
        })
      );
    });
  if (pg) return plkGo(pg.id, id);
  if (dlg.open) dlg.close();
  openTarget(id);
}
/* a card opens on the Kanban that shows it, or else in its own form */
function planGoCard(r) {
  var pg = plkPage(function (c) {
    return c.kind === 'kanban';
  });
  if (!pg) return planForm(r);
  plkGo(pg.id, r.id, pageViewOf(pg.id) === 'whiteboard' ? '' : 'kanban');
}
/* the row, card or line that shows an element or a card */
function plkFind(id) {
  var q = CSS.escape(id),
    row = document.querySelector('#view [data-plrow="' + q + '"]');
  return (
    (row && row.closest('tr,li')) ||
    document.querySelector(
      '#view .kcard[data-id="' +
        q +
        '"], #view .kbcCard[data-id="' +
        q +
        '"], #view li[data-id="' +
        q +
        '"], #view .olItem[data-id="' +
        q +
        '"]',
    )
  );
}
/* the mark and the focus stay until the next click or key, so a redraw or a closing dialog cannot lose them */
function plkFlash() {
  var el = PLK.flash && plkFind(PLK.flash);
  if (!el || (el.classList.contains('plflash') && el === document.activeElement)) return;
  el.classList.add('plflash');
  if (!dlg.open) {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  }
  if (PLK.seen === PLK.flash) return;
  PLK.seen = PLK.flash;
  el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: motionStill() ? 'auto' : 'smooth' });
}
function plkUnflash() {
  if (!PLK.flash) return;
  PLK.flash = PLK.seen = '';
  document.querySelectorAll('.plflash').forEach(function (el) {
    el.classList.remove('plflash');
  });
}
document.addEventListener('pointerdown', plkUnflash, true);
document.addEventListener('keydown', plkUnflash, true);

/* ---------- what each side shows ---------- */
/* "From" on a card: the element it is about, or how many share it */
function planFrom(r) {
  var ids = planAbout(r);
  if (!ids.length) return null;
  var one = ids.length === 1,
    say = one ? elLabel(ids[0]) : ids.length + ' elements';
  return h(
    'div',
    { class: 'small plfrom' },
    h('button', {
      type: 'button',
      class: 'linkish',
      'aria-label': 'Open what this card is about: ' + say,
      text: '\u21a9 ' + (one ? trunc(say, 60) : say),
      onclick: function (e) {
        e.stopPropagation();
        if (one) planGoEl(ids[0]);
        else planAboutDialog(r);
      },
    }),
  );
}
function planAboutDialog(r) {
  var ids = planAbout(r);
  modal(
    'About this card',
    h(
      'div',
      { class: 'stack' },
      h('p', null, h('b', { text: r.action }), ' is about these ' + ids.length + ' elements.'),
      h(
        'ul',
        { class: 'navl plabout' },
        ids.map(function (id) {
          return h(
            'li',
            null,
            h('button', {
              type: 'button',
              class: 'linkish',
              text: elLabel(id),
              onclick: function () {
                planGoEl(id);
              },
            }),
          );
        }),
      ),
    ),
  );
}
/* one done card on the element's side */
function planDoneRow(r) {
  return h(
    'li',
    { class: 'pldone' },
    h('span', { class: 'pill ok', text: 'Done' }),
    ' ',
    h('span', { text: r.action }),
    h(
      'div',
      { class: 'acts' },
      btn('Open card', function () {
        planGoCard(r);
      }),
    ),
  );
}
(function () {
  var here = planHere,
    badge = planBadge,
    acts = rowActs,
    body = cBody,
    canvasCard = kbcCard,
    drawn = draw,
    where = whereCell;
  planHere = function (pl, rows) {
    rows = rows || plansAt(pl);
    var el = here.call(this, pl, rows),
      done = planDoneAt(pl);
    [].forEach.call(el.querySelectorAll('.acts'), function (a, i) {
      a.prepend(
        btn('Open card', function () {
          planGoCard(rows[i]);
        }),
      );
    });
    if (!done.length) return el;
    var list = h('ul', { class: 'navl planhere' }, done.map(planDoneRow));
    return rows.length ? h('div', null, el, list) : list;
  };
  /* with nothing open, a done card still shows, so the way to it stays */
  planBadge = function (pl) {
    var b = badge.apply(this, arguments),
      n = b ? 0 : planDoneAt(pl).length;
    if (!n) return b;
    return h('button', {
      type: 'button',
      class: 'pbd done',
      title: n + ' done .Plan card' + (n === 1 ? '' : 's') + ' here. Click to see.',
      'aria-label': n + ' done .Plan card' + (n === 1 ? '' : 's') + ' at ' + placeTitle(pl),
      text: '\u2611 ' + n,
      onclick: function (e) {
        e.preventDefault();
        e.stopPropagation();
        placeDialog(pl);
      },
    });
  };
  rowActs = function (c, vis, r) {
    var a = acts.apply(this, arguments);
    if (a) a.setAttribute('data-plrow', r.id);
    return a;
  };
  cBody = function () {
    var el = body.apply(this, arguments);
    if (el && el.querySelectorAll)
      el.querySelectorAll('.kcard[data-id]').forEach(function (k) {
        var r = recNow('plans', k.getAttribute('data-id')),
          f = r && planFrom(r);
        if (f) k.querySelector('.acts').before(f);
      });
    return el;
  };
  kbcCard = function (pg, r) {
    var el = canvasCard.apply(this, arguments),
      f = planFrom(r);
    if (f) {
      f.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
      });
      el.append(f);
    }
    return el;
  };
  whereCell = function (r) {
    var c = where.apply(this, arguments);
    if (planAbout(r).length < 2) return c;
    return h('div', null, c, planFrom(r));
  };
  draw = function () {
    var out = drawn.apply(this, arguments);
    /* at once, so no redraw shows without the mark, and again for a view that fills in a frame later */
    if (PLK.flash) {
      plkFlash();
      requestAnimationFrame(plkFlash);
    }
    return out;
  };
})();
