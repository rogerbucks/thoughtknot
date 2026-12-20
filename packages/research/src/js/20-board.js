/* ---------- interactive board ---------- */
var NW = 190,
  NH = 56,
  TW = 190;
function wrapText(t, n, max) {
  var w = String(t || '').split(/\s+/),
    L = [],
    c = '';
  w.forEach(function (x) {
    if ((c + ' ' + x).trim().length > n) {
      if (c) L.push(c);
      c = x;
    } else c = (c + ' ' + x).trim();
  });
  if (c) L.push(c);
  if (L.length > max) {
    L = L.slice(0, max);
    L[max - 1] = trunc(L[max - 1] + ' \u2026', n);
  }
  return L;
}
function noteH(n) {
  return noteBoxH(n);
}
function lkey(id, c) {
  return c && c.cid !== 'main' ? T.id + '_' + c.cid + '_' + id : T.id + '_' + id;
}
function layOf(id, c) {
  var k = lkey(id, c);
  return LY.find(function (l) {
    return l.id === k;
  });
}
function inC(e, c) {
  return (e.container || 'main') === (c ? c.cid : 'main');
}
function itemsIn(c) {
  var f = (c && c.filter) || {};
  if (!c || c.view || c.cid === 'main' || !c.cid || f.kind || f.status)
    return I.filter(function (i) {
      return matchF(i, f);
    });
  return I.filter(function (i) {
    return (
      layOf(i.id, c) ||
      S.tmpPos[lkey(i.id, c)] ||
      (i.fromNote &&
        EL.some(function (e) {
          return e.id === i.fromNote && inC(e, c);
        }))
    );
  });
}
function matchF(i, f) {
  f = f || {};
  return (!f.kind || i.kind === f.kind) && (!f.status || (i.status || 'not checked') === f.status);
}
var MAIN = { cid: 'main', filter: {} };
function boxOf(id, c) {
  c = c || MAIN;
  var it = itemById(id);
  if (it) {
    var l = layOf(id, c) || S.tmpPos[lkey(id, c)] || { x: 24, y: 24 };
    var z = itemSize(l);
    return { x: l.x, y: l.y, w: z.w, h: z.h, kind: 'item', o: it };
  }
  var n = EL.find(function (e) {
    return e.id === id && e.type === 'note';
  });
  if (n) return { x: n.x, y: n.y, w: noteW(n), h: noteBoxH(n), kind: 'note', o: n };
  var gr = EL.find(function (e) {
    return e.id === id && e.type === 'group';
  });
  if (gr) return groupBox(gr, c);
  return null;
}
function freeSlot(taken, near) {
  var x0 = near ? near.x + near.w + 60 : 24,
    y0 = near ? near.y : 24;
  for (var r = 0; r < 60; r++)
    for (var c = 0; c < 8; c++) {
      var x = near ? x0 + c * (NW + 40) : 24 + c * (NW + 60),
        y = near ? y0 + r * (NH + 24) : 24 + r * (NH + 24);
      if (
        !taken.some(function (b) {
          return x < b.x + b.w + 20 && x + NW + 20 > b.x && y < b.y + b.h + 16 && y + NH + 16 > b.y;
        })
      )
        return { x: x, y: y };
    }
  return { x: 24, y: 24 + taken.length * 80 };
}
function allBoxes(except, c) {
  c = c || MAIN;
  var out = [];
  itemsIn(c).forEach(function (i) {
    if (i.id !== except && (layOf(i.id, c) || S.tmpPos[lkey(i.id, c)])) out.push(boxOf(i.id, c));
  });
  EL.forEach(function (e) {
    if (e.type === 'note' && e.id !== except && inC(e, c)) out.push(boxOf(e.id, c));
  });
  (S.resv[c.cid] || []).forEach(function (r) {
    if (now() - r.t < 60000) out.push(r);
  });
  return out;
}
function reserve(c, p, w, h) {
  (S.resv[c.cid] = S.resv[c.cid] || []).push({ x: p.x, y: p.y, w: w, h: h, t: now() });
}
/* every item gets a saved place once, so nothing shifts when something new arrives */
function placeItems(c) {
  itemsIn(c).forEach(function (it) {
    var k = lkey(it.id, c);
    if (layOf(it.id, c) || S.tmpPos[k]) return;
    var nn =
        it.fromNote &&
        EL.find(function (e) {
          return e.id === it.fromNote && inC(e, c);
        }),
      near = nn ? boxOf(nn.id, c) : null,
      p = freeSlot(allBoxes(it.id, c), near);
    S.tmpPos[k] = p;
    if (S.db)
      put('layout', k, { topic: T.id, item: it.id, container: c.cid, x: p.x, y: p.y, by: 'auto' }).catch(
        function () {},
      );
  });
}
function clip(b, px, py) {
  var cx = b.x + b.w / 2,
    cy = b.y + b.h / 2,
    dx = px - cx,
    dy = py - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  var sx = dx ? b.w / 2 / Math.abs(dx) : 1e9,
    sy = dy ? b.h / 2 / Math.abs(dy) : 1e9,
    k = Math.min(sx, sy);
  return { x: cx + dx * k, y: cy + dy * k };
}
function edgeEl(a, b, label, cls, id) {
  var ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    p1 = clip(a, bc.x, bc.y),
    p2 = clip(b, ac.x, ac.y);
  var g = s(
    'g',
    { class: 'bedge', 'data-id': id || '' },
    s('path', {
      class: 'edge ' + cls,
      d: 'M' + p1.x + ' ' + p1.y + ' L' + p2.x + ' ' + p2.y,
      'marker-end': 'url(#ahb)',
    }),
  );
  if (label) {
    var lx = (p1.x + p2.x) / 2,
      ly = (p1.y + p2.y) / 2,
      lw = Math.max(34, String(label).length * 6.4 + 12);
    g.append(
      s(
        'g',
        { class: 'elab' },
        s('rect', { x: lx - lw / 2, y: ly - 10, width: lw, height: 20, rx: 5 }),
        s('text', { x: lx, y: ly + 4, 'text-anchor': 'middle' }, label),
      ),
    );
  }
  return g;
}
function bev(text) {
  S.bev.push({ t: now(), text: text });
  if (S.bev.length > 40) S.bev.shift();
  queueWatch();
}
function queueWatch() {
  clearTimeout(S.wT);
  if (!S.watch || !S.sample) return;
  S.wT = setTimeout(watchRun, 4000);
}
function svgPt(svg, e) {
  var p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}
