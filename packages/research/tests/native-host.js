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
  // Claude, as the Swift core offers it: a request waits until a test answers it with __tkAnswer.
  var claude = [];
  window.__tkClaude = claude;
  /** Claude's answer to the oldest request, or why there is none, as the app would bring it back. */
  window.__tkAnswer = function (a) {
    var m = claude.shift();
    if (!m) return;
    if (a.error) back({ id: m.id, ok: false, error: a.error });
    else
      back({
        id: m.id,
        ok: true,
        text: a.text,
        truncated: !!a.truncated,
        tier: m.tier || 'default',
        sources: a.sources || [],
      });
  };
  /** News of the oldest request, as the app brings it: the answer so far, or a function of the page to run. */
  window.__tkHear = function (text) {
    if (claude[0]) back({ ask: claude[0].id, text: text });
  };
  var runs = 0;
  window.__tkRun = function (name, input) {
    if (claude[0]) back({ ask: claude[0].id, run: ++runs, name: name, input: input });
  };
  /** What the page's functions gave. */
  window.__tkRan = [];
  var TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    LIMITS = {
      maxPromptBytes: 262144,
      images: { maxCount: 8, maxInputBytes: 5000000, mediaTypes: TYPES },
      tools: { maxCount: 40 },
      webSearch: { maxSearches: 10 },
      modelTiers: ['quick', 'default', 'complex'],
    };
  // Why the core would refuse a request, as its code, or nothing.
  var badAsk = function (m) {
    var turns = Array.isArray(m.turns) ? m.turns : [],
      images = m.images || [];
    var whole = turns.every(function (t) {
      return t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string' && t.content;
    });
    if (!turns.length || !whole || turns[0].role !== 'user' || turns[turns.length - 1].role !== 'user')
      return 'invalid_request';
    if (turns.map((t) => t.content).join('').length > LIMITS.maxPromptBytes) return 'prompt_too_large';
    if (m.tier && LIMITS.modelTiers.indexOf(m.tier) < 0) return 'invalid_request';
    var tools = m.tools || [],
      names = tools.map((t) => t && t.name);
    var named = tools.every(function (t, i) {
      return t && /^[\w-]{1,100}$/.test(t.name) && typeof t.description === 'string' && names.indexOf(t.name) === i;
    });
    if (!named || tools.length > LIMITS.tools.maxCount || (tools.length && m.web)) return 'invalid_request';
    var fits = images.every(function (i) {
      return i && TYPES.indexOf(i.type) >= 0 && typeof i.data === 'string' && /^[A-Za-z0-9+/]+=*$/.test(i.data);
    });
    if (images.length > LIMITS.images.maxCount || !fits) return 'image_rejected';
    /* a model on this Mac answers in words alone */
    if (m.model != null) {
      if (typeof m.model !== 'string' || !m.model || m.web || tools.length || images.length) return 'invalid_request';
      if (turns.map((t) => t.content).join('').length > 84000) return 'prompt_too_large';
    }
    return claude.length >= 8 ? 'rate_limited' : '';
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
  /* files the page hands to the person: one waits at a time, until the app's own panel is answered */
  var saving = [],
    SAVE_LIMIT = (60 * 1024 * 1024 * 4) / 3 + 4,
    KEEP_LIMIT = Math.floor((25 * 1024 * 1024) / 3) * 4 + 4;
  function fileName(n) {
    return typeof n === 'string' && n.length > 0 && n.length <= 200 && n[0] !== '.' && !/[\u0000-\u001f/\\:]/.test(n);
  }
  window.__tkSaving = saving;
  /* the person saved the file (true) or closed the panel */
  window.__tkSaved = function (done) {
    var m = saving.shift();
    if (!m) return;
    back(
      done
        ? { id: m.id, ok: true, status: 'saved' }
        : { id: m.id, ok: false, error: { code: 'declined', message: 'The file was not saved.' } },
    );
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
      if (m.op === 'models') return back({ id: m.id, ok: true, models: window.__tkModels || [] });
      if (m.op === 'mic') return ok({ state: window.__tkMic || 'unavailable' });
      /* no test listens: the stand-in answers as an app that cannot */
      if (m.op === 'dictate') {
        if (m.do === 'can') return ok({ can: false });
        if (m.do === 'stop') return ok();
        if (m.do === 'start') return no('unavailable', 'cannot listen');
        return no('invalid_argument', 'unknown call');
      }
      if (m.op === 'upload') {
        var held = (store[home + 'files'] = store[home + 'files'] || {});
        if (typeof m.file !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(m.file)) return no('invalid_argument', 'no id');
        if (typeof m.name !== 'string' || m.name.length > 200) return no('invalid_argument', 'name');
        if (
          typeof m.type !== 'string' ||
          !(m.type === '' || (m.type.length <= 100 && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(m.type)))
        )
          return no('invalid_argument', 'kind');
        if (typeof m.data !== 'string' || m.data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(m.data))
          return no('invalid_argument', 'not a file');
        if (m.data.length > KEEP_LIMIT) return no('invalid_argument', 'too big');
        if (held[m.file]) return no('already_exists', 'kept already');
        var n = (m.data.length / 4) * 3 - (/==$/.test(m.data) ? 2 : /=$/.test(m.data) ? 1 : 0);
        held[m.file] = { name: m.name, type: m.type, bytes: n, b64: m.data };
        return ok({ bytes: n });
      }
      if (m.op === 'save') {
        if (!fileName(m.name)) return no('invalid_argument', 'not a file name');
        if (typeof m.data !== 'string' || m.data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(m.data))
          return no('invalid_argument', 'not a file');
        if (m.data.length > SAVE_LIMIT) return no('invalid_argument', 'too big');
        if (saving.length) return no('rate_limited', 'a file is already waiting');
        return void saving.push(m);
      }
      if (m.op === 'claude') claude.length = 0;
      if (m.op === 'tool') return void window.__tkRan.push(m);
      if (m.op === 'claude') return ok({ limits: window.__tkNoClaude ? null : LIMITS });
      if (m.op === 'ask') {
        var why = badAsk(m);
        return why ? no(why, 'Claude was not asked.') : void claude.push(m);
      }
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
