/* The store the web views see inside a native app (spec/64, "The bridge to the web views").
 The native app runs this file in the web view before the page's own script. The page then finds the store where it
 finds it inside Claude, at claude.use('db'), with the same calls. Each call is one message to the native app, which
 keeps the data and checks every write. This file checks nothing: it only carries messages.
 Out: window.webkit.messageHandlers.thoughtknot.postMessage(text), the message as JSON text.
 In: window.__tkNative.receive(message), as JSON text or as an object.
 A test puts window.__tkHost = {post: function (message) {}} in place of the native app. */
(function () {
  'use strict';
  var VERSION = 1,
    next = 1,
    asked = {},
    watching = {};
  function out() {
    var h = window.__tkHost,
      w = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.thoughtknot;
    if (h && typeof h.post === 'function')
      return function (m) {
        h.post(m);
      };
    if (w && typeof w.postMessage === 'function')
      return function (m) {
        /* to the native app as JSON text, so it reads one form and no object of the page's */
        w.postMessage(JSON.stringify(m));
      };
    return null;
  }
  /* what crosses the bridge is JSON and nothing else: a copy, so neither side holds the other's objects */
  function plain(x) {
    return x === undefined ? null : JSON.parse(JSON.stringify(x));
  }
  function refusal(code, message) {
    return { code: code, message: message };
  }
  function send(m) {
    var post = out();
    if (!post) throw refusal('unavailable', 'The app is not connected to its store.');
    m.v = VERSION;
    post(plain(m));
  }
  /* one question to the native app; its answer comes back by id */
  function ask(op, fields) {
    return new Promise(function (ok, no) {
      var id = next++,
        m = { id: id, op: op };
      Object.keys(fields || {}).forEach(function (k) {
        m[k] = fields[k];
      });
      asked[id] = [ok, no];
      try {
        send(m);
      } catch (e) {
        delete asked[id];
        no(e && e.code ? e : refusal('invalid_argument', 'That cannot be saved: it is not plain data.'));
      }
    });
  }
  function docSnap(d) {
    var data = d && d.data && typeof d.data === 'object' ? d.data : null;
    return {
      id: d ? d.id : undefined,
      exists: !!data,
      data: function () {
        return data ? plain(data) : undefined;
      },
    };
  }
  function listSnap(m) {
    return {
      docs: (Array.isArray(m.docs) ? m.docs : [])
        .filter(function (d) {
          return d && typeof d.id === 'string' && d.data && typeof d.data === 'object';
        })
        .map(docSnap),
      metadata: { fromCache: false },
    };
  }
  /* a listener: the native app answers once now and again on every change, until the page lets go */
  function watch(kind, path, next1, fail) {
    var n = next++,
      on = true;
    watching[n] = function (m) {
      if (!on) return;
      if (m.error) {
        on = false;
        delete watching[n];
        if (fail) fail(refusal(String(m.error.code || 'unknown'), String(m.error.message || '')));
        return;
      }
      next1(kind === 'doc' ? docSnap(m.doc) : listSnap(m));
    };
    try {
      send({ op: 'watch', watch: n, kind: kind, path: path });
    } catch (e) {
      on = false;
      delete watching[n];
      setTimeout(function () {
        if (fail) fail(e);
      });
    }
    return function () {
      if (!on) return;
      on = false;
      delete watching[n];
      try {
        send({ op: 'unwatch', watch: n });
      } catch (e) {}
    };
  }
  var db = {
    doc: function (path) {
      path = String(path);
      return {
        get: function () {
          return ask('get', { path: path }).then(function (m) {
            return docSnap(m.doc);
          });
        },
        set: function (data) {
          return ask('set', { path: path, data: data }).then(function () {});
        },
        update: function (data) {
          return ask('update', { path: path, data: data }).then(function () {});
        },
        delete: function () {
          return ask('delete', { path: path }).then(function () {});
        },
        onSnapshot: function (next1, fail) {
          return watch('doc', path, next1, fail);
        },
      };
    },
    collection: function (path) {
      path = String(path);
      return {
        get: function () {
          return ask('list', { path: path }).then(listSnap);
        },
        where: function (field, op, value) {
          return {
            get: function () {
              if (op !== '==') return Promise.reject(refusal('invalid_argument', 'Only == is supported.'));
              return ask('list', { path: path, where: [String(field), '==', value] }).then(listSnap);
            },
          };
        },
        onSnapshot: function (next1, fail) {
          return watch('list', path, next1, fail);
        },
      };
    },
  };
  /* in a native app the store belongs to the person who holds the device */
  var person = null;
  function who() {
    person =
      person ||
      ask('whoami', {}).then(function (m) {
        return m.person || {};
      });
    return person;
  }
  var user = {
    id: function () {
      return who().then(function (p) {
        return String(p.id || '');
      });
    },
    isOwner: function () {
      return Promise.resolve(true);
    },
    canEdit: function () {
      return Promise.resolve(true);
    },
    profiles: function (ids) {
      return who().then(function (p) {
        var r = {};
        (ids || []).forEach(function (i) {
          if (i === p.id) r[i] = { name: String(p.name || '') };
        });
        return r;
      });
    },
  };
  window.__tkNative = {
    version: VERSION,
    /* the native app calls this with each answer and each change. Anything it cannot place is dropped. */
    receive: function (m) {
      if (typeof m === 'string') {
        try {
          m = JSON.parse(m);
        } catch (e) {
          return;
        }
      }
      if (!m || typeof m !== 'object') return;
      if (m.watch !== undefined) {
        var w = Object.prototype.hasOwnProperty.call(watching, m.watch) && watching[m.watch];
        if (w) w(m);
        return;
      }
      var a = Object.prototype.hasOwnProperty.call(asked, m.id) && asked[m.id];
      if (!a) return;
      delete asked[m.id];
      if (m.ok === true) a[0](m);
      else a[1](refusal(String((m.error && m.error.code) || 'unknown'), String((m.error && m.error.message) || '')));
    },
  };
  /* what the page asks the runtime for. Only the store and the person are here; the page already copes when the rest
   is missing, as it does in a plain browser. */
  var parts = { db: db, user: user };
  window.claude = {
    use: function (name) {
      return Promise.resolve(Object.prototype.hasOwnProperty.call(parts, name) && out() ? parts[name] : null);
    },
  };
})();