function boardSvg(c) {
  c = c || MAIN;
  placeItems(c);
  var boxes = [],
    maxX = 900,
    maxY = 520,
    inb = {};
  itemsIn(c).forEach(function (it) {
    inb[it.id] = 1;
    boxes.push(boxOf(it.id, c));
  });
  EL.forEach(function (e) {
    if (e.type === 'note' && inC(e, c)) {
      inb[e.id] = 1;
      boxes.push(boxOf(e.id, c));
    }
  });
  if (!boxes.length) maxY = 240;
  boxes.forEach(function (b) {
    maxX = Math.max(maxX, b.x + b.w + 320);
    maxY = Math.max(maxY, b.y + b.h + 220);
  });
  var vb = '0 0 ' + maxX + ' ' + maxY;
  if (S.fit && boxes.length) {
    var x0 = 1e9,
      y0 = 1e9,
      x1 = 0,
      y1 = 0;
    boxes.forEach(function (q) {
      x0 = Math.min(x0, q.x);
      y0 = Math.min(y0, q.y);
      x1 = Math.max(x1, q.x + q.w);
      y1 = Math.max(y1, q.y + q.h);
    });
    x0 = Math.max(0, x0 - 16);
    y0 = Math.max(0, y0 - 16);
    vb = x0 + ' ' + y0 + ' ' + Math.max(380, x1 - x0 + 16) + ' ' + (y1 - y0 + 140);
  }
  var svg = s('svg', {
    class: 'board',
    width: maxX,
    height: maxY,
    viewBox: vb,
    role: 'img',
    'aria-label': 'Research board. Double-click to add a note. Drag anything to move it.',
  });
  svg.append(
    s(
      'defs',
      null,
      s(
        'marker',
        {
          id: 'ahb',
          viewBox: '0 0 10 10',
          refX: 9,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: 'auto-start-reverse',
        },
        s('path', { class: 'ah', d: 'M0 0 L10 5 L0 10 z' }),
      ),
    ),
  );
  var gl = s('g', null);
  svg.append(gl);
  groupsIn(c)
    .map(function (gr) {
      return { gr: gr, gb: groupBox(gr, c) };
    })
    .filter(function (x) {
      return x.gb;
    })
    .sort(function (a, b) {
      return b.gb.w * b.gb.h - a.gb.w * a.gb.h;
    })
    .forEach(function (x) {
      var gr = x.gr,
        gb = x.gb;
      if (!gb) return;
      gl.append(
        s(
          'g',
          {
            class: 'grp drag' + (S.sel === gr.id ? ' sel' : ''),
            'data-id': gr.id,
            transform: 'translate(' + gb.x + ' ' + gb.y + ')',
          },
          s('rect', { x: 0, y: 0, width: gb.w, height: gb.h, rx: 12 }),
          s('text', { x: 12, y: 20, 'font-size': 12.5, 'font-weight': 600 }, truncPx(gr.label, gb.w - 40, 12.5, true)),
          cmBadge(gr.id, gb.w),
          edgeHandles(gb.w, gb.h, 'group'),
        ),
      );
    });
  var eg = s('g', null);
  svg.append(eg);
  R.forEach(function (r) {
    if (!inb[r.from] || !inb[r.to]) return;
    var a = boxOf(r.from, c),
      b = boxOf(r.to, c);
    if (a && b && a.kind === 'item' && b.kind === 'item')
      eg.append(edgeEl(a, b, relLabel(r), r.status === 'official' ? '' : 'dash', 'r:' + r.id));
  });
  EL.forEach(function (e) {
    if (e.type !== 'link' || !inb[e.from] || !inb[e.to]) return;
    var a = boxOf(e.from, c),
      b = boxOf(e.to, c);
    if (a && b) {
      var g = edgeEl(a, b, e.label, 'dot' + (S.sel === 'l:' + e.id ? ' sel' : ''), 'l:' + e.id);
      g.addEventListener('click', function (ev) {
        ev.stopPropagation();
        S.sel = 'l:' + e.id;
        render();
      });
      eg.append(g);
    }
  });
  boxes.forEach(function (b) {
    var id = b.o.id,
      g,
      selc =
        (S.sel === id || S.from === id ? ' sel' : '') +
        (S.multi.indexOf(id) >= 0 ? ' msel' : '') +
        (focusDim(b.o) ? ' dim' : '');
    if (b.kind === 'item') {
      var st = { official: 'ok', 'my link': 'link' }[b.o.status] || 'todo';
      g = itemG(b, st + selc);
    } else g = noteG(b, selc);
    svg.append(g);
  });
  var drag = null;
  function others(d) {
    var skip = {};
    skip[d.id] = 1;
    (d.mem || []).forEach(function (m) {
      skip[m.id] = 1;
    });
    return boardBoxes(c)
      .concat(
        groupsIn(c).map(function (gr) {
          return groupBox(gr, c);
        }),
      )
      .filter(function (x) {
        return x && !skip[x.o.id];
      });
  }
  svg.addEventListener('pointerdown', function (e) {
    if (e.target.closest('foreignObject')) return;
    var g = e.target.closest('.drag');
    if (!g) return;
    var id = g.getAttribute('data-id'),
      b = boxOf(id, c),
      p = svgPt(svg, e),
      hz = e.target.closest('.rsz');
    drag = {
      id: id,
      g: g,
      b: b,
      p0: p,
      dx: p.x - b.x,
      dy: p.y - b.y,
      x: b.x,
      y: b.y,
      moved: false,
      edge: hz ? hz.getAttribute('data-edge') : '',
      tol: SNAP * svgScale(svg),
    };
    if (!drag.edge && b.kind === 'group')
      drag.mem = leaves(b.o)
        .concat(
          subGroups(b.o).map(function (x) {
            return x.id;
          }),
        )
        .map(function (m) {
          var mb = boxOf(m, c),
            mg = svg.querySelector('.drag[data-id="' + m + '"]');
          return mb && mg ? { id: m, kind: mb.kind, x: mb.x, y: mb.y, g: mg } : null;
        })
        .filter(Boolean);
    drag.oth = others(drag);
    S.dragging = true;
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var d = drag,
      p = svgPt(svg, e),
      mode = dragMode(e),
      ddx = p.x - d.p0.x,
      ddy = p.y - d.p0.y;
    if (Math.abs(ddx) + Math.abs(ddy) > 3) d.moved = true;
    if (!d.moved) return;
    var b = d.b,
      r,
      res;
    if (d.edge) {
      var E = d.edge;
      r = { x: b.x, y: b.y, w: b.w, h: b.h };
      if (E.indexOf('r') >= 0) r.w = b.w + ddx;
      if (E.indexOf('b') >= 0) r.h = b.h + ddy;
      if (E === 'l') {
        r.x = b.x + ddx;
        r.w = b.w - ddx;
      }
      if (E === 't') {
        r.y = b.y + ddy;
        r.h = b.h - ddy;
      }
      res = mode === 'free' ? { r: r, guides: [] } : snapRect(r, d.oth, E, d.tol);
      r = res.r;
      var mw = MINW[b.kind],
        mh = MINH[b.kind];
      if (r.w < mw) {
        if (E === 'l') r.x = b.x + b.w - mw;
        r.w = mw;
      }
      if (r.h < mh) {
        if (E === 't') r.y = b.y + b.h - mh;
        r.h = mh;
      }
      r.x = Math.max(0, r.x);
      r.y = Math.max(0, r.y);
      d.r = r;
      d.g.setAttribute('transform', 'translate(' + r.x + ' ' + r.y + ')');
      var rc = d.g.querySelector('rect');
      rc.setAttribute('width', r.w);
      rc.setAttribute('height', r.h);
      placeHandles(d.g, r.w, r.h);
      drawGuides(svg, res.guides, b.kind === 'group' ? [] : previewFrames(d.id, r, c));
      dragHint(e, 'resize', Math.round(r.w) + ' \u00d7 ' + Math.round(r.h));
      return;
    }
    if (e.shiftKey && mode !== 'copy') {
      if (Math.abs(ddx) > Math.abs(ddy)) ddy = 0;
      else ddx = 0;
    }
    r = { x: b.x + ddx, y: b.y + ddy, w: b.w, h: b.h };
    res = mode === 'free' ? { r: r, guides: [] } : snapRect(r, d.oth, 'all', d.tol);
    var x = Math.max(0, Math.round(res.r.x)),
      y = Math.max(0, Math.round(res.r.y));
    d.nx = x;
    d.ny = y;
    d.mode = mode;
    d.g.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
    if (d.mem)
      d.mem.forEach(function (m) {
        m.g.setAttribute('transform', 'translate(' + (m.x + x - d.x) + ' ' + (m.y + y - d.y) + ')');
      });
    drawGuides(
      svg,
      res.guides,
      mode === 'free' || mode === 'copy' ? [] : previewFrames(d.id, { x: x, y: y, w: b.w, h: b.h }, c),
    );
    dragHint(e, mode);
  });
  svg.addEventListener('pointerup', function (e) {
    if (!drag) return;
    var d = drag;
    drag = null;
    S.dragging = false;
    clearGuides(svg);
    dragHint(null);
    if (d.moved) S.skipClick = true;
    if (!d.moved) {
      S.skipClick = true;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        var mi = S.multi.indexOf(d.id);
        if (mi >= 0) S.multi.splice(mi, 1);
        else S.multi.push(d.id);
        render();
        return;
      }
      if (S.connect) {
        clickBox(d.id, c);
        return;
      }
      var t = now(),
        lt = S.lastTap;
      clearTimeout(S.tapT);
      if (lt && lt.id === d.id && t - lt.t < 400) {
        S.lastTap = null;
        S.boxDbl = t;
        if (lt.edge || d.edge) fitBox(d.id, c);
        else inlineEdit(svg, d.id, c);
        return;
      }
      S.lastTap = { id: d.id, t: t, edge: !!d.edge };
      S.tapT = setTimeout(function () {
        S.lastTap = null;
        clickBox(d.id, c);
      }, 300);
      return;
    }
    var b = d.b,
      mode = dragMode(e);
    if (d.edge) {
      if (d.r)
        resizeTo(d.id, c, d.r, d.edge)
          .then(function () {
            if (b.kind === 'group') clearSoon(d.id, c);
          })
          .catch(handleErr);
      render();
      return;
    }
    if (mode === 'copy' && b.kind !== 'group') {
      copyBox(b, d.nx, d.ny, c).catch(handleErr);
      render();
      return;
    }
    if (b.kind === 'group') {
      Promise.all(
        (d.mem || [])
          .filter(function (m) {
            return m.kind !== 'group';
          })
          .map(function (m) {
            return moveBox(m.id, m.kind, Math.max(0, m.x + d.nx - d.x), Math.max(0, m.y + d.ny - d.y), c);
          }),
      ).catch(handleErr);
      if (mode !== 'free') regroup(d.id, d.nx + b.w / 2, d.ny + 18, c);
      render();
      return;
    }
    moveBox(d.id, b.kind, d.nx, d.ny, c).catch(handleErr);
    if (mode !== 'free') regroup(d.id, d.nx + b.w / 2, d.ny + b.h / 2, c);
    render();
  });
  svg.addEventListener('pointercancel', function () {
    drag = null;
    S.dragging = false;
    clearGuides(svg);
    dragHint(null);
    render();
  });
  svg.addEventListener('click', function (e) {
    if (S.skipClick) {
      S.skipClick = false;
      return;
    }
    if (!e.target.closest('.drag') && !e.target.closest('.bedge') && (S.sel || S.from || S.multi.length)) {
      S.sel = '';
      S.from = '';
      S.multi = [];
      render();
    }
  });
  svg.addEventListener('dblclick', function (e) {
    if (e.target.closest('.drag') || e.target.closest('.bedge') || now() - (S.boxDbl || 0) < 600) return;
    var p = svgPt(svg, e);
    noteForm(null, Math.round(p.x - TW / 2), Math.round(p.y - 20), c);
  });
  var wrap = h('div', { class: 'boardwrap' + (S.fit ? ' fit' : '') }, svg);
  return h('div', { class: 'bstage' }, wrap, S.fit || !boxes.length ? null : miniMap(wrap, svg, c));
}
function clickBox(id, c) {
  var gb = EL.find(function (e) {
    return e.id === id && e.type === 'group';
  });
  if (gb) {
    if (!S.connect) {
      S.sel = id;
      render();
      groupForm(gb);
    }
    return;
  }
  if (S.connect) {
    if (!S.from) {
      S.from = id;
      render();
      return;
    }
    if (S.from === id) {
      S.from = '';
      render();
      return;
    }
    var a = S.from;
    S.from = '';
    S.connect = false;
    linkForm(a, id, c);
    return;
  }
  S.sel = id;
  render();
  var b = boxOf(id, c);
  if (!b) return;
  if (b.kind === 'note') noteForm(b.o, 0, 0, c);
  else {
    var it = b.o;
    modal(
      nameCode(it),
      h(
        'div',
        null,
        h(
          'p',
          null,
          pill(it.status),
          ' ',
          it.kind + (it.owner ? ' \u00b7 ' + it.owner : '') + (it.version ? ' \u00b7 ' + ver(it.version) : ''),
        ),
        it.note ? h('p', { text: it.note }) : null,
        commentsUI(it.id, it.name),
        h(
          'div',
          { class: 'frow' },
          h('button', {
            class: 'btn',
            type: 'button',
            onclick: function () {
              dlg.close();
            },
            text: 'Close',
          }),
          h('button', {
            class: 'btn primary',
            type: 'button',
            onclick: function () {
              dlg.close();
              itemForm(it.kind, it);
            },
            text: 'Edit item',
          }),
        ),
      ),
    );
  }
}
function noteForm(n, x, y, c) {
  c = c || MAIN;
  var f = formEl(
    [
      {
        id: 'text',
        label: 'Note',
        type: 'textarea',
        rows: 4,
        value: n ? n.text : '',
        placeholder: 'An idea, a lead, a question, a source to chase. Claude reads it as soon as you save.',
      },
    ],
    n ? 'Save' : 'Add note',
    function (v) {
      if (!v.text) throw new Error('Write something first.');
      if (n) {
        if (v.text === n.text) return;
        return patch('boardels', n.id, { text: v.text }).then(function () {
          bev('You edited a note: "' + trunc(v.text, 140) + '" (note ' + n.id + ')');
        });
      }
      var id = uid();
      return put('boardels', id, {
        topic: T.id,
        type: 'note',
        container: c.cid,
        uid: S.me || '',
        text: v.text,
        x: Math.max(0, x || 40),
        y: Math.max(0, y || 40),
        by: 'you',
        createdAt: now(),
      }).then(function () {
        bev(
          'You added a note' +
            (c.cid !== 'main' ? ' on board "' + cName(c.cid) + '"' : '') +
            ': "' +
            trunc(v.text, 140) +
            '" (note ' +
            id +
            ')',
        );
      });
    },
  );
  modal(
    n ? 'Note' : 'New note',
    h(
      'div',
      null,
      f,
      n ? commentsUI(n.id, 'note') : null,
      n
        ? h(
            'div',
            { class: 'frow', style: 'margin-top:8px' },
            h('button', {
              class: 'btn small',
              type: 'button',
              onclick: function () {
                moveToForm(n);
              },
              text: 'Move to another board\u2026',
            }),
            h('button', {
              class: 'btn danger small',
              type: 'button',
              onclick: function () {
                dlg.close();
                askConfirm('Delete note', 'Remove this note and its links from the board?', 'Delete', function () {
                  return delNote(n);
                });
              },
              text: 'Delete note',
            }),
          )
        : null,
    ),
  );
  var t = dlg.querySelector('textarea');
  if (t) t.focus();
}
function delNote(n) {
  var ls = EL.filter(function (e) {
    return e.type === 'link' && (e.from === n.id || e.to === n.id);
  });
  return Promise.all(
    ls.map(function (l) {
      return del('boardels', l.id);
    }),
  )
    .then(function () {
      return del('boardels', n.id);
    })
    .then(function () {
      S.sel = '';
      bev('You deleted a note: "' + trunc(n.text, 100) + '"');
    });
}
function linkForm(a, b, c) {
  c = c || MAIN;
  var A = boxOf(a, c),
    B = boxOf(b, c),
    both = A.kind === 'item' && B.kind === 'item';
  openForm(
    'Connect',
    [
      {
        id: 'label',
        label: 'How are they related?',
        value: both ? 'maps to' : '',
        hint: both
          ? 'Saved as a relationship, labelled my link. For example: ' + VERBS.join(', ') + '.'
          : 'A word or two, or leave it blank.',
      },
    ],
    'Connect',
    function (v) {
      var nm = function (x) {
        return x.kind === 'item' ? x.o.name : 'note "' + trunc(x.o.text, 60) + '"';
      };
      if (both) {
        if (!v.label) throw new Error('Name the relationship.');
        if (ORDER_WORDS.test(v.label)) throw new Error('That label implies an order. Use a neutral verb.');
        return put('relations', uid(), {
          topic: T.id,
          from: a,
          to: b,
          label: v.label,
          status: 'my link',
          note: 'drawn on the board',
          by: 'you',
          createdAt: now(),
        }).then(function () {
          bev('You connected ' + nm(A) + ' ' + v.label + ' ' + nm(B));
        });
      }
      return put('boardels', uid(), {
        topic: T.id,
        type: 'link',
        container: c.cid,
        from: a,
        to: b,
        label: v.label,
        by: 'you',
        createdAt: now(),
      }).then(function () {
        bev('You linked ' + nm(A) + ' to ' + nm(B) + (v.label ? ' (' + v.label + ')' : ''));
      });
    },
  );
}
function boardState() {
  return {
    notes: EL.filter(function (e) {
      return e.type === 'note';
    }).map(function (n) {
      return {
        id: n.id,
        board: cName(n.container || 'main'),
        by: n.by,
        text: n.text,
        becameItems: (n.itemIds || (n.itemId ? [n.itemId] : []))
          .map(function (x) {
            return (itemById(x) || {}).name;
          })
          .filter(Boolean),
      };
    }),
    links: EL.filter(function (e) {
      return e.type === 'link';
    }).map(function (l) {
      var f = function (id) {
        var it = itemById(id);
        if (it) return it.name;
        var b = boxOf(id, {
          cid:
            (
              EL.find(function (e) {
                return e.id === id;
              }) || {}
            ).container || 'main',
          filter: {},
        });
        return b ? (b.kind === 'item' ? b.o.name : 'note ' + id) : '?';
      };
      return { from: f(l.from), to: f(l.to), label: l.label || '' };
    }),
  };
}
var WATCH_PRE =
  'You are watching a research board while the person works on it. You see the board and what they just changed. Your job: keep up with them. If a note names a document, framework, standard or term, turn it into a master data item with derive_item (it lands as not checked and stays next to their note). Fill version, code and owner only with what the note itself says; leave them blank rather than guess, because a guessed version reads as fact. If a note asks or implies a question worth researching, add it with add_question. If two items they linked should be a relationship, add_relationship. Use add_note only for a short, useful remark placed beside the element it is about. Never move, edit or delete what the person made, and never claim anything is official. Do nothing if nothing useful follows. Reply in one or two plain sentences saying what you did, or "Nothing to add."';
