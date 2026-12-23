/* ---------- placements and sections (spec/36) ----------
 A placement puts one element on one page, in a section and at a place in the page's reading order. A section is a
 named part of a page, at most two levels deep. In this first step both sit beside today's board containers. The
 set-up turns each board container and each group into a section, and each element on it into a placement. It runs
 as one change with one Undo, after a backup, and running it again adds only what is missing. Deleting an element,
 a page or a section takes its placements with it. Board writes keep them in step, and views read them later. */
COLL.plc = 'placements';
COLL.secs = 'sections';
S.plc = S.plc || [];
S.secs = S.secs || [];
var PLC = { kinds: { boardels: 1, items: 1 }, placed: { note: 1, image: 1, ink: 1 } };

/* record checks: every placement names a page and an element; every section a page and a name */
function plcCheck(o, partial) {
  /* a placement inside a note names that note (in) instead of a page: a contains link (21zc) */
  if ((!partial && !o.in) || 'page' in o) {
    if (typeof o.page !== 'string' || !o.page) throw IntegrityError('A placement must name its page.');
  }
  if (!partial || 'el' in o) {
    var el = o.el;
    if (!el || typeof el !== 'object' || !PLC.kinds[el.c] || typeof el.id !== 'string' || !el.id)
      throw IntegrityError('A placement must name a note, picture, drawing or item.');
  }
  if ('section' in o && o.section != null && typeof o.section !== 'string')
    throw IntegrityError('A placement section must be a section id.');
  if ('at' in o && typeof o.at !== 'number') throw IntegrityError('A placement order must be a number.');
  return o;
}
function secCheck(o, partial) {
  if (!partial || 'page' in o) {
    if (typeof o.page !== 'string' || !o.page) throw IntegrityError('A section must name its page.');
  }
  if (!partial || 'name' in o) {
    if (typeof o.name !== 'string' || o.name.length > 200) throw IntegrityError('A section needs a short name.');
  }
  if (o.parent) {
    var up = secById(o.parent);
    if (up && up.parent) throw IntegrityError('Sections go at most two levels deep. Use a sub-page instead.');
  }
  return o;
}
gw.schema('placements', plcCheck);
gw.schema('sections', secCheck);

function secById(id) {
  return (S.secs || []).find(function (s) {
    return s.id === id;
  });
}
/* where an element sits: every placement of it, on any page (a note it is inside is not a page: 21zc) */
function placementsOf(id) {
  return (S.plc || []).filter(function (p) {
    return p.el && p.el.id === id && !p.in;
  });
}
function placementsOn(pageId) {
  return (S.plc || [])
    .filter(function (p) {
      return p.page === pageId;
    })
    .sort(function (a, b) {
      return (a.at || 0) - (b.at || 0);
    });
}
function sectionsOn(pageId) {
  return (S.secs || []).filter(function (s) {
    return s.page === pageId;
  });
}

/* deleting an element, page or section takes its placements (and a page's sections) with it */
function plcPairs(list, c) {
  return list.map(function (x) {
    return [c, x.id];
  });
}
gw.cascade('boardels', function (id) {
  return plcPairs(placementsOf(id), 'placements');
});
gw.cascade('items', function (id) {
  return plcPairs(placementsOf(id), 'placements');
});
gw.cascade('pages', function (id) {
  return plcPairs(placementsOn(id), 'placements').concat(plcPairs(sectionsOn(id), 'sections'));
});
gw.cascade('sections', function (id) {
  var kids = (S.secs || []).filter(function (s) {
    return s.parent === id;
  });
  var inside = (S.plc || []).filter(function (p) {
    return p.section === id;
  });
  return plcPairs(kids, 'sections').concat(plcPairs(inside, 'placements'));
});

/* stable ids, so a second run finds what the first made */
function plcId(pageId, elId) {
  return 'pl-' + pageId + '-' + elId;
}
function secId(pageId, fromId) {
  return 'sc-' + pageId + '-' + fromId;
}

/* what the set-up should hold for one page. Each board container and each top-level group gets a section. Each
 note, picture, drawing and placed item gets a placement. A group inside a group stays in its outer section. */
