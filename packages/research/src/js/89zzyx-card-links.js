/* Canvas, links to the cards of sections and sub-pages (spec/40). A link keeps the id of the section or the page itself,
   not of its card. So it is still right when the section shows on another page, or in another way. */

/* ---------- which section or page a card stands for ---------- */

/* What a link stores for a box. For a card, its section or page. For any other box, the box. */
function cdlEnd(id) {
  var q = pcParse(id);
  return q ? q.id : id;
}
/* the card on this canvas that shows a section or a page, or '' */
function cdlCard(id, c) {
  var v = pcOn(c),
    r =
      v &&
      pcRefs(v.pg, v.cid).find(function (x) {
        return x.id === id;
      });
  return r ? pcId(v.pg.id, r.k, r.id) : '';
}
/* the box of a section or a page, for boxOf (50a), which asks once nothing else has this id */
function cdlBox(id, c) {
  var card = cdlCard(id, c);
  return card ? boxOf(card, c) : null;
}
/* the id that a drag uses for a link's end */
function cdlDrawn(id, c) {
  return cdlCard(id, c) || id;
}
function cdlName(id) {
  var s = cById(id),
    p = s ? null : pageById(id);
  return s ? 'the section "' + s.name + '"' : p ? 'the page "' + p.name + '"' : '';
}
/* every link to or from a section or a page */
function cdlLinks(id) {
  return EL.filter(function (e) {
    return e.type === 'link' && (e.from === id || e.to === id);
  });
}

/* ---------- drawing ---------- */
/* a line that can be clicked, opened and reached with Tab */
function cdlLine(e, a, b, c) {
  var g = edgeEl(a, b, e.label, 'dot' + (S.sel === 'l:' + e.id ? ' sel' : '') + cvHeads(e), 'l:' + e.id);
  g.setAttribute('tabindex', '0');
  g.setAttribute('role', 'button');
  g.setAttribute('aria-label', 'Link' + (e.label ? ' ' + e.label : '') + ': press Enter to edit or split');
  g.addEventListener('click', function (ev) {
    ev.stopPropagation();
    S.sel = 'l:' + e.id;
    render();
  });
  g.addEventListener('dblclick', function (ev) {
    ev.stopPropagation();
    edgeEdit(e.id, c);
  });
  g.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    edgeEdit(e.id, c);
  });
  return g;
}
/* the links with a card at either end. The other end has to show here too. */
function cdlDraw(svg, c) {
  var v = pcOn(c),
    lines = svg.querySelectorAll(':scope>g')[1],
    card = {},
    here = {};
  if (!v || !lines) return;
  pcRefs(v.pg, v.cid).forEach(function (r) {
    card[r.id] = here[r.id] = 1;
  });
  var list = EL.filter(function (e) {
    return e.type === 'link' && (card[e.from] || card[e.to]);
  });
  if (!list.length) return;
  itemsIn(c).forEach(function (i) {
    here[i.id] = 1;
  });
  EL.forEach(function (e) {
    if (noteOn(e, c) || (isImg(e) && inC(e, c))) here[e.id] = 1;
  });
  list.forEach(function (e) {
    if (!here[e.from] || !here[e.to] || bHidden(c, e.from) || bHidden(c, e.to)) return;
    var a = boxOf(e.from, c),
      b = boxOf(e.to, c);
    if (a && b) lines.append(cdlLine(e, a, b, c));
  });
}

/* ---------- hooks ---------- */
gw.cascade('pages', function (id) {
  return cdlLinks(id).map(function (e) {
    return ['boardels', e.id];
  });
});
gw.cascade('containers', function (id) {
  return cdlLinks(id).map(function (e) {
    return ['boardels', e.id];
  });
});
(function () {
  var board = boardSvg;
  boardSvg = function (c) {
    var st = board.apply(this, arguments),
      svg = st && st.querySelector && st.querySelector('svg.board');
    if (svg) cdlDraw(svg, c || MAIN);
    return st;
  };
  var form = connectForm;
  connectForm = function (a, b, c) {
    return form.call(this, cdlEnd(a), cdlEnd(b), c);
  };
  var many = cvLinkMany;
  cvLinkMany = function (ids, c) {
    return many.call(this, ids.map(cdlEnd), c);
  };
  var end = linkEnd;
  linkEnd = function (id) {
    return cdlName(id) || end.apply(this, arguments);
  };
  /* what a card offers: it has no colours or words of its own */
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      q = pcParse(id),
      pg = q && pageById(q.pid);
    if (!pg) return A;
    A.edit = uiAct('details', 'Open', function () {
      uiMenuClose();
      pcOpen(id);
    });
    A.comment = uiAct('comment', 'Comment', function () {
      uiMenuClose();
      modal(pcName(q), commentsUI(q.id, cdlName(q.id).slice(4)));
    });
    A.details = A.ask = A.tags = null;
    if (q.k === 'c')
      A.del = uiAct('delete', offLabel(), function () {
        uiMenuClose();
        hideBlock(pg, q.id);
      });
    return A;
  };
})();
