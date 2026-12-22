/* Canvas, move and select (spec/40): a box stays where it is dropped, picked boxes act as one, and links follow a
   drag. A drop shows its new place at once and holds it until the store has it, so nothing jumps back meanwhile. */
var CVM = { hold: {}, live: null, nudge: null, wait: 3000 };

/* ---------- held places ---------- */
function cvKey(id, c) {
  return id + '|' + ((c && c.cid) || 'main');
}
/* the place the store holds, whatever this screen shows meanwhile */
var cvStored = boxOf;
boxOf = function (id, c) {
  var b = cvStored.apply(this, arguments);
  if (!b || b.kind === 'group') return b;
  var h = CVM.hold[cvKey(id, c)],
    v = CVM.live;
  if (h) {
    b.x = h.x;
    b.y = h.y;
  }
  if (v && v.ids[id]) {
    b.x += v.dx;
    b.y += v.dy;
  }
  return b;
};
/* true once the drawn records show each place, or after a few seconds if they never do */
function cvSeen(hs) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      var there = hs.every(function (h) {
        var b = cvStored(h.id, h.c);
        return !b || (b.x === h.x && b.y === h.y);
      });
      if (there || now() - t0 > CVM.wait) ok(there);
      else setTimeout(look, 40);
    })();
  });
}
function cvLetGo(hs) {
  hs.forEach(function (h) {
    if (CVM.hold[h.key] === h) delete CVM.hold[h.key];
  });
}
/* Shows each place in list ([{id, x, y}]) at once, then runs the save. A second move of the same box waits for the
   first to land, so a quick second drag never looks like someone else's change. */
function cvWrite(list, c, save) {
  var before = [],
    hs = list.map(function (m) {
      var key = cvKey(m.id, c),
        old = CVM.hold[key];
      if (old) before.push(old.done);
      return (CVM.hold[key] = { key: key, id: m.id, c: c, x: Math.round(m.x), y: Math.round(m.y) });
    });
  var go;
  if (before.length) go = Promise.all(before).then(save);
  else
    try {
      go = Promise.resolve(save());
    } catch (e) {
      go = Promise.reject(e);
    }
  var done = go
    .then(
      function () {
        return cvSeen(hs);
      },
      function () {
        return false;
      },
    )
    .then(function (there) {
      cvLetGo(hs);
      if (!there) render();
    });
  hs.forEach(function (h) {
    h.done = done;
  });
  return go;
}
var cvMoveOne = moveBox;
moveBox = function (id, kind, x, y, c) {
  var self = this,
    args = arguments;
  return cvWrite([{ id: id, x: x, y: y }], c || MAIN, function () {
    return cvMoveOne.apply(self, args);
  });
};

/* ---------- several boxes in one change ---------- */
function cvRec(id) {
  return EL.find(function (e) {
    return e.id === id;
  });
}
function cvMoveOps(list, c) {
  var ops = [];
  list.forEach(function (m) {
    var f = { x: Math.round(m.x), y: Math.round(m.y) };
    if (m.kind === 'item') {
      var k = lkey(m.id, c),
        l = recNow('layout', k);
      ops.push(
        l
          ? opUpd('layout', l, Object.assign({ by: 'you' }, f))
          : opNew('layout', T.id, k, Object.assign({ topic: T.id, item: m.id, container: c.cid, by: 'you' }, f)),
      );
    } else if (m.kind !== 'card') {
      var r = recNow('boardels', m.id);
      if (r) ops.push(opUpd('boardels', r, f));
    }
  });
  return ops;
}
/* list: [{id, kind, x, y}]. One change with one Undo; a page's cards keep their own way of saving. */
function cvMoveMany(list, c, msg) {
  var was = list.map(function (m) {
      var b = boxOf(m.id, c);
      return { id: m.id, kind: m.kind, x: b.x, y: b.y };
    }),
    cards = function (l) {
      return Promise.all(
        l
          .filter(function (m) {
            return m.kind === 'card';
          })
          .map(function (m) {
            return cvMoveOne(m.id, m.kind, m.x, m.y, c);
          }),
      );
    };
  return cvWrite(list, c, function () {
    var ops = cvMoveOps(list, c);
    return (ops.length ? runOps(ops, 'Move ' + list.length + ' boxes') : Promise.resolve([])).then(function (log) {
      return cards(list).then(function () {
        return log;
      });
    });
  }).then(function (log) {
    bev('You moved ' + list.length + ' boxes together');
    if (msg)
      toastUndo(msg, function () {
        return cvWrite(was, c, function () {
          return undoOps(log).then(function () {
            return cards(was);
          });
        });
      });
    return log;
  });
}

