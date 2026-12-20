window.__calls = [];
// Predictable ids for stable test output: a seeded generator below 10/36, so every id the app makes starts with a digit and run.js can mask it.
(function () {
  var x = 12345;
  Math.random = function () {
    x = (x * 16807) % 2147483647;
    return (x / 2147483647) * 0.27;
  };
})();
(function () {
  var store = {},
    subs = {};
  function emit(c) {
    (subs[c] || []).forEach(function (cb) {
      cb({
        docs: Object.keys(store[c] || {}).map(function (id) {
          return {
            id: id,
            data: function () {
              return JSON.parse(JSON.stringify(store[c][id]));
            },
          };
        }),
      });
    });
  }
  // Private storage (data/users/u1/rb/X) is stored as X, so tests read __store.X as before.
  // Top-level app collections are the old shared storage, kept as legacy_X.
  var APP = [
    'topics',
    'items',
    'relations',
    'questions',
    'plans',
    'sources',
    'reviews',
    'boardels',
    'layout',
    'pages',
    'containers',
    'comments',
  ];
  function norm(c) {
    var m = /^data\/users\/u1\/rb\/(.+)$/.exec(c);
    if (m) return m[1];
    return APP.indexOf(c) >= 0 ? 'legacy_' + c : c;
  }
  function snapOf(c) {
    return {
      docs: Object.keys(store[c] || {}).map(function (id) {
        return {
          id: id,
          data: function () {
            return JSON.parse(JSON.stringify(store[c][id]));
          },
        };
      }),
    };
  }
  function doc(path) {
    var i = path.lastIndexOf('/'),
      c = norm(path.slice(0, i)),
      id = path.slice(i + 1);
    store[c] = store[c] || {};
    return {
      get: function () {
        var o = store[c][id];
        return Promise.resolve({
          exists: !!o,
          data: function () {
            return o && JSON.parse(JSON.stringify(o));
          },
        });
      },
      set: function (o) {
        store[c][id] = JSON.parse(JSON.stringify(o));
        setTimeout(function () {
          emit(c);
        });
        return Promise.resolve();
      },
      update: function (o) {
        Object.assign(store[c][id], o);
        setTimeout(function () {
          emit(c);
        });
        return Promise.resolve();
      },
      delete: function () {
        delete store[c][id];
        setTimeout(function () {
          emit(c);
        });
        return Promise.resolve();
      },
    };
  }
  window.__store = store;
  window.__emit = emit;
  store.topics = { t1: { name: 'Test topic', createdAt: 1, w5: {} } };
  store.items = {
    i1: { topic: 't1', kind: 'framework', ref: 'F1', name: 'NIST CSF', code: 'CSF', status: 'not checked' },
  };
  var db = {
    doc: doc,
    collection: function (c0) {
      var c = norm(c0);
      return {
        onSnapshot: function (cb) {
          subs[c] = subs[c] || [];
          subs[c].push(cb);
          setTimeout(function () {
            emit(c);
          });
          return function () {};
        },
        where: function (f, op, v) {
          return {
            get: function () {
              var s = snapOf(c);
              s.docs = s.docs.filter(function (d) {
                return d.data()[f] === v;
              });
              return Promise.resolve(s);
            },
          };
        },
      };
    },
  };
  var sample = function (msgs, opts) {
    window.__calls.push({
      msgs: msgs,
      tools: (opts.tools || []).map(function (t) {
        return t.name;
      }),
    });
    var tools = {};
    (opts.tools || []).forEach(function (t) {
      tools[t.name] = t;
    });
    var txt = typeof msgs === 'string' ? msgs : msgs[msgs.length - 1].content;
    if (/You check a rule set/.test(txt))
      return Promise.resolve({
        text: JSON.stringify({
          summary: 'One conflict.',
          findings: [
            {
              severity: 'High',
              rules: ['10', '24'],
              issue: 'Rule 10 and rule 24 disagree on internal pages.',
              test: 'Rule 10 says every page; rule 24 says internal pages only.',
              suggestion: 'Internal pages appear only in internal navigation.',
              kind: 'finding',
            },
          ],
        }),
      });
    var m = /note ([a-z0-9]+)\)/.exec(txt);
    if (tools.derive_item && m)
      return Promise.all([
        tools.derive_item.execute({ noteId: m[1], kind: 'document', name: 'ISO 27001', code: 'ISO/IEC 27001' }),
        tools.derive_item.execute({ noteId: m[1], kind: 'framework', name: 'CCM', code: 'CCM' }),
      ]).then(function (r) {
        return { text: 'Added ISO 27001 beside your note. ' + r };
      });
    if (tools.get_model && /model check/.test(txt))
      return Promise.all([
        tools.get_model.execute({}),
        tools.add_relationship.execute({ from: 'NIST CSF', label: 'supersedes', to: 'Fluff policy', why: 'Test.' }),
        tools.add_relationship
          .execute({ from: 'NIST CSF', label: 'maps to', to: 'Fluff policy', why: 'Test.' })
          .then(function (x) {
            return Promise.resolve()
              .then(function () {
                return tools.add_relationship.execute({ from: 'NIST CSF', label: 'references', to: 'Fluff policy' });
              })
              .then(
                function () {
                  return x + ' | no-why saved';
                },
                function (e) {
                  return x + ' | no-why refused: ' + e.message;
                },
              );
          }),
        tools.add_item
          .execute({
            kind: 'term',
            name: 'Access control',
            aka: ['AC', 'access management'],
            definition: 'Limiting who can use what.',
          })
          .then(function () {
            return new Promise(function (ok) {
              setTimeout(ok, 300);
            });
          })
          .then(function () {
            return tools.add_relationship.execute({
              from: 'CSF',
              label: 'maps to',
              to: 'access management',
              strength: 'close',
              why: 'Both cover who may use systems.',
              sourceUrl: 'https://example.org/map',
            });
          }),
      ]).then(function (r) {
        var m = JSON.parse(r[0]);
        window.__lastReply =
          'kinds ' +
          m.kinds.length +
          '; verbs ' +
          m.verbs.length +
          '; strengths ' +
          m.mappingStrengths
            .map(function (x) {
              return x.id;
            })
            .join(',') +
          ' | ' +
          r[1] +
          ' | ' +
          r[2] +
          ' | ' +
          r[3];
        return {
          text:
            'kinds ' +
            m.kinds.length +
            '; verbs ' +
            m.verbs.length +
            '; strengths ' +
            m.mappingStrengths
              .map(function (x) {
                return x.id;
              })
              .join(',') +
            ' | ' +
            r[1] +
            ' | ' +
            r[2] +
            ' | ' +
            r[3],
        };
      });
    if (/You take apart a person/.test(txt)) {
      window.__caps = (window.__caps || 0) + 1;
      if (window.__capFail) return Promise.reject(new Error('Mock failure.'));
      return Promise.resolve({
        text: JSON.stringify(
          window.__capReply || {
            title: 'Cloud audit thoughts',
            summary: 'Audit evidence and mapping.',
            pages: [{ name: 'Audit evidence', under: '', why: 'A theme you named' }],
            items: [
              {
                kind: 'framework',
                name: 'CCM',
                code: 'CCM',
                definition: 'Cloud controls matrix.',
                aka: ['Cloud Controls Matrix'],
                page: 'Audit evidence',
              },
              { kind: 'framework', name: 'NIST CSF', page: 'Audit evidence' },
              { kind: 'term', name: 'Evidence', page: '' },
            ],
            questions: [{ text: 'Which CCM version is current?', why: 'Versions change' }],
            todos: [{ action: "Ask the auditor for last year's report", why: 'You said so', priority: 'High' }],
            notes: [{ text: 'Maybe a page per control family', page: 'Audit evidence' }],
            otherWorkspace: '',
          },
        ),
      });
    }
    var au = /Write for this AUDIENCE: ([^.]+)\./.exec(txt);
    if (au) {
      window.__writes = (window.__writes || 0) + 1;
      return Promise.resolve({
        text: JSON.stringify({
          title: au[1] + ' brief',
          text: 'For ' + au[1] + ': NIST CSF (CSF) is not checked.',
          why: 'Status first.',
        }),
      });
    }
    return Promise.resolve({ text: 'Nothing to add.' });
  };
  var user = {
    id: function () {
      return Promise.resolve('u1');
    },
    isOwner: function () {
      return Promise.resolve(true);
    },
    profiles: function (ids) {
      var o = {};
      ids.forEach(function (i) {
        o[i] = { name: i === 'u2' ? 'Sam' : 'Alex' };
      });
      return Promise.resolve(o);
    },
  };
  // embed: tests set window.__embedInput before load, push later input with __sendInput, read replies in __emitted
  window.__emitted = [];
  var inl = [];
  window.__sendInput = function (x) {
    inl.forEach(function (f) {
      f(x);
    });
  };
  var embed = {
    input: function () {
      return window.__embedInput || null;
    },
    onInput: function (f) {
      inl.push(f);
    },
    emit: function (o) {
      window.__emitted.push(JSON.parse(JSON.stringify(o)));
    },
  };
  window.__saved = [];
  var downloads = {
    save: function (r) {
      window.__saved.push({ filename: r.filename, data: String(r.data) });
      return Promise.resolve({ status: 'saved' });
    },
  };
  // dictation: tests say words with __dictSay(text); window.__noDict before load makes it unavailable
  var dl = { p: [], f: [], s: [] },
    dst = 'idle';
  function dset(x, r) {
    dst = x;
    dl.s.forEach(function (f) {
      f(r ? { state: x, reason: r } : { state: x });
    });
  }
  var dictation = {
    start: function () {
      dset('listening');
      return Promise.resolve();
    },
    stop: function () {
      if (dst !== 'idle') dset('idle', 'stopped');
      return Promise.resolve();
    },
    active: function () {
      return dst !== 'idle';
    },
    onPartial: function (f) {
      dl.p.push(f);
      return function () {
        dl.p.splice(dl.p.indexOf(f), 1);
      };
    },
    onFinal: function (f) {
      dl.f.push(f);
      return function () {
        dl.f.splice(dl.f.indexOf(f), 1);
      };
    },
    onState: function (f) {
      dl.s.push(f);
      return function () {
        dl.s.splice(dl.s.indexOf(f), 1);
      };
    },
  };
  window.__dictSay = function (t) {
    dl.p.forEach(function (f) {
      f({ text: t });
    });
    dl.p.forEach(function (f) {
      f({ text: '' });
    });
    dl.f.forEach(function (f) {
      f({ text: t });
    });
  };
  window.claude = {
    use: function (n) {
      return Promise.resolve(
        n === 'dictation'
          ? window.__noDict
            ? null
            : dictation
          : n === 'db'
            ? db
            : n === 'user'
              ? user
              : n === 'embed'
                ? embed
                : n === 'downloads'
                  ? downloads
                  : n === 'sample'
                    ? sample
                    : null,
      );
    },
  };
})();
