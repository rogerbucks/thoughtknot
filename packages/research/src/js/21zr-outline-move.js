/* ---------- Outline: moving lines (spec/36). ----------
 A line can go before or after another line, into a group, inside a note, or to another canvas of the page or its
 sub-pages. This file makes the steps of each move. The buttons and keys are in 21zt, and the drag is in 21zs.
 It writes the page's reading order (50c), so Document and Slides follow. On the canvas a note keeps its place. One
 that goes to another canvas takes a free place there. Its links and what is inside it go along. */

/* ---------- what is where ---------- */
function olColl(id) {
  return recNow('items', id) ? 'items' : 'boardels';
}
function olCtx(cid) {
  var c = cById(cid);
  return { cid: cid, filter: (c && c.filter) || {} };
}
function olOn(id, cid) {
  var c = olCtx(cid),
    e = recNow('boardels', id);
  if (e && !recNow('items', id)) return isImg(e) ? inC(e, c) : noteOn(e, c);
  return itemsIn(c).some(function (i) {
    return i.id === id;
  });
}
/* everything that only this element holds, at any depth: it goes along to another canvas */
function olUnder(id) {
  return elmKids(id).reduce(function (out, k) {
    return elmParents(k).length > 1 ? out : out.concat(k, olUnder(k));
  }, []);
}
/* the outer group an element reads under on a canvas, or '' */
function olGroupOf(id, cid) {
  var g = groupsIn({ cid: cid })
    .filter(function (x) {
      return leaves(x).indexOf(id) >= 0;
    })
    .sort(function (a, b) {
      return leaves(b).length - leaves(a).length;
    })[0];
  return g ? g.id : '';
}

/* ---------- to another canvas ---------- */
/* Where the elements go on the canvas: one takes a free slot, several keep their shape below everything there. */
function olSpots(ids, from, to) {
  var taken = allBoxes(null, olCtx(to)),
    spot = {};
  if (ids.length === 1) {
    spot[ids[0]] = freeSlot(taken, null);
    return spot;
  }
  var bs = ids.map(function (id) {
      return (olOn(id, from) && boxOf(id, olCtx(from))) || { x: 0, y: 0 };
    }),
    x0 = Math.min.apply(
      null,
      bs.map(function (b) {
        return b.x;
      }),
    ),
    y0 = Math.min.apply(
      null,
      bs.map(function (b) {
        return b.y;
      }),
    ),
    end = taken.reduce(function (m, b) {
      return Math.max(m, b.y + b.h + 60);
    }, 24);
  ids.forEach(function (id, i) {
    spot[id] = { x: Math.round(24 + bs[i].x - x0), y: Math.round(end + bs[i].y - y0) };
  });
  return spot;
}
/* Takes elements from one canvas to another. Gives the steps, and the fields to change on each element's own record. */
function olShift(ids, from, to) {
  var ops = [],
    fields = {},
    put = [],
    off = [],
    home = {},
    spot = olSpots(ids, from, to),
    dropLay = function (l) {
      ops = ops.concat(dropOps([{ k: 'lay', o: l }]));
    };
  ids.forEach(function (id) {
    var e = recNow('items', id) ? null : recNow('boardels', id),
      here = olOn(id, to),
      was = from !== to && layOf(id, olCtx(from)),
      there = layOf(id, olCtx(to)),
      p = spot[id];
    if (from === to && here) return;
    if (e && ((e.container || 'main') === from || (e.container || 'main') === 'main')) {
      home[id] = 1;
      if (there) dropLay(there);
      fields[id] = { container: to, x: there ? there.x : p.x, y: there ? there.y : p.y };
      return;
    }
    if (was) dropLay(was);
    if (!e && from !== to && olOn(id, from) && !plfOwnBoard(id, olCtx(from)) && recNow('containers', from))
      off.push(id);
    if (!here) put.push({ id: id, x: p.x, y: p.y });
  });
  if (off.length) ops = ops.concat(itemListOps(off, from));
  if (put.length) ops = ops.concat(brPutOps(put, { cid: to }));
  EL.forEach(function (l) {
    if (l.type === 'link' && (l.container || 'main') === from && from !== to && (home[l.from] || home[l.to]))
      ops.push(opUpd('boardels', l, { container: to }));
  });
  return { ops: ops, fields: fields };
}
function olFieldOps(fields) {
  return Object.keys(fields).map(function (id) {
    var c = olColl(id);
    return opUpd(c, recNow(c, id), fields[id]);
  });
}

/* ---------- the steps of a move ---------- */
/* the reading order of the target page, with `ids` where `want` has them */
function olOrderOps(pg, cid, want, ids, fromPid) {
  want = want.filter(function (b) {
    return !b.g || b.ids.length;
  });
  var next = ordNumbers(pg, cid, want, ids);
  if (!ordHolds(want, next)) {
    /* numbered afresh, without the place the elements leave on another canvas of this page */
    var n = 0;
    next = {};
    ordSections(pg).forEach(function (c) {
      var blocks = c.id === cid ? want : c.kind === 'board' ? ordIds(ordCanvas(pg, c).blocks) : [];
      blocks.forEach(function (b) {
        b.ids.forEach(function (id) {
          if (next[id] == null && (c.id === cid || ids.indexOf(id) < 0)) next[id] = n++;
        });
      });
    });
  }
  var ops = ordAtOps(pg, next),
    sid = secId(pg.id, cid);
  ops.forEach(function (op) {
    var id = ids.find(function (x) {
      return gwPathRec(op.set || op.upd).id === plcId(pg.id, x);
    });
    if (!id) return;
    op.data.section = secById(sid) ? sid : '';
    /* a page an element moves to becomes its home, unless it is still on another page */
    if (op.set)
      op.data.home = !placementsOf(id).some(function (p) {
        return p.page !== fromPid;
      });
  });
  return ops;
}
function olWant(pg, cid, ids) {
  return ordIds(ordCanvas(pg, cById(cid)).blocks).map(function (b) {
    return {
      g: b.g,
      ids: b.ids.filter(function (id) {
        return ids.indexOf(id) < 0;
      }),
    };
  });
}
/* In a workspace with contains links (21zc), a move takes a note out of the one container it was dragged from. It stays
   in every other note that holds it. kids: the new order inside `par`, or nothing when it only comes out. */
