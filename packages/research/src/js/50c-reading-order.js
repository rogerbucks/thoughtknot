/* ---------- one reading order (spec/36) ----------
   A page is read as sections, then groups, then elements. Document, Outline and Slides all take that order from here.
   The order is each placement's `at`, a number, so most moves write one record. A drag on the canvas never changes
   it. A move here changes nothing else, but one into or out of a group changes who is in that group. */
function ordAts(pid) {
  var at = {};
  placementsOn(pid).forEach(function (p) {
    if (at[p.el.id] == null) at[p.el.id] = p.at || 0;
  });
  return at;
}
/* in reading order; what has no place yet comes last, in the order it was made */
function ordSort(list, at) {
  return list
    .map(function (e, i) {
      return { e: e, k: at[e.id] == null ? 1e9 + i : at[e.id], i: i };
    })
    .sort(function (a, b) {
      return a.k - b.k || a.i - b.i;
    })
    .map(function (x) {
      return x.e;
    });
}
/* a page's sections, in order */
function ordSections(pg) {
  return (pg.containers || [])
    .filter(function (cid) {
      return cById(cid) && !pHidden(pg.id, cid);
    })
    .map(cById);
}
/* one canvas: what sits in no group first, then each group. A group inside a group reads as part of the outer one. */
function ordCanvas(pg, c) {
  var E = elemsOf(c),
    at = ordAts(pg.id),
    /* a part whose parent is here too reads inside its parent (50i) */
    all = prtTop(
      ordSort(E.notes.concat(imgsIn(E.ctx), E.items), at).filter(function (e) {
        return !bHidden(E.ctx, e.id);
      }),
    ),
    left = {};
  all.forEach(function (e) {
    left[e.id] = 1;
  });
  var groups = groupsIn(E.ctx)
    .map(function (g) {
      return { g: g, ids: leaves(g) };
    })
    .sort(function (a, b) {
      return b.ids.length - a.ids.length;
    })
    .map(function (x) {
      var els = all.filter(function (e) {
        var mine = left[e.id] && x.ids.indexOf(e.id) >= 0;
        if (mine) delete left[e.id];
        return mine;
      });
      return { g: x.g, els: els };
    })
    .filter(function (x) {
      return x.els.length;
    });
  var rank = function (x) {
    return all.indexOf(x.els[0]);
  };
  groups.sort(function (a, b) {
    return rank(a) - rank(b);
  });
  var loose = all.filter(function (e) {
    return left[e.id];
  });
  return { ctx: E.ctx, blocks: [{ g: null, els: loose }].concat(groups), size: all.length };
}

