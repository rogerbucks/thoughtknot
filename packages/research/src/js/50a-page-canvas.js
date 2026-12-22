/* ---------- page canvas: a page's whiteboard is one board ----------
   In Whiteboard mode the page's first board fills the page. The page's other containers and its sub-pages sit on
   that board as cards, next to its notes, links, pictures and drawings. Drag a card's title bar to move it, drag an
   edge to resize it, double-click it (or press Enter) to open it. Each card shows its container in its chosen view,
   or its sub-page as a card, whiteboard, outline, slides or graph, editable in place. A card's place is a boardels
   record (type 'card') for that page. A card nobody has moved yet takes a place on a grid below the board's notes.
   A page with no board keeps the stacked layout and offers to make one. */
MINW.card = 180;
MINH.card = 90;
var PCARD = { w: 520, h: 360, sw: 260, sh: 150, gap: 32, right: 1240, head: 30 };
var PCBUSY = 0;
function pcHome(pg) {
  if (!pg) return null;
  return (
    (pg.containers || []).map(cById).filter(function (c) {
      return c && c.kind === 'board' && !pHidden(pg.id, c.id) && viewOf(pg, c) === 'board';
    })[0] || null
  );
}
function pcNow() {
  if (S.view !== 'pages' || !T || !S.page || S.fc) return null;
  var pg = pageById(S.page);
  if (!pg || pmodeOf(pg.id) !== 'whiteboard') return null;
  var c = pcHome(pg);
  return c ? { pg: pg, cid: c.id } : null;
}
function pcOn(c) {
  var v = pcNow();
  return v && !PCBUSY && c && c.cid === v.cid ? v : null;
}
function pcId(pid, k, id) {
  return 'pc~' + pid + '~' + k + '~' + id;
}
function pcParse(id) {
  var m = /^pc~([^~]+)~([cp])~(.+)$/.exec(String(id || ''));
  return m ? { pid: m[1], k: m[2], id: m[3] } : null;
}
function pcRec(pid, k, id) {
  return EL.find(function (e) {
    return e.type === 'card' && e.page === pid && e.refK === k && e.refId === id;
  });
}
function pcRefs(pg, home) {
  var cs = (pg.containers || [])
    .filter(function (cid) {
      return cid !== home && cById(cid) && !pHidden(pg.id, cid);
    })
    .map(function (cid) {
      return { k: 'c', id: cid };
    });
  return cs.concat(
    kidsOf(pg.id).map(function (k) {
      return { k: 'p', id: k.id };
    }),
  );
}
function pcSize(pg, r) {
  return r.k === 'p' && subFmt(pg.id, r.id) === 'card' ? { w: PCARD.sw, h: PCARD.sh } : { w: PCARD.w, h: PCARD.h };
}
var _pcAllBoxes = allBoxes;
/* every card on this page's board, saved or on the default grid below the other boxes */
function pcLayout(v, c) {
  c = c || { cid: v.cid, filter: {} };
  var y0 = 24;
  _pcAllBoxes(null, c).forEach(function (b) {
    y0 = Math.max(y0, b.y + b.h + 48);
  });
  var x = 24,
    y = y0,
    rowH = 0;
  return pcRefs(v.pg, v.cid).map(function (r) {
    var rec = pcRec(v.pg.id, r.k, r.id),
      d = pcSize(v.pg, r),
      o = { id: pcId(v.pg.id, r.k, r.id), k: r.k, ref: r.id, rec: rec };
    if (rec)
      return {
        x: rec.x || 0,
        y: rec.y || 0,
        w: Math.max(MINW.card, rec.w || d.w),
        h: Math.max(MINH.card, rec.h || d.h),
        kind: 'card',
        o: o,
      };
    if (x > 24 && x + d.w > PCARD.right) {
      x = 24;
      y += rowH + PCARD.gap;
      rowH = 0;
    }
    var b = { x: x, y: y, w: d.w, h: d.h, kind: 'card', o: o };
    x += d.w + PCARD.gap;
    rowH = Math.max(rowH, d.h);
    return b;
  });
}
function pcBox(id, c) {
  var q = pcParse(id),
    v = pcNow();
  if (!q || !v || q.pid !== v.pg.id) return null;
  return (
    pcLayout(v, c && c.cid === v.cid ? c : null).find(function (b) {
      return b.o.id === id;
    }) || null
  );
}
function pcName(q) {
  var x = q.k === 'p' ? pageById(q.id) : cById(q.id);
  return x ? x.name : '';
}
/* moving or resizing saves the card's place; the first move creates its record */
function pcSave(id, f) {
  var q = pcParse(id);
  if (!q) return Promise.resolve();
  var rec = pcRec(q.pid, q.k, q.id),
    b = pcBox(id);
  Object.keys(f).forEach(function (k) {
    f[k] = Math.round(f[k]);
  });
  if (rec) return patch('boardels', rec.id, f);
  var v = pcNow();
  if (!v || !b) return Promise.resolve();
  var o = Object.assign(
    {
      topic: T.id,
      type: 'card',
      container: v.cid,
      page: q.pid,
      refK: q.k,
      refId: q.id,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      uid: S.me || '',
      by: 'you',
      createdAt: now(),
    },
    f,
  );
  return put('boardels', uid(), o);
}
function pcOpen(id) {
  var q = pcParse(id);
  if (!q) return;
  if (q.k === 'c') {
    focusOn(q.id);
    return;
  }
  S.page = q.id;
  S.fc = '';
  S.sel = '';
  render();
  window.scrollTo(0, 0);
}
function pcViewSel(c, pg) {
  var sel = h(
    'select',
    { class: 'small', 'aria-label': 'Show ' + c.name + ' as' },
    viewsFor(c).map(function (v) {
      return h('option', { value: v, text: 'Show as: ' + VIEWKINDS[v] });
    }),
  );
  sel.value = viewOf(pg, c);
  sel.addEventListener('change', function () {
    var vs = Object.assign({}, pg.views || {});
    vs[c.id] = sel.value;
    patch('pages', pg.id, { views: vs }).catch(handleErr);
  });
  return sel;
}
function pcMore(c, pg) {
  modal(
    c.name,
    h(
      'div',
      { class: 'frow' },
      btn('Export', function () {
        dlg.close();
        exportDialog({ kind: 'container', id: c.id });
      }),
      btn('Comments (' + cmFor(c.id).length + ')', function () {
        modal(c.name, commentsUI(c.id, 'section "' + c.name + '"'));
      }),
      c.builtin
        ? null
        : btn('Edit', function () {
            dlg.close();
            cForm(c);
          }),
      btn('Hide for me', function () {
        dlg.close();
        savePview(pg.id, { hidden: toggleIn(pview(pg.id).hidden, c.id) });
      }),
      btn(
        'Remove from page',
        function () {
          dlg.close();
          hideBlock(pg, c.id);
        },
        'danger',
      ),
    ),
  );
}
function pcBody(q, pg) {
  var bar = h('div', { class: 'row pcbar' }),
    body;
  if (q.k === 'c') {
    var c = cById(q.id);
    bar.append(
      pcViewSel(c, pg),
      h('button', {
        type: 'button',
        class: 'btn small',
        text: 'Open',
        onclick: function () {
          focusOn(c.id);
        },
      }),
      h('button', {
        type: 'button',
        class: 'btn small ghost',
        text: 'More\u2026',
        'aria-label': 'More for ' + c.name,
        onclick: function () {
          pcMore(c, pg);
        },
      }),
    );
    body = renderView(c, viewOf(pg, c));
  } else {
    var k = pageById(q.id),
      fmt = subFmt(pg.id, k.id),
      sel = h(
        'select',
        { class: 'small', 'aria-label': 'Show ' + k.name + ' here as' },
        SUBFMTS.map(function (f) {
          return h('option', { value: f[0], text: 'Show as: ' + f[1] });
        }),
      );
    sel.value = fmt;
    sel.addEventListener('change', function () {
      setSubFmt(pg.id, k.id, sel.value);
    });
    var its = Object.keys(pageItemIds(k, false)).length,
      ks = kidsOf(k.id).length;
    bar.append(
      sel,
      h('button', {
        type: 'button',
        class: 'btn small',
        text: 'Open',
        onclick: function () {
          pcOpen(pcId(pg.id, 'p', k.id));
        },
      }),
      h('button', {
        type: 'button',
        class: 'btn small ghost',
        text: 'Rename',
        'aria-label': 'Rename ' + k.name,
        onclick: function () {
          pageForm(k);
        },
      }),
      h('button', {
        type: 'button',
        class: 'btn small ghost',
        text: 'Move up',
        'aria-label': 'Move ' + k.name + ' up a level',
        onclick: function () {
          reparent(k, pg.parent || '', '"' + k.name + '" moved up a level.');
        },
      }),
    );
    body = h(
      'div',
      null,
      h('div', {
        class: 'small mute',
        text: [
          'Sub-page',
          nOf((k.containers || []).length, 'container', 'containers'),
          nOf(its, 'item', 'items'),
          ks ? nOf(ks, 'sub-page', 'sub-pages') : '',
        ]
          .filter(Boolean)
          .join(', '),
      }),
      subBody(k, fmt),
    );
  }
  return h('div', { class: 'pcbody' }, bar, body);
}
function pcG(b, pg) {
  var o = b.o,
    q = { k: o.k, id: o.ref },
    name = pcName(q),
    what = o.k === 'p' ? 'Sub-page' : 'Section',
    fo = s('foreignObject', { x: 0, y: PCARD.head, width: b.w, height: Math.max(0, b.h - PCARD.head) });
  PCBUSY++;
  try {
    fo.append(pcBody(q, pg));
  } finally {
    PCBUSY--;
  }
  var g = s(
    'g',
    {
      class: 'pcard drag' + (o.k === 'p' ? ' pcpage' : '') + (S.sel === o.id ? ' sel' : ''),
      'data-id': o.id,
      transform: 'translate(' + b.x + ' ' + b.y + ')',
      tabindex: '0',
      role: 'group',
      'aria-label': what + ' ' + name + '. Drag the title to move. Double-click the title or press Enter to open.',
    },
    s('rect', { class: 'pcbg', x: 0, y: 0, width: b.w, height: b.h, rx: 10 }),
    s('rect', { class: 'pchead', x: 1, y: 1, width: Math.max(0, b.w - 2), height: PCARD.head - 1, rx: 9 }),
    s(
      'text',
      { class: 'pctitle', x: 12, y: 20, 'font-size': 13, 'font-weight': 600 },
      truncPx((o.k === 'p' ? '\u25a4 ' : '') + name, b.w - 24, 13, true),
    ),
    s('title', null, what + ' ' + name + '. Double-click the title or press Enter to open.'),
    fo,
    edgeHandles(b.w, b.h, 'card'),
  );
  g.addEventListener('keydown', function (e) {
    if (e.target === g && e.key === 'Enter') {
      e.preventDefault();
      pcOpen(o.id);
    }
  });
  return g;
}
function pcDraw(svg, v, c) {
  var bs = pcLayout(v, c);
  svg.setAttribute('role', 'group');
  svg.setAttribute(
    'aria-label',
    'Canvas for page ' +
      v.pg.name +
      ': notes, links and cards. Double-click empty space to add a note. Drag anything to move it.',
  );
  if (!bs.length) return;
  var ref = svg.querySelector(':scope>.drag') || svg.lastChild;
  bs.forEach(function (b) {
    svg.insertBefore(pcG(b, v.pg), ref);
  });
  var vb = (svg.getAttribute('viewBox') || '0 0 900 520').split(' ').map(Number);
  if (S.fit) {
    var x0 = vb[0],
      y0 = vb[1],
      x1 = vb[0] + vb[2],
      y1 = vb[1] + vb[3] - 124;
    bs.forEach(function (b) {
      x0 = Math.min(x0, b.x - 16);
      y0 = Math.min(y0, b.y - 16);
      x1 = Math.max(x1, b.x + b.w + 16);
      y1 = Math.max(y1, b.y + b.h + 16);
    });
    x0 = Math.max(0, x0);
    y0 = Math.max(0, y0);
    svg.setAttribute('viewBox', x0 + ' ' + y0 + ' ' + Math.max(380, x1 - x0) + ' ' + (y1 - y0 + 140));
    return;
  }
  var W = +svg.getAttribute('width') || vb[2],
    H = +svg.getAttribute('height') || vb[3];
  bs.forEach(function (b) {
    W = Math.max(W, b.x + b.w + 120);
    H = Math.max(H, b.y + b.h + 120);
  });
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
}
/* ---------- hooks into the board ---------- */
var _pcBoxOf = boxOf;
boxOf = function (id, c) {
  return pcParse(id) ? pcBox(id, c) : _pcBoxOf(id, c);
};
allBoxes = function (except, c) {
  var out = _pcAllBoxes(except, c),
    v = pcOn(c);
  if (v)
    pcLayout(v, c).forEach(function (b) {
      if (b.o.id !== except) out.push(b);
    });
  return out;
};
var _pcBoardSvg = boardSvg;
boardSvg = function (c) {
  c = c || MAIN;
  var st = _pcBoardSvg(c),
    v = pcOn(c),
    svg = v && st.querySelector('svg.board');
  if (svg) pcDraw(svg, v, c);
  return st;
};
var _pcClick = clickBox;
clickBox = function (id, c) {
  if (!pcParse(id)) return _pcClick(id, c);
  if (S.connect) {
    toast('Cards cannot be linked yet. Link the notes inside them instead.');
    return;
  }
  S.sel = id;
  render();
  if (!S.pcTip) {
    S.pcTip = 1;
    toast('Double-click a card\u2019s title, or press Enter, to open it.');
  }
};
var _pcInline = inlineEdit;
inlineEdit = function (svg, id, c) {
  if (pcParse(id)) return pcOpen(id);
  return _pcInline(svg, id, c);
};
var _pcMove = moveBox;
moveBox = function (id, kind, x, y, c) {
  if (pcParse(id)) return pcSave(id, { x: x, y: y });
  return _pcMove(id, kind, x, y, c);
};
var _pcResize = resizeTo;
resizeTo = function (id, c, r, edge) {
  if (pcParse(id)) return pcSave(id, { x: r.x, y: r.y, w: r.w, h: r.h });
  return _pcResize.apply(this, arguments);
};
var _pcFit = fitBox;
fitBox = function (id, c) {
  var q = pcParse(id);
  if (!q) return _pcFit.apply(this, arguments);
  var v = pcNow();
  if (!v) return;
  var d = pcSize(v.pg, q);
  return pcSave(id, { w: d.w, h: d.h }).catch(handleErr);
};
var _pcCopy = copyBox;
copyBox = function (b, x, y, c) {
  if (b && b.kind === 'card') {
    toast('Cards cannot be copied. Show the section on another page instead.');
    return Promise.resolve();
  }
  return _pcCopy.apply(this, arguments);
};
var _pcRegroup = regroup;
regroup = function (id) {
  if (pcParse(id)) return;
  return _pcRegroup.apply(this, arguments);
};
var _pcState = boardState;
boardState = function () {
  var st = _pcState();
  st.cards = EL.filter(function (e) {
    return e.type === 'card';
  }).map(function (e) {
    var p = pageById(e.page);
    return {
      page: p ? p.name : '',
      kind: e.refK === 'p' ? 'sub-page' : 'container',
      name: pcName({ k: e.refK, id: e.refId }),
      x: e.x,
      y: e.y,
      w: e.w,
      h: e.h,
    };
  });
  return st;
};
/* ---------- the page: one canvas instead of stacked blocks ---------- */
function pcMakeBoard(pg) {
  var cid = uid(),
    was = (pg.containers || []).slice();
  return put('containers', cid, { topic: T.id, name: pg.name + ' canvas', kind: 'board', filter: {}, createdAt: now() })
    .then(function () {
      return patch('pages', pg.id, { containers: [cid].concat(was) });
    })
    .then(function () {
      toastUndo('Made a canvas for "' + pg.name + '".', function () {
        return patch('pages', pg.id, { containers: was }).then(function () {
          return del('containers', cid);
        });
      });
    })
    .catch(handleErr);
}
function pcAddRow(pg, home) {
  var hv = pcViewSel(home, pg);
  hv.setAttribute('aria-label', 'Show as');
  hv.title = "Show this page's canvas as a canvas, table, list, outline or graph";
  var others = PG.filter(function (p) {
    return p.id !== pg.id && (p.parent || '') !== pg.id && !pageUnder(pg.id, p.id);
  });
  var sel = others.length
    ? h(
        'select',
        { 'aria-label': 'Add an existing page here as a sub-page' },
        h('option', { value: '', text: 'Add an existing page here\u2026' }),
        others.map(function (p) {
          return h('option', { value: p.id, text: p.name });
        }),
      )
    : null;
  if (sel)
    sel.addEventListener('change', function () {
      var p = pageById(sel.value);
      if (p) reparent(p, pg.id, '"' + p.name + '" is now a sub-page of "' + pg.name + '".');
    });
  return h(
    'div',
    { class: 'row pcadd' },
    hv,
    h('button', {
      type: 'button',
      class: 'btn small ghost',
      text: 'More\u2026',
      'aria-label': 'More for ' + home.name,
      onclick: function () {
        pcMore(home, pg);
      },
    }),
    h('span', { class: 'sp' }),
    h('button', {
      type: 'button',
      class: 'btn small',
      text: '+ New sub-page',
      onclick: function () {
        S.page = pg.id;
        pageForm();
      },
    }),
    sel,
  );
}
(function () {
  var vP = VIEWS.pages;
  VIEWS.pages = function () {
    var v = pcNow(),
      root;
    PCBUSY++;
    try {
      root = vP();
    } finally {
      PCBUSY--;
    }
    if (!v) {
      var pg = T && S.page && !S.fc && pageById(S.page);
      if (pg && pmodeOf(pg.id) === 'whiteboard' && S.view === 'pages') {
        var bar = [].slice.call(root.children).find(function (x) {
          return x.classList && x.classList.contains('row') && x.querySelector('h2');
        });
        if (bar)
          bar.append(
            h('button', {
              type: 'button',
              class: 'btn small ghost pcoffer',
              text: 'Make a canvas',
              title: 'This page has no canvas, so its parts show one after another. Make one to lay them out as cards.',
              onclick: function () {
                pcMakeBoard(pg);
              },
            }),
          );
      }
      return root;
    }
    [].slice.call(root.children).forEach(function (x) {
      if (x.tagName !== 'SECTION') return;
      if (x.getAttribute('data-ctx') === 'container' || x.classList.contains('subpgsec')) x.remove();
    });
    var home = cById(v.cid),
      cv = h(
        'section',
        { class: 'card pcanvas', 'data-ctx': 'container', 'data-id': home.id, 'data-page': v.pg.id },
        pcAddRow(v.pg, home),
        renderView(home, 'board'),
      );
    root.append(cv);
    return root;
  };
})();
