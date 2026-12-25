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
  function ask(op, fields, news) {
    return new Promise(function (ok, no) {
      var id = next++,
        m = { id: id, op: op };
      Object.keys(fields || {}).forEach(function (k) {
        m[k] = fields[k];
      });
      asked[id] = [ok, no, news];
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
  /* Claude, where the native app can ask it: the page's request and its pictures go out, and one answer comes back.
   On the way there may be news of it: the answer so far, or a function of the page that Claude wants run. */
  function picture(blob) {
    /* no longer than Claude reads well, so a photo stays small enough to send */
    return createImageBitmap(blob).then(function (b) {
      var k = Math.min(1, 1568 / Math.max(b.width, b.height)),
        c = document.createElement('canvas'),
        g = c.getContext('2d');
      c.width = Math.max(1, Math.round(b.width * k));
      c.height = Math.max(1, Math.round(b.height * k));
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(b, 0, 0, c.width, c.height);
      return { type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.9).split(',')[1] };
    });
  }
  function claudeWith(limits) {
    function sample(input, o) {
      o = o || {};
      var tools = Array.isArray(o.tools) ? o.tools : [],
        said = '',
        ended = new AbortController();
      function tell(text) {
        if (typeof o.onText !== 'function' || text === said) return;
        var delta = text.indexOf(said) === 0 ? text.slice(said.length) : text;
        said = text;
        o.onText({ text: text, delta: delta });
      }
      function news(m) {
        if (m.run === undefined) return tell(String(m.text));
        Promise.resolve()
          .then(function () {
            return tools
              .filter(function (t) {
                return t.name === m.name;
              })[0]
              .execute(m.input || {}, { signal: ended.signal });
          })
          .then(
            function (r) {
              send({ op: 'tool', run: m.run, result: typeof r === 'string' ? r : JSON.stringify(plain(r)) });
            },
            function (e) {
              send({ op: 'tool', run: m.run, error: String((e && e.message) || 'That did not work.') });
            },
          );
      }
      var blobs = !o.images ? [] : typeof o.images.length === 'number' ? [].slice.call(o.images) : [o.images];
      return Promise.all(blobs.map(picture))
        .catch(function () {
          throw refusal('image_rejected', 'That picture cannot be sent to Claude.');
        })
        .then(function (images) {
          return ask(
            'ask',
            {
              turns: typeof input === 'string' ? [{ role: 'user', content: input }] : input,
              tier: o.modelTier || 'default',
              web: !!o.webSearch,
              json: !!o.json,
              model: o.model,
              images: images,
              live: typeof o.onText === 'function',
              tools: tools.map(function (t) {
                return { name: t.name, description: t.description, inputSchema: t.inputSchema };
              }),
            },
            news,
          );
        })
        .then(function (m) {
          var r = { text: String(m.text), truncated: m.truncated === true, modelTierApplied: m.tier };
          if (o.webSearch) r.sources = Array.isArray(m.sources) ? m.sources : [];
          tell(r.text);
          return r;
        })
        .finally(function () {
          ended.abort();
        });
    }
    sample.limits = function () {
      return Promise.resolve(plain(limits));
    };
    return sample;
  }
  var claude = null;
  function findClaude() {
    claude =
      claude ||
      ask('claude', {}).then(
        function (m) {
          return m.limits ? claudeWith(m.limits) : null;
        },
        function () {
          return null;
        },
      );
    return claude;
  }
  /* the models that run on this Mac itself. A request that names one goes there and not to Claude. */
  var models = {
    list: function () {
      return ask('models', {}).then(function (m) {
        return m.models || [];
      });
    },
  };
  /* a file's bytes as base64 text: what crosses the bridge is JSON */
  function b64(bytes) {
    var s = '',
      step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    return btoa(s);
  }
  function bytesOf(data) {
    if (typeof data === 'string') return Promise.resolve(new TextEncoder().encode(data));
    if (data && typeof data.arrayBuffer === 'function')
      return data.arrayBuffer().then(function (b) {
        return new Uint8Array(b);
      });
    if (data instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(data));
    if (data && data.buffer instanceof ArrayBuffer)
      return Promise.resolve(new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength));
    return Promise.reject(refusal('invalid_argument', 'That is not a file.'));
  }
  /* files the page hands to the person. The app shows its own panel, and the person says where the file goes. */
  var downloads = {
    save: function (o) {
      o = o || {};
      return bytesOf(o.data).then(function (bytes) {
        return ask('save', { name: String(o.filename || 'file'), data: b64(bytes) }).then(function (m) {
          return { status: String(m.status) };
        });
      });
    },
  };
  /* a new id for a kept file: 20 letters and digits the page cannot guess */
  function fileId() {
    var a = new Uint8Array(20),
      s = 'f';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[a[i] % 36];
    return s;
  }
  /* pictures and files the page keeps. The app keeps each in its store, and shows it again at tkfile://f/<id>. */
  var assets = {
    upload: function (file) {
      var id = fileId();
      return bytesOf(file)
        .then(function (bytes) {
          return ask('upload', {
            file: id,
            name: String((file && file.name) || '').slice(0, 200),
            type: String((file && file.type) || '').toLowerCase(),
            data: b64(bytes),
          });
        })
        .then(function (m) {
          return { id: id, url: 'tkfile://f/' + id, sizeBytes: Number(m.bytes) };
        });
    },
  };
  /* what the app may use of the device. Only the microphone is asked about. */
  var permissions = {
    state: function (name) {
      if (name !== 'microphone') return Promise.resolve('unavailable');
      return ask('mic', {}).then(function (m) {
        return String(m.state);
      });
    },
  };
  /* speech turned into words, where the app can listen. The app says what it heard: the page gets no sound. */
  var hearing = { partial: [], final: [], state: [] },
    dictState = 'idle';
  function hears(kind) {
    return function (cb) {
      hearing[kind].push(cb);
      return function () {
        hearing[kind] = hearing[kind].filter(function (x) {
          return x !== cb;
        });
      };
    };
  }
  function heard(kind, e) {
    hearing[kind].slice().forEach(function (cb) {
      try {
        cb(e);
      } catch (x) {}
    });
  }
  var dictation = {
    start: function () {
      return ask('dictate', { do: 'start' }).then(function () {});
    },
    stop: function () {
      return ask('dictate', { do: 'stop' }).then(function () {});
    },
    active: function () {
      return dictState !== 'idle';
    },
    onPartial: hears('partial'),
    onFinal: hears('final'),
    onState: hears('state'),
  };
  function dictated(d) {
    if (!d || typeof d !== 'object') return;
    if (typeof d.partial === 'string') heard('partial', { text: d.partial });
    if (typeof d.final === 'string') heard('final', { text: d.final });
    if (d.state === 'idle' || d.state === 'listening' || d.state === 'finishing') {
      dictState = d.state;
      heard(
        'state',
        d.state === 'idle' ? { state: 'idle', reason: String(d.reason || 'stopped') } : { state: d.state },
      );
    }
  }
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
      if (m.dictation !== undefined) return void dictated(m.dictation);
      if (m.ask !== undefined) {
        var n = Object.prototype.hasOwnProperty.call(asked, m.ask) && asked[m.ask];
        if (n && n[2]) n[2](m);
        return;
      }
      var a = Object.prototype.hasOwnProperty.call(asked, m.id) && asked[m.id];
      if (!a) return;
      delete asked[m.id];
      if (m.ok === true) a[0](m);
      else a[1](refusal(String((m.error && m.error.code) || 'unknown'), String((m.error && m.error.message) || '')));
    },
  };
  /* what the page asks the runtime for. The store and the person are here, and Claude where the app can
   ask it. The page already copes when the rest is missing, as it does in a plain browser. */
  var parts = { db: db, user: user, models: models, downloads: downloads, permissions: permissions, assets: assets };
  window.claude = {
    use: function (name) {
      if (name === 'sample' && out()) return findClaude();
      /* the page shows a microphone for dictation only when the app says it can listen */
      if (name === 'dictation' && out())
        return ask('dictate', { do: 'can' }).then(
          function (m) {
            return m.can === true ? dictation : null;
          },
          function () {
            return null;
          },
        );
      return Promise.resolve(Object.prototype.hasOwnProperty.call(parts, name) && out() ? parts[name] : null);
    },
  };
})();
