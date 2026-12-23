/* ---------- contains: a note inside many notes (spec/36) ----------
 With contains links on, "inside" is a link of its own, not a parent field. A link
 is a placement that names its container (in) instead of a page, the note inside it (el) and its place there (at).
 So one note can sit in many notes, each with its own order. Being a placement, it needs no store listener of its
 own: the store allows only so many (33). The checks of parts hold for every link: no loops, no depth limit, one
 workspace, and a table row in one table only. A link is structure, not a research claim, so it never needs Confirm.
 Until a workspace is switched (topic.ctnLinks), parts keep their parent field and nothing here changes them.
 The functions that read parts keep their names: elmKids, elmParent and elmPath read links in a switched workspace. */
var CTN = { list: null, batch: null, idx: null };

function ctnId(inId, part) {
  return 'pt-' + inId + '-' + part;
}
/* the links that are records of their own, leaving out those a frame implies (21zu) */
function ctnStored(ls) {
  return ls.filter(function (l) {
    return !l.virtual;
  });
}
/* the note a link holds */
function ctnPart(l) {
  return (l && l.el && l.el.id) || '';
}
/* a link names a note as its container; a placement names a page or a note, never both */
gw.schema('placements', function (o) {
  if (!('in' in o) || o.in == null) return o;
  if (typeof o.in !== 'string' || !o.in) throw IntegrityError('A contains link must name its container.');
  if (o.page) throw IntegrityError('A placement is on a page or inside a note, not both.');
  return o;
});

/* is this workspace switched to contains links */
function ctnOn(tid) {
  return (
    !!tid &&
    (S.topics || []).some(function (t) {
      return t.id === tid && t.ctnLinks === true;
    })
  );
}
/* the links as they will be once the change being checked is written: PARTS.links holds its contains steps (21h) */
function ctnIndex() {
  var list = S.plc || [],
    b = PARTS.links || null;
  if (CTN.list === list && CTN.batch === b) return CTN.idx;
  var all = b
      ? list
          .filter(function (l) {
            return !(l.id in b);
          })
          .concat(
            Object.keys(b)
              .map(function (k) {
                return b[k];
              })
              .filter(Boolean),
          )
      : list,
    idx = { in: new Map(), of: new Map() },
    add = function (m, k, l) {
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(l);
    };
  all.forEach(function (l) {
    if (!l.in) return;
    add(idx.in, l.in, l);
    add(idx.of, ctnPart(l), l);
  });
  idx.in.forEach(function (ls) {
    ls.sort(function (a, b) {
      return (a.at || 0) - (b.at || 0) || (a.createdAt || 0) - (b.createdAt || 0);
    });
  });
  /* the first container a note was put in is its home */
  idx.of.forEach(function (ls) {
    ls.sort(function (a, b) {
      return (a.createdAt || 0) - (b.createdAt || 0) || (a.id < b.id ? -1 : 1);
    });
  });
  CTN.list = list;
  CTN.batch = b;
  CTN.idx = idx;
  return idx;
}
/* the links inside a note, in order; the links that hold a note, home first */
function ctnIn(id) {
  return ctnIndex().in.get(id) || [];
}
function ctnOf(id) {
  return ctnIndex().of.get(id) || [];
}
/* how many levels a note sits at, counting itself, along the longest way up */
function ctnUp(id, seen) {
  seen = seen || {};
  if (seen[id]) return 0;
  seen[id] = 1;
  return (
    1 +
    ctnOf(id).reduce(function (m, l) {
      return Math.max(m, ctnUp(l.in, Object.assign({}, seen)));
    }, 0)
  );
}
/* how many levels sit below a note */
function ctnDown(id, seen) {
  seen = seen || {};
  if (seen[id]) return 0;
  seen[id] = 1;
  return ctnIn(id).reduce(function (m, l) {
    return Math.max(m, 1 + ctnDown(ctnPart(l), Object.assign({}, seen)));
  }, 0);
}
/* every note above this one, by any way up */
function ctnAbove(id) {
  var out = {},
    walk = function (x, d) {
      if (d > PARTS.max + 2) return;
      ctnOf(x).forEach(function (l) {
        if (out[l.in]) return;
        out[l.in] = 1;
        walk(l.in, d + 1);
      });
    };
  walk(id, 0);
  return out;
}

