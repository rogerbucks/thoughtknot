// The native app's side of the store bridge, for the nativestore scenario only. It is a store in memory that answers
// the messages of native/store-bridge.js as spec/64 writes them. It is a test double and not the gate: the real one is
// the Swift core. A scenario reads window.__tkLog and changes the store with window.__tkPut. It names paths to refuse
// in window.__tkRefuse. All the data here is made up.
(function () {
  var me = { id: 'n1', name: 'Sample Person' },
    home = 'data/users/' + me.id + '/rb/',
    store = {},
    watches = {};
  store[home + 'topics'] = { t1: { name: 'Sample workspace', createdAt: 1, w5: {} } };
  store[home + 'items'] = {
    i1: { topic: 't1', kind: 'term', ref: 'T1', name: 'Sample note', status: 'not checked', rev: 1 },
  };
  // The collections of a workspace, as the Swift core names them. Its rules on a record's rev and on Confirm
  // hold for these. Whatever else the page keeps beside them, as the history of versions, is plain data.
  var kept = (
    'topics items relations questions plans sources reviews boardels layout pages containers comments outputs ' +
    'decisions feedback feeds provenance'
  ).split(' ');
  var workspace = function (collection) {
    return collection.indexOf(home) === 0 && kept.indexOf(collection.slice(home.length)) >= 0;
  };
  window.__tkCollections = kept;
  var copy = function (x) {
    return JSON.parse(JSON.stringify(x));
  };
  var split = function (path) {
    var i = path.lastIndexOf('/');
    return [path.slice(0, i), path.slice(i + 1)];
  };
  var docs = function (c, where) {
    return Object.keys(store[c] || {})
      .sort()
      .filter(function (id) {
        return !where || store[c][id][where[0]] === where[2];
      })
      .map(function (id) {
        return { id: id, data: copy(store[c][id]) };
      });
  };
  var one = function (path) {
    var p = split(path),
      d = (store[p[0]] || {})[p[1]];
    return d ? { id: p[1], data: copy(d) } : null;
  };
  var back = function (m) {
    var text = JSON.stringify(m);
    setTimeout(function () {
      window.__tkNative.receive(text);
    });
  };
  var tell = function (c) {
    Object.keys(watches).forEach(function (n) {
      var w = watches[n];
      if (w.kind === 'list' && w.path === c) back({ watch: +n, docs: docs(c) });
      if (w.kind === 'doc' && split(w.path)[0] === c) back({ watch: +n, doc: one(w.path) });
    });
  };
  var refused = function (path) {
    return (window.__tkRefuse || []).some(function (x) {
      return path.indexOf(x) === 0;
    });
  };
  // The same record, whatever the order of its fields.
  var same = function (a, b) {
    var sorted = function (k, v) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
      var o = {};
      Object.keys(v)
        .sort()
        .forEach(function (key) {
          o[key] = v[key];
        });
      return o;
    };
    return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
  };
  // A save of a workspace record must carry a higher rev than the stored copy, as the Swift core asks. The same
  // record sent again is no change. The change log carries no rev and is left out.
  var stale = function (m, p) {
    var held = (store[p[0]] || {})[p[1]];
    if (!workspace(p[0]) || p[0] === home + 'provenance' || (m.op !== 'set' && m.op !== 'update')) return false;
    if (!held || typeof held.rev !== 'number') return false;
    if (m.data && typeof m.data.rev === 'number' && m.data.rev > held.rev) return false;
    return !same(m.op === 'update' ? Object.assign({}, held, m.data) : m.data, held);
  };
  // A save that would make something official is held, as the Swift core holds it, until the Confirm button.
  var raises = function (m, p) {
    var held = (store[p[0]] || {})[p[1]];
    if (!workspace(p[0]) || (m.op !== 'set' && m.op !== 'update') || (m.op === 'update' && !held)) return false;
    var after = m.op === 'update' ? Object.assign({}, held, m.data) : m.data || {};
    return ['status', 'fstatus'].some(function (k) {
      return after[k] === 'official' && (!held || held[k] !== 'official');
    });
  };
  var asks = [];
  window.__tkAsks = asks;
  /** The person presses Confirm (true) or Cancel on the oldest waiting save, as the app's own sheet would. */
  window.__tkPress = function (confirm) {
    var a = asks.shift();
    if (!a) return;
    var p = split(a.m.path),
      now = (store[p[0]] || {})[p[1]];
    var no = function (code, message) {
      back({ id: a.m.id, ok: false, error: { code: code, message: message } });
    };
    if (!confirm) return no('cancelled', 'Nothing was confirmed.');
    if (!same(now || null, a.was)) return no('aborted', 'That record changed since it was shown.');
    window.__tkHost.post(a.m, true);
  };
  window.__tkLog = [];
  window.__tkStore = store;
  window.__tkHome = home;
  /** A change made on the native side, as a sync from another device would make it. */
  window.__tkPut = function (path, data) {
    var p = split(path);
    store[p[0]] = store[p[0]] || {};
    if (data) store[p[0]][p[1]] = copy(data);
    else delete store[p[0]][p[1]];
    tell(p[0]);
  };
  window.__tkHost = {
    post: function (m, confirmed) {
      m = copy(m);
      if (!confirmed) window.__tkLog.push(m);
      var ok = function (more) {
        back(Object.assign({ id: m.id, ok: true }, more || {}));
      };
      var no = function (code, message) {
        back({ id: m.id, ok: false, error: { code: code, message: message } });
      };
      if (m.v !== 1) return no('invalid_argument', 'unknown version');
      if (m.op === 'whoami') return ok({ person: me });
      if (m.op === 'unwatch') return void delete watches[m.watch];
      if (typeof m.path !== 'string' || !m.path) return no('invalid_argument', 'no path');
      if (m.op === 'watch') {
        watches[m.watch] = { kind: m.kind, path: m.path };
        return back(m.kind === 'doc' ? { watch: m.watch, doc: one(m.path) } : { watch: m.watch, docs: docs(m.path) });
      }
      if (m.op === 'get') return ok({ doc: one(m.path) });
      if (m.op === 'list') return ok({ docs: docs(m.path, m.where) });
      var p = split(m.path);
      if (refused(m.path)) return no('failed_precondition', 'The app refused that save.');
      if (stale(m, p)) return no('aborted', 'That record changed since this copy was read.');
      if (!confirmed && raises(m, p)) return void asks.push({ m: m, was: copy((store[p[0]] || {})[p[1]] || null) });
      store[p[0]] = store[p[0]] || {};
      if (m.op === 'set') store[p[0]][p[1]] = copy(m.data);
      else if (m.op === 'update') {
        if (!store[p[0]][p[1]]) return no('not_found', 'no such record');
        Object.assign(store[p[0]][p[1]], copy(m.data));
      } else if (m.op === 'delete') delete store[p[0]][p[1]];
      else return no('invalid_argument', 'unknown call');
      ok();
      tell(p[0]);
    },
  };
})();
