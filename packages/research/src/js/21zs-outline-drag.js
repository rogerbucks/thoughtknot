/* ---------- Outline: dragging a line by its grip (spec/36). ----------
 A line on the list shows where the drop lands. A box round a line means the drop goes inside it. Escape cancels.
 A redraw waits until the drag ends. */
function olGrip(n) {
  return olCanMove(n)
    ? h('span', { class: 'olGrip', title: 'Drag to move', 'aria-hidden': 'true' }, icon('grip', 16))
    : h('span', { class: 'olGrip olNoGrip', 'aria-hidden': 'true' });
}
/* What a drop on line d does, for a pointer at `y`. r is the line, b is the line with all under it.
   Answers {m: the move, y: where to draw the line} or {m, box: true}. */
function olDropEl(n, d, y, r) {
  var part = (y - r.top) / r.height;
  if (d.k === 'sec' || d.k === 'loose') return { m: olTo(n, olPlace(d, { g: '' }), d), box: true };
  if (d.k === 'group') return { m: olTo(n, olPlace(d, { g: d.id }), d), box: true };
  if (!n.board) {
    var next = part < 0.5 ? d : d.list[d.i + 1];
    if (next && next.id === n.id) next = n.list[n.i + 1];
    return {
      m: {
        ops: function () {
          return olRowOps(n, next && next.id);
        },
      },
      y: part < 0.5 ? r.top : r.bottom,
    };
  }
  if (!n.img && !d.img && part > 0.3 && part < 0.7) return { m: olTo(n, olPlace(d, { par: d.id }), d), box: true };
  if (n.img && d.par) return null;
  /* just under an open note is the first place inside it */
  if (part >= 0.5 && !n.img && olIsOpen(d) && elmKids(d.id).length)
    return { m: olTo(n, olPlace(d, { par: d.id, i: 0 })), y: r.bottom };
  return { m: olBeside(n, d, part >= 0.5), y: part < 0.5 ? r.top : r.bottom };
}
function olDropGroup(n, d, y, b) {
  var move = function (before) {
    return {
      ops: function () {
        return olGroupOps(n, { pid: d.pid, cid: d.cid, before: before });
      },
    };
  };
  if (d.k === 'sec') return { m: Object.assign(move(null), { into: d }), box: true };
  var up = y < b.top + b.height / 2,
    next = up ? d.list[d.i] : d.list[d.i + 1];
  if (next && next.g.id === n.id) next = d.list[d.i + 2];
  return { m: move(next ? next.g.id : null), y: up ? b.top : b.bottom };
}
function olDropSec(n, d, y, b) {
  if (d.pid !== n.pid)
    return {
      m: {
        run: function () {
          return navMoveCont(n.cid, n.pid, { parent: d.pid });
        },
      },
      box: true,
    };
  if (d.k === 'page') return null;
  var up = y < b.top + b.height / 2,
    all = pageById(n.pid).containers || [],
    next = up
      ? d.cid
      : all.filter(function (c) {
          return c !== n.cid;
        })[
          all
            .filter(function (c) {
              return c !== n.cid;
            })
            .indexOf(d.cid) + 1
        ];
  return {
    m: {
      ops: function () {
        return olSecOps(n, next);
      },
    },
    y: up ? b.top : b.bottom,
  };
}
/* The root of a list of every page (`all`) is not a page: a drop on it makes a page a top-level one. */
function olDropPage(n, d, y, r, b) {
  var part = (y - r.top) / r.height,
    parent = (pageById(d.id) || {}).parent || '';
  if (d.top || (part > 0.3 && part < 0.7)) return { m: olPageTo(n, d.all ? '' : d.id, 1e6, d), box: true };
  var i = navSibs(T.id, parent, n.id).indexOf(pageById(d.id));
  return { m: olPageTo(n, parent, i + (part < 0.5 ? 0 : 1)), y: part < 0.5 ? r.top : b.bottom };
}
/* can a line of this sort be dropped on that one at all? */
function olTakes(n, d) {
  if (n.k === 'page') return d.k === 'page';
  if (n.k === 'sec') return d.k === 'sec' || (d.k === 'page' && !d.all && d.pid !== n.pid);
  if (n.k === 'group') return d.board && (d.k === 'group' || d.k === 'sec');
  if (!n.board) return d.k === 'el' && d.cid === n.cid && d.pid === n.pid;
  return !!d.board;
}
/* the line under the pointer, or the nearest one that takes this drop */
function olDropAt(tree, li, n, y) {
  var best = null,
    far = Infinity,
    whole = n.k === 'sec' || n.k === 'group';
  tree.querySelectorAll('.olRow').forEach(function (row) {
    var d = row.__ol;
    if (li.contains(row) || !olTakes(n, d)) return;
    var r = row.getBoundingClientRect(),
      b = row.parentNode.getBoundingClientRect(),
      z = whole && d.k === n.k ? b : r,
      off = y < z.top ? z.top - y : y > z.bottom ? y - z.bottom : 0;
    if (off < far || (off === far && z.height < best.z.height)) {
      far = off;
      best = { d: d, r: r, b: b, z: z, row: row };
    }
  });
  if (!best) return null;
  var a = [n, best.d, y],
    hit =
      n.k === 'page'
        ? olDropPage(n, best.d, y, best.r, best.b)
        : n.k === 'sec'
          ? olDropSec.apply(null, a.concat(best.b))
          : n.k === 'group'
            ? olDropGroup.apply(null, a.concat(best.b))
            : olDropEl.apply(null, a.concat(best.r));
  return hit && Object.assign(hit, { row: best.row, r: best.r });
}
function olGrab(ev) {
  var grip = ev.target.closest && ev.target.closest('.olGrip:not(.olNoGrip)'),
    row = grip && grip.closest('.olRow');
  if (!row || ev.button) return;
  ev.preventDefault();
  if (ED.open && ED.open.blur) ED.open.blur();
  var tree = ev.currentTarget,
    n = row.__ol,
    li = row.parentNode,
    line = h('div', { class: 'olLine', hidden: true }),
    hit = null,
    show = function () {
      tree.querySelectorAll('.olInto').forEach(function (x) {
        x.classList.remove('olInto');
      });
      line.hidden = !hit || !!hit.box;
      if (hit && hit.box) hit.row.classList.add('olInto');
      else if (hit)
        line.style.cssText = 'left:' + hit.r.left + 'px;width:' + hit.r.width + 'px;top:' + (hit.y - 1) + 'px';
    },
    move = function (e) {
      if (e.pointerId !== ev.pointerId) return;
      hit = olDropAt(tree, li, n, e.clientY);
      show();
      if (e.clientY < 90) window.scrollBy(0, -12);
      else if (e.clientY > innerHeight - 90) window.scrollBy(0, 12);
    },
    end = function (e) {
      if (e && e.pointerId != null && e.pointerId !== ev.pointerId) return;
      ['pointermove', 'pointerup', 'pointercancel'].forEach(function (k) {
        document.removeEventListener(k, k === 'pointermove' ? move : end);
      });
      document.removeEventListener('keydown', key, true);
      var m = e && e.type === 'pointerup' && hit && hit.m;
      hit = null;
      show();
      line.remove();
      li.classList.remove('olDrag');
      if (ED.open === li) ED.open = null;
      if (ED.missed) setTimeout(render, 0);
      ED.missed = false;
      if (m) olDo(n, m);
    },
    key = function (e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
  document.body.append(line);
  li.classList.add('olDrag');
  ED.open = li;
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', key, true);
}
