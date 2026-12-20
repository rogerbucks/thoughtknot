/* ---------- private storage and sharing (stream P) ----------
 Every person's workspaces live in their own private store, data/users/<id>/rb/<collection>,
 which nobody else can read (the app owner included). Only what a person explicitly shares
 moves to the shared store, shared_<collection>, which everyone who can open this app reads.
 A document lives in one store at a time; sharing moves it, it never copies.
 A topic shared in part keeps its full private record plus a stub in the shared store
 (name only), so others see the shared parts under the topic's name.
 Sharing with named people uses a separate copy of this app (an instance) that the owner
 shares from claude.ai; this app sends the workspace to it through a live embed. */
var KEYOF = {};
Object.keys(COLL).forEach(function (k) {
  KEYOF[COLL[k]] = k;
});
var SH = { raw: null, p: {}, s: {}, legacy: {}, owner: false, moving: '', queue: [], ready: false, embed: null };
function pPath(c) {
  return 'data/users/' + S.me + '/rb/' + c;
}
function sPath(c) {
  return 'shared_' + c;
}
function bare(o) {
  var c = Object.assign({}, o);
  delete c._home;
  delete c.id;
  return c;
}
function mergeStores(k) {
  var p = SH.p[k] || [],
    s = SH.s[k] || [],
    ids = {};
  p.forEach(function (o) {
    ids[o.id] = 1;
  });
  S[k] = p.concat(
    s.filter(function (o) {
      return !ids[o.id];
    }),
  );
}
function topicHome(tid) {
  if (
    (SH.p.topics || []).some(function (t) {
      return t.id === tid;
    })
  )
    return 'p';
  return (SH.s.topics || []).some(function (t) {
    return t.id === tid && !t.stub;
  })
    ? 's'
    : 'p';
}
function homeOf(c, id, o) {
  var k = KEYOF[c],
    ex =
      k &&
      (S[k] || []).find(function (x) {
        return x.id === id;
      });
  if (ex && ex._home) return ex._home;
  if (c === 'topics') return 'p';
  return topicHome((o && o.topic) || (ex && ex.topic));
}
function dref(c, id, o) {
  return SH.raw.doc((homeOf(c, id, o) === 's' ? sPath(c) : pPath(c)) + '/' + id);
}
/* S.db looks like the plain store to the rest of the app: app collections go to the right store */
function scopedDb(db) {
  return {
    doc: function (path) {
      var i = path.indexOf('/'),
        c = path.slice(0, i),
        id = path.slice(i + 1);
      if (!KEYOF[c] || id.indexOf('/') >= 0) return db.doc(path);
      return {
        set: function (o) {
          var r = dref(c, id, o).set(bare(o));
          mirrorStub(c, id, o);
          return r;
        },
        update: function (f) {
          var r = dref(c, id, f).update(bare(f));
          mirrorStub(c, id, f);
          return r;
        },
        delete: function () {
          return dref(c, id).delete();
        },
        get: function () {
          return dref(c, id).get();
        },
      };
    },
    collection: function (c) {
      if (!KEYOF[c]) return db.collection(c);
      return {
        where: function (f, op, v) {
          return {
            get: function () {
              return Promise.all([
                db.collection(pPath(c)).where(f, op, v).get(),
                db
                  .collection(sPath(c))
                  .where(f, op, v)
                  .get()
                  .catch(function () {
                    return { docs: [] };
                  }),
              ]).then(function (r) {
                var ids = {};
                r[0].docs.forEach(function (d) {
                  ids[d.id] = 1;
                });
                return {
                  docs: r[0].docs.concat(
                    r[1].docs.filter(function (d) {
                      return !ids[d.id];
                    }),
                  ),
                };
              });
            },
          };
        },
      };
    },
  };
}
/* a topic shared in part shows others its name: keep the stub's name in step */
function mirrorStub(c, id, f) {
  if (c !== 'topics' || !f || !f.name) return;
  var st = (SH.s.topics || []).find(function (t) {
    return t.id === id && t.stub;
  });
  if (st && homeOf(c, id) === 'p')
    SH.raw
      .doc(sPath('topics') + '/' + id)
      .update({ name: f.name, updatedAt: now() })
      .catch(function () {});
}
function startStores(db) {
  var C = window.claude;
  return C.use('user')
    .then(function (u) {
      if (!u) throw new Error('no user');
      S.user = S.user || u;
      return Promise.all([
        Promise.resolve(u.id()),
        Promise.resolve(u.isOwner ? u.isOwner() : false).catch(function () {
          return false;
        }),
      ]);
    })
    .then(function (r) {
      S.me = r[0] || '';
      SH.owner = !!r[1];
      if (!S.me) throw new Error('no id');
      SH.raw = db;
      S.db = scopedDb(db);
      var slow = setTimeout(function () {
          S.slow = true;
          render();
        }, 10000),
        n = 0,
        total = Object.keys(COLL).length;
      Object.keys(COLL).forEach(function (k) {
        db.collection(pPath(COLL[k])).onSnapshot(
          function (snap) {
            SH.p[k] = snap.docs.map(function (d) {
              return Object.assign({}, d.data() || {}, { id: d.id, _home: 'p' });
            });
            mergeStores(k);
            if (!S.loaded[k]) {
              S.loaded[k] = 1;
              n++;
              if (n >= total) {
                clearTimeout(slow);
                S.slow = false;
                SH.ready = true;
                drainInput();
              }
            }
            render();
          },
          function () {
            toast('Could not read your ' + COLL[k] + '.');
          },
        );
        db.collection(sPath(COLL[k])).onSnapshot(
          function (snap) {
            SH.s[k] = snap.docs.map(function (d) {
              return Object.assign({}, d.data() || {}, { id: d.id, _home: 's' });
            });
            mergeStores(k);
            render();
          },
          function () {},
        );
        /* data saved before private storage: only the app owner sees the offer to move it */
        if (SH.owner)
          db.collection(COLL[k]).onSnapshot(
            function (snap) {
              SH.legacy[k] = snap.docs;
              render();
            },
            function () {},
          );
      });
      listenInput();
    })
    .catch(function () {
      S.dbNull = true;
      S.noUser = true;
      draw();
    });
}
function legacyCount() {
  var n = 0;
  for (var k in SH.legacy) n += SH.legacy[k].length;
  return n;
}
function shareBanner(ban) {
  var n = legacyCount();
  if (!n || !SH.owner) return;
  ban.append(
    h(
      'div',
      { class: 'banner', style: 'margin-bottom:12px' },
      SH.moving
        ? SH.moving
        : 'This app still holds ' +
            n +
            ' records in the old shared storage, which everyone you share the app with can read. ',
      SH.moving
        ? null
        : h('button', {
            class: 'btn small primary',
            type: 'button',
            onclick: guard(moveLegacy),
            text: 'Move them to my private storage',
          }),
    ),
  );
}
function inChunks(list, fn) {
  var i = 0;
  function next() {
    if (i >= list.length) return Promise.resolve();
    var part = list.slice(i, i + 20);
    i += 20;
    return Promise.all(part.map(fn)).then(next);
  }
  return next();
}
function moveLegacy() {
  var jobs = [];
  Object.keys(SH.legacy).forEach(function (k) {
    SH.legacy[k].forEach(function (d) {
      jobs.push({ c: COLL[k], id: d.id, o: d.data() || {} });
    });
  });
  var done = 0;
  SH.moving = 'Moving ' + jobs.length + ' records to your private storage…';
  render();
  return inChunks(jobs, function (j) {
    return SH.raw
      .doc(pPath(j.c) + '/' + j.id)
      .set(j.o)
      .then(function () {
        return SH.raw.doc(j.c + '/' + j.id).delete();
      })
      .then(function () {
        done++;
      });
  }).then(
    function () {
      SH.moving = '';
      toast('Moved ' + done + ' records. Your workspaces are now private to you.');
      render();
    },
    function (e) {
      SH.moving = '';
      render();
      throw e;
    },
  );
}
/* ---------- moving documents between stores ---------- */
function move(list, to) {
  /* list: [{c,o}] ; to: 's' or 'p'. Write the new copy first, then delete the old one. */
  return inChunks(
    list.filter(function (x) {
      return x.o._home !== to;
    }),
    function (x) {
      var data = bare(x.o);
      if (to === 's') {
        data.sharedBy = data.sharedBy || S.me;
        data.sharedAt = now();
      } else {
        delete data.sharedBy;
        delete data.sharedAt;
      }
      var from = (x.o._home === 's' ? sPath(x.c) : pPath(x.c)) + '/' + x.o.id,
        dest = (to === 's' ? sPath(x.c) : pPath(x.c)) + '/' + x.o.id;
      return SH.raw
        .doc(dest)
        .set(data)
        .then(function () {
          return SH.raw.doc(from).delete();
        });
    },
  );
}
function topicDocs(tid) {
  var out = [];
  Object.keys(COLL).forEach(function (k) {
    if (k === 'topics') return;
    (S[k] || []).forEach(function (o) {
      if (o.topic === tid) out.push({ c: COLL[k], o: o });
    });
  });
  return out;
}
/* what goes with a part: a page takes its containers; a container its boxes, notes and placed items; comments follow their targets */
function partDocs(kind, id) {
  var out = [],
    seen = {};
  function addDoc(k, o) {
    if (!o || seen[k + o.id]) return;
    seen[k + o.id] = 1;
    out.push({ c: COLL[k], o: o });
  }
  function byId(k, i) {
    return (S[k] || []).find(function (o) {
      return o.id === i;
    });
  }
  function container(cid) {
    addDoc('cns', byId('cns', cid));
    (S.els || []).forEach(function (e) {
      if (e.container === cid && e.topic === T.id) addDoc('els', e);
    });
    (S.lay || []).forEach(function (l) {
      if (l.container === cid && l.topic === T.id) {
        addDoc('lay', l);
        addDoc('items', byId('items', l.item));
      }
    });
  }
  if (kind === 'page') {
    var pg = byId('pgs', id);
    addDoc('pgs', pg);
    ((pg && pg.containers) || []).forEach(container);
  } else if (kind === 'container') container(id);
  else if (kind === 'item') addDoc('items', byId('items', id));
  else if (kind === 'note') addDoc('els', byId('els', id));
  else if (kind === 'link') addDoc('srcs', byId('srcs', id));
  var ids = {};
  out.forEach(function (x) {
    ids[x.o.id] = 1;
  });
  (S.cms || []).forEach(function (cm) {
    if (ids[cm.target] && cm.topic === T.id) addDoc('cms', cm);
  });
  return out;
}
function ensureStub() {
  var has = (SH.s.topics || []).some(function (t) {
    return t.id === T.id;
  });
  if (has || T._home === 's') return Promise.resolve();
  return SH.raw
    .doc(sPath('topics') + '/' + T.id)
    .set({ name: T.name, stub: true, sharedBy: S.me, createdAt: T.createdAt || now(), updatedAt: now() });
}
function dropStubIfEmpty(tid, moved) {
  var gone = {};
  (moved || []).forEach(function (x) {
    gone[x.c + '/' + x.o.id] = 1;
  });
  var left = topicDocs(tid).some(function (x) {
    return x.o._home === 's' && !gone[x.c + '/' + x.o.id];
  });
  var st = (SH.s.topics || []).find(function (t) {
    return t.id === tid && t.stub && t.sharedBy === S.me;
  });
  if (!left && st) return SH.raw.doc(sPath('topics') + '/' + tid).delete();
  return Promise.resolve();
}
function shareWorkspace() {
  var tid = T.id,
    tp = T;
  return move(topicDocs(tid), 's')
    .then(function () {
      return move([{ c: 'topics', o: tp }], 's');
    })
    .then(function () {
      var st = (SH.s.topics || []).find(function (t) {
        return t.id === tid && t.stub;
      });
      if (st)
        return SH.raw
          .doc(sPath('topics') + '/' + tid)
          .set(Object.assign(bare(tp), { sharedBy: S.me, sharedAt: now() }));
    })
    .then(function () {
      toast('Workspace shared with everyone who can open this app.');
    });
}
function unshareWorkspace() {
  var tid = T.id,
    tp = T;
  return move([{ c: 'topics', o: tp }], 'p')
    .then(function () {
      return move(
        topicDocs(tid).filter(function (x) {
          return x.o._home === 's';
        }),
        'p',
      );
    })
    .then(function () {
      toast('Workspace is private again.');
    });
}
function shareParts(list) {
  return ensureStub()
    .then(function () {
      return move(list, 's');
    })
    .then(function () {
      toast('Shared ' + list.length + ' records.');
    });
}
function unshareParts(list) {
  var tid = T.id;
  return move(list, 'p')
    .then(function () {
      return dropStubIfEmpty(tid, list);
    })
    .then(function () {
      toast('Made ' + list.length + ' records private again.');
    });
}
/* ---------- the Share dialog ---------- */
function shareState(t) {
  if (!t) return 'none';
  if (t._home === 's') return 'shared';
  return topicDocs(t.id).some(function (x) {
    return x.o._home === 's';
  })
    ? 'part'
    : 'private';
}
function mineToChange(t) {
  return t._home !== 's' || t.sharedBy === S.me;
}
function shareDialog() {
  if (!T) {
    toast('Pick or create a topic first.');
    return;
  }
  var st = shareState(T),
    box = h('div', { class: 'shr' });
  var lines = {
    private: 'Private: only you can see this workspace.',
    part: 'Partly shared: the parts ticked below are visible to everyone who can open this app. The rest is private to you.',
    shared: 'Shared: everyone who can open this app can see and edit this workspace.',
  };
  box.append(h('p', { text: lines[st] }));
  if (st === 'shared') {
    if (mineToChange(T))
      box.append(
        h(
          'div',
          { class: 'frow' },
          h('button', {
            class: 'btn',
            type: 'button',
            onclick: function () {
              askConfirm(
                'Make private again',
                'Everyone else loses access to "' +
                  T.name +
                  '", including anything they added to it. It moves back to your private storage.',
                'Make private',
                function () {
                  return unshareWorkspace();
                },
              );
            },
            text: 'Make private again',
          }),
        ),
      );
    else
      box.append(
        h('p', {
          class: 'small mute',
          text: 'Someone else shared this workspace. Only they can make it private again.',
        }),
      );
  } else {
    box.append(
      h(
        'div',
        { class: 'frow' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          onclick: function () {
            askConfirm(
              'Share whole workspace',
              'Everyone who can open this app will see and can edit "' +
                T.name +
                '": its items, board, pages, containers, comments and links.',
              'Share workspace',
              function () {
                return shareWorkspace();
              },
            );
          },
          text: 'Share the whole workspace',
        }),
      ),
    );
    box.append(h('h3', { text: 'Or share parts' }));
    var groups = [
      [
        'Pages',
        'page',
        PG,
        function (o) {
          return o.name;
        },
      ],
      [
        'Containers',
        'container',
        CN,
        function (o) {
          return o.name;
        },
      ],
      ['Elements', 'item', I, nameCode],
      [
        'Notes',
        'note',
        EL.filter(function (e) {
          return e.type === 'note';
        }),
        function (o) {
          return trunc(o.text, 60);
        },
      ],
      [
        'Linked artifacts',
        'link',
        SR.filter(function (x) {
          return x.how === 'linked';
        }),
        function (o) {
          return o.title || o.url;
        },
      ],
    ];
    var ticks = [];
    groups.forEach(function (g) {
      if (!g[2].length) return;
      box.append(h('h4', { text: g[0] }));
      g[2].forEach(function (o) {
        var id = 'sh_' + g[1] + '_' + o.id,
          cb = h('input', { type: 'checkbox', id: id });
        cb.checked = o._home === 's';
        ticks.push({ kind: g[1], o: o, cb: cb });
        box.append(
          h(
            'label',
            { class: 'chk', for: id },
            cb,
            g[3](o) || '(untitled)',
            o._home === 's' && o.sharedBy && o.sharedBy !== S.me ? ' (shared by someone else)' : '',
          ),
        );
      });
    });
    if (ticks.length)
      box.append(
        h(
          'div',
          { class: 'frow' },
          h('button', {
            class: 'btn primary',
            type: 'button',
            onclick: guard(function () {
              var on = [],
                off = [];
              ticks.forEach(function (t) {
                var docs = partDocs(t.kind, t.o.id);
                if (t.cb.checked && t.o._home !== 's') on = on.concat(docs);
                else if (!t.cb.checked && t.o._home === 's' && (t.o.sharedBy || S.me) === S.me)
                  off = off.concat(
                    docs.filter(function (x) {
                      return x.o._home === 's';
                    }),
                  );
              });
              return (on.length ? shareParts(on) : Promise.resolve())
                .then(function () {
                  return off.length ? unshareParts(off) : null;
                })
                .then(function () {
                  dlg.close();
                });
            }),
            text: 'Save sharing',
          }),
        ),
      );
    else box.append(h('p', { class: 'small mute', text: 'Nothing to share in parts yet.' }));
  }
  box.append(h('h3', { text: 'Share with named people' }));
  box.append(
    h('p', {
      class: 'small',
      text: 'Inside one app everyone it is shared with sees the shared area. To share with chosen people only, use a separate copy of this app: ask Claude to create one for this workspace, share that copy from claude.ai with the people you choose, then paste its link here. This app sends the workspace to the copy whenever you press Send.',
    }),
  );
  var inst = (T.instance && T.instance.url) || '',
    inp = h('input', { id: 'f_inst', type: 'url', placeholder: 'https://claude.ai/artifact/…' });
  inp.value = inst;
  var req =
    'Please create a shared instance of my ThoughtKnot app for the workspace "' +
    T.name +
    '": a copy of the app with the same code and capabilities, an empty database, titled "ThoughtKnot - ' +
    T.name +
    ' (shared)". Send me its link.';
  box.append(
    h('div', { class: 'fld' }, h('label', { for: 'f_inst', text: 'Link to the shared copy' }), inp),
    h(
      'div',
      { class: 'frow' },
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: function () {
          try {
            navigator.clipboard.writeText(req).then(
              function () {
                toast('Request copied: paste it to Claude.');
              },
              function () {
                toast(req);
              },
            );
          } catch (e) {
            toast(req);
          }
        },
        text: 'Copy the request for Claude',
      }),
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: guard(function () {
          var u = inp.value.trim();
          if (u && !/^https:\/\/claude\.ai\//.test(u)) throw new Error('Paste a claude.ai artifact link.');
          return patch('topics', T.id, { instance: u ? { url: u, at: now() } : null }).then(function () {
            toast(u ? 'Shared copy linked.' : 'Link removed.');
          });
        }),
        text: 'Save link',
      }),
      inst
        ? h('button', {
            class: 'btn primary',
            type: 'button',
            onclick: function () {
              sendToInstance(inst);
            },
            text: 'Send workspace to the copy',
          })
        : null,
    ),
  );
  modal('Share "' + T.name + '"', box);
}
/* ---------- named sharing: send this workspace to the shared copy ---------- */
var BATCH = 60;
function sendToInstance(url) {
  var tp = T,
    docs = [{ c: 'topics', id: tp.id, data: Object.assign(bare(tp), { instance: null }) }].concat(
      topicDocs(tp.id).map(function (x) {
        return { c: x.c, id: x.o.id, data: bare(x.o) };
      }),
    );
  var status = h('p', { class: 'small', role: 'status', text: 'Opening the shared copy…' }),
    frame = h('div', { class: 'embedbox', title: 'Shared copy' }, h('p', null, ext(url, 'Open the shared copy')));
  modal(
    'Send to the shared copy',
    h(
      'div',
      null,
      status,
      frame,
      h('p', {
        class: 'small mute',
        text: "The copy saves what it is sent into its shared area, for the people you shared it with. Only the copy's owner can send to it.",
      }),
    ),
  );
  try {
    dlg.classList.add('wide');
  } catch (e) {}
  var C = window.claude;
  if (!C || !C.use) {
    status.textContent = 'Live embeds only run inside Claude.';
    return;
  }
  C.use('embed')
    .then(function (E) {
      if (!E || !E.render) {
        status.textContent = 'Live embeds are not available here.';
        return;
      }
      var batches = [];
      for (var i = 0; i < docs.length; i += BATCH) batches.push(docs.slice(i, i + BATCH));
      var ids = {};
      docs.forEach(function (d) {
        (ids[d.c] = ids[d.c] || []).push(d.id);
      });
      var seq = 0,
        handle = null,
        sent = 0;
      function call(n) {
        var b = batches[n],
          msg = { rb: 'sync', seq: n, topic: tp.id, docs: b };
        if (n === batches.length - 1) {
          msg.last = true;
          msg.ids = ids;
        }
        return { server: 'Artifacts', tool: 'render_artifact', input: { slug: url, input: msg } };
      }
      return E.render(frame, call(0)).then(function (hd) {
        handle = hd;
        hd.onMessage(function (m) {
          if (!m || m.rb !== 'ack' || m.seq !== seq) return;
          if (!m.ok) {
            status.textContent = 'The copy refused: ' + String(m.err || 'unknown reason');
            return;
          }
          sent += batches[seq].length;
          seq++;
          if (seq < batches.length) {
            status.textContent = 'Sent ' + sent + ' of ' + docs.length + '…';
            hd.update(call(seq));
          } else {
            status.textContent = 'Done: sent ' + sent + ' records. The copy now matches this workspace.';
            patch('topics', tp.id, {
              instance: { url: url, at: (tp.instance && tp.instance.at) || now(), sentAt: now() },
            }).catch(function () {});
          }
        });
        hd.onStatus(function (s) {
          if (s && s.status === 'blocked')
            status.textContent = 'The copy could not open here' + (s.reason ? ': ' + s.reason : '') + '.';
        });
        status.textContent = 'Sending ' + docs.length + ' records…';
      });
    })
    .catch(function (e) {
      status.textContent = 'Could not open the copy: ' + ((e && e.message) || e);
    });
}
/* ---------- named sharing: the receiving side (this app running as the shared copy) ---------- */
function listenInput() {
  var C = window.claude;
  if (!C || !C.use) return;
  C.use('embed')
    .then(function (E) {
      if (!E || !E.input) return;
      SH.embed = E;
      var first = E.input();
      if (first) SH.queue.push(first);
      if (E.onInput)
        E.onInput(function (x) {
          SH.queue.push(x);
          drainInput();
        });
      drainInput();
    })
    .catch(function () {});
}
function drainInput() {
  if (!SH.ready || !SH.embed) return;
  while (SH.queue.length) {
    receive(SH.queue.shift());
  }
}
function receive(m) {
  var E = SH.embed;
  function reply(o) {
    try {
      E.emit && E.emit(o);
    } catch (e) {}
  }
  if (!m || m.rb !== 'sync' || !Array.isArray(m.docs)) return;
  if (!SH.owner) {
    reply({ rb: 'ack', seq: m.seq, ok: false, err: 'only the owner of the shared copy can send to it' });
    return;
  }
  var docs = m.docs.filter(function (d) {
    return (
      d && KEYOF[d.c] && typeof d.id === 'string' && /^[\w-]{1,80}$/.test(d.id) && d.data && typeof d.data === 'object'
    );
  });
  inChunks(docs, function (d) {
    var o = Object.assign({}, d.data);
    delete o._home;
    o.syncedAt = now();
    if (d.c !== 'topics') o.topic = m.topic;
    return SH.raw.doc(sPath(d.c) + '/' + d.id).set(o);
  })
    .then(function () {
      if (!m.last || !m.ids) return;
      /* the last batch lists every id: drop what the source no longer has */
      var gone = [];
      Object.keys(COLL).forEach(function (k) {
        var c = COLL[k],
          keep = {};
        (m.ids[c] || []).forEach(function (i) {
          keep[i] = 1;
        });
        (SH.s[k] || []).forEach(function (o) {
          var mine = c === 'topics' ? o.id === m.topic : o.topic === m.topic;
          if (mine && !keep[o.id]) gone.push(sPath(c) + '/' + o.id);
        });
      });
      return inChunks(gone, function (p) {
        return SH.raw.doc(p).delete();
      });
    })
    .then(
      function () {
        reply({ rb: 'ack', seq: m.seq, ok: true, count: docs.length });
      },
      function (e) {
        reply({ rb: 'ack', seq: m.seq, ok: false, err: (e && e.message) || String(e) });
      },
    );
}
/* header control: shows where the current workspace lives and opens the Share dialog */
(function () {
  var b = h('button', { class: 'btn', id: 'shareBtn', type: 'button', onclick: shareDialog, text: 'Share' });
  var nt = $('#newTopic');
  if (nt) nt.after(document.createTextNode(' '), b);
})();
function shareLabel() {
  var b = $('#shareBtn');
  if (!b) return;
  var st = shareState(T);
  b.textContent = { private: 'Private', part: 'Partly shared', shared: 'Shared', none: 'Share' }[st];
  b.title = 'Who can see this workspace: click to change';
}