/* ---------- dragging: the picked boxes and the links move with the pointer ---------- */
/* a picked group stands for everything in it */
function cvWithin(ids) {
  var out = [];
  ids.forEach(function (id) {
    var g = grpById(id),
      add = g
        ? [id].concat(
            leaves(g),
            subGroups(g).map(function (x) {
              return x.id;
            }),
          )
        : [id];
    add.forEach(function (x) {
      if (out.indexOf(x) < 0) out.push(x);
    });
  });
  return out;
}
/* called as a drag starts: d.mem are the other boxes that move too, d.bars the links to redraw */
function cvDragStart(d, svg, c) {
  if (!d.edge && S.multi.length > 1 && S.multi.indexOf(d.id) >= 0) {
    d.many = true;
    d.mem = cvWithin(S.multi)
      .filter(function (id) {
        return id !== d.id;
      })
      .map(function (id) {
        var b = boxOf(id, c),
          g = b && svg.querySelector('.drag[data-id="' + id + '"]');
        return g ? { id: id, kind: b.kind, x: b.x, y: b.y, g: g } : null;
      })
      .filter(Boolean);
  }
  var all = [d].concat(d.mem || []);
  d.minX = d.x - Math.min.apply(null, all.map(cvX));
  d.minY = d.y - Math.min.apply(null, all.map(cvY));
  d.bars = cvBars(d, svg, c);
}
function cvX(b) {
  return b.x;
}
function cvY(b) {
  return b.y;
}
function cvBars(d, svg, c) {
  var ids = {};
  [d].concat(d.mem || []).forEach(function (m) {
    ids[m.id] = 1;
  });
  d.ids = ids;
  /* an end moves with the drag when it is one of the boxes, or a group that holds one */
  var end = function (id) {
    var g = !ids[id] && grpById(id);
    return {
      id: id,
      box: boxOf(id, c),
      on: !!ids[id],
      grp:
        !!g &&
        leaves(g).some(function (x) {
          return ids[x];
        }),
    };
  };
  return [].slice
    .call(svg.querySelectorAll('.bedge'))
    .map(function (g) {
      var key = g.getAttribute('data-id') || '',
        r = (key.slice(0, 2) === 'r:' ? R : EL).find(function (x) {
          return x.id === key.slice(2);
        });
      if (!r) return null;
      var a = end(r.from),
        b = end(r.to),
        path = g.querySelector('path');
      if (!path || !a.box || !b.box || !(a.on || a.grp || b.on || b.grp)) return null;
      return { g: g, a: a, b: b, label: r.type === 'link' ? r.label : relLabel(r), cls: cvBarClass(path) };
    })
    .filter(Boolean);
}
function cvBarClass(path) {
  return (path.getAttribute('class') || '').replace(/^edge ?/, '');
}
/* redraws the links of what moves. r is the dragged box as it now looks. */
function cvDragLinks(d, c, r) {
  if (!d.bars || !d.bars.length) return;
  CVM.live = { ids: d.ids, dx: d.edge ? 0 : r.x - d.x, dy: d.edge ? 0 : r.y - d.y };
  try {
    d.bars.forEach(function (l) {
      var at = function (e) {
        if (d.edge && e.id === d.id) return r;
        return e.on || e.grp ? boxOf(e.id, c) || e.box : e.box;
      };
      l.g.replaceChildren.apply(l.g, [].slice.call(edgeEl(at(l.a), at(l.b), l.label, l.cls, '').childNodes));
    });
  } finally {
    CVM.live = null;
  }
}
/* where everything in a drag of several lands: [{id, kind, x, y}], groups left out because they follow their boxes */
function cvDropList(d) {
  var dx = d.nx - d.x,
    dy = d.ny - d.y;
  return [{ id: d.id, kind: d.b.kind, x: d.x, y: d.y }]
    .concat(d.mem || [])
    .filter(function (m) {
      return m.kind !== 'group';
    })
    .map(function (m) {
      return { id: m.id, kind: m.kind, x: m.x + dx, y: m.y + dy };
    });
}
/* the drop of a drag of several. Boxes keep the groups they are in. */
function cvDropMany(d, c, mode) {
  var list = cvDropList(d);
  if (mode === 'copy') return cvCopy(S.multi, c, d.nx - d.x, d.ny - d.y);
  return cvMoveMany(list, c, 'Moved ' + list.length + ' boxes.');
}