function plcWanted(tid, pg, home) {
  var secs = [],
    plcs = [],
    at = 0;
  (pg.containers || []).forEach(function (cid) {
    var cn = (S.cns || []).find(function (c) {
      return c.id === cid && c.topic === tid;
    });
    if (!cn || cn.kind !== 'board') return;
    var top = secId(pg.id, cid),
      inGroup = {};
    secs.push({
      id: top,
      data: { topic: tid, page: pg.id, name: cn.name || 'Canvas', parent: '', at: secs.length, from: cid },
    });
    (S.els || []).forEach(function (g) {
      if (g.type !== 'group' || g.container !== cid || g.topic !== tid) return;
      var nested = (S.els || []).some(function (o) {
        return o.type === 'group' && o.id !== g.id && (o.members || []).indexOf(g.id) >= 0;
      });
      if (nested) return;
      var sid = secId(pg.id, g.id);
      secs.push({
        id: sid,
        data: { topic: tid, page: pg.id, name: g.label || 'Group', parent: top, at: secs.length, from: g.id },
      });
      plcMembers(g, {}).forEach(function (m) {
        inGroup[m] = sid;
      });
    });
    function place(c, id) {
      plcs.push({
        id: plcId(pg.id, id),
        data: {
          topic: tid,
          page: pg.id,
          el: { c: c, id: id },
          section: inGroup[id] || top,
          at: at++,
          home: !!home[id],
        },
      });
    }
    (S.els || []).forEach(function (e) {
      if (e.container === cid && e.topic === tid && PLC.placed[e.type]) place('boardels', e.id);
    });
    (S.lay || []).forEach(function (l) {
      if (l.container !== cid || l.topic !== tid) return;
      var its = function (x) {
        return x.id === l.item;
      };
      if ((S.items || []).some(its)) place('items', l.item);
      else if ((S.els || []).some(its)) place('boardels', l.item);
    });
  });
  return { secs: secs, plcs: plcs };
}
/* a group's members, through groups inside it */
function plcMembers(g, seen) {
  seen[g.id] = 1;
  var out = [];
  (g.members || []).forEach(function (m) {
    if (seen[m]) return;
    var inner = (S.els || []).find(function (o) {
      return o.id === m && o.type === 'group';
    });
    out = out.concat(inner ? plcMembers(inner, seen) : [m]);
  });
  return out;
}
/* the steps that make what is missing: nothing already there is changed */
function plcSetUpOps(tid) {
  var ops = [],
    homeSet = {},
    pages = (S.pgs || [])
      .filter(function (p) {
        return p.topic === tid;
      })
      .sort(function (a, b) {
        return (a.at || 0) - (b.at || 0);
      });
  pages.forEach(function (pg) {
    var home = {};
    (S.els || []).forEach(function (e) {
      if (e.topic === tid && !homeSet[e.id] && (pg.containers || []).indexOf(e.container) >= 0) {
        home[e.id] = homeSet[e.id] = 1;
      }
    });
    var w = plcWanted(tid, pg, home);
    w.secs.forEach(function (s) {
      if (!secById(s.id)) ops.push(opNew('sections', tid, s.id, s.data));
    });
    w.plcs.forEach(function (p) {
      var has = (S.plc || []).some(function (x) {
        return x.id === p.id;
      });
      if (!has) ops.push(opNew('placements', tid, p.id, p.data));
    });
  });
  return ops;
}
/* A data step reads whole collections. It waits until every collection has answered once, so it never acts on a
 partial load. */
function plcLoaded() {
  return (
    !!SH.ready &&
    Object.keys(COLL).every(function (k) {
      return !!S.loaded[k];
    })
  );
}
function plcNotLoaded() {
  return new Error('Your store has not finished loading. Try again in a moment.');
}
/* the set-up for one workspace: a backup first, then one change with one Undo. Nothing to do writes nothing. A
 quiet set-up, which runs on its own, backs up only on a change and leaves the person's own Undo alone. */
function plcSetUp(tid, quiet) {
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  var ops = plcSetUpOps(tid);
  if (!ops.length) return Promise.resolve({ made: 0 });
  var label = 'Set up sections and placements';
  var backup = typeof bkSnapshot === 'function' ? Promise.resolve(bkSnapshot(!!quiet)) : Promise.resolve();
  return backup
    .then(function () {
      return gw.run(ops, label, { by: 'you', route: 'migrate', why: 'Page model: sections and placements' });
    })
    .then(function (log) {
      if (!quiet) WS.last = { label: label, log: log };
      return { made: ops.length };
    });
}

/* a shared page takes its sections and placements along (spec/08) */
var plcPartDocs = partDocs;
partDocs = function (kind, id) {
  var out = plcPartDocs.apply(this, arguments);
  if (kind !== 'page') return out;
  var seen = {};
  out.forEach(function (x) {
    seen[x.c + '/' + x.o.id] = 1;
  });
  sectionsOn(id)
    .map(function (o) {
      return { c: 'sections', o: o };
    })
    .concat(
      placementsOn(id).map(function (o) {
        return { c: 'placements', o: o };
      }),
    )
    .forEach(function (x) {
      if (!seen[x.c + '/' + x.o.id]) out.push(x);
    });
  return out;
};

/* the mock runtime's scenarios reach the set-up and its Undo */
if (window.__calls && window.__store)
  window.__plc = { setUp: plcSetUp, of: placementsOf, on: placementsOn, sections: sectionsOn };
