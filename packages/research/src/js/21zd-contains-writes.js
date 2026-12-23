/* ---------- contains: putting a note inside, taking it out (spec/36) ----------
 In a workspace switched to links, each change below is one change with one Undo.
 Put inside adds one more container and keeps the others. Take out removes one link: the note stays in its other
 containers and in the workspace. Moving a part (elmSetParent) still means "only inside this one".
 Deleting a note takes its links, and the parts held nowhere else. A move to another workspace takes the
 links whose two ends both move. A link that would cross workspaces is dropped, and Undo brings it back. */
var CTN_HOW = { by: 'you', why: 'Contains' };

function ctnEl(id) {
  return { c: recNow('items', id) ? 'items' : 'boardels', id: id };
}
/* the change that puts note id inside container inId: last in its order, or at a place given (several in one go) */
function ctnPutOps(id, inId, at) {
  var par = partRec(inId),
    lid = ctnId(inId, id);
  if (!par) throw new Error('That note is gone.');
  if (recNow('placements', lid)) return [];
  return [
    opNew('placements', par.topic, lid, {
      topic: par.topic,
      in: inId,
      el: ctnEl(id),
      at: typeof at === 'number' ? at : ctnIn(inId).length,
      by: 'you',
      createdAt: now(),
    }),
  ];
}
/* the steps that delete links; a frame's links (21zu) are read from the frame, so there is nothing to delete */
function ctnLinkOps(links) {
  links = ctnStored(links);
  return links.length
    ? dropOps(
        links.map(function (l) {
          return { k: 'plc', o: l };
        }),
      )
    : [];
}
function ctnRun(ops, label) {
  if (!ops.length) return Promise.resolve([]);
  return gw.run(ops, label, CTN_HOW).then(function (log) {
    WS.last = { label: label, log: log };
    return log;
  });
}
/* put a note inside one more note */
function ctnPutIn(id, inId) {
  try {
    return ctnRun(ctnPutOps(id, inId), 'Put inside');
  } catch (e) {
    return Promise.reject(e);
  }
}
/* take a note out of one container; it stays everywhere else */
function ctnTakeOut(id, inId) {
  return ctnRun(
    ctnLinkOps(
      ctnOf(id).filter(function (l) {
        return l.in === inId;
      }),
    ),
    'Take out',
  );
}
/* a new place for a note inside one container; the others keep theirs */
function ctnMoveTo(id, inId, at) {
  var list = ctnIn(inId).filter(function (l) {
      return ctnPart(l) !== id;
    }),
    me = recNow('placements', ctnId(inId, id));
  if (!me) return Promise.reject(new Error('That note is not inside it.'));
  list.splice(Math.max(0, Math.min(at, list.length)), 0, me);
  var ops = [];
  list.forEach(function (l, i) {
    if (l.at !== i) ops.push(opUpd('placements', recNow('placements', l.id), { at: i }));
  });
  return ctnRun(ops, 'Move inside');
}

/* ---------- the part helpers write links in a switched workspace ---------- */
var ctnPartRec0 = elmPartRec;
elmPartRec = function (parentId) {
  var p = ctnPartRec0.apply(this, arguments);
  if (!p || !ctnHere(parentId)) return p;
  var at = p.rec.at;
  delete p.rec.parent;
  delete p.rec.at;
  p.link = {
    id: ctnId(parentId, p.id),
    rec: {
      topic: p.rec.topic,
      in: parentId,
      el: { c: p.c, id: p.id },
      at: at,
      by: 'you',
      createdAt: p.rec.createdAt || now(),
    },
  };
  return p;
};
var ctnSetParent0 = elmSetParent;
elmSetParent = function (id, parentId) {
  if (!ctnHere(id)) return ctnSetParent0.apply(this, arguments);
  try {
    var ops = ctnLinkOps(
      ctnOf(id).filter(function (l) {
        return l.in !== parentId;
      }),
    );
    if (parentId) ops = ops.concat(ctnPutOps(id, parentId));
    return gw.run(ops, parentId ? 'Put inside' : 'Take out', { by: 'you', why: parentId ? 'Put inside' : 'Take out' });
  } catch (e) {
    return Promise.reject(e);
  }
};

/* a note given a kind becomes an item under the same id: the links that hold it say so */
var ctnKind0 = elmKindOps;
elmKindOps = function (noteId) {
  return ctnKind0.apply(this, arguments).concat(
    ctnStored(ctnOf(noteId)).map(function (l) {
      return opUpd('placements', l, { el: { c: 'items', id: noteId } });
    }),
  );
};

/* ---------- deleting and moving ---------- */
/* a deleted note takes the links inside it and the links that hold it */
['items', 'boardels'].forEach(function (c) {
  gw.cascade(c, function (id) {
    return ctnStored(ctnIn(id).concat(ctnOf(id))).map(function (l) {
      return ['placements', l.id];
    });
  });
});
var ctnSplit0 = splitPlan;
splitPlan = function () {
  var pl = ctnSplit0.apply(this, arguments);
  var moving = {};
  pl.moves.forEach(function (m) {
    if (m.k === 'items' || m.k === 'els') moving[m.o.id] = 1;
  });
  (S.plc || []).forEach(function (l) {
    if (!l.in) return;
    if (moving[l.in] && moving[ctnPart(l)]) pl.moves.push({ k: 'plc', o: l });
    else if (moving[l.in] || moving[ctnPart(l)]) pl.drop.push({ k: 'plc', o: l });
  });
  return pl;
};

if (window.__calls && window.__store)
  window.__ctn = {
    put: ctnPutIn,
    out: ctnTakeOut,
    move: ctnMoveTo,
    kids: elmKids,
    parents: elmParents,
    up: ctnUp,
    down: ctnDown,
    split: function (notes) {
      var pl = splitPlan({ pages: [], containers: [], items: [], notes: notes }, {}),
        ids = function (l) {
          return l
            .filter(function (m) {
              return m.k === 'plc' && m.o.in;
            })
            .map(function (m) {
              return m.o.id;
            })
            .sort()
            .join(',');
        };
      return 'moves ' + (ids(pl.moves) || 'none') + ' · drops ' + (ids(pl.drop) || 'none');
    },
  };