function watchTools() {
  var base = chatTools().filter(function (t) {
    return ['get_board', 'add_question', 'add_relationship'].indexOf(t.name) >= 0;
  });
  return base.concat([
    stdTool(),
    modelTool(),
    {
      name: 'derive_item',
      description:
        'Turn a note on the board into a master data item (not checked). The new box is placed beside the note and linked to it. kind is one of the kinds in get_model.',
      inputSchema: {
        type: 'object',
        properties: {
          noteId: { type: 'string' },
          kind: { type: 'string' },
          name: { type: 'string' },
          code: { type: 'string' },
          owner: { type: 'string' },
          version: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['noteId', 'kind', 'name'],
      },
      execute: function (a) {
        return deriveItem(a);
      },
    },
    noteTool(),
  ]);
}
function noteTool() {
  return {
    name: 'add_note',
    description: 'Put a short note on the board beside an element (a note id or an item name). Use sparingly.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' }, near: { type: 'string' } },
      required: ['text'],
    },
    execute: function (a) {
      var it = I.find(function (i) {
          return i.name.toLowerCase() === String(a.near || '').toLowerCase();
        }),
        nn = EL.find(function (e) {
          return e.id === String(a.near || '');
        }),
        c = { cid: nn ? nn.container || 'main' : 'main', filter: {} },
        b = boxOf(it ? it.id : String(a.near || ''), c);
      var p = freeSlot(allBoxes(null, c), b || null),
        id = uid();
      reserve(c, p, TW, 120);
      return put('boardels', id, {
        topic: T.id,
        type: 'note',
        container: c.cid,
        text: trunc(str(a.text), 300),
        x: p.x,
        y: p.y,
        by: 'claude',
        createdAt: now(),
      })
        .then(function () {
          if (b)
            return put('boardels', uid(), {
              topic: T.id,
              type: 'link',
              container: c.cid,
              from: id,
              to: b.o.id,
              label: '',
              by: 'claude',
              createdAt: now(),
            });
        })
        .then(function () {
          return 'note added';
        });
    },
  };
}
function deriveItem(a) {
  var n = EL.find(function (e) {
    return e.id === a.noteId && e.type === 'note';
  });
  if (!n) throw new Error('No note with that id.');
  if (
    I.find(function (i) {
      return i.name.toLowerCase() === String(a.name).toLowerCase();
    })
  )
    throw new Error('Already on the board.');
  var k = okKind(a.kind),
    pre = KINDS.filter(function (y) {
      return y[0] === k;
    })[0][2],
    num =
      I.filter(function (i) {
        return i.kind === k;
      }).reduce(function (m, i) {
        return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
      }, 0) + 1,
    id = uid();
  var c = { cid: n.container || 'main', filter: {} },
    nb = boxOf(n.id, c),
    p = freeSlot(allBoxes(null, c), nb),
    lk = lkey(id, c);
  S.tmpPos[lk] = p;
  reserve(c, p, NW, NH);
  return put('layout', lk, { topic: T.id, item: id, container: c.cid, x: p.x, y: p.y, by: 'claude' })
    .then(function () {
      return put('items', id, {
        topic: T.id,
        kind: k,
        ref: pre + num,
        name: str(a.name),
        code: str(a.code),
        owner: str(a.owner),
        version: str(a.version),
        asOf: '',
        url: '',
        impact: 'Medium',
        status: 'not checked',
        key: false,
        own: false,
        note: str(a.note) || 'From your board note.',
        fromNote: n.id,
        createdAt: now(),
      });
    })
    .then(function () {
      return patch('boardels', n.id, {
        itemId: n.itemId || id,
        itemIds: (n.itemIds || (n.itemId ? [n.itemId] : [])).concat([id]),
      });
    })
    .then(function () {
      return put('boardels', uid(), {
        topic: T.id,
        type: 'link',
        container: c.cid,
        from: n.id,
        to: id,
        label: 'became',
        by: 'claude',
        createdAt: now(),
      });
    })
    .then(function () {
      return 'added "' + a.name + '" as not checked, beside the note';
    });
}
function watchRun() {
  if (!S.watch || !S.sample || !T) return;
  if (S.wbusy || S.busy || S.auto) {
    queueWatch();
    return;
  }
  var ev = S.bev.filter(function (e) {
    return e.t > S.wseen;
  });
  if (!ev.length) return;
  S.wseen = ev[ev.length - 1].t;
  S.wbusy = true;
  render();
  var prompt =
    WATCH_PRE +
    '\nTopic: ' +
    T.name +
    '.\nBoard: ' +
    boardJson() +
    '\nWhat the person just did:\n- ' +
    ev
      .map(function (e) {
        return e.text;
      })
      .join('\n- ');
  S.sample([{ role: 'user', content: prompt }], { tools: watchTools(), modelTier: 'complex', cache: false })
    .then(function (res) {
      var t = ((res && res.text) || '').trim();
      S.feed.unshift({ t: now(), text: t || 'Nothing to add.' });
    })
    .catch(function (e) {
      S.feed.unshift({ t: now(), text: (e && e.message) || 'Claude could not respond.' });
      handleErr(e);
    })
    .then(function () {
      S.feed = S.feed.slice(0, 20);
      S.wbusy = false;
      render();
      if (
        S.bev.some(function (e) {
          return e.t > S.wseen;
        })
      )
        queueWatch();
    });
}
function trackChanges() {
  if (!T) return;
  var key = T.id;
  if (S.trackTopic !== key) {
    S.trackTopic = key;
    S.seenI = {};
    S.seenR = {};
    I.forEach(function (i) {
      S.seenI[i.id] = 1;
    });
    R.forEach(function (r) {
      S.seenR[r.id] = 1;
    });
    return;
  }
  I.forEach(function (i) {
    if (!S.seenI[i.id]) {
      S.seenI[i.id] = 1;
      if (!hereNow().length && !i.fromNote && !/assistant/.test(i.note || ''))
        bev('An item was added: ' + nameCode(i) + ' (' + i.kind + ', ' + i.status + ')');
    }
  });
  R.forEach(function (r) {
    if (!S.seenR[r.id]) {
      S.seenR[r.id] = 1;
    }
  });
}
VIEWS.map = function () {
  if (!T) return noTopic();
  var root = h('div', { class: 'stack' });
  var tb = h(
    'div',
    { class: 'row' },
    h('button', {
      class: 'btn primary',
      type: 'button',
      onclick: function () {
        var p = freeSlot(allBoxes(null, MAIN), null);
        noteForm(null, p.x, p.y, MAIN);
      },
      text: 'Add note',
    }),
    h('button', {
      class: 'btn',
      type: 'button',
      onclick: function () {
        linkForm(true, MAIN);
      },
      text: 'Add link',
    }),
    h('button', {
      class: 'btn' + (S.connect ? ' primary' : ''),
      type: 'button',
      'aria-pressed': S.connect ? 'true' : 'false',
      onclick: function () {
        S.connect = !S.connect;
        S.from = '';
        render();
      },
      text: S.connect ? (S.from ? 'Now click the second box' : 'Click the first box') : 'Connect two boxes',
    }),
    h('button', {
      class: 'btn',
      type: 'button',
      onclick: function () {
        itemForm();
      },
      text: 'Add item',
    }),
    h('button', {
      class: 'btn danger',
      type: 'button',
      disabled: !(S.sel && S.sel.slice(0, 2) === 'l:'),
      title: 'Click a dotted link on the board first',
      onclick: function () {
        var id = S.sel.slice(2);
        S.sel = '';
        del('boardels', id)
          .then(function () {
            bev('You removed a link between two boxes');
          })
          .catch(handleErr);
      },
      text: 'Delete link',
    }),
    h('button', {
      class: 'btn',
      type: 'button',
      onclick: function () {
        S.fit = !S.fit;
        render();
      },
      text: S.fit ? 'Actual size' : 'Fit to screen',
    }),
    tidyBar(MAIN),
    h('span', { class: 'sp' }),
    h(
      'label',
      { class: 'chk' },
      h('input', {
        type: 'checkbox',
        checked: S.watch,
        onchange: function (e) {
          S.watch = e.target.checked;
          try {
            localStorage.setItem('rb.watch', S.watch ? '1' : '0');
          } catch (x) {}
          if (S.watch) queueWatch();
          render();
        },
      }),
      'Claude follows the board',
    ),
  );
  root.append(
    sec(
      'Board',
      h('p', {
        class: 'sowhat',
        text:
          'Double-click empty space to add a note, or a box to edit it in place. Drag to move: boxes snap to neighbours (' +
          KEYN.free +
          ' places freely, ' +
          KEYN.copy +
          ' copies). Drag an edge to resize; double-click it to fit. Shift-click to select several, then Group or Tidy up. Claude reads each change and adds items and questions beside your notes.',
      }),
      tb,
      boardSvg(MAIN),
      h(
        'div',
        { style: 'margin-top:10px' },
        legend(),
        h(
          'span',
          { class: 'legend' },
          h('span', null, h('i', { class: 'note' }), 'Your note'),
          h('span', null, h('i', { class: 'cl' }), "Claude's note"),
          h('span', null, h('i', { class: 'dot' }), 'Board link (not a relationship)'),
        ),
      ),
    ),
  );
  root.append(
    sec(
      'Claude on the board',
      !S.sample
        ? h('p', { class: 'banner', text: 'Claude is not available in this view.' })
        : !S.watch
          ? h('p', {
              class: 'mute',
              text: 'Paused. Turn on "Claude follows the board" to have Claude react to each change.',
            })
          : h('p', {
              class: 'small mute',
              text: S.wbusy
                ? 'Reading your latest change\u2026'
                : 'Waiting for your next change. Claude reacts about 4 seconds after you stop editing.',
            }),
      S.feed.length
        ? h(
            'ul',
            { class: 'small' },
            S.feed.map(function (f) {
              return h(
                'li',
                null,
                h('span', {
                  class: 'mute',
                  text: new Date(f.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' ',
                }),
                f.text,
              );
            }),
          )
        : null,
      h('p', {
        class: 'small mute',
        text: 'Claude can add items, questions, relationships and notes. It never moves, edits or deletes what you made, and nothing it adds is official until you confirm it.',
      }),
    ),
  );
  root.append(
    sec(
      'Relationships and mappings',
      R.length
        ? tbl(
            ['From', 'Relationship', 'To', 'Label', 'Note', ''],
            R.map(function (r) {
              var a = itemById(r.from),
                b = itemById(r.to);
              return h(
                'tr',
                null,
                td(a ? nameCode(a) : '(missing)'),
                td(relLabel(r), r.why ? h('div', { class: 'small mute', text: 'Why: ' + r.why }) : null),
                td(b ? nameCode(b) : '(missing)'),
                td(pill(r.status === 'official' ? 'official' : 'my link')),
                td(r.note || ''),
                td(
                  h(
                    'div',
                    { class: 'acts' },
                    btn('Edit', function () {
                      relForm(r);
                    }),
                    btn(
                      'Delete',
                      function () {
                        askConfirm('Delete relationship', 'Remove this relationship?', 'Delete', function () {
                          return del('relations', r.id);
                        });
                      },
                      'danger',
                    ),
                  ),
                ),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'None yet. Use "Connect two boxes" on the board.' }),
      h('p', {
        class: 'small mute',
        text: 'Name each relationship. Do not use words that imply an order unless the source defines one. Your own mappings are "my link" until you confirm them at the owner\'s source.',
      }),
    ),
  );
  return root;
};
