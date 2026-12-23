/* ---------- moving things on a slide (spec/53) ----------
   A press picks a thing. A second press on it picks the part under the pointer. A drag moves what is under it, and the
   round handle makes it wider. Lines show when it is level with something. The arrow keys and the buttons under the
   slide do the same, so nothing needs a drag (WCAG 2.2, 2.5.7). Each move is one change with Undo. */
var SPD = { pick: null, open: false, moved: false, near: 8, step: 8, far: 40, keep: 40, timer: 0, after: null };

/* ---------- what is picked ---------- */
function sptKey(box) {
  return [box.on, box.id, box.n, box.j].join('|');
}
function sptPick(box, part) {
  SPD.pick = box ? { key: sptKey(box), part: part == null ? -1 : part } : null;
  if (!box) SPD.open = false;
  SLV.sel = box && box.on !== 'head' && box.on !== 'group' ? box.id : '';
}
function sptCan(deck) {
  return canChange(T) && !SLD.tries[deck.root] && SLV.show !== deck.root;
}
/* the picked thing on the slide that is shown, with its place now; null when it is not there any more */
function sptNow(face) {
  face = face || document.querySelector('.slides:not(.show) .big>.slide');
  if (!SPD.pick || !face || !face.sptBoxes) return null;
  var box = face.sptBoxes.find(function (b) {
    return sptKey(b) === SPD.pick.key;
  });
  if (!box) return null;
  var part = box.parts[SPD.pick.part] || null;
  return { face: face, screen: face.sptScreen, box: box, part: part, node: (part || box).node };
}
/* a node's place in the slide's own units */
function sptRect(face, node) {
  var f = face.getBoundingClientRect(),
    r = node.getBoundingClientRect(),
    s = f.width / face.offsetWidth || 1;
  return { x: (r.left - f.left) / s, y: (r.top - f.top) / s, w: r.width / s, h: r.height / s };
}
/* the stored place of what is picked, or a new one where it is now */
function sptStart(o) {
  var b = o.box,
    all = sptSpots(b.page, b.id),
    was = sptFind(all, b, o.screen, o.part, b.parts),
    r = sptRect(o.face, o.node),
    q = was
      ? Object.assign({}, was)
      : { s: o.screen, on: b.on, n: b.n, j: b.j, x: Math.round(r.x), y: Math.round(r.y), w: Math.ceil(r.w), k: 1 };
  if (o.part) Object.assign(q, { h: o.part.h, i: o.part.i, c: o.part.c, n: b.n, j: b.j });
  return { q: q, was: was, all: all, r: r };
}
/* the element's places with q in it; the parts placed by hand go along with the whole */
function sptWith(st, o, q) {
  var dx = q.x - st.q.x,
    dy = q.y - st.q.y;
  return st.all
    .filter(function (x) {
      return x !== st.was;
    })
    .map(function (x) {
      return !o.part && x.h && sptOf(x, o.box, o.screen) ? Object.assign({}, x, { x: x.x + dx, y: x.y + dy }) : x;
    })
    .concat([q]);
}
/* some of it always stays on the slide */
function sptInside(q, r, size) {
  q.x = Math.round(Math.min(size[0] - SPD.keep, Math.max(SPD.keep - r.w, q.x)));
  q.y = Math.round(Math.min(size[1] - SPD.keep, Math.max(SPD.keep - r.h, q.y)));
  q.w = Math.round(Math.min(size[0] * 1.5, Math.max(SPD.keep, q.w)));
  return q;
}
/* ---------- one change, from a button or a key ---------- */
function sptChange(fn, msg) {
  sptFlush();
  var o = sptNow();
  if (!o) return;
  var st = sptStart(o),
    q = Object.assign({}, st.q);
  fn(q, st.r, SLD.sizes[o.screen], o);
  sptSave(o.box.page, o.box.id, sptWith(st, o, sptInside(q, st.r, SLD.sizes[o.screen])), msg);
}
/* keys pressed one after another are one change, saved when they stop */
function sptNudge(dx, dy) {
  var o = sptNow();
  if (!o) return;
  var st = sptStart(o),
    q = sptInside(Object.assign({}, st.q, { x: st.q.x + dx, y: st.q.y + dy }), st.r, SLD.sizes[o.screen]),
    b = o.box,
    spots = sptWith(st, o, q);
  sptLay(b, spots, o.screen);
  SPT.live[b.page + '/' + b.id] = { spots: spots };
  sptGrip(o.face);
  clearTimeout(SPD.timer);
  SPD.after = function () {
    SPD.after = null;
    sptSave(b.page, b.id, spots, 'Moved on the slide');
  };
  SPD.timer = setTimeout(sptFlush, 600);
}
function sptFlush() {
  clearTimeout(SPD.timer);
  if (SPD.after) SPD.after();
}

