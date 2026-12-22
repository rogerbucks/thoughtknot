/* ---------- Kanban as a view, and its cards on the canvas (spec/06) ----------
 Kanban is a page view of its own. It shows Kanban sections as columns.
 On Canvas, a Kanban section shows its cards as boxes you can move anywhere. A box's place is a layout record of
 that page, so moving it never changes the card's stage, order or trust status. Drag a box, or focus it and use
 the arrow keys. Each move has Undo.
 A page with no view chosen opens as Kanban when its first section is a Kanban, as it did before. */
var KBC = { w: 200, h: 96, gapX: 24, gapY: 16, step: 16 };
LYT.kinds.plans = 1;
gw.cascade('plans', function (id) {
  return lytPairs(layoutsOf(id));
});

/* the page's Kanban sections, in page order */
function kbcShown(pg) {
  return (pg.containers || [])
    .filter(function (cid) {
      return !pHidden(pg.id, cid);
    })
    .map(cById)
    .filter(Boolean);
}
function kbcSections(pg) {
  return kbcShown(pg).filter(function (c) {
    return c.kind === 'kanban';
  });
}
regView('kanban', {
  label: 'Kanban',
  scope: 'page',
  rank: 15,
  group: 'Plan',
  about: 'Cards in columns by stage',
  words: 'board stages backlog columns cards',
  lack: 'This page has no Kanban section yet.',
  fits: function (pid) {
    var pg = pageById(pid);
    return { ok: !!pg && kbcSections(pg).length > 0, missing: ['a Kanban section'] };
  },
  /* every section of the page, each as it is set to show; Kanban sections as columns */
  render: function (sc, pg) {
    return h(
      'div',
      { class: 'stack' },
      kbcShown(pg).map(function (c) {
        return h(
          'section',
          { class: 'card', 'data-ctx': 'container', 'data-id': c.id, 'data-page': pg.id },
          h('h3', { text: c.name }),
          renderView(c, c.kind === 'kanban' ? 'kanban' : viewOf(pg, c)),
        );
      }),
    );
  },
});
/* the person's own choice first, then the page's own view, then Kanban when it leads the page */
var kbcViewOf = pageViewOf;
pageViewOf = function (pid) {
  var pg = pageById(pid);
  if (pg && !viewChoices()[pid] && !pg.view) {
    var first = kbcShown(pg)[0];
    if (first && first.kind === 'kanban') return 'kanban';
  }
  return kbcViewOf.apply(this, arguments);
};

/* Choosing the first view on a Kanban-led page is a real choice, so it is kept */
var kbcSetView = setPageViewOf;
setPageViewOf = function (pid, id) {
  var r = kbcSetView.apply(this, arguments);
  if (id && pageViewOf(pid) !== id) {
    var all = viewChoices();
    all[pid] = id;
    try {
      localStorage.setItem('rb.pmode', JSON.stringify(all));
    } catch (e) {}
  }
  return r;
};

