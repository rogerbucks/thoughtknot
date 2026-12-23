/* ---------- many-record changes check the stored copies (spec/12, integrity rule 3) ----------
 A drag of five notes is one change, built from this page's copies. Before its first
 write, the stored copies are read. Where one is newer, the step is merged with it field by field, as a single save
 is. When both changed the same field, the whole change is refused, and nothing is written. The undo of each step goes
 back to the stored copy, not to an older one this page held. */
/* A few records are read one by one. Past this many in one collection, the collection is read once. */
var FRESH_MANY = 20;
function stepPath(op) {
  return op.set || op.upd || op.del;
}
/* Resolves to the stored copies by path: null where there is none, and no entry where that is not certain. topics gives
   the workspace of each path, so a long read takes one workspace only. */
function freshRead(paths, topics) {
  var by = {},
    got = {},
    real = {},
    jobs = [];
  /* a note kept with the items is read there (21za) */
  paths.forEach(function (p) {
    var o = oneParts(p),
      at = o && o.k === 'els' && oneTo(o, 'get') === 'items' ? storePath('items', o.home) + '/' + o.id : p,
      c = at.slice(0, at.lastIndexOf('/'));
    real[p] = at;
    (by[c] = by[c] || []).push(p);
  });
  /* and to a change of the item with its id, such as giving it a kind, that note is not an item yet */
  function take(p, d) {
    var o = oneParts(p);
    got[p] = o && o.k === 'items' && oneIsNote(d) ? null : d;
  }
  Object.keys(by).forEach(function (c) {
    var tids = {};
    by[c].forEach(function (p) {
      tids[(topics && topics[p]) || ''] = 1;
    });
    tids = Object.keys(tids);
    if (by[c].length > FRESH_MANY) jobs.push({ all: c, topic: tids.length === 1 ? tids[0] : '' });
    else
      by[c].forEach(function (p) {
        jobs.push({ one: p });
      });
  });
  return inChunks(jobs, function (j) {
    var all = j.all && SH.raw.collection(j.all),
      read = !all ? SH.raw.doc(j.one).get() : j.topic ? all.where('topic', '==', j.topic).get() : all.get();
    return read.then(
      function (r) {
        if (j.one) {
          take(j.one, r && r.exists ? r.data() || {} : null);
          return;
        }
        var want = {};
        by[j.all].forEach(function (p) {
          (want[real[p]] = want[real[p]] || []).push(p);
        });
        (r.docs || []).forEach(function (d) {
          (want[j.all + '/' + d.id] || []).forEach(function (p) {
            take(p, d.data() || {});
          });
        });
      },
      function () {},
    );
  }).then(function () {
    return got;
  });
}
/* the copy a step was built from */
function opBase(op, r) {
  if (op.undo && op.undo.set === stepPath(op)) return op.undo.data;
  var home = stepPath(op).indexOf('shared_') === 0 ? 's' : 'p',
    x = recNow(r.c, r.id);
  return x && (x._home || 'p') === home ? x : null;
}
function opsFresh(ops) {
  var first = {},
    over = gw.opts().route === 'restore',
    list = [];
  if (!SH.raw || !Array.isArray(ops)) return Promise.resolve(ops);
  ops.forEach(function (op) {
    var p = stepPath(op),
      r = revPath(p);
    if (!r || r.c === 'provenance' || first[p]) return;
    first[p] = { op: op, r: r, base: opBase(op, r) };
    list.push(p);
  });
  if (!list.length) return Promise.resolve(ops);
  /* a move: the same record is set elsewhere in this change. A place gets another id when its workspace changes. */
  var sets = {},
    topics = {};
  ops.forEach(function (op) {
    var r = op.set && revPath(op.set);
    if (r) sets[moveKey(r, op.data)] = op;
  });
  list.forEach(function (p) {
    topics[p] = (first[p].base || first[p].op.data || {}).topic;
  });
  return turnMany(turnKeys(list)).then(function (end) {
    ops.turn = end;
    return freshRead(list, topics).then(function (got) {
      ops.fresh = [];
      list.forEach(function (p) {
        var x = first[p],
          cur = got[p],
          op = x.op,
          held = (x.base && x.base.rev) || 0,
          own = !!cur && ownCopy(x.r.c, x.r.id, cur, held);
        if (cur && copyNewer(cur, x.base, held)) freshStep(x, p, cur, over, sets[moveKey(x.r, x.base || {})], own);
        if (!op.data) return ops.fresh.push({ r: x.r });
        ownWrite(x.r.c, x.r.id, op.data, own ? OWNW[x.r.c + '/' + x.r.id].from : Math.max(held, (cur && cur.rev) || 0));
        var note = raceNote(x.r.c, x.r.id, cur || (op.set ? raceNone(x.r.c, op.data) : null), op.data, !!op.upd);
        if (note) ops.fresh.push({ r: x.r, note: note });
      });
      /* a later step on the same record follows the rev of the first */
      ops.forEach(function (op) {
        var x = first[stepPath(op)];
        if (x && x.op !== op && op.data && x.op.data && (op.data.rev || 0) < x.op.data.rev) op.data.rev = x.op.data.rev;
      });
      return ops;
    });
  });
}
function turnKeys(paths) {
  return paths.map(function (p) {
    var r = revPath(p);
    return r.c + '/' + r.id;
  });
}
function moveKey(r, d) {
  return r.c === 'layout' && d && d.item ? 'layout/' + d.item + '/' + (d.container || '') : r.c + '/' + r.id;
}
function freshStep(x, path, cur, over, moved, own) {
  var op = x.op,
    r = x.r,
    base = x.base || (own ? cur : {}),
    mine = op.data,
    undo = own && op.undo && op.undo.set === path ? op.undo.data : null;
  if (op.del) {
    /* what someone else changed goes along with a moved record, and into the recycle bin with a deleted one */
    if (moved && moved !== op) moved.data = mergeStale(r.c, base, cur, moved.data, false, own);
  } else if (over) op.data = Object.assign({}, op.data, { rev: (cur.rev || 0) + 1 });
  else op.data = mergeStale(r.c, base, cur, op.data, !!op.upd, own);
  if (op.data) validateRec(r.c, Object.assign({ id: r.id }, op.data), !!op.upd);
  if (!own) op.undo = { set: path, data: cur };
  else if (undo && mine) op.undo = { set: path, data: undoOwn(cur, undo, mine, !!op.upd) };
}
/* Only this page was ahead of what it shows. The undo puts back the fields this step changed, and keeps the rest, such
   as words typed a moment before. The undo of a delete stays as it was made: it can go back to before a drag. */