function olLinkOps(n, par, kids) {
  var ops =
      n.par && n.par !== par
        ? ctnLinkOps(
            ctnOf(n.id).filter(function (l) {
              return l.in === n.par;
            }),
          )
        : [],
    held = {};
  ctnStored(ctnIn(par)).forEach(function (l) {
    held[ctnPart(l)] = l;
  });
  kids.forEach(function (k, at) {
    if (!held[k]) ops = ops.concat(ctnPutOps(k, par, at));
    else if (held[k].at !== at) ops.push(opUpd('placements', held[k], { at: at }));
  });
  return ops;
}
/* One element to a place. to: {pid, cid, g, before} on a canvas, or {pid, cid, par, i} inside a note. */
function olElOps(n, to) {
  var id = n.id,
    away = n.cid !== to.cid,
    was = olGroupOf(id, n.cid),
    g = to.par ? olGroupOf(to.par, to.cid) : to.g || '',
    fam = away ? [id].concat(olUnder(id)) : [id],
    /* a part that sat only inside its note needs a place of its own once it is out */
    S1 = away || !to.par ? olShift(fam, n.cid, to.cid) : { ops: [], fields: {} },
    f = (S1.fields[id] = S1.fields[id] || {}),
    ops = S1.ops;
  if (to.par) {
    if (elmPath(to.par).indexOf(id) >= 0) throw new Error('A note cannot go inside itself');
    var kids = elmKids(to.par).filter(function (k) {
        return k !== id;
      }),
      i = to.i == null ? kids.length : to.i;
    kids.splice(i, 0, id);
    if (ctnHere(id)) ops = ops.concat(olLinkOps(n, to.par, kids));
    else {
      if (n.par !== to.par) f.parent = to.par;
      kids.forEach(function (k, at) {
        var r = partRec(k);
        if (r.at !== at || (k === id && f.parent)) S1.fields[k] = Object.assign(S1.fields[k] || {}, { at: at });
      });
    }
  } else if (n.par && ctnHere(id)) ops = ops.concat(olLinkOps(n, '', []));
  else if (n.par) f.parent = '';
  if (!Object.keys(f).length) delete S1.fields[id];
  ops = ops.concat(olFieldOps(S1.fields));
  if (was && (away || was !== g)) ops = ops.concat(groupLeaveOps(fam, [n.cid]));
  if (to.par) return ops;
  if (g && (away || was !== g))
    ops.push(opUpd('boardels', grpById(g), { members: (grpById(g).members || []).concat(id) }));
  var pg = pageById(to.pid),
    want = olWant(pg, to.cid, [id]),
    b = want.find(function (x) {
      return x.g === g;
    });
  if (!b) return [];
  var j = to.before ? b.ids.indexOf(to.before) : -1;
  b.ids.splice(j < 0 ? b.ids.length : j, 0, id);
  return ops.concat(olOrderOps(pg, to.cid, want, [id], n.pid));
}
/* a whole group before another group, or last */
function olGroupOps(n, to) {
  var g = grpById(n.id),
    pg = pageById(to.pid),
    away = n.cid !== to.cid,
    src = ordIds(ordCanvas(pageById(n.pid), cById(n.cid)).blocks).find(function (b) {
      return b.g === n.id;
    }),
    ops = [];
  if (!src || to.before === n.id) return [];
  if (away) {
    var fam = leaves(g).reduce(function (out, id) {
        return out.concat([id].concat(olUnder(id)));
      }, []),
      S1 = olShift(
        fam.filter(function (id, i) {
          return fam.indexOf(id) === i && olOn(id, n.cid);
        }),
        n.cid,
        to.cid,
      );
    ops = S1.ops.concat(
      olFieldOps(S1.fields),
      [g].concat(subGroups(g)).map(function (x) {
        return opUpd('boardels', x, { container: to.cid });
      }),
    );
  }
  var want = olWant(pg, to.cid, src.ids).filter(function (b) {
      return b.g !== n.id;
    }),
    j = want.findIndex(function (b) {
      return to.before && b.g === to.before;
    });
  want.splice(j < 0 ? want.length : j, 0, { g: n.id, ids: src.ids.slice() });
  return ops.concat(olOrderOps(pg, to.cid, want, src.ids, n.pid));
}
/* a row of a table or list section: the section keeps its own order */
function olRowOps(n, before) {
  var ids = n.list
    .map(function (e) {
      return e.id;
    })
    .filter(function (id) {
      return id !== n.id;
    });
  ids.splice(before ? ids.indexOf(before) : ids.length, 0, n.id);
  return [opUpd('containers', recNow('containers', n.cid), { order: ids })];
}
function olSecOps(n, before) {
  var pg = pageById(n.pid),
    all = (pg.containers || []).filter(function (c) {
      return c !== n.cid;
    });
  all.splice(before ? all.indexOf(before) : all.length, 0, n.cid);
  return [opUpd('pages', pg, { containers: all })];
}