/* ---------- changing the order ---------- */
function ordIds(blocks) {
  return blocks.map(function (b) {
    return {
      g: b.g ? b.g.id : '',
      ids: b.els.map(function (e) {
        return e.id;
      }),
    };
  });
}
/* do these numbers give this order? */
function ordHolds(want, at) {
  var last = -Infinity;
  return want.every(function (b) {
    if (!b.ids.length) return true;
    var first = Infinity,
      prev = -Infinity,
      ok = b.ids.every(function (id) {
        var k = at[id],
          up = k != null && k > prev;
        prev = k;
        first = Math.min(first, k);
        return up;
      });
    if (!b.g) return ok;
    ok = ok && first > last;
    last = first;
    return ok;
  });
}
/* numbers for the moved elements between their neighbours. Without room there, the whole page is numbered again. */
function ordNumbers(pg, cid, want, moved) {
  var at = ordAts(pg.id),
    next = Object.assign({}, at);
  want.forEach(function (b, bi) {
    var n = b.ids.filter(function (id) {
      return moved.indexOf(id) >= 0;
    });
    if (!n.length) return;
    var i = b.ids.indexOf(n[0]),
      lo = at[b.ids[i - 1]],
      hi = at[b.ids[i + n.length]];
    if (n.length === b.ids.length && b.g) {
      /* a whole group: its first element goes between its neighbours' first elements */
      var firstOf = function (x) {
        return x && x.g && x.ids.length ? at[x.ids[0]] : null;
      };
      lo = firstOf(want[bi - 1]);
      hi = firstOf(want[bi + 1]);
    }
    if (lo == null && hi == null) lo = 0;
    if (lo == null) lo = hi - 1;
    if (hi == null) hi = lo + 1;
    n.forEach(function (id, k) {
      next[id] = lo + ((hi - lo) * (k + 1)) / (n.length + 1);
    });
  });
  if (ordHolds(want, next)) return next;
  next = {};
  var n = 0;
  ordSections(pg).forEach(function (c) {
    var blocks = c.id === cid ? want : c.kind === 'board' ? ordIds(ordCanvas(pg, c).blocks) : [];
    blocks.forEach(function (b) {
      b.ids.forEach(function (id) {
        if (next[id] == null) next[id] = n++;
      });
    });
  });
  return next;
}
function ordAtOps(pg, next) {
  var ops = [];
  Object.keys(next).forEach(function (id) {
    var p = placementsOn(pg.id).find(function (x) {
      return x.el.id === id;
    });
    if (p) {
      if (p.at !== next[id]) ops.push(opUpd('placements', p, { at: next[id] }));
      return;
    }
    var c = itemById(id) ? 'items' : 'boardels',
      data = { topic: pg.topic, page: pg.id, el: { c: c, id: id }, section: '', at: next[id], home: false };
    ops.push(opNew('placements', pg.topic, plcId(pg.id, id), data));
  });
  return ops;
}
/* the steps that put one element in a group ('' for none), before another element or last */
function ordMoveOps(pg, c, id, gid, before) {
  var R0 = ordCanvas(pg, c),
    want = ordIds(R0.blocks),
    from = want.find(function (b) {
      return b.ids.indexOf(id) >= 0;
    }),
    to = want.find(function (b) {
      return b.g === gid;
    }),
    ops = [];
  if (!from || !to || before === id) return [];
  if (from !== to) {
    if (from.g) ops = groupLeaveOps([id], [c.id]);
    if (to.g) ops.push(opUpd('boardels', grpById(gid), { members: (grpById(gid).members || []).concat(id) }));
  }
  from.ids.splice(from.ids.indexOf(id), 1);
  to.ids.splice(before ? to.ids.indexOf(before) : to.ids.length, 0, id);
  want = want.filter(function (b) {
    return !b.g || b.ids.length;
  });
  return ops.concat(ordAtOps(pg, ordNumbers(pg, c.id, want, [id])));
}
/* a whole group, one place up or down among the groups */
function ordGroupOps(pg, c, gid, by) {
  var want = ordIds(ordCanvas(pg, c).blocks),
    i = want.findIndex(function (b) {
      return b.g === gid;
    }),
    j = i + by;
  if (i < 1 || j < 1 || j >= want.length) return [];
  var b = want.splice(i, 1)[0];
  want.splice(j, 0, b);
  return ordAtOps(pg, ordNumbers(pg, c.id, want, b.ids));
}
/* a whole section, one place up or down on the page. Sections this person hid keep their place. */
function ordSectionOps(pg, cid, by) {
  var shown = ordSections(pg).map(function (c) {
      return c.id;
    }),
    other = shown[shown.indexOf(cid) + by],
    all = (pg.containers || []).slice();
  if (!other) return [];
  all[all.indexOf(cid)] = other;
  all[(pg.containers || []).indexOf(other)] = cid;
  return [opUpd('pages', pg, { containers: all })];
}
/* where one press up or down takes an element: past its neighbour, or into the block next to its own */
function ordStep(pg, c, id, by) {
  var want = ordIds(ordCanvas(pg, c).blocks),
    bi = want.findIndex(function (b) {
      return b.ids.indexOf(id) >= 0;
    });
  if (bi < 0) return null;
  var ids = want[bi].ids,
    i = ids.indexOf(id),
    next = want[bi + by];
  if (by < 0 && i > 0) return { g: want[bi].g, before: ids[i - 1] };
  if (by > 0 && i < ids.length - 1) return { g: want[bi].g, before: ids[i + 2] || null };
  if (!next) return null;
  return { g: next.g, before: by > 0 ? next.ids[0] || null : null };
}

/* ---------- the order the canvas shows: rows from the top, and left to right in a row ---------- */
function ordByPlace(list, box) {
  var rows = [];
  list
    .map(function (x) {
      return { x: x, b: box(x) || { x: 0, y: 1e9, w: 0, h: 0 } };
    })
    .sort(function (a, b) {
      return a.b.y - b.b.y || a.b.x - b.b.x;
    })
    .forEach(function (o) {
      var row = rows[rows.length - 1];
      /* in the same row when its middle is above the bottom of the row's first box */
      if (row && o.b.y + o.b.h / 2 < row[0].b.y + row[0].b.h) row.push(o);
      else rows.push([o]);
    });
  return rows.reduce(function (out, row) {
    row.sort(function (a, b) {
      return a.b.x - b.b.x;
    });
    return out.concat(
      row.map(function (o) {
        return o.x;
      }),
    );
  }, []);
}
function ordCanvasOps(pg) {
  var next = {},
    n = 0;
  ordSections(pg).forEach(function (c) {
    if (c.kind !== 'board') return;
    var R0 = ordCanvas(pg, c),
      boxIn = function (e) {
        return boxOf(e.id, R0.ctx);
      },
      groups = ordByPlace(R0.blocks.slice(1), function (b) {
        return groupBox(b.g, R0.ctx);
      });
    [R0.blocks[0]].concat(groups).forEach(function (b) {
      ordByPlace(b.els, boxIn).forEach(function (e) {
        if (next[e.id] == null) next[e.id] = n++;
      });
    });
  });
  var at = ordAts(pg.id),
    same = Object.keys(next).sort(function (a, b) {
      return (at[a] == null ? 1e9 : at[a]) - (at[b] == null ? 1e9 : at[b]);
    });
  /* already in that order: nothing to write */
  if (
    same.every(function (id, i) {
      return at[id] != null && next[id] === i;
    })
  )
    return [];
  return ordAtOps(pg, next);
}
