/* ---------- box editing and sizing (stream D) ----------
   Sizes for notes, items and group frames; snap magnets while moving or resizing;
   inline editing that grows the box and then restores it; double-click an edge to fit;
   one modifier scheme for drags; Undo toasts; table, list and Kanban view editing. */
var BOX_CSS =
  'svg .rsz{fill:transparent;pointer-events:all}svg .rsz.r,svg .rsz.l{cursor:ew-resize}svg .rsz.b,svg .rsz.t{cursor:ns-resize}svg .rsz.rb{cursor:nwse-resize}' +
  'svg .sel .rsz.rb,svg .msel .rsz.rb{fill:var(--accent)}svg .guide{stroke:#e0368c;stroke-width:1.2;stroke-dasharray:4 3;pointer-events:none}svg .guide.space{stroke-dasharray:none;stroke-width:2}' +
  'svg .gprev{fill:none;stroke:var(--accent);stroke-width:1.6;stroke-dasharray:6 4;pointer-events:none}svg .editing rect{stroke:var(--accent);stroke-width:2;stroke-dasharray:none}' +
  '.inl{width:100%;height:100%;border:0;outline:0;resize:none;background:transparent;color:var(--ink);font:13px/17px var(--body);padding:2px 4px;margin:0;box-sizing:border-box}' +
  '#draghint{position:fixed;z-index:60;pointer-events:none;background:var(--ink);color:var(--bg);font-size:12px;padding:3px 8px;border-radius:6px;white-space:nowrap}' +
  '.tview{overflow:auto;resize:both;max-width:100%;min-height:90px;border:1px solid var(--line);border-radius:8px}.tview table{margin:0}' +
  '.rh{cursor:grab;touch-action:none;user-select:none;color:var(--mute);padding:0 4px}.rowdrag{opacity:.6;background:var(--neu)}.vlist li .acts{display:inline-flex;gap:4px;margin-left:6px}' +
  '.kcard{touch-action:none}.kcard.kdrag{opacity:.55}.kcol.kover{outline:2px dashed var(--accent)}';
(function () {
  var st = document.createElement('style');
  st.textContent = BOX_CSS;
  document.head.appendChild(st);
})();
var MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent || '');
var KEYN = { free: MAC ? '\u2318' : 'Ctrl', force: MAC ? '\u2325' : 'Alt', copy: MAC ? '\u2325\u21e7' : 'Alt+Shift' };
var SNAP = 7,
  MINW = { note: 90, item: 110, group: 120 },
  MINH = { note: 40, item: 44, group: 60 };
/* ---------- text measuring ---------- */
var _mctx = null,
  _mcache = {};
