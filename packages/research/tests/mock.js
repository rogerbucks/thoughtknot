window.__calls = [];
// Predictable ids for stable test output: a seeded generator below 10/36, so every id the app makes starts with a digit and run.js can mask it.
(function () {
  var x = 12345;
  Math.random = function () {
    x = (x * 16807) % 2147483647;
    return (x / 2147483647) * 0.27;
  };
})();
// Scenarios see the app's default interface. A scenario listed in classic-ui.json gets __classicUi.
// That starts it on the classic layout, unless it also sets __appDefault to check the default.
try {
  if (window.__classicUi && !window.__appDefault && localStorage.getItem('rb.ui') == null)
    localStorage.setItem('rb.ui', '1');
} catch (e) {}
(function () {
  var store = {},
    subs = {};
  // window.__oneSeed: every scenario can run as after the move to one store (docs/design/one-store.md). Notes are
  // kept with the items, and __store still shows them under boardels, so a scenario's own reads need no change.
  function oneSeed(c) {
    if (!window.__oneSeed || c !== 'boardels' || !store.boardels) return;
    var moved = 0;
    Object.keys(store.boardels).forEach(function (id) {
      var o = store.boardels[id];
      if (!o || o.type !== 'note' || o.kind) return;
      store.items = store.items || {};
      store.items[id] = o;
      delete store.boardels[id];
      moved++;
      if (store.topics && store.topics[o.topic]) store.topics[o.topic].oneStore = true;
    });
    // a scenario that changes a note and says so for boardels: the note is in items now
    emit('items');
    if (moved) emit('topics');
  }
  function isNote(o) {
    return !!o && o.type === 'note' && !o.kind;
  }
  function oneView() {
    var view = function (c) {
      return new Proxy(
        {},
        {
          get: function (t, id) {
            var a = store.boardels || {},
              b = store.items || {};
            if (c === 'boardels') return id in a ? a[id] : isNote(b[id]) ? b[id] : undefined;
            return isNote(b[id]) ? undefined : b[id];
          },
          set: function (t, id, v) {
            var b = store.items || {};
            if (c === 'boardels' && isNote(b[id])) b[id] = v;
            else (store[c] = store[c] || {})[id] = v;
            return true;
          },
          deleteProperty: function (t, id) {
            if (c === 'boardels' && store.items && isNote(store.items[id])) delete store.items[id];
            else if (store[c]) delete store[c][id];
            return true;
          },
          ownKeys: function () {
            var a = Object.keys(store.boardels || {}),
              b = Object.keys(store.items || {});
            return c === 'boardels'
              ? a.concat(
                  b.filter(function (id) {
                    return isNote(store.items[id]) && a.indexOf(id) < 0;
                  }),
                )
              : b.filter(function (id) {
                  return !isNote(store.items[id]);
                });
          },
          getOwnPropertyDescriptor: function (t, id) {
            var v = this.get(t, id);
            return v === undefined ? undefined : { value: v, enumerable: true, configurable: true, writable: true };
          },
          has: function (t, id) {
            return this.get(t, id) !== undefined;
          },
        },
      );
    };
    return new Proxy(store, {
      get: function (t, k) {
        return k === 'boardels' || k === 'items' ? (store[k] ? view(k) : undefined) : store[k];
      },
      // a scenario that sets the whole boardels list drops the notes kept with the items too
      set: function (t, k, v) {
        if (k === 'boardels' && store.items)
          Object.keys(store.items).forEach(function (id) {
            if (isNote(store.items[id])) delete store.items[id];
          });
        store[k] = v;
        return true;
      },
    });
  }
  function emit(c) {
    oneSeed(c);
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
    'outputs',
    'decisions',
    'feedback',
    'feeds',
    'provenance',
  ];
  // Named sharing (spec/37): a scenario sets window.__viewer = 'u2' first to be someone other than the owner.
  // Then the store answers as its rules would: that person reads only their own slots, never the shared area.
  var viewer = window.__viewer || 'u1';
  function hidden(c) {
    if (viewer === 'u1') return false;
    var own = ['data/users/' + viewer + '/', 'shares/' + viewer + '/', 'inbox/' + viewer + '/'];
    return !own.some(function (x) {
      return (c + '/').indexOf(x) === 0;
    });
  }
  function norm(c) {
    var m = new RegExp('^data/users/' + viewer + '/rb/(.+)$').exec(c);
    if (m) return m[1];
    return APP.indexOf(c) >= 0 ? 'legacy_' + c : c;
  }
  function snapOf(c) {
    if (hidden(c)) return { docs: [] };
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
  // A scenario can hold saves back, as a slow network does: they wait for the promise window.__gate, until it is cleared.
  // A scenario can make writes fail: window.__failWrites lists path starts whose set, update and delete reject.
  function failing(path) {
    return (window.__failWrites || []).some(function (x) {
      return path.indexOf(x) === 0;
    });
  }
  // The live store refuses the 65th active listener on a page with resource_exhausted, so the mock does too.
  // window.__live counts the active ones; a scenario can lower the cap with window.__subCap.
  // window.__holdRead lists collections that never answer, as one did on the live store.
  window.__live = 0;
  function held(c) {
    return (window.__holdRead || []).indexOf(c) >= 0;
  }
  // window.__failRead lists collections the store refuses to read.
  function refused(c) {
    return (window.__failRead || []).indexOf(c) >= 0;
  }
  function listen(c, fn, err) {
    if (refused(c)) {
      setTimeout(function () {
        if (err) err({ code: 'permission_denied', message: 'not allowed' });
      });
      return function () {};
    }
    if (window.__live >= (window.__subCap || 64)) {
      setTimeout(function () {
        if (err) err({ code: 'resource_exhausted', message: 'too many listeners' });
      });
      return function () {};
    }
    window.__live++;
    if (held(c))
      return function () {
        window.__live--;
      };
    subs[c] = subs[c] || [];
    subs[c].push(fn);
    setTimeout(function () {
      emit(c);
    });
    var on = true;
    return function () {
      if (!on) return;
      on = false;
      window.__live--;
      subs[c].splice(subs[c].indexOf(fn), 1);
    };
  }
  function doc(path) {
    var i = path.lastIndexOf('/'),
      c = norm(path.slice(0, i)),
      id = path.slice(i + 1);
    store[c] = store[c] || {};
    function one() {
      var o = hidden(c) ? undefined : store[c][id];
      return {
        exists: !!o,
        data: function () {
          return o && JSON.parse(JSON.stringify(o));
        },
      };
    }
    return {
      onSnapshot: function (cb, err) {
        return listen(
          c,
          function () {
            cb(one());
          },
          err,
        );
      },
      get: function () {
        var o = hidden(c) ? undefined : store[c][id];
        return Promise.resolve({
          exists: !!o,
          data: function () {
            return o && JSON.parse(JSON.stringify(o));
          },
        });
      },
      set: function (o) {
        if (window.__gate) return window.__gate.then(() => doc(path).set(o));
        if (failing(path)) return Promise.reject({ code: 'unavailable', message: 'write failed' });
        if (hidden(c)) return Promise.reject({ code: 'invalid_argument', message: 'not allowed' });
        store[c][id] = JSON.parse(JSON.stringify(o));
        setTimeout(function () {
          emit(c);
        });
        return Promise.resolve();
      },
      update: function (o) {
        if (window.__gate) return window.__gate.then(() => doc(path).update(o));
        if (failing(path)) return Promise.reject({ code: 'unavailable', message: 'write failed' });
        if (hidden(c)) return Promise.reject({ code: 'invalid_argument', message: 'not allowed' });
        Object.assign(store[c][id], o);
        setTimeout(function () {
          emit(c);
        });
        return Promise.resolve();
      },
      delete: function () {
        if (failing(path)) return Promise.reject({ code: 'unavailable', message: 'write failed' });
        if (hidden(c)) return Promise.reject({ code: 'invalid_argument', message: 'not allowed' });
        delete store[c][id];
        setTimeout(function () {
          emit(c);
        });
        return Promise.resolve();
      },
    };
  }
  window.__store = window.__oneSeed ? oneView() : store;
  window.__emit = emit;
  // someone other than the owner starts with nothing of their own
  if (viewer === 'u1') store.topics = { t1: { name: 'Test topic', createdAt: 1, w5: {} } };
  // The person has already allowed the outside services the scenarios use (83-services).
  // A scenario that tests the question itself sets window.__askServices first.
  if (!window.__askServices)
    store['data/users/u1'] = {
      services: {
        allow: ['web', 'mcp:Fastmail', 'mcp:host:none', 'mcp:host:apple-notes', 'site:example.org'].reduce(function (
          a,
          id,
        ) {
          a[id] = { at: 1, name: id };
          return a;
        }, {}),
      },
    };
  if (viewer === 'u1')
    store.items = {
      i1: { topic: 't1', kind: 'framework', ref: 'F1', name: 'NIST CSF', code: 'CSF', status: 'not checked' },
    };
  var db = {
    doc: doc,
    collection: function (c0) {
      var c = norm(c0);
      return {
        onSnapshot: function (cb, err) {
          return listen(
            c,
            hidden(c)
              ? function () {
                  cb({ docs: [] });
                }
              : cb,
            err,
          );
        },
        get: function () {
          if (refused(c)) return Promise.reject({ code: 'permission_denied', message: 'not allowed' });
          return held(c) ? new Promise(function () {}) : Promise.resolve(snapOf(c));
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
    window.__lastImages = opts.images || [];
    var tools = {};
    (opts.tools || []).forEach(function (t) {
      tools[t.name] = t;
    });
    var txt = typeof msgs === 'string' ? msgs : msgs[msgs.length - 1].content;
    /* a scenario can answer a prompt itself: window.__answers is a list of [pattern, reply text].
       A function may return a promise, for a reply that comes later */
    var own = (window.__answers || []).find(function (a) {
      return new RegExp(a[0]).test(txt);
    });
    if (own)
      return Promise.resolve(typeof own[1] === 'function' ? own[1](txt) : own[1]).then(function (text) {
        return { text: text };
      });
    // note translation (84a-translate): each note comes back tagged with its target language
    if (/You translate notes on a research workspace/.test(txt)) {
      window.__trCalls = (window.__trCalls || 0) + 1;
      var langs = JSON.parse(/Target languages \(BCP 47\): (\[.*?\])/.exec(txt)[1]);
      var notes = JSON.parse(/\nNotes: (\[.*\])\n/.exec(txt)[1]);
      return Promise.resolve({
        text: JSON.stringify({
          notes: notes.map(function (n) {
            var tr = {};
            langs.forEach(function (c) {
              tr[c] = '[' + c + '] ' + n.text;
            });
            return { id: n.id, source: 'en', translations: tr };
          }),
        }),
      });
    }
    // missing links in Graph (89zpa): the scenario sets the answer
    if (/^Find links that are missing/.test(txt)) return Promise.resolve({ text: JSON.stringify(window.__answer) });
    // blind-spot lenses (89c-blind-spots): one find per kind of answer, plus one repeat that must be dropped
    if (/You look for blind spots in a piece of research/.test(txt))
      return Promise.resolve({
        text: JSON.stringify({
          probes: [
            {
              lens: 'inversion',
              type: 'thesis',
              quad: 'uu',
              text: 'Cloud data is safer on premises',
              why: 'The opposite of T-H1',
              touches: ['NIST CSF'],
            },
            {
              lens: 'hidden',
              type: 'assumption',
              quad: 'uk',
              text: 'Vendors report breaches on time',
              why: 'Nobody wrote it down',
              touches: ['Vendor policy'],
            },
            {
              lens: 'areas',
              type: 'area',
              quad: 'uu',
              text: 'Supply-chain insurance',
              why: 'Links risk and vendors',
              touches: [],
            },
            {
              lens: 'nope',
              type: 'question',
              quad: 'fk',
              text: 'Is the 2019 audit still valid?',
              why: 'Old evidence',
              touches: ['Nobody'],
            },
            {
              lens: 'hidden',
              type: 'question',
              quad: 'uu',
              text: 'Is the 2019 audit still valid?',
              why: 'repeat',
              touches: [],
            },
          ],
        }),
      });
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
    if (tools.get_tree && /tree check/.test(txt))
      return Promise.resolve(tools.get_tree.execute({ vocabulary: 'Security words', mode: 'kind' })).then(function (r) {
        window.__lastReply = r;
        return { text: r };
      });
    if (tools.get_model && /rules check/.test(txt))
      return Promise.all([
        tools.get_model.execute({}),
        tools.add_relationship.execute({ from: 'Login', label: 'satisfies', to: 'Onboarding', why: 'Test.' }),
      ]).then(function (r) {
        var m = JSON.parse(r[0]);
        window.__lastReply =
          m.linkRules
            .map(function (x) {
              return x.verb;
            })
            .join(',') +
          ' | issues ' +
          m.openRuleIssues +
          ' | ' +
          r[1];
        return { text: window.__lastReply };
      });
    if (tools.propose_crosswalk && /crosswalk check/.test(txt))
      return tools.propose_crosswalk
        .execute({ from: 'Event (ISO 27000)', to: 'Event (NIST)', link: 'close', why: 'same idea' })
        .then(function (a) {
          return Promise.resolve(tools.get_vocabulary.execute({ word: 'incident' })).then(function (b) {
            window.__lastReply = a + ' | ' + b;
            return { text: window.__lastReply };
          });
        });
    if (/vocabulary health check as JSON/.test(txt))
      return Promise.resolve({
        text: JSON.stringify({
          fixes: [
            {
              type: 'add_concept',
              word: 'SIEM',
              definition: 'Security information and event management.',
              why: 'Used twice.',
            },
            {
              type: 'define',
              concept: 'Risk',
              definition: 'Effect of uncertainty on objectives.',
              why: 'No definition.',
            },
            { type: 'merge', keep: 'Nobody', drop: 'Risk', why: 'Bad target.' },
          ],
        }),
      });
    if (tools.get_vocabulary_health && /health check/.test(txt))
      return Promise.resolve(tools.get_vocabulary_health.execute({})).then(function (h) {
        return tools.propose_vocabulary_fix
          .execute({
            fixes: [
              { type: 'qualify', concept: 'Incident', qual: 'Ops', why: 'Two senses.' },
              {
                type: 'split_other',
                kind: 'document',
                field: 'Area',
                value: 'Operations',
                items: ['D11', 'D12', 'D13'],
                why: 'All three are about running the service.',
              },
              { type: 'qualify', concept: 'No such thing', qual: 'x' },
            ],
          })
          .then(function (r) {
            var b = JSON.parse(h);
            window.__lastReply = 'score ' + b.score + ' findings ' + b.findings.length + ' | ' + r;
            return { text: window.__lastReply };
          });
      });
    if (tools.get_vocabulary && /vocab check/.test(txt))
      return Promise.all([tools.get_vocabulary.execute({ word: 'incident' }), tools.get_vocabulary.execute({})]).then(
        function (r) {
          window.__lastReply = r.join(' | ');
          return { text: window.__lastReply };
        },
      );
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
    if (tools.add_plan && /plan check/.test(txt))
      return Promise.all([
        tools.add_plan.execute({ action: 'Claude page task', page: 'delta', owner: 'Alex' }),
        tools.add_plan.execute({ action: 'Claude item task', item: 'Fluff policy' }),
        Promise.resolve()
          .then(function () {
            return tools.add_plan.execute({ action: 'x', page: 'Nowhere' });
          })
          .catch(function (e) {
            return 'refused: ' + e.message;
          }),
      ]).then(function (r) {
        window.__lastReply = r.join(' | ');
        return { text: window.__lastReply };
      });
    if (/\[img-analyse\]/.test(txt)) {
      window.__iaImages = (opts.images || []).map(function (b) {
        return b.type;
      });
      return Promise.resolve({
        text:
          'Sure. ' +
          JSON.stringify({
            sentiment: {
              label: 'Positive',
              tone: 'calm',
              confidence: 'medium',
              why: 'Soft colours and a friendly greeting.',
            },
            elements: [
              { name: 'Red panel', where: 'whole picture', box: [0, 0, 100, 100] },
              { name: 'Greeting', where: 'left middle', box: [5, 40, 60, 140] },
              { name: 'Bad box', where: 'nowhere', box: ['x', 1, 2, 3] },
            ],
            relations: ['The greeting sits on the red panel'],
            text: 'Hello board',
            objects: ['panel', '<img src=x onerror=alert(1)>'],
            data: ['Greeting count: 1'],
            official: true,
            status: 'official',
          }) +
          ' <script>alert(1)</script>',
      });
    }
    if (/\[ink-read\]/.test(txt)) {
      window.__inkImages = (opts.images || []).map(function (b) {
        return b.type;
      });
      var words = window.__inkWords || {
          B: ['Risk register', 'Controls', 'Owners'],
          T: ['Ask Alex'],
          L: ['feeds', 'checks'],
        },
        o = {};
      /Tags: ([^.]*)\./
        .exec(txt)[1]
        .split(', ')
        .forEach(function (k) {
          o[k] = (words[k[0]] || [])[+k.slice(1) - 1] || '';
        });
      return Promise.resolve({ text: 'Here you go: ' + JSON.stringify(o) + ' <script>' });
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
    if (tools.add_decision && /decision check/.test(txt))
      return Promise.resolve()
        .then(function () {
          return tools.add_decision.execute({
            question: 'Map to CSF or ISO?',
            context: 'Two candidate spines.',
            options: [
              { text: 'CSF', for: 'Free', against: 'US-centric' },
              { text: 'ISO 27001', for: 'Certifiable', against: 'Paid' },
            ],
          });
        })
        .then(function (r) {
          return Promise.resolve()
            .then(function () {
              return tools.add_decision.execute({ question: 'One option only', options: [{ text: 'A' }] });
            })
            .catch(function (e) {
              return r + ' | refused: ' + e.message;
            });
        })
        .then(function (t) {
          window.__lastReply = t;
          return { text: t };
        });
    if (tools.get_model && /fields check/.test(txt))
      return Promise.resolve(tools.get_model.execute({})).then(function (j) {
        var m = JSON.parse(j);
        window.__lastReply = JSON.stringify({
          extra: m.extraFields,
          plan: m.viewNeeds.filter(function (v) {
            return v.view === 'Project plan' || v.view === 'Map';
          }),
        });
        return { text: window.__lastReply };
      });
    if (/^Pick out /.test(txt)) {
      window.__picks = (window.__picks || 0) + 1;
      return Promise.resolve({
        text: JSON.stringify({
          items: [
            {
              kind: 'framework',
              name: 'Cloud Controls Matrix',
              code: 'CCM',
              owner: 'CSA',
              definition: 'Cloud security controls.',
              url: 'https://cloudsecurityalliance.org/ccm',
            },
            { kind: 'term', name: 'Shared responsibility', definition: 'Who secures what in the cloud.' },
          ],
        }),
      });
    }
    if (/You search a research workspace/.test(txt)) {
      window.__searchPrompt = txt;
      var refs = (txt.match(/^r\d+ \| [^\n]*/gm) || [])
        .filter(function (l) {
          return /logging/i.test(l);
        })
        .map(function (l) {
          return l.split(' ')[0];
        });
      return Promise.resolve({
        text: JSON.stringify({
          answer: 'Two records cover logging.',
          hits: refs
            .map(function (r) {
              return { ref: r, why: 'Mentions logging.' };
            })
            .concat([{ ref: 'r999', why: 'Made up.' }]),
        }),
      });
    }
    return Promise.resolve({ text: 'Nothing to add.' });
  };
  var user = {
    id: function () {
      return Promise.resolve(viewer);
    },
    isOwner: function () {
      return Promise.resolve(viewer === 'u1');
    },
    canEdit: function () {
      return Promise.resolve(viewer === 'u1');
    },
    search: function (q) {
      q = String(q || '').toLowerCase();
      return Promise.resolve(
        [
          { id: 'u2', name: 'Sam', guest: true },
          { id: 'u3', name: 'Kim', guest: true },
        ].filter(function (x) {
          return !q || x.name.toLowerCase().indexOf(q) >= 0;
        }),
      );
    },
    profiles: function (ids) {
      var o = {};
      ids.forEach(function (i) {
        o[i] = { name: i === 'u2' ? 'Sam' : i === 'u3' ? 'Kim' : 'Alex' };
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
  window.__mcp = [];
  var mcp = {
    callTool: function (sv, tl, a) {
      window.__mcp.push([sv, tl, a]);
      if (sv === 'host:none') {
        var e = new Error('not connected');
        e.code = 'server_not_connected';
        return Promise.reject(e);
      }
      return Promise.resolve({ payload: window.__mcpReply || { ok: true } });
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
  // assets: uploads become blob: URLs; tests read __uploads
  window.__uploads = [];
  var assets = {
    upload: function (b) {
      var id = 'as' + (window.__uploads.length + 1);
      window.__uploads.push({ id: id, type: b.type, size: b.size });
      return Promise.resolve({ id: id, url: URL.createObjectURL(b), sizeBytes: b.size, contentType: b.type });
    },
  };
  window.__assets = assets;
  // limits only when a test asks (window.__limits set by an init script), so other tests keep their timing
  if (window.__limits)
    sample.limits = function () {
      return Promise.resolve(window.__limits);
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
                  : n === 'mcp'
                    ? mcp
                    : n === 'sample'
                      ? window.__noClaude
                        ? null
                        : sample
                      : n === 'assets'
                        ? assets
                        : n === 'desktop'
                          ? window.__desktop || null
                          : null,
      );
    },
  };
})();
