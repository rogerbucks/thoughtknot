/* ---------- parts: an element inside another element (spec/36) ----------
 An element can hold other elements as its parts, such as a table and its rows. A part names its parent and its
 place among the parent's parts. Notes and items can both be parents and parts. A part stays in its parent's
 workspace and is never its own parent. Parts go as deep as you like; a stop at 50 catches runaway data.
 Deleting a parent takes its parts, as one change with one Undo. Moving a parent to another workspace takes its
 parts too; a part moved on its own leaves its parent and stands alone. Confirming a parent never confirms its parts:
 each part keeps its own trust label. A parent link is structure, not a research claim, so it is not a relation. */
var PARTS = { max: 50, batch: null, links: null };

/* the parts of an element, in order */
function elmKids(id) {
  if (!id) return [];
  var kids = (S.items || []).concat(
    (S.els || []).filter(function (e) {
      return e.type === 'note';
    }),
  );
  return kids
    .filter(function (x) {
      return x.parent === id;
    })
    .sort(function (a, b) {
      return (a.at || 0) - (b.at || 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    })
    .map(function (x) {
      return x.id;
    });
}
function elmParent(id) {
  var r = partRec(id);
  return (r && r.parent) || '';
}
/* the parts that go with an element when it is deleted or moved to another workspace (21zc narrows it) */
function elmOwnKids(id) {
  return elmKids(id);
}
/* the ids from the top parent down to this element */
function elmPath(id) {
  var out = [id],
    p = elmParent(id);
  while (p && out.length <= PARTS.max + 1 && out.indexOf(p) < 0) {
    out.unshift(p);
    p = elmParent(p);
  }
  return out;
}
/* an element as it will be once the change being checked is written */
function partRec(id) {
  if (PARTS.batch && id in PARTS.batch) return PARTS.batch[id];
  var it = recNow('items', id);
  if (it) return it;
  var n = recNow('boardels', id);
  return n && n.type === 'note' ? n : null;
}
/* how many levels of parts sit below an element */
function partHeight(id, seen) {
  seen = seen || {};
  if (seen[id]) return 0;
  seen[id] = 1;
  return elmKids(id).reduce(function (m, k) {
    return Math.max(m, 1 + partHeight(k, seen));
  }, 0);
}
function partCheck(w) {
  if (w.kind === 'del' || (w.c !== 'items' && w.c !== 'boardels')) return;
  var d = w.data || {};
  if (!('parent' in d) || !d.parent) return;
  var ex = recNow(w.c, w.id),
    me = Object.assign({}, ex || {}, d);
  if (w.c === 'boardels' && me.type !== 'note') throw IntegrityError('Only a note or an item can be a part.');
  var par = partRec(d.parent);
  if (d.parent === w.id) throw IntegrityError('A note cannot be a part of itself.');
  if (!par) throw IntegrityError('A part needs a parent note or item that exists.');
  if (par.topic !== me.topic) throw IntegrityError('A part must be in the same workspace as its parent.');
  var up = 1,
    p = par.parent;
  while (p) {
    if (p === w.id) throw IntegrityError('A note cannot be inside its own part.');
    up++;
    if (up > PARTS.max + 1) break;
    p = (partRec(p) || {}).parent;
  }
  if (up + partHeight(w.id) > PARTS.max)
    throw IntegrityError('Notes go at most ' + PARTS.max + ' levels deep, to stop runaway data.');
}
gw.guard(partCheck);
/* A many-record change is checked step by step, so each step sees the others. A parent made or moved in the same
 change counts. So does a contains link, which is a placement inside a note (21zc). */
var partRunOps = runOps;
runOps = function (ops) {
  var was = PARTS.batch,
    wasL = PARTS.links,
    b = {},
    L = null;
  (ops || []).forEach(function (op) {
    var r = gwPathRec(op.set || op.upd || op.del);
    if (r.c === 'placements') {
      L = L || {};
      L[r.id] = op.del ? null : Object.assign({}, op.upd ? recNow(r.c, r.id) || {} : {}, op.data, { id: r.id });
      return;
    }
    if (r.c !== 'items' && r.c !== 'boardels') return;
    if (op.del) b[r.id] = b[r.id] === undefined ? null : b[r.id];
    else b[r.id] = Object.assign({}, op.upd ? recNow(r.c, r.id) || {} : {}, op.data, { id: r.id });
  });
  PARTS.batch = b;
  PARTS.links = L;
  try {
    return partRunOps.apply(this, arguments);
  } finally {
    PARTS.batch = was;
    PARTS.links = wasL;
  }
};
/* deleting an element takes its parts, and theirs in turn */
['items', 'boardels'].forEach(function (c) {
  gw.cascade(c, function (id) {
    return elmOwnKids(id).map(function (k) {
      return [recNow('items', k) ? 'items' : 'boardels', k];
    });
  });
});

/* ---------- moving to another workspace ---------- */
/* Parts follow a moved parent. A part moved without its parent stands alone in its new workspace. */
var partSplitPlan = splitPlan;
splitPlan = function () {
  var pl = partSplitPlan.apply(this, arguments),
    has = {};
  pl.moves.forEach(function (m) {
    has[m.k + '|' + m.o.id] = 1;
  });
  var add = function (id, d) {
    if (d > PARTS.max) return;
    elmOwnKids(id).forEach(function (k) {
      var it = recNow('items', k),
        key = it ? 'items' : 'els',
        o = it || recNow('boardels', k);
      if (!has[key + '|' + k]) {
        has[key + '|' + k] = 1;
        pl.moves.push({ k: key, o: o });
      }
      add(k, d + 1);
    });
  };
  pl.moves.slice().forEach(function (m) {
    if (m.k === 'items' || m.k === 'els') add(m.o.id, 0);
  });
  return pl;
};
var partMoveOps = moveOps;
moveOps = function (list) {
  var ops = partMoveOps.apply(this, arguments),
    ids = {};
  (list || []).forEach(function (x) {
    ids[x.o.id] = 1;
  });
  ops.forEach(function (op) {
    if (op.set && op.data && op.data.parent && !ids[op.data.parent]) {
      delete op.data.parent;
      delete op.data.at;
    }
  });
  return ops;
};

/* ---------- changing parts, each one change with Undo ---------- */
function elmSetParent(id, parentId) {
  var c = recNow('items', id) ? 'items' : 'boardels',
    f = { parent: parentId || '' };
  if (parentId) f.at = elmKids(parentId).length;
  return gw.patch(c, id, f, { by: 'you', why: parentId ? 'Put inside' : 'Take out' });
}
/* a new part's record, ready to save, or null when the parent is gone.
 A part has its parent's kind, or is a note when the parent has none. */
function elmPartRec(parentId, text, more) {
  var par = partRec(parentId);
  if (!par) return null;
  var id = uid(),
    at = elmKids(parentId).length,
    item = !!recNow('items', parentId),
    rec = item
      ? {
          topic: par.topic,
          kind: par.kind,
          ref: elmRef(par.topic, par.kind),
          name: String(text || 'New part').slice(0, 300),
          status: 'not checked',
        }
      : {
          topic: par.topic,
          type: 'note',
          container: par.container || 'main',
          text: String(text || 'New part'),
          x: (par.x || 0) + 20,
          y: (par.y || 0) + 80 + at * 40,
          by: 'you',
        };
  Object.assign(rec, { parent: parentId, at: at, createdAt: now() }, more || {});
  return { c: item ? 'items' : 'boardels', id: id, rec: rec };
}
/* the steps that save a new part: its record, and its contains link where the workspace uses links (21zc) */
function elmPartOps(p) {
  var ops = [opNew(p.c, p.rec.topic, p.id, p.rec)];
  if (p.link) ops.push(opNew('placements', p.link.rec.topic, p.link.id, p.link.rec));
  return ops;
}
function elmAddPart(parentId, text, more) {
  var p = elmPartRec(parentId, text, more),
    how = { by: 'you', why: 'Add a part' };
  if (!p) return Promise.reject(new Error('That note is gone.'));
  var done = function () {
    return p.id;
  };
  if (!p.link) return gw.put(p.c, p.id, p.rec, how).then(done);
  /* a part and its link are one change; a many-record change skips the vocabulary role check of a single save (73) */
  try {
    if (typeof vocabWriteCheck === 'function') vocabWriteCheck(p.c, p.id, p.rec, false);
  } catch (e) {
    return Promise.reject(e);
  }
  return gw.run(elmPartOps(p), 'Add a part', how).then(done);
}

if (window.__calls && window.__store)
  window.__parts = {
    /* by name, so the links module's versions answer (21zc) */
    kids: function (id) {
      return elmKids(id);
    },
    parent: function (id) {
      return elmParent(id);
    },
    path: elmPath,
    set: function (id, p) {
      return elmSetParent(id, p);
    },
    add: elmAddPart,
    split: function (ids) {
      var pl = splitPlan({ pages: [], containers: [], items: ids, notes: [] }, {});
      return moveOps(pl.moves, T.id, 'tnew', 'p')
        .filter(function (op) {
          return op.set && op.data && op.data.topic === 'tnew' && /\/(items|boardels)\//.test(op.set);
        })
        .map(function (op) {
          return op.set.split('/').pop() + (op.data.parent ? '<' + op.data.parent : '');
        })
        .sort();
    },
  };