function textW(t, px, bold) {
  t = String(t || '');
  var k = (bold ? 'b' : '') + px + '|' + t;
  if (_mcache[k] != null) return _mcache[k];
  if (!_mctx) _mctx = document.createElement('canvas').getContext('2d');
  var w = t.length * px * 0.56;
  if (_mctx) {
    _mctx.font = (bold ? '600 ' : '') + px + 'px "IBM Plex Sans","Segoe UI",system-ui,sans-serif';
    w = _mctx.measureText(t).width;
  }
  return (_mcache[k] = w);
}
function wrapPx(t, maxW, px, bold) {
  var L = [];
  String(t || '')
    .split('\n')
    .forEach(function (par) {
      var c = '';
      par
        .split(/\s+/)
        .filter(Boolean)
        .forEach(function (x) {
          var nx = c ? c + ' ' + x : x;
          if (!c || textW(nx, px, bold) <= maxW) c = nx;
          else {
            L.push(c);
            c = x;
          }
        });
      L.push(c);
    });
  while (L.length > 1 && !L[L.length - 1]) L.pop();
  return L;
}
function truncPx(t, maxW, px, bold) {
  t = String(t || '');
  if (textW(t, px, bold) <= maxW) return t;
  while (t.length > 1 && textW(t + '\u2026', px, bold) > maxW) t = t.slice(0, -1);
  return t + '\u2026';
}
function cutLines(L, max) {
  if (L.length <= max) return L;
  L = L.slice(0, max);
  L[max - 1] = L[max - 1] + ' \u2026';
  return L;
}
/* ---------- box geometry ---------- */
function noteW(n) {
  return Math.max(MINW.note, n.w || TW);
}
function noteContentH(n) {
  return 26 + Math.max(1, wrapPx(n.text, noteW(n) - 20, 13).length) * 17;
}
function noteBoxH(n) {
  return n.h ? Math.max(MINH.note, n.h) : Math.min(noteContentH(n), 26 + 10 * 17);
}
function itemCode(it) {
  return (it.code || it.kind) + (it.version ? '  ' + ver(it.version) : '');
}
function itemSize(l) {
  l = l || {};
  return { w: Math.max(MINW.item, l.w || NW), h: Math.max(MINH.item, l.h || NH) };
}
/* save an item's place on a board, keeping its size (put replaces the whole record) */
function saveItemLay(id, c, f) {
  var k = lkey(id, c),
    l = layOf(id, c) || S.tmpPos[k] || {},
    o = { topic: T.id, item: id, container: c.cid, x: l.x || 0, y: l.y || 0, by: 'you' };
  if (l.w) o.w = l.w;
  if (l.h) o.h = l.h;
  Object.keys(f).forEach(function (x) {
    if (f[x] == null) delete o[x];
    else o[x] = f[x];
  });
  S.tmpPos[k] = { x: o.x, y: o.y, w: o.w, h: o.h };
  return put('layout', k, o);
}
function fitSize(b) {
  if (b.kind === 'note') {
    var n = b.o,
      lw = Math.max.apply(
        null,
        String(n.text || '')
          .split('\n')
          .map(function (p) {
            return textW(p, 13);
          })
          .concat([40]),
      );
    var w = Math.round(Math.min(420, Math.max(MINW.note, lw + 26)));
    return { w: w, h: 26 + Math.max(1, wrapPx(n.text, w - 20, 13).length) * 17 + 6 };
  }
  if (b.kind === 'item') {
    var it = b.o,
      w2 = Math.round(
        Math.min(360, Math.max(MINW.item, Math.max(textW(it.name, 13, true), textW(itemCode(it), 11.5)) + 40)),
      );
    return { w: w2, h: Math.max(NH, 24 + wrapPx(it.name, w2 - 24, 13, true).length * 16 + 19) };
  }
  return { w: 0, h: 0 };
}
/* ---------- drawing boxes ---------- */
function edgeHandles(w, hh, kind) {
  var t = 8,
    out = [
      ['r', w - t / 2, 0, t, hh],
      ['b', 0, hh - t / 2, w, t],
    ];
  if (kind !== 'group') out.push(['l', -t / 2, 0, t, hh], ['t', 0, -t / 2, w, t]);
  out.push(['rb', w - 9, hh - 9, 12, 12]);
  return out.map(function (a) {
    return s(
      'rect',
      {
        class: 'rsz ' + a[0],
        'data-edge': a[0],
        x: a[1],
        y: a[2],
        width: a[3],
        height: a[4],
        rx: a[0] === 'rb' ? 3 : 0,
      },
      s(
        'title',
        null,
        a[0] === 'rb'
          ? 'Drag to resize. Double-click to fit the content.'
          : 'Drag the edge to resize. Double-click it to fit the content.',
      ),
    );
  });
}
function placeHandles(g, w, hh) {
  g.querySelectorAll('.rsz').forEach(function (r) {
    var e = r.getAttribute('data-edge');
    if (e === 'r') {
      r.setAttribute('x', w - 4);
      r.setAttribute('height', hh);
    } else if (e === 'l') r.setAttribute('height', hh);
    else if (e === 'b') {
      r.setAttribute('y', hh - 4);
      r.setAttribute('width', w);
    } else if (e === 't') r.setAttribute('width', w);
    else {
      r.setAttribute('x', w - 9);
      r.setAttribute('y', hh - 9);
    }
  });
}
function itemG(b, cls) {
  var it = b.o,
    w = b.w,
    hh = b.h,
    nmax = Math.max(1, Math.floor((hh - 37) / 16)),
    L = cutLines(wrapPx(it.name, w - 24 - (it.key ? 14 : 0), 13, true), nmax);
  if (L.length === 1) L = [truncPx(L[0], w - 24 - (it.key ? 14 : 0), 13, true)];
  return s(
    'g',
    { class: 'nd drag ' + cls, 'data-id': it.id, transform: 'translate(' + b.x + ' ' + b.y + ')' },
    s('rect', { x: 0, y: 0, width: w, height: hh, rx: 10 }),
    L.map(function (l, k) {
      return s('text', { x: 12, y: 24 + k * 16, 'font-size': 13, 'font-weight': 600 }, l);
    }),
    s(
      'text',
      { class: 'code', x: 12, y: 24 + L.length * 16 + 3, 'font-size': 11.5 },
      truncPx(itemCode(it), w - 24, 11.5),
    ),
    it.key ? s('text', { x: w - 18, y: 22, 'font-size': 14 }, '\u2605') : null,
    cmBadge(it.id, w),
    s('title', null, nameCode(it) + ' \u00b7 ' + (it.status || 'not checked')),
    edgeHandles(w, hh, 'item'),
  );
}
function noteG(b, cls) {
  var n = b.o,
    L = cutLines(wrapPx(n.text, b.w - 20, 13), Math.max(1, Math.floor((b.h - 26) / 17)));
  return s(
    'g',
    {
      class: 'note drag ' + (n.by === 'claude' ? 'cl' : 'me') + cls,
      'data-id': n.id,
      transform: 'translate(' + b.x + ' ' + b.y + ')',
    },
    s('rect', { x: 0, y: 0, width: b.w, height: b.h, rx: 6 }),
    s(
      'text',
      { class: 'code', x: 10, y: 16, 'font-size': 10.5 },
      truncPx(
        (n.by === 'claude' ? 'Claude' : whoName(n.uid)) +
          (n.itemId ? ' \u2192 item' : '') +
          (n.copyOf ? ' \u00b7 copy, not checked' : ''),
        b.w - 20,
        10.5,
      ),
    ),
    L.map(function (l, k) {
      return s('text', { x: 10, y: 34 + k * 17, 'font-size': 13 }, l);
    }),
    cmBadge(n.id, b.w),
    edgeHandles(b.w, b.h, 'note'),
  );
}
/* ---------- snap magnets ---------- */
/* r: the moving rect. edges: which sides move ('all' for a move). Returns the snapped rect and guide lines. */
function snapRect(r, others, edges, tol) {
  var bx = null,
    by = null,
    o = others.filter(Boolean);
  function cand(axis, d, g) {
    if (Math.abs(d) > tol) return;
    var cur = axis === 'x' ? bx : by;
    if (cur && Math.abs(cur.d) <= Math.abs(d)) return;
    if (axis === 'x') bx = { d: d, g: g };
    else by = { d: d, g: g };
  }
  var mv = edges === 'all',
    ax = [],
    ay = [];
  if (mv) {
    ax = [
      ['l', r.x],
      ['c', r.x + r.w / 2],
      ['r', r.x + r.w],
    ];
    ay = [
      ['t', r.y],
      ['c', r.y + r.h / 2],
      ['b', r.y + r.h],
    ];
  } else {
    if (edges.indexOf('l') >= 0) ax.push(['l', r.x]);
    if (edges.indexOf('r') >= 0) ax.push(['r', r.x + r.w]);
    if (edges.indexOf('t') >= 0) ay.push(['t', r.y]);
    if (edges.indexOf('b') >= 0) ay.push(['b', r.y + r.h]);
  }
  o.forEach(function (b) {
    var tx = [b.x, b.x + b.w / 2, b.x + b.w],
      ty = [b.y, b.y + b.h / 2, b.y + b.h];
    ax.forEach(function (a) {
      tx.forEach(function (t) {
        cand('x', t - a[1], { x1: t, y1: Math.min(r.y, b.y) - 8, x2: t, y2: Math.max(r.y + r.h, b.y + b.h) + 8 });
      });
    });
    ay.forEach(function (a) {
      ty.forEach(function (t) {
        cand('y', t - a[1], { x1: Math.min(r.x, b.x) - 8, y1: t, x2: Math.max(r.x + r.w, b.x + b.w) + 8, y2: t });
      });
    });
    if (!mv) {
      if (edges.indexOf('r') >= 0)
        cand('x', r.x + b.w - (r.x + r.w), { x1: r.x, y1: r.y - 6, x2: r.x + b.w, y2: r.y - 6, k: 'space' });
      if (edges.indexOf('b') >= 0)
        cand('y', r.y + b.h - (r.y + r.h), { x1: r.x - 6, y1: r.y, x2: r.x - 6, y2: r.y + b.h, k: 'space' });
    }
  });
  if (mv) {
    // matching spacing: gaps that already exist between neighbours in a row or a column
    var gx = [],
      gy = [];
    o.forEach(function (a) {
      o.forEach(function (b) {
        if (a === b) return;
        var oy = a.y < b.y + b.h && b.y < a.y + a.h,
          ox = a.x < b.x + b.w && b.x < a.x + a.w,
          dx = b.x - (a.x + a.w),
          dy = b.y - (a.y + a.h);
        if (oy && dx > 4 && dx < 240) gx.push(dx);
        if (ox && dy > 4 && dy < 240) gy.push(dy);
      });
    });
    if (!gx.length) gx = [24];
    if (!gy.length) gy = [24];
    o.forEach(function (b) {
      var oy = r.y < b.y + b.h && b.y < r.y + r.h,
        ox = r.x < b.x + b.w && b.x < r.x + r.w,
        my = Math.max(r.y, b.y) + Math.min(r.h, b.h) / 2,
        mx = Math.max(r.x, b.x) + Math.min(r.w, b.w) / 2;
      if (oy)
        gx.forEach(function (gp) {
          cand('x', b.x + b.w + gp - r.x, { x1: b.x + b.w, y1: my, x2: b.x + b.w + gp, y2: my, k: 'space' });
          cand('x', b.x - gp - (r.x + r.w), { x1: b.x - gp, y1: my, x2: b.x, y2: my, k: 'space' });
        });
      if (ox)
        gy.forEach(function (gp) {
          cand('y', b.y + b.h + gp - r.y, { x1: mx, y1: b.y + b.h, x2: mx, y2: b.y + b.h + gp, k: 'space' });
          cand('y', b.y - gp - (r.y + r.h), { x1: mx, y1: b.y - gp, x2: mx, y2: b.y, k: 'space' });
        });
    });
  }
  var out = { x: r.x, y: r.y, w: r.w, h: r.h },
    gs = [];
  if (bx) {
    if (mv) out.x += bx.d;
    else if (edges.indexOf('r') >= 0) out.w += bx.d;
    else {
      out.x += bx.d;
      out.w -= bx.d;
    }
    gs.push(bx.g);
  }
  if (by) {
    if (mv) out.y += by.d;
    else if (edges.indexOf('b') >= 0) out.h += by.d;
    else {
      out.y += by.d;
      out.h -= by.d;
    }
    gs.push(by.g);
  }
  return { r: out, guides: gs };
}
function svgScale(svg) {
  var vb = svg.viewBox && svg.viewBox.baseVal,
    cw = svg.getBoundingClientRect().width;
  return vb && vb.width && cw ? vb.width / cw : 1;
}
function drawGuides(svg, gs, frames) {
  var L = svg.querySelector('g.guides');
  if (!L) {
    L = s('g', { class: 'guides' });
    svg.append(L);
  }
  L.replaceChildren.apply(
    L,
    (gs || [])
      .map(function (g) {
        return s('line', { class: 'guide' + (g.k ? ' ' + g.k : ''), x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 });
      })
      .concat(
        (frames || []).map(function (f) {
          return s('rect', { class: 'gprev', x: f.x, y: f.y, width: f.w, height: f.h, rx: 12 });
        }),
      ),
  );
}
function clearGuides(svg) {
  var L = svg.querySelector('g.guides');
  if (L) L.remove();
}
/* ---------- one modifier scheme for every drag ---------- */
function dragMode(e) {
  if (e.altKey && e.shiftKey) return 'copy';
  if (e.metaKey || e.ctrlKey) return 'free';
  if (e.altKey) return 'force';
  return 'move';
}
var HINTS = {
  move: 'Move \u00b7 snaps to neighbours \u00b7 ' + KEYN.free + ' place exactly \u00b7 ' + KEYN.copy + ' copy',
  free: 'Place exactly: no snapping, group unchanged',
  force: 'Move (forced)',
  copy: 'Copy: a new box, marked copy, not checked',
  resize: 'Resize \u00b7 snaps to neighbours \u00b7 ' + KEYN.free + ' free size',
  row: 'Reorder \u00b7 ' + KEYN.force + ' move out to the board \u00b7 ' + KEYN.copy + ' copy',
  rowout: 'Rows stay in their table. Hold ' + KEYN.force + ' to move it out, ' + KEYN.copy + ' to copy it',
  card: 'Move to another column',
};
function dragHint(e, mode, extra) {
  var el = document.getElementById('draghint');
  if (!e) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = h('div', { id: 'draghint', role: 'status' });
    document.body.append(el);
  }
  el.textContent = (HINTS[mode] || mode) + (extra ? ' \u00b7 ' + extra : '');
  el.style.left = Math.min(window.innerWidth - 260, e.clientX + 14) + 'px';
  el.style.top = e.clientY + 18 + 'px';
}
/* ---------- Undo toast ---------- */
function toastUndo(msg, fn) {
  var t = $('#toast');
  clearTimeout(toastT);
  t.replaceChildren(
    h('span', { text: msg }),
    h('button', {
      class: 'btn small',
      type: 'button',
      style: 'margin-left:10px',
      onclick: function () {
        t.textContent = '';
        clearTimeout(toastT);
        Promise.resolve()
          .then(fn)
          .then(function () {
            toast('Undone.');
            render();
          })
          .catch(handleErr);
      },
      text: 'Undo',
    }),
  );
  toastT = setTimeout(function () {
    t.textContent = '';
  }, 9000);
}
function bare(o) {
  var c = Object.assign({}, o);
  delete c.id;
  delete c.updatedAt;
  return c;
}
/* ---------- board: resize, fit, inline edit, copy, move to ---------- */
function resizeTo(id, c, r, edge) {
  var b = boxOf(id, c);
  if (!b) return Promise.resolve();
  r = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
  /* keep a side the user did not drag automatic: a width drag leaves the height following the text */
  var old = b.kind === 'note' ? b.o : layOf(id, c) || {},
    f = {
      x: Math.max(0, r.x),
      y: Math.max(0, r.y),
      w: /[lr]/.test(edge) ? r.w : old.w || null,
      h: /[tb]/.test(edge) ? r.h : old.h || null,
    };
  if (b.kind === 'note')
    return patch('boardels', id, f).then(function () {
      bev('You resized a note (note ' + id + ')');
    });
  if (b.kind === 'item') return saveItemLay(id, c, f);
  var base = groupBox(b.o, c, 0, null, true) || b;
  return patch('boardels', id, { minW: r.w > base.w + 2 ? r.w : 0, minH: r.h > base.h + 2 ? r.h : 0 });
}
function sizeOf(b) {
  if (b.kind === 'note') return { w: b.o.w || null, h: b.o.h || null };
  if (b.kind === 'item') {
    var l = layOf(b.o.id, b.c) || {};
    return { w: l.w || null, h: l.h || null };
  }
  return { minW: b.o.minW || 0, minH: b.o.minH || 0 };
}
function restoreSize(b, c, old) {
  if (b.kind === 'note') return patch('boardels', b.o.id, { w: old.w, h: old.h });
  if (b.kind === 'item') return saveItemLay(b.o.id, c, { w: old.w, h: old.h });
  return patch('boardels', b.o.id, old);
}
function fitBox(id, c) {
  var b = boxOf(id, c);
  if (!b) return;
  b.c = c;
  var old = sizeOf(b),
    job;
  if (b.kind === 'group') job = patch('boardels', id, { minW: 0, minH: 0 });
  else {
    var f = fitSize(b);
    job = b.kind === 'note' ? patch('boardels', id, { w: f.w, h: f.h }) : saveItemLay(id, c, { w: f.w, h: f.h });
  }
  return job
    .then(function () {
      toastUndo(b.kind === 'group' ? 'Group frame fitted to its boxes.' : 'Box fitted to its content.', function () {
        return restoreSize(b, c, old);
      });
    })
    .catch(handleErr);
}
function inlineEdit(svg, id, c) {
  var b = boxOf(id, c),
    g = svg.querySelector('.drag[data-id="' + id + '"]');
  if (!b || !g) return;
  var multi = b.kind === 'note',
    val = multi ? b.o.text : b.kind === 'item' ? b.o.name : b.o.label,
    w = Math.max(b.w, multi ? 280 : 240),
    hh = multi
      ? Math.max(b.h, noteContentH(Object.assign({}, b.o, { w: w })) + 40, 120)
      : b.kind === 'group'
        ? 30
        : Math.max(b.h, 48);
  S.dragging = true;
  S.sel = id;
  g.parentNode.append(g);
  g.classList.add('editing');
  var rect = g.querySelector('rect');
  rect.setAttribute('width', w);
  if (b.kind !== 'group') rect.setAttribute('height', hh);
  g.querySelectorAll('text,.rsz').forEach(function (t) {
    t.style.display = 'none';
  });
  var fo = s('foreignObject', { x: 6, y: b.kind === 'group' ? 4 : 6, width: w - 12, height: hh - 12 }),
    ta = document.createElement(multi ? 'textarea' : 'input');
  ta.className = 'inl';
  ta.value = val || '';
  ta.setAttribute('aria-label', multi ? 'Edit note' : b.kind === 'item' ? 'Edit item name' : 'Edit group name');
  fo.append(ta);
  g.append(fo);
  var done = false;
  function grow() {
    if (!multi) return;
    var need = ta.scrollHeight + 12;
    if (need > hh) {
      hh = need;
      rect.setAttribute('height', hh);
      fo.setAttribute('height', hh - 12);
    }
  }
  function finish(keep) {
    if (done) return;
    done = true;
    var v = ta.value.trim();
    S.dragging = false;
    fo.remove();
    if (!keep || !v || v === String(val || '').trim()) {
      render();
      return;
    }
    var job;
    if (b.kind === 'note')
      job = patch('boardels', id, { text: v }).then(function () {
        bev('You edited a note: "' + trunc(v, 140) + '" (note ' + id + ')');
      });
    else if (b.kind === 'item') {
      var it = b.o,
        f = { name: v };
      if (it.status === 'official') {
        f.status = 'not checked';
        f.verifiedAt = '';
      }
      job = patch('items', id, f).then(function () {
        bev('You renamed ' + it.name + ' to ' + v);
        if (f.status) toast('Renamed. A changed official item goes back to not checked until you confirm it again.');
      });
    } else
      job = patch('boardels', id, { label: v }).then(function () {
        bev('You renamed a group to "' + v + '"');
      });
    job.catch(handleErr).then(render);
  }
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    } else if (e.key === 'Enter' && (!multi || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      finish(true);
    }
  });
  ta.addEventListener('blur', function () {
    finish(true);
  });
  ta.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
  });
  ta.focus();
  if (ta.select) ta.select();
  grow();
}
function copyBox(b, x, y, c) {
  var warn = 'Copied. The copy is marked not checked and can drift from the original (standard section 19).';
  if (b.kind === 'note') {
    var n = b.o,
      id = uid(),
      o = {
        topic: T.id,
        type: 'note',
        container: c.cid,
        uid: S.me || '',
        text: n.text,
        x: x,
        y: y,
        by: 'you',
        copyOf: n.id,
        createdAt: now(),
      };
    if (n.w) o.w = n.w;
    if (n.h) o.h = n.h;
    var lid = uid();
    return put('boardels', id, o)
      .then(function () {
        return put('boardels', lid, {
          topic: T.id,
          type: 'link',
          container: c.cid,
          from: id,
          to: n.id,
          label: 'copy of',
          by: 'you',
          createdAt: now(),
        });
      })
      .then(function () {
        bev('You copied a note (note ' + id + ')');
        toastUndo(warn, function () {
          return del('boardels', lid).then(function () {
            return del('boardels', id);
          });
        });
      });
  }
  if (b.kind === 'item')
    return copyItem(b.o, c, { x: x, y: y }).then(function (r) {
      toastUndo(warn, r.undo);
    });
  return Promise.resolve();
}
function copyItem(it, c, p) {
  var k = it.kind,
    kd =
      KINDS.filter(function (y) {
        return y[0] === k;
      })[0] || KINDS[0],
    num =
      I.filter(function (i) {
        return i.kind === k;
      }).reduce(function (m, i) {
        return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
      }, 0) + 1,
    id = uid(),
    lid = uid();
  var o = bare(it);
  o.ref = kd[2] + num;
  o.name = it.name + ' (copy)';
  o.status = 'not checked';
  o.verifiedAt = '';
  o.key = false;
  o.copyOf = it.id;
  o.note =
    'Copy of ' +
    nameCode(it) +
    '. Not checked: it can drift from the original (standard section 19).' +
    (it.note ? ' ' + it.note : '');
  o.createdAt = now();
  delete o.fromNote;
  var lk = lkey(id, c);
  S.tmpPos[lk] = { x: p.x, y: p.y };
  return put('items', id, o)
    .then(function () {
      return put('layout', lk, { topic: T.id, item: id, container: c.cid, x: p.x, y: p.y, by: 'you' });
    })
    .then(function () {
      return put('boardels', lid, {
        topic: T.id,
        type: 'link',
        container: c.cid,
        from: id,
        to: it.id,
        label: 'copy of',
        by: 'you',
        createdAt: now(),
      });
    })
    .then(function () {
      bev('You copied ' + nameCode(it) + ' as a new item, not checked');
      return {
        id: id,
        undo: function () {
          return Promise.all([del('boardels', lid), del('layout', lk)]).then(function () {
            return del('items', id);
          });
        },
      };
    });
}
function boardCs(except) {
  return allCs().filter(function (x) {
    return x.kind === 'board' && x.id !== except;
  });
}
function moveToForm(n) {
  var opts = boardCs(n.container || 'main').map(function (x) {
    return [x.id, x.name];
  });
  if (!opts.length) {
    toast('There is no other board to move it to. Make one on a page first.');
    return;
  }
  openForm(
    'Move note to another board',
    [
      {
        id: 'to',
        label: 'Board',
        type: 'select',
        options: opts,
        hint: 'The note keeps its id, comments and links. Its old board no longer shows it.',
      },
    ],
    'Move',
    function (v) {
      var from = n.container || 'main',
        ctx = { cid: v.to, filter: {} },
        p = freeSlot(allBoxes(null, ctx), null),
        ls = EL.filter(function (e) {
          return e.type === 'link' && (e.from === n.id || e.to === n.id);
        });
      var undo = function () {
        return Promise.all(
          [patch('boardels', n.id, { container: from, x: n.x, y: n.y })].concat(
            ls.map(function (l) {
              return patch('boardels', l.id, { container: l.container || 'main' });
            }),
          ),
        );
      };
      return Promise.all(
        [patch('boardels', n.id, { container: v.to, x: p.x, y: p.y })].concat(
          ls.map(function (l) {
            return patch('boardels', l.id, { container: v.to });
          }),
        ),
      ).then(function () {
        bev('You moved a note to board "' + cName(v.to) + '"');
        toastUndo('Moved the note to "' + cName(v.to) + '".', undo);
      });
    },
  );
}
/* ---------- group frame previews while dragging ---------- */
function frameOf(rs) {
  if (!rs.length) return null;
  var x0 = Math.min.apply(
      null,
      rs.map(function (b) {
        return b.x;
      }),
    ),
    y0 = Math.min.apply(
      null,
      rs.map(function (b) {
        return b.y;
      }),
    ),
    x1 = Math.max.apply(
      null,
      rs.map(function (b) {
        return b.x + b.w;
      }),
    ),
    y1 = Math.max.apply(
      null,
      rs.map(function (b) {
        return b.y + b.h;
      }),
    );
  return { x: x0 - 16, y: y0 - 34, w: x1 - x0 + 32, h: y1 - y0 + 50 };
}
function previewFrames(id, r, c) {
  var out = [],
    from = parentGroup(id),
    to = dropGroup(id, r.x + r.w / 2, r.y + (boxOf(id, c).kind === 'group' ? 18 : r.h / 2), c);
  var memb = function (g, with_) {
    var rs = leaves(g)
      .filter(function (m) {
        return m !== id;
      })
      .map(function (m) {
        return boxOf(m, c);
      })
      .filter(Boolean);
    if (with_) rs.push(r);
    var f = frameOf(rs);
    if (f && g.minW) f.w = Math.max(f.w, g.minW);
    if (f && g.minH) f.h = Math.max(f.h, g.minH);
    return f;
  };
  if (to) out.push(memb(to, true));
  if (from && (!to || to.id !== from.id)) out.push(memb(from, false));
  return out.filter(Boolean);
}
/* ---------- table, list and Kanban views ---------- */
function canEditView(c) {
  return (
    c &&
    !c.builtin &&
    CN.some(function (x) {
      return x.id === c.id;
    })
  );
}
function orderRows(c, rows) {
  var ord = c.order || [],
    hid = c.hidden || [];
  return rows
    .filter(function (r) {
      return hid.indexOf(r.id) < 0;
    })
    .map(function (r, k) {
      return [r, k];
    })
    .sort(function (a, b) {
      var ia = ord.indexOf(a[0].id),
        ib = ord.indexOf(b[0].id);
      return (ia < 0 ? 1e6 + a[1] : ia) - (ib < 0 ? 1e6 + b[1] : ib);
    })
    .map(function (x) {
      return x[0];
    });
}
function setOrder(c, ids) {
  return patch('containers', c.id, { order: ids });
}
function moveRow(c, vis, id, to) {
  var ids = vis.map(function (r) {
      return r.id;
    }),
    i = ids.indexOf(id);
  if (i < 0) return;
  to = Math.max(0, Math.min(ids.length - 1, to));
  if (to === i) return;
  ids.splice(i, 1);
  ids.splice(to, 0, id);
  setOrder(c, ids).catch(handleErr);
}
function hideRow(c, id, label) {
  var was = (c.hidden || []).slice();
  return patch('containers', c.id, { hidden: was.concat([id]) }).then(function () {
    toastUndo('Hidden from "' + c.name + '": ' + trunc(label, 50) + '. The record is unchanged.', function () {
      return patch('containers', c.id, { hidden: was });
    });
  });
}
function rowOut(c, r, mode) {
  if (r.type === 'note') {
    return hideRow(c, r.id, r.text);
  }
  if (mode === 'copy')
    return copyItem(r, MAIN, freeSlot(allBoxes(null, MAIN), null)).then(function (x) {
      toastUndo(
        'Copied to the board as a new item, not checked. It can drift from the original (standard section 19).',
        x.undo,
      );
    });
  var was = (c.hidden || []).slice(),
    had = layOf(r.id, MAIN),
    job = patch('containers', c.id, { hidden: was.concat([r.id]) }),
    lk = lkey(r.id, MAIN);
  if (!had) {
    var p = freeSlot(allBoxes(null, MAIN), null);
    S.tmpPos[lk] = p;
    job = job.then(function () {
      return put('layout', lk, { topic: T.id, item: r.id, container: 'main', x: p.x, y: p.y, by: 'you' });
    });
  }
  return job.then(function () {
    bev('You moved ' + nameCode(r) + ' out of "' + c.name + '" onto the board');
    toastUndo('Moved to the Board as a card pointing to the same record. Hidden from "' + c.name + '".', function () {
      return Promise.all([patch('containers', c.id, { hidden: was })].concat(had ? [] : [del('layout', lk)]));
    });
  });
}
function addRowForm(c) {
  var f = c.filter || {},
    fields = [{ id: 'name', label: 'Name' }];
  if (!f.kind)
    fields.push({
      id: 'kind',
      label: 'Kind',
      type: 'select',
      options: KINDS.map(function (k) {
        return [k[0], k[1]];
      }),
    });
  var st = f.status === 'my link' ? 'my link' : 'not checked';
  openForm('Add row to "' + c.name + '"', fields, 'Add', function (v) {
    if (!v.name) throw new Error('Name is required.');
    var k = f.kind || v.kind,
      kd = KINDS.filter(function (y) {
        return y[0] === k;
      })[0];
    var n =
      I.filter(function (i) {
        return i.kind === k;
      }).reduce(function (m, i) {
        return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
      }, 0) + 1;
    return put('items', uid(), {
      topic: T.id,
      kind: k,
      ref: kd[2] + n,
      name: v.name,
      code: '',
      owner: '',
      version: '',
      asOf: '',
      url: '',
      impact: 'Medium',
      status: st,
      key: false,
      own: false,
      note: 'Added from "' + c.name + '".',
      createdAt: now(),
    }).then(function () {
      bev('You added ' + v.name + ' to Master data from "' + c.name + '"');
      if (f.status === 'official')
        toast('Added as not checked. It shows here once you confirm it: only your Confirm marks an item official.');
    });
  });
}
function rowLabel(r) {
  return r.type === 'note' ? r.text : nameCode(r);
}
/* drag a row by its handle: up and down reorders; out of the table needs the force key */
function rowDrag(c, vis, r, handle, wrap) {
  handle.addEventListener('pointerdown', function (e) {
    if (!canEditView(c)) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    var tr = handle.closest('tr,li'),
      y0 = e.clientY,
      mode = 'move';
    tr.classList.add('rowdrag');
    function out(ev) {
      var b = wrap.getBoundingClientRect();
      return (
        ev.clientX < b.left - 30 || ev.clientX > b.right + 30 || ev.clientY < b.top - 30 || ev.clientY > b.bottom + 30
      );
    }
    function mv(ev) {
      mode = dragMode(ev);
      tr.style.transform = 'translateY(' + (ev.clientY - y0) + 'px)';
      dragHint(
        ev,
        out(ev) ? (mode === 'force' || mode === 'copy' ? (mode === 'copy' ? 'copy' : 'force') : 'rowout') : 'row',
      );
    }
    function up(ev) {
      handle.removeEventListener('pointermove', mv);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      dragHint(null);
      tr.classList.remove('rowdrag');
      tr.style.transform = '';
      mode = dragMode(ev);
      if (ev.type === 'pointercancel') return;
      if (out(ev)) {
        if (mode === 'force' || mode === 'copy') guard(rowOut)(c, r, mode);
        else toast(HINTS.rowout + '.');
        return;
      }
      if (mode === 'free') return;
      var rows = [].slice.call(wrap.querySelectorAll('[data-row]')),
        to = rows.length - 1;
      for (var k = 0; k < rows.length; k++) {
        var bb = rows[k].getBoundingClientRect();
        if (ev.clientY < bb.top + bb.height / 2) {
          to = k;
          break;
        }
      }
      var i = vis.indexOf(r);
      if (to > i)
        to = Math.max(
          i,
          to -
            (ev.clientY < rows[to].getBoundingClientRect().top + rows[to].getBoundingClientRect().height / 2 ? 1 : 0),
        );
      moveRow(c, vis, r.id, to);
    }
    handle.addEventListener('pointermove', mv);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
    mv(e);
  });
}
function rowActs(c, vis, r, k) {
  return canEditView(c)
    ? h(
        'div',
        { class: 'acts' },
        btn('\u2191', function () {
          moveRow(c, vis, r.id, k - 1);
        }),
        btn('\u2193', function () {
          moveRow(c, vis, r.id, k + 1);
        }),
        btn('Hide', function () {
          guard(hideRow)(c, r.id, rowLabel(r));
        }),
      )
    : null;
}
function viewFoot(c) {
  var nh = (c.hidden || []).length,
    ed = canEditView(c);
  return h(
    'div',
    { class: 'row', style: 'margin-top:6px' },
    c.kind !== 'kanban'
      ? btn('Add row', function () {
          addRowForm(c);
        })
      : null,
    ed && nh
      ? btn(
          'Show hidden (' + nh + ')',
          guard(function () {
            var was = (c.hidden || []).slice();
            return patch('containers', c.id, { hidden: [] }).then(function () {
              toastUndo('All rows show again.', function () {
                return patch('containers', c.id, { hidden: was });
              });
            });
          }),
        )
      : null,
    ed
      ? h('span', {
          class: 'small mute',
          text: 'Drag \u2807 to reorder. Hold ' + KEYN.force + ' to move a row out to the board.',
        })
      : null,
  );
}
function tableView(c, its, ns) {
  var rows = orderRows(c, its.concat(ns || [])),
    wrap = h('div', { class: 'tview' }),
    ts = c.tsize || {};
  if (ts.h) wrap.style.height = ts.h + 'px';
  if (ts.w) wrap.style.width = ts.w + 'px';
  var body = rows.length
    ? rows.map(function (r, k) {
        var hd = h('span', { class: 'rh', title: 'Drag to reorder', 'aria-hidden': 'true', text: '\u2807' }),
          tr = h(
            'tr',
            { 'data-row': r.id },
            td(canEditView(c) ? hd : null),
            td(r.type === 'note' ? r.text : nameCode(r)),
            td(r.type === 'note' ? 'note' : r.kind),
            td(r.type === 'note' ? '' : pill(r.status)),
            td(rowActs(c, rows, r, k)),
          );
        rowDrag(c, rows, r, hd, wrap);
        return tr;
      })
    : [h('tr', null, h('td', { colspan: 5, class: 'empty', text: 'No rows yet.' }))];
  wrap.append(
    h(
      'table',
      null,
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          ['', 'Name', 'Kind', 'Status', ''].map(function (x) {
            return h('th', { text: x });
          }),
        ),
      ),
      h('tbody', null, body),
    ),
  );
  if (canEditView(c) && window.ResizeObserver) {
    var first = true,
      tm = 0,
      ro = new ResizeObserver(function () {
        if (first) {
          first = false;
          return;
        }
        clearTimeout(tm);
        tm = setTimeout(function () {
          if (!wrap.isConnected) {
            ro.disconnect();
            return;
          }
          var nh = { w: Math.round(wrap.offsetWidth), h: Math.round(wrap.offsetHeight) };
          if (nh.h !== ts.h || nh.w !== ts.w) patch('containers', c.id, { tsize: nh }).catch(handleErr);
        }, 700);
      });
    ro.observe(wrap);
  }
  return h('div', null, wrap, viewFoot(c));
}
function listView(c, its, ns) {
  var rows = orderRows(c, its.concat(ns || [])),
    ul = h('ul', { class: 'vlist' });
  if (!rows.length) ul.append(h('li', { class: 'empty', text: 'No rows yet.' }));
  rows.forEach(function (r, k) {
    var hd = h('span', { class: 'rh', title: 'Drag to reorder', 'aria-hidden': 'true', text: '\u2807' });
    ul.append(
      h(
        'li',
        { 'data-row': r.id, class: r.type === 'note' ? 'mute' : null },
        canEditView(c) ? hd : null,
        r.type === 'note' ? 'Note: ' + r.text : nameCode(r),
        r.type === 'note' ? null : [' ', pill(r.status)],
        rowActs(c, rows, r, k),
      ),
    );
    rowDrag(c, rows, r, hd, ul);
  });
  return h('div', null, ul, viewFoot(c));
}
/* Kanban: drag a card to another column to change its stage */
function kanbanDrag(root) {
  root.querySelectorAll('.kcard[data-id]').forEach(function (card) {
    card.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      e.preventDefault();
      card.setPointerCapture(e.pointerId);
      var x0 = e.clientX,
        y0 = e.clientY,
        over = null;
      card.classList.add('kdrag');
      function col(ev) {
        var el = document.elementFromPoint(ev.clientX, ev.clientY);
        return el && el.closest('.kcol');
      }
      function mv(ev) {
        card.style.transform = 'translate(' + (ev.clientX - x0) + 'px,' + (ev.clientY - y0) + 'px)';
        var k = col(ev);
        if (over && over !== k) over.classList.remove('kover');
        over = k;
        if (k) k.classList.add('kover');
        dragHint(ev, 'card');
      }
      function up(ev) {
        card.removeEventListener('pointermove', mv);
        card.removeEventListener('pointerup', up);
        card.removeEventListener('pointercancel', up);
        dragHint(null);
        card.classList.remove('kdrag');
        card.style.transform = '';
        if (over) over.classList.remove('kover');
        var k = ev.type === 'pointerup' && col(ev),
          st = k && k.getAttribute('data-stage'),
          id = card.getAttribute('data-id'),
          p = P.find(function (x) {
            return x.id === id;
          });
        if (p && st && st !== (p.stage || 'Backlog')) {
          var was = p.stage || 'Backlog';
          patch('plans', id, { stage: st })
            .then(function () {
              toastUndo('Moved to ' + st + '.', function () {
                return patch('plans', id, { stage: was });
              });
            })
            .catch(handleErr);
        }
      }
      card.addEventListener('pointermove', mv);
      card.addEventListener('pointerup', up);
      card.addEventListener('pointercancel', up);
    });
  });
}
/* pages: reorder blocks, and take one off the page with Undo */
function moveBlock(pg, cid, dir) {
  var l = (pg.containers || []).slice(),
    i = l.indexOf(cid),
    j = i + dir;
  if (i < 0 || j < 0 || j >= l.length) return;
  l.splice(i, 1);
  l.splice(j, 0, cid);
  patch('pages', pg.id, { containers: l }).catch(handleErr);
}
function hideBlock(pg, cid) {
  var was = (pg.containers || []).slice();
  patch('pages', pg.id, {
    containers: was.filter(function (x) {
      return x !== cid;
    }),
  })
    .then(function () {
      toastUndo('"' + cName(cid) + '" is off this page. It still exists under Containers.', function () {
        return patch('pages', pg.id, { containers: was });
      });
    })
    .catch(handleErr);
}
/* keyboard: the single-pointer and no-pointer alternative to dragging (WCAG 2.5.7, 2.1.1) */
document.addEventListener('keydown', function (e) {
  if (
    S.view !== 'map' ||
    !S.sel ||
    dlg.open ||
    S.dragging ||
    /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((e.target && e.target.tagName) || '')
  )
    return;
  var b = boxOf(S.sel, MAIN);
  if (!b || b.kind === 'group') return;
  var st = e.shiftKey ? 1 : 8,
    dx = { ArrowLeft: -st, ArrowRight: st }[e.key] || 0,
    dy = { ArrowUp: -st, ArrowDown: st }[e.key] || 0;
  if (dx || dy) {
    e.preventDefault();
    moveBox(b.o.id, b.kind, Math.max(0, b.x + dx), Math.max(0, b.y + dy), MAIN).catch(handleErr);
    return;
  }
  if (e.key === 'Enter' || e.key === 'F2') {
    var g = document.querySelector('#view .drag[data-id="' + S.sel + '"]');
    if (g) {
      e.preventDefault();
      inlineEdit(g.closest('svg'), S.sel, MAIN);
    }
  }
});
