/* ---------- one store for notes and items (spec/36, page model step 3, stage 2) ----------
 Design: docs/design/one-store.md. After the move a note is an items record with type 'note' and no kind. The views
 still read it in S.els and EL, and items without a kind never reach S.items or I. Every save ends in the store's
 doc(path), so one wrap there decides where a note's record lives. Logs, Undo, provenance and checks keep the path
 the app wrote. The move runs only when the person asks, after a backup, and has a way back (21zb). */
var ONE = { notes: [], ex: {}, flag: {}, real: {} };
function oneIsNote(o) {
  return !!o && o.type === 'note' && !o.kind;
}

/* ---------- reading: notes kept with the items show where notes always showed ---------- */
var oneMerge0 = mergeStores;
mergeStores = function (k) {
  oneMerge0.apply(this, arguments);
  if (k !== 'items' && k !== 'els') return;
  oneForget(k);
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
  S.els = oneById(S.els) && oneById(ONE.notes) ? all.sort(oneCmp) : all;
};
function oneCmp(a, b) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
function oneById(list) {
  for (var i = 1; i < (list || []).length; i++) if (oneCmp(list[i - 1], list[i]) > 0) return false;
  return true;
}

/* ---------- where a record is: the store's last word, or what this device wrote since ---------- */
function oneKey(home, k, id) {
  return home + '|' + k + '|' + id;
}
/* the record as stored, or a note-shaped stand-in for one written since; null when there is none */
function oneHas(home, k, id) {
  var key = oneKey(home, k, id);
  if (key in ONE.ex) return ONE.ex[key];
  return oneIdx(home, k).get(id) || null;
}
/* id -> record for one stored list, built once per snapshot, so a change of many records stays quick */
var ONE_IDX = new WeakMap();
function oneIdx(home, k) {
  var src = home === 's' ? SH.s : SH.p,
    list = (src && src[k]) || [],
    m = ONE_IDX.get(list);
  if (!m) {
    m = new Map();
    list.forEach(function (o) {
      m.set(o.id, o);
    });
    ONE_IDX.set(list, m);
  }
  return m;
}
/* a snapshot that agrees with what was written makes the note of it unneeded */
function oneForget(k) {
  Object.keys(ONE.ex).forEach(function (key) {
    var p = key.split('|');
    if (p[1] !== k) return;
    if (oneIdx(p[0], k).has(p[2]) === !!ONE.ex[key]) delete ONE.ex[key];
  });
}
function oneMoved(tid) {
  if (!tid) return false;
  if (tid in ONE.flag) return ONE.flag[tid];
  return (S.topics || []).some(function (t) {
    return t.id === tid && t.oneStore;
  });
}
/* the path a boardels write or read really goes to. A note lives in items once its workspace has moved and no
   boardels copy is left. Deletes and reads follow the record wherever it is. */
function oneTo(p, how, data) {
  var here = oneHas(p.home, 'els', p.id),
    there = oneHas(p.home, 'items', p.id);
  if (here) return 'boardels';
  if (how === 'delete' || how === 'get') return oneIsNote(there) ? 'items' : 'boardels';
  var tid = (data && data.topic) || (there && there.topic);
  if (!oneMoved(tid)) return 'boardels';
  /* an item with a kind under the same id is never written over by a note */
  return (there ? oneIsNote(there) : how === 'set' && oneIsNote(data)) ? 'items' : 'boardels';
}
/* the collection key and home of a path of the app's own records, or null */
function oneParts(path) {
  var p = binPathParts(path);
  if (!p) return null;
  var k = { boardels: 'els', items: 'items', topics: 'topics' }[p.c];
  return k ? { k: k, home: p.home, id: p.id } : null;
}
function oneNote(p, k, how, data) {
  var key = oneKey(p.home, k, p.id);
  if (how === 'delete') ONE.ex[key] = null;
  else if (how === 'set') ONE.ex[key] = Object.assign({}, data, { id: p.id });
  else if (how === 'update') ONE.ex[key] = Object.assign({}, oneHas(p.home, k, p.id) || {}, data, { id: p.id });
  /* a set replaces the whole workspace record, so a missing flag means it has not moved */
  if (k === 'topics' && (how === 'set' || (data && 'oneStore' in data))) ONE.flag[p.id] = !!(data && data.oneStore);
}
/* a document reference that sends each call to where the record lives, and notes what it did */
function oneRef(doc0, path) {
  var p = oneParts(path);
  if (!p) return doc0(path);
  var go = function (how, data) {
    var real = path;
    /* a path the move itself wrote (ONE.real) is kept as it is, also when a cut-off move is undone */
    if (p.k === 'els' && !ONE.real[path] && oneTo(p, how, data) === 'items')
      real = storePath('items', p.home) + '/' + p.id;
    var k = real === path ? p.k : 'items';
    if (how !== 'get') oneNote(p, k, how, data);
    return doc0(real);
  };
  return {
    id: p.id,
    path: path,
    set: function (d, o) {
      return go('set', d).set(d, o);
    },
    update: function (d) {
      return go('update', d).update(d);
    },
    delete: function () {
      return go('delete').delete();
    },
    get: function (o) {
      return go('get').get(o);
    },
  };
}
/* The checks before a change (48b) compare the stored copies with what the app holds. A note kept with the items is a
   board record to the app, so there its items copy counts as missing. Every other read, such as the recovery of a
   cut-off change or a copy read back, sees the store as it is. ONE.real keeps a path as it is for these checks too. */
