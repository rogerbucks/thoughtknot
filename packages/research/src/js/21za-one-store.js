/* ---------- one store for notes and items (spec/36, page model step 3, stage 2) ----------
 Design: docs/design/one-store.md. After the move a note is an items record with type 'note' and no kind. The views
 still read it in S.els and EL, and items without a kind never reach S.items or I. Saves decide in one place where a
 note's record lives. The move itself runs only when the person asks, after a backup, and has a reverse step. */
var ONE = { notes: [], orig: new WeakMap() };
function oneIsNote(o) {
  return !!o && o.type === 'note' && !o.kind;
}

/* ---------- reading: notes kept with the items show where notes always showed ---------- */
var oneMerge0 = mergeStores;
mergeStores = function (k) {
  oneMerge0.apply(this, arguments);
  if (k !== 'items' && k !== 'els') return;
  if (k === 'items') {
    ONE.notes = (S.items || []).filter(oneIsNote);
    if (ONE.notes.length)
      S.items = S.items.filter(function (o) {
        return !oneIsNote(o);
      });
    oneMerge0('els');
  }
  if (!ONE.notes.length) return;
  var have = {};
  (S.els || []).forEach(function (o) {
    have[o.id] = 1;
  });
  /* mid-move both can exist for a moment: the boardels copy wins, so nothing shows twice */
  var all = (S.els || []).concat(
    ONE.notes.filter(function (n) {
      return !have[n.id];
    }),
  );
  /* A store that lists records by id keeps that order, so notes draw above and below the rest as before. */
  S.els = oneById(S.els) && oneById(ONE.notes) ? all.sort(oneCmp) : all;
};
function oneCmp(a, b) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
function oneById(list) {
  for (var i = 1; i < (list || []).length; i++) if (oneCmp(list[i - 1], list[i]) > 0) return false;
  return true;
}

/* ---------- saving: where a note's record lives ---------- */
/* 'items' or 'els' for the record id in store home ('p' or 's'), as the stores last said; '' when it is in neither */
function oneWhere(home, id) {
  var src = home === 's' ? SH.s : SH.p,
    has = function (k, test) {
      return ((src && src[k]) || []).some(function (o) {
        return o.id === id && (!test || test(o));
      });
    };
  if (has('els')) return 'els';
  return has('items', oneIsNote) ? 'items' : '';
}
/* a workspace whose notes have moved keeps its new notes with the items too */
function oneMovedTopic(tid) {
  return (
    !!tid &&
    (S.topics || []).some(function (t) {
      return t.id === tid && t.oneStore;
    })
  );
}
function onePathOf(home, c, id) {
  return storePath(c, home) + '/' + id;
}
/* The ops of one change, with each note's path where its record lives. It plans the whole change first, keeping
   track of what each op does, so it never waits for the store to answer between ops. Other ops pass unchanged.
   An op marked raw (the move itself) names its path outright: it is kept as written, and still tracked. */
function onePlan(ops, raw) {
  var at = {};
  var where = function (home, id) {
    var k = home + '|' + id;
    return k in at ? at[k] : oneWhere(home, id);
  };
  return (ops || []).map(function (op, i) {
    var path = op && (op.set || op.upd || op.del),
      p = path && binPathParts(path);
    if (!p || (p.c !== 'boardels' && p.c !== 'items')) return op;
    var k = p.home + '|' + p.id;
    if (raw && raw(i)) {
      at[k] = op.del ? '' : p.c === 'boardels' ? 'els' : oneIsNote(op.data) ? 'items' : 'item';
      return op;
    }
    if (p.c === 'items') {
      at[k] = op.del ? '' : oneIsNote(op.data) || (op.upd && where(p.home, p.id) === 'items') ? 'items' : 'item';
      return op;
    }
    var now = where(p.home, p.id),
      to = now;
    if (!now && op.set) to = oneIsNote(op.data) && oneMovedTopic(op.data.topic) ? 'items' : 'els';
    at[k] = op.del ? '' : to || 'els';
    if (to !== 'items') return op;
    var q = Object.assign({}, op),
      np = onePathOf(p.home, 'items', p.id);
    if (op.set) q.set = np;
    else if (op.upd) q.upd = np;
    else q.del = np;
    ONE.orig.set(q, op);
    return q;
  });
}
/* The log of a change keeps the ops as the app wrote them. Undo and its checks then read the lists the views see,
   and the undos are planned again when they are written. */
var oneRunNow = runOpsNow;
runOpsNow = function (ops) {
  var args = [].slice.call(arguments),
    plan = onePlan(ops, function (i) {
      return !!(ops[i] && ops[i].raw);
    }),
    back = new Map();
  plan.forEach(function (q, i) {
    back.set(q, ops[i]);
  });
  var logical = function (log) {
    return (log || []).map(function (q) {
      return back.get(q) || q;
    });
  };
  args[0] = plan;
  return oneRunNow.apply(this, args).then(logical, function (e) {
    if (e && e.log) e.log = logical(e.log);
    throw e;
  });
};
/* provenance and versions name the record as the app knows it, wherever it is stored */
var oneProv = provSafe;
provSafe = function (op) {
  var args = [].slice.call(arguments);
  args[0] = ONE.orig.get(op) || op;
  return oneProv.apply(this, args);
};
/* a cut-off change is rolled back from the journal with these undos */
var oneRevUndos = revUndos;
revUndos = function (log) {
  var back = (log || []).slice().reverse();
  return onePlan(oneRevUndos.apply(this, arguments), function (i) {
    return !!(back[i] && back[i].raw);
  });
};
/* a single save (put, patch, del) */
var oneDref = dref;
dref = function (c, id, o) {
  if (c !== 'boardels') return oneDref.apply(this, arguments);
  var home = homeOf(c, id, o) === 's' ? 's' : 'p',
    now = oneWhere(home, id),
    to = now || (oneIsNote(o) && oneMovedTopic(o && o.topic) ? 'items' : 'els');
  return to === 'items' ? SH.raw.doc(onePathOf(home, 'items', id)) : oneDref.apply(this, arguments);
};
if (window.__calls && window.__store) window.__one = { plan: onePlan, where: oneWhere, cfg: ONE };