/* where a card sits on the canvas: its layout, or a grid by stage until it is moved */
function kbcPlace(pg, p, k) {
  var r = layoutOf(pg.id, 'canvas', p.id);
  if (r && typeof r.x === 'number' && typeof r.y === 'number') return { x: r.x, y: r.y };
  var col = Math.max(0, STAGES.indexOf(p.stage || 'Backlog'));
  return { x: col * (KBC.w + KBC.gapX), y: k * (KBC.h + KBC.gapY) };
}
/* one move saved as the card's layout on this page, with Undo */
function kbcSave(pg, id, x, y) {
  x = Math.max(0, Math.round(x));
  y = Math.max(0, Math.round(y));
  var lid = lytId(pg.id, 'canvas', id),
    old = layoutOf(pg.id, 'canvas', id),
    how = { by: 'you', route: 'view', why: 'Card place' },
    job = old
      ? gw.patch('layouts', lid, { x: x, y: y }, how)
      : gw.put(
          'layouts',
          lid,
          { topic: pg.topic, page: pg.id, view: 'canvas', el: { c: 'plans', id: id }, x: x, y: y, by: 'you' },
          how,
        );
  return job.then(function () {
    toastUndo('Card moved.', function () {
      var back = old ? gw.patch('layouts', lid, { x: old.x, y: old.y }, how) : gw.del('layouts', lid, how);
      return back.catch(handleErr);
    });
  });
}
function kbcCard(pg, p, at) {
  var card = h(
    'div',
    {
      class: 'kbcCard' + (focusDim(p) ? ' dim' : ''),
      tabindex: '0',
      role: 'group',
      'data-id': p.id,
      'aria-label': p.action + ', ' + (p.stage || 'Backlog') + '. Arrow keys move it.',
      style: 'left:' + at.x + 'px;top:' + at.y + 'px',
    },
    h('div', { class: 'small mute', text: (p.stage || 'Backlog') + ' \u00b7 ' + (p.pri || 'Medium') }),
    h('p', null, edField('plans', p, 'action', 'Card')),
  );
  var why = kbReason(p);
  if (why) card.append(h('p', { class: 'small kwhy', text: why }));
  card.addEventListener('keydown', function (e) {
    var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || e.target.closest('.edBox')) return;
    e.preventDefault();
    kbcSave(pg, p.id, at.x + d[0] * KBC.step, at.y + d[1] * KBC.step).catch(handleErr);
  });
  card.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || e.target.closest('.edBox')) return;
    var tap = e.target.closest('.edLine');
    e.preventDefault();
    card.setPointerCapture(e.pointerId);
    var x0 = e.clientX,
      y0 = e.clientY;
    function mv(ev) {
      card.style.transform = 'translate(' + (ev.clientX - x0) + 'px,' + (ev.clientY - y0) + 'px)';
    }
    function up(ev) {
      card.removeEventListener('pointermove', mv);
      card.removeEventListener('pointerup', up);
      card.removeEventListener('pointercancel', up);
      card.style.transform = '';
      var dx = ev.clientX - x0,
        dy = ev.clientY - y0;
      if (ev.type === 'pointerup' && Math.abs(dx) + Math.abs(dy) > 3)
        kbcSave(pg, p.id, at.x + dx, at.y + dy).catch(handleErr);
      else if (tap && ev.type === 'pointerup') tap.click();
    }
    card.addEventListener('pointermove', mv);
    card.addEventListener('pointerup', up);
    card.addEventListener('pointercancel', up);
  });
  return card;
}
/* a Kanban section on the canvas: every card as a box you can move */
function kbcCanvas(c, pg) {
  var n = {},
    w = 0,
    hh = 0;
  var cards = kbAll(c).map(function (p) {
    var st = p.stage || 'Backlog';
    n[st] = (n[st] || 0) + 1;
    var at = kbcPlace(pg, p, n[st] - 1);
    w = Math.max(w, at.x + KBC.w);
    hh = Math.max(hh, at.y + KBC.h);
    return kbcCard(pg, p, at);
  });
  if (!cards.length) return h('p', { class: 'empty', text: 'No cards yet.' });
  return h(
    'div',
    { class: 'kbcScroll', tabindex: '0', role: 'region', 'aria-label': c.name + ' cards' },
    h('div', { class: 'kbcanvas', 'data-cid': c.id, style: 'width:' + w + 'px;height:' + (hh + 24) + 'px' }, cards),
  );
}
/* On the Canvas view a Kanban section shows as free cards; the Kanban view keeps the columns. */
function kbcHere(c, view) {
  var pg = c && c.kind === 'kanban' && (view === 'kanban' || view === 'board') && pageById(S.page);
  return pg && pageViewOf(pg.id) === 'whiteboard' ? pg : null;
}
var kbcRender = renderView;
renderView = function (c, view) {
  var pg = kbcHere(c, view);
  if (pg) return kbcCanvas(c, pg);
  return kbcRender.apply(this, arguments);
};

if (window.__calls && window.__store)
  window.__kbc = {
    canvas: kbcCanvas,
    place: kbcPlace,
    save: kbcSave,
    sections: kbcSections,
    mode: function (pid) {
      return pmodeOf(pid);
    },
    setMode: function (pid, m) {
      setPmode(pid, m);
    },
  };