var oneFresh0 = freshRead;
freshRead = function () {
  return oneFresh0.apply(this, arguments).then(function (got) {
    Object.keys(got || {}).forEach(function (path) {
      var p = oneParts(path);
      if (p && p.k === 'items' && !ONE.real[path] && oneIsNote(got[path]) && !oneHas(p.home, 'els', p.id))
        got[path] = null;
    });
    return got;
  });
};
/* A whole-list read, not a listener, sees the lists as the app does. Notes kept with the items read as board records,
   and the items list leaves them out. */
function oneList(db, path) {
  var p = oneParts(path + '/x'),
    real = db.collection(path);
  if (!p || p.k === 'topics') return real;
  var other = db.collection(storePath(p.k === 'els' ? 'items' : 'boardels', p.home)),
    read = function (a, b) {
      return Promise.all([a.get(), b.get()]).then(function (r) {
        var mine = (r[0] && r[0].docs) || [],
          theirs = (r[1] && r[1].docs) || [],
          ids = {};
        mine.forEach(function (d) {
          ids[d.id] = 1;
        });
        var docs =
          p.k === 'els'
            ? mine.concat(
                theirs.filter(function (d) {
                  return oneIsNote(d.data()) && !ids[d.id];
                }),
              )
            : mine.filter(function (d) {
                return !oneIsNote(d.data());
              });
        return { docs: docs, size: docs.length, empty: !docs.length };
      });
    };
  return oneOver(real, {
    get: function () {
      return read(real, other);
    },
    where: function () {
      var a = real.where.apply(real, arguments),
        b = other.where.apply(other, arguments);
      return oneOver(a, {
        get: function () {
          return read(a, b);
        },
      });
    },
  });
}
/* the store's own object with a few calls replaced; every other call reaches the object itself, listeners included.
   Claude's objects are frozen, and a Proxy over a frozen object may not answer anything but what it holds. So the
   Proxy stands over an empty object and reads from the real one. */
function oneOver(real, mine) {
  return new Proxy(
    {},
    {
      get: function (t, k) {
        if (Object.prototype.hasOwnProperty.call(mine, k)) return mine[k];
        var v = Reflect.get(real, k);
        return typeof v === 'function' ? v.bind(real) : v;
      },
    },
  );
}
/* the store the app writes through: every write and read of one record passes oneRef */
function oneDb(db) {
  if (!db || db.__one) return db;
  return oneOver(db, {
    __one: true,
    doc: function (path) {
      return oneRef(db.doc.bind(db), path);
    },
    collection: function (path) {
      return oneList(db, path);
    },
  });
}
var oneStart0 = startStores;
startStores = function (db) {
  var args = [].slice.call(arguments);
  args[0] = oneDb(db);
  return oneStart0.apply(this, args);
};
if (window.__calls && window.__store) window.__one = { to: oneTo, has: oneHas, cfg: ONE };

/* A cut-off change is checked and undone from its journal (48). The move's own steps carry phys. While that runs,
   their paths are kept as written, so a half-done move is put back exactly, even after a reload. */
function onePhys(ops, fn) {
  var paths = [];
  (ops || []).forEach(function (op) {
    if (!op || !op.phys) return;
    [op.set, op.upd, op.del, op.undo && (op.undo.set || op.undo.del)].forEach(function (x) {
      if (x && !ONE.real[x]) {
        ONE.real[x] = 1;
        paths.push(x);
      }
    });
  });
  var done = function () {
    paths.forEach(function (x) {
      delete ONE.real[x];
    });
  };
  var r;
  try {
    r = fn();
  } catch (e) {
    done();
    throw e;
  }
  return Promise.resolve(r).then(
    function (v) {
      done();
      return v;
    },
    function (e) {
      done();
      throw e;
    },
  );
}
var oneSaved0 = savedSteps;
savedSteps = function (ops) {
  var self = this,
    args = arguments;
  return onePhys(ops, function () {
    return oneSaved0.apply(self, args);
  });
};
var oneBack0 = rollbackOps;
rollbackOps = function (ops) {
  var self = this,
    args = arguments;
  return onePhys(ops, function () {
    return oneBack0.apply(self, args);
  });
};