/* ---------- level with something ---------- */
function sptLines(o, size) {
  var side = size[0] === 1280 ? 64 : 22,
    top = size[0] === 1280 ? 44 : 20,
    x = [side, size[0] / 2, size[0] - side],
    y = [top, size[1] / 2, size[1] - top];
  o.face.sptBoxes.forEach(function (b) {
    [b].concat(b.parts).forEach(function (p) {
      if (p.node === o.node || p.node.contains(o.node) || o.node.contains(p.node)) return;
      var r = sptRect(o.face, p.node);
      x.push(r.x, r.x + r.w / 2, r.x + r.w);
      y.push(r.y, r.y + r.h / 2, r.y + r.h);
    });
  });
  return { x: x, y: y };
}
function sptNear(lines, from, len, by) {
  var best = null;
  lines.forEach(function (v) {
    [from, from + len / 2, from + len].forEach(function (p) {
      if (Math.abs(v - p) <= by && (!best || Math.abs(v - p) < Math.abs(best.d))) best = { d: v - p, at: v };
    });
  });
  return best;
}
function sptGuides(face, gx, gy) {
  face.querySelectorAll('.sld-gl').forEach(function (e) {
    e.remove();
  });
  if (gx) face.append(h('div', { class: 'sld-gl up', style: 'left:' + gx.at + 'px' }));
  if (gy) face.append(h('div', { class: 'sld-gl', style: 'top:' + gy.at + 'px' }));
}

/* ---------- a press is never lost ----------
   A save or a synced change draws the slide again. In the middle of a press that would replace the button, and the
   press would do nothing. So the drawing waits until the press ends. */
function sptHold(e) {
  if (S.dragging || !e.target.closest || !e.target.closest('.slides :is(button,.slide)')) return;
  S.dragging = true;
  S.missed = false;
  var ends = ['pointerup', 'pointercancel', 'contextmenu', 'blur'],
    end = function (ev) {
      /* a button that loses the focus says so too; only leaving the window counts */
      if (ev.type === 'blur' && ev.target !== window) return;
      ends.forEach(function (t) {
        window.removeEventListener(t, end, true);
      });
      S.dragging = false;
      if (S.missed) render();
    };
  ends.forEach(function (t) {
    window.addEventListener(t, end, true);
  });
}
document.addEventListener('pointerdown', sptHold, true);

/* ---------- the drag ---------- */
function sptHit(face, target) {
  var box = face.sptBoxes.find(function (b) {
    return b.node.contains(target);
  });
  if (!box) return null;
  return {
    box: box,
    part: box.parts.findIndex(function (p) {
      return p.node.contains(target);
    }),
  };
}
/* a drag takes the whole thing, or one part when a part of it is picked */
function sptDown(face, ev) {
  SPD.moved = false;
  if (ev.button || !ev.isPrimary) return;
  var grip = ev.target.closest('.sld-grip'),
    hit = grip ? null : sptHit(face, ev.target),
    mine = hit && SPD.pick && SPD.pick.key === sptKey(hit.box);
  /* a finger scrolls the page, until it is on what is picked */
  if (!grip && (!hit || (ev.pointerType === 'touch' && !mine))) return;
  if (ev.pointerType === 'touch' || grip) ev.preventDefault();
  sptFlush();
  var x0 = ev.clientX,
    y0 = ev.clientY,
    run = null,
    move = function (e) {
      if (e.pointerId !== ev.pointerId) return;
      if (!run) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < 4) return;
        if (hit) sptPick(hit.box, mine && SPD.pick.part >= 0 ? hit.part : -1);
        /* the slide may have been drawn again since the press, and the old one has no size any more */
        if (!face.isConnected) face = document.querySelector('.slides:not(.show) .big>.slide');
        run = face && sptDrag(face, !!grip);
        if (!run) return end();
        S.dragging = SPD.moved = true;
      }
      e.preventDefault();
      run.move((e.clientX - x0) / run.scale, (e.clientY - y0) / run.scale, e.altKey);
    },
    end = function (e) {
      if (e && e.pointerId !== ev.pointerId) return;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      document.removeEventListener('keydown', key, true);
      if (!run) return;
      S.dragging = false;
      if (e && e.type === 'pointerup') run.drop();
      else render();
    },
    key = function (e) {
      if (e.key !== 'Escape' || !run) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      end();
    };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', key, true);
}
function sptDrag(face, wide) {
  var o = sptNow(face);
  if (!o) return null;
  var st = sptStart(o),
    size = SLD.sizes[o.screen],
    lines = sptLines(o, size),
    scale = face.getBoundingClientRect().width / face.offsetWidth || 1,
    q = Object.assign({}, st.q);
  sptLay(o.box, sptWith(st, o, q), o.screen);
  o.node.classList.add('sld-drag');
  return {
    scale: scale,
    move: function (dx, dy, loose) {
      q = Object.assign({}, st.q);
      var gx = null,
        gy = null,
        by = loose ? -1 : SPD.near / scale;
      if (wide) {
        q.w = st.q.w + dx;
        gx = sptNear(lines.x, q.x + q.w, 0, by);
        if (gx) q.w += gx.d;
      } else {
        q.x += dx;
        q.y += dy;
        gx = sptNear(lines.x, q.x, st.r.w, by);
        gy = sptNear(lines.y, q.y, st.r.h, by);
        if (gx) q.x += gx.d;
        if (gy) q.y += gy.d;
      }
      sptInside(q, st.r, size);
      sptLay(o.box, sptWith(st, o, q), o.screen);
      sptGuides(face, gx, gy);
      sptGrip(face);
    },
    drop: function () {
      sptSave(o.box.page, o.box.id, sptWith(st, o, q), wide ? 'New width on the slide' : 'Moved on the slide');
    },
  };
}
/* a press: the thing first, then the part of it that was pressed; beside everything, nothing is picked */
function sptPress(face, ev) {
  if (SPD.moved) {
    SPD.moved = false;
    return;
  }
  if (ev.target.closest('.sld-grip')) return;
  sptFlush();
  var hit = sptHit(face, ev.target);
  if (!hit) {
    if (!SPD.pick) return;
    sptPick(null);
    return render();
  }
  var again = SPD.pick && SPD.pick.key === sptKey(hit.box);
  sptPick(hit.box, again ? hit.part : -1);
  /* a row of a table is what a cut starts at */
  var row = hit.box.on === 'table' && ev.target.closest('tr[data-id]');
  if (row) SLV.sel = row.getAttribute('data-id');
  render();
}

