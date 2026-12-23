/* ---------- one store for notes and items (spec/36, page model step 3, stage 2) ----------
 Design: docs/design/one-store.md. After the move a note is an items record with type 'note' and no kind. The views
 still read it in S.els and EL, and items without a kind never reach S.items or I. Every save ends in the store's
 doc(path), so one wrap there decides where a note's record lives. Logs, Undo, provenance and checks keep the path
 the app wrote. The move runs only when the person asks, after a backup, and has a way back (21zb). */
var ONE = { notes: [], ex: {}, flag: {} };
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
    if (p.k === 'els' && oneTo(p, how, data) === 'items') real = storePath('items', p.home) + '/' + p.id;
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
/* the store the app writes through: every write and read of one record passes oneRef */
function oneDb(db) {
  if (!db || db.__one) return db;
  var out = Object.create(db);
  out.doc = function (path) {
    return oneRef(db.doc.bind(db), path);
  };
  out.__one = true;
  return out;
}
var oneStart0 = startStores;
startStores = function (db) {
  var args = [].slice.call(arguments);
  args[0] = oneDb(db);
  return oneStart0.apply(this, args);
};
if (window.__calls && window.__store) window.__one = { to: oneTo, has: oneHas, cfg: ONE };