function undoOwn(cur, undo, mine, partial) {
  var out = Object.assign({}, cur);
  (partial ? Object.keys(mine) : raceDiff(undo, mine)).forEach(function (k) {
    if (META[k]) return;
    if (undo[k] === undefined) delete out[k];
    else out[k] = undo[k];
  });
  return out;
}
/* An Undo of many records waits for their saves and reads the stored copies too. run(got) then checks and writes. */
function undoFresh(log, run) {
  var seen = {},
    topics = {},
    list = [];
  (log || []).forEach(function (op) {
    var p = stepPath(op),
      r = revPath(p);
    if (!r || r.c === 'provenance' || seen[p]) return;
    seen[p] = 1;
    topics[p] = ((op.undo && op.undo.set && op.undo.data) || op.data || {}).topic;
    list.push(p);
  });
  if (!SH.raw || !list.length) return Promise.resolve({}).then(run);
  return turnMany(turnKeys(list)).then(function (end) {
    return freshRead(list, topics)
      .then(run)
      .then(
        function (x) {
          end();
          return x;
        },
        function (e) {
          end();
          throw e;
        },
      );
  });
}
/* the stored copy of a record about to be deleted, or the one held when it cannot be read */
function delCopy(c, id, home, held) {
  var p = (home === 's' ? sPath(c) : pPath(c)) + '/' + id,
    wait = TURN.tail[c + '/' + id];
  return Promise.resolve(wait && Promise.race([wait, turnLimit()]))
    .then(function () {
      return freshRead([p]);
    })
    .then(function (got) {
      return got[p] || held;
    });
}
/* the change ended, well or badly: the next save of its records can start */
function opsEnd(ops) {
  if (ops && ops.turn) ops.turn();
  if (ops) delete ops.turn;
}
/* The change went through: each of its records is watched for a save in the same moment. */
function opsSaved(ops) {
  var ks = {};
  (ops.fresh || []).forEach(function (x) {
    if (!x.note) return raceDrop(x.r.c, x.r.id);
    raceWatch(x.note, true);
    ks[KEYOF[x.r.c]] = 1;
  });
  delete ops.fresh;
  Object.keys(ks).forEach(raceLook);
}
/* an Undo is this page's own save too, so a quick edit after it is not told as someone else's */
function ownUndo(u) {
  var r = revPath(u.set || u.del);
  if (!r) return;
  raceDrop(r.c, r.id);
  if (!u.data) return;
  var w = OWNW[r.c + '/' + r.id];
  ownWrite(r.c, r.id, u.data, w ? w.from : Math.max(0, (u.data.rev || 1) - 1));
}