/* ---------- the keys ---------- */
/* True when the key was for what is picked. With the focus on the slide itself, the arrows change the slide. */
function sptKeys(face, e) {
  var by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key],
    hit = e.key === 'Enter' && sptHit(face, e.target),
    o = sptNow(face);
  if (hit) {
    var again = o && o.box === hit.box;
    sptPick(hit.box, !again ? -1 : hit.part >= 0 ? hit.part : hit.box.parts.length ? 0 : -1);
  } else if (e.key === 'Escape' && o) sptPick(o.part ? o.box : null);
  else if (by && o && e.target !== face) {
    e.preventDefault();
    var n = e.shiftKey ? SPD.far : SPD.step;
    sptNudge(by[0] * n, by[1] * n);
    return true;
  } else return false;
  e.preventDefault();
  e.stopPropagation();
  sptFlush();
  render();
  return true;
}

/* ---------- on the large slide ---------- */
function sptGrip(face) {
  if (face.sllDraw) face.sllDraw();
  var o = sptNow(face),
    g = face.querySelector(':scope>.sld-grip');
  if (!o) return g && g.remove();
  if (!g) {
    g = h('div', { class: 'sld-grip', 'aria-hidden': 'true' });
    face.append(g);
  }
  var r = sptRect(face, o.node),
    size = SLD.sizes[o.screen];
  g.style.left = Math.min(size[0] - 8, r.x + r.w) + 'px';
  g.style.top = Math.min(size[1] - 8, r.y + r.h) + 'px';
}
function sptBind(face, deck) {
  face.sptBoxes.forEach(function (b) {
    var key = sptKey(b),
      on = SPD.pick && SPD.pick.key === key;
    b.node.setAttribute('data-spot', '');
    b.node.setAttribute('data-mv', 'sp:' + key);
    b.node.setAttribute('tabindex', '0');
    if (!on) return;
    var part = b.parts[SPD.pick.part];
    b.node.classList.add(part ? 'half' : 'on');
    b.parts.forEach(function (p, i) {
      p.node.setAttribute('data-mv', 'sp:' + key + '|' + i);
      p.node.setAttribute('tabindex', '0');
      p.node.classList.add('sld-part');
      if (p === part) p.node.classList.add('on');
    });
  });
  if (!sptCan(deck)) return;
  face.classList.add('can');
  if (deck.set.split === 'fit') face.classList.add('fit');
  face.addEventListener('pointerdown', function (e) {
    sptDown(face, e);
  });
  /* once the slide is on the page, and before it is painted, so the handle is never missing under a pointer */
  Promise.resolve().then(function () {
    if (face.isConnected) sptGrip(face);
  });
}