/* every link is checked where every write passes, alone or in a many-record change */
function ctnGuard(w) {
  if (w.c !== 'placements' || w.kind === 'del') return;
  var me = Object.assign({}, recNow('placements', w.id) || {}, w.data || {});
  if (!me.in) return;
  var pid = ctnPart(me),
    inn = partRec(me.in),
    part = partRec(pid);
  if (w.id !== ctnId(me.in, pid)) throw IntegrityError('A contains link is named after its container and part.');
  if (me.in === pid) throw IntegrityError('A note cannot be inside itself.');
  if (!inn || !part) throw IntegrityError('A note can only go inside a note or item that exists.');
  if (inn.topic !== part.topic || (me.topic && me.topic !== inn.topic))
    throw IntegrityError('A note can only go inside a note in the same workspace.');
  if (!ctnOn(inn.topic) && !ctnGoing(inn.topic)) throw IntegrityError('This workspace keeps one parent for each part.');
  if (ctnAbove(me.in)[pid]) throw IntegrityError('A note cannot be inside its own part.');
  if (ctnUp(me.in) + ctnDown(pid) > PARTS.max)
    throw IntegrityError('Notes go at most ' + PARTS.max + ' levels deep, to stop runaway data.');
  if (!tblOf(me.in)) return;
  if (
    ctnOf(pid).some(function (l) {
      return l.id !== w.id && tblOf(l.in);
    })
  )
    throw IntegrityError('A table row lives in one table. Link it from the other table instead.');
  if (ctnIn(me.in).length > TBL.maxRows)
    throw IntegrityError('A table holds up to ' + TBL.maxRows + ' rows. Use a Live list for more.');
}
gw.guard(ctnGuard);

/* ---------- reading parts through links ---------- */
function ctnHere(id) {
  var r = id && partRec(id);
  return !!r && ctnOn(r.topic);
}
var ctnKids0 = elmKids;
elmKids = function (id) {
  if (!ctnHere(id)) return ctnKids0.apply(this, arguments);
  return ctnIn(id)
    .map(ctnPart)
    .filter(function (k) {
      return !!partRec(k);
    });
};
var ctnParent0 = elmParent;
elmParent = function (id) {
  if (!ctnHere(id)) return ctnParent0.apply(this, arguments);
  var l = ctnOf(id).find(function (x) {
    return !!partRec(x.in);
  });
  return l ? l.in : '';
};
/* every note this one is inside, home first */
function elmParents(id) {
  if (!ctnHere(id)) {
    var p = elmParent(id);
    return p ? [p] : [];
  }
  return ctnOf(id)
    .map(function (l) {
      return l.in;
    })
    .filter(function (x) {
      return !!partRec(x);
    });
}
/* The parts that go when a note is deleted, in a switched workspace: only those held nowhere else. A part placed on
   a page the note is not on is held there. A note that opens as a page keeps every part (spec/54). */
var ctnOwn0 = elmOwnKids;
elmOwnKids = function (id) {
  if (!ctnHere(id)) return ctnOwn0.apply(this, arguments);
  if (
    (S.pgs || []).some(function (pg) {
      return pg.note === id;
    })
  )
    return [];
  var mine = {};
  placementsOf(id).forEach(function (pl) {
    mine[pl.page] = 1;
  });
  return elmKids(id).filter(function (k) {
    return (
      ctnOf(k).every(function (l) {
        return l.in === id;
      }) &&
      placementsOf(k).every(function (pl) {
        return mine[pl.page];
      })
    );
  });
};
