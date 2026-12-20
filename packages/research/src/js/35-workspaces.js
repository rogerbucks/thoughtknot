/* ---------- split and merge workspaces (stream F) ----------
 Split moves a chosen set of pages, containers, elements and notes into a new private workspace.
 Merge moves every record of another workspace into this one. Ids, comments, relationships and
 positions go with them. Relationships that would cross workspaces are listed for a decision;
 a merge flags look-alike items (dupOf) and adds a .Plan row, and never joins them silently.
 Every change is logged so Undo can put each record back exactly as it was. */
var WS = { last: null };
function storePath(c, home) {
  return home === 's' ? sPath(c) : pPath(c);
}
function rekey(id, from, to) {
  return id.indexOf(from + '_') === 0 ? to + '_' + id.slice(from.length + 1) : id;
}
function inTopic(k, tid) {
  return (S[k] || []).filter(function (o) {
    return o.topic === tid;
  });
}
function canChange(t) {
  return t && (t._home !== 's' || t.sharedBy === S.me) && !t.stub;
}
/* ---------- the plan: what moves, what is dropped, what is patched ---------- */
function splitPlan(sel, cross) {
  var tid = T.id,
    move = {},
    keys = function (k, o) {
      return k + '|' + o.id;
    };
  function add(k, o) {
    if (o && o.topic === tid) move[keys(k, o)] = { k: k, o: o };
  }
  function byId(k, i) {
    return inTopic(k, tid).find(function (o) {
      return o.id === i;
    });
  }
  function container(cid) {
    if (cid === 'main') return;
    add('cns', byId('cns', cid));
    inTopic('els', tid).forEach(function (e) {
      if (e.container === cid) add('els', e);
    });
    inTopic('lay', tid).forEach(function (l) {
      if (l.container === cid) {
        add('lay', l);
        add('items', byId('items', l.item));
      }
    });
  }
  function page(pid, d) {
    var pg = byId('pgs', pid);
    if (!pg || d > 8) return;
    add('pgs', pg);
    (pg.containers || []).forEach(container);
    inTopic('pgs', tid).forEach(function (c) {
      if (c.parent === pid) page(c.id, d + 1);
    });
  }
  sel.pages.forEach(function (id) {
    page(id, 0);
  });
  sel.containers.forEach(container);
  sel.items.forEach(function (id) {
    add('items', byId('items', id));
  });
  sel.notes.forEach(function (id) {
    add('els', byId('els', id));
  });
  var has = function (k, id) {
      return !!move[k + '|' + id];
    },
    moved = function (id) {
      return has('items', id) || has('els', id);
    };
  /* relationships with one end staying: bring the other item along (default) or drop the relationship */
  var crossing = inTopic('rels', tid).filter(function (r) {
    return moved(r.from) !== moved(r.to);
  });
  crossing.forEach(function (r) {
    var other = moved(r.from) ? r.to : r.from;
    if ((cross[r.id] || 'bring') === 'bring') add('items', byId('items', other));
  });
  var drop = [],
    patches = [];
  inTopic('rels', tid).forEach(function (r) {
    if (moved(r.from) && moved(r.to)) add('rels', r);
    else if (moved(r.from) || moved(r.to)) drop.push({ k: 'rels', o: r });
  });
  /* main board positions of moved items go too; positions in containers that stay are dropped */
  inTopic('lay', tid).forEach(function (l) {
    if (!has('items', l.item) || has('lay', l.id)) return;
    if (!l.container || l.container === 'main') add('lay', l);
    else drop.push({ k: 'lay', o: l });
  });
  inTopic('els', tid).forEach(function (e) {
    if (e.type === 'link' && !has('els', e.id) && (moved(e.from) || moved(e.to))) {
      if (moved(e.from) && moved(e.to)) add('els', e);
      else drop.push({ k: 'els', o: e });
    }
  });
  inTopic('cms', tid).forEach(function (cm) {
    if (moved(cm.target) || has('pgs', cm.target) || has('cns', cm.target)) add('cms', cm);
  });
  /* pages that stay stop showing containers that leave */
  inTopic('pgs', tid).forEach(function (p) {
    if (has('pgs', p.id)) return;
    var cs = (p.containers || []).filter(function (c) {
      return !has('cns', c);
    });
    if (cs.length !== (p.containers || []).length) patches.push({ k: 'pgs', o: p, f: { containers: cs } });
  });
  return {
    moves: Object.keys(move).map(function (x) {
      return move[x];
    }),
    drop: drop,
    patches: patches,
    crossing: crossing,
  };
}
function normName(s) {
  return String(s || '')
    .trim()
    .toLowerCase();
}
function mergePlan(bid) {
  var moves = [];
  Object.keys(COLL).forEach(function (k) {
    if (k === 'topics') return;
    inTopic(k, bid).forEach(function (o) {
      moves.push({ k: k, o: o });
    });
  });
  var dups = [];
  inTopic('items', bid).forEach(function (b) {
    var a = I.find(function (a) {
      return (
        a.kind === b.kind &&
        (normName(a.name) === normName(b.name) || (a.code && normName(a.code) === normName(b.code)))
      );
    });
    if (a) dups.push({ b: b, a: a });
  });
  return { moves: moves, dups: dups };
}
/* ---------- carrying out a plan, with a log for Undo ---------- */
function runOps(ops) {
  /* ops: {set:path,data,undo:{del:path}|{set:path,data}} and {del:path,undo:{set:path,data}}; written in order, undone in reverse */
  var log = [];
  return inChunks(ops, function (op) {
    var p = op.set
      ? SH.raw.doc(op.set).set(op.data)
      : op.upd
        ? SH.raw.doc(op.upd).update(op.data)
        : SH.raw.doc(op.del).delete();
    return p.then(function () {
      log.push(op);
    });
  }).then(
    function () {
      return log;
    },
    function (e) {
      e.log = log;
      throw e;
    },
  );
}
function undoOps(log) {
  var back = log
    .slice()
    .reverse()
    .map(function (op) {
      return op.undo;
    });
  return inChunks(back, function (u) {
    return u.del ? SH.raw.doc(u.del).delete() : SH.raw.doc(u.set).set(u.data);
  });
}
function moveOps(list, fromT, toT, toHome, extra) {
  var ops = [],
    dels = [];
  list.forEach(function (x) {
    var c = COLL[x.k],
      from = storePath(c, x.o._home) + '/' + x.o.id,
      nid = x.k === 'lay' ? rekey(x.o.id, fromT, toT) : x.o.id,
      to = storePath(c, toHome) + '/' + nid;
    var data = Object.assign(bare(x.o), { topic: toT, updatedAt: now() }, (extra && extra(x)) || {});
    if (toHome === 'p') {
      delete data.sharedBy;
      delete data.sharedAt;
    }
    ops.push({ set: to, data: data, undo: from === to ? { set: from, data: bare(x.o) } : { del: to } });
    if (from !== to) dels.push({ del: from, undo: { set: from, data: bare(x.o) } });
  });
  return ops.concat(dels);
}
function dropOps(list) {
  return list.map(function (x) {
    var p = storePath(COLL[x.k], x.o._home) + '/' + x.o.id;
    return { del: p, undo: { set: p, data: bare(x.o) } };
  });
}
function patchOps(list) {
  return list.map(function (x) {
    var p = storePath(COLL[x.k], x.o._home) + '/' + x.o.id;
    return { upd: p, data: Object.assign({}, x.f, { updatedAt: now() }), undo: { set: p, data: bare(x.o) } };
  });
}
function finish(label, log) {
  WS.last = { label: label, log: log };
  render();
  modal(
    label + ' done',
    h(
      'div',
      null,
      h('p', { text: 'Moved ' + log.length + ' changes. Ids, comments, relationships and positions went with them.' }),
      h(
        'div',
        { class: 'frow' },
        h('button', { class: 'btn', type: 'button', onclick: guard(undoLast), text: 'Undo ' + label.toLowerCase() }),
        h('button', {
          class: 'btn primary',
          type: 'button',
          onclick: function () {
            dlg.close();
          },
          text: 'OK',
        }),
      ),
    ),
  );
}
function undoLast() {
  var u = WS.last;
  if (!u) return;
  WS.last = null;
  return undoOps(u.log).then(function () {
    if (u.topic) {
      S.wantTopic = u.topic;
      S.topicId = u.topic;
      save();
    }
    dlg.close();
    toast(u.label + ' undone.');
    render();
  });
}
function fail(e) {
  if (e && e.log && e.log.length)
    return undoOps(e.log).then(function () {
      throw new Error('That did not finish, so nothing was changed: ' + (e.message || e));
    });
  throw e;
}
/* ---------- dialogs ---------- */
function wsDialog() {
  if (!T) {
    toast('Pick or create a topic first.');
    return;
  }
  var others = S.topics.filter(function (t) {
    return t.id !== T.id && canChange(t);
  });
  var box = h(
    'div',
    { class: 'stack' },
    h('p', {
      text:
        'Split part of "' +
        T.name +
        '" into a new workspace, or merge another workspace into it. You see a preview first, and you can undo the change afterwards.',
    }),
    h(
      'div',
      { class: 'frow' },
      h('button', {
        class: 'btn primary',
        type: 'button',
        disabled: !canChange(T) || null,
        onclick: splitDialog,
        text: 'Split into a new workspace',
      }),
      h('button', {
        class: 'btn',
        type: 'button',
        disabled: !canChange(T) || !others.length || null,
        onclick: mergeDialog,
        text: 'Merge another workspace into this one',
      }),
    ),
    !canChange(T)
      ? h('p', {
          class: 'small mute',
          text: 'Someone else shared this workspace, so only they can split it or merge into it.',
        })
      : null,
    WS.last
      ? h(
          'div',
          { class: 'frow' },
          h('button', {
            class: 'btn',
            type: 'button',
            onclick: guard(undoLast),
            text: 'Undo the last ' + WS.last.label.toLowerCase(),
          }),
        )
      : null,
  );
  modal('Split or merge', box);
}
function splitDialog() {
  var ticks = { pages: [], containers: [], items: [], notes: [] },
    box = h('div', { class: 'stack' }),
    cross = {};
  var name = h('input', { id: 'f_wsname', type: 'text', placeholder: 'New workspace name' });
  box.append(h('div', { class: 'fld' }, h('label', { for: 'f_wsname', text: 'Name of the new workspace' }), name));
  var groups = [
    [
      'Pages',
      'pages',
      PG,
      function (o) {
        return o.name;
      },
    ],
    [
      'Containers',
      'containers',
      CN,
      function (o) {
        return o.name;
      },
    ],
    ['Elements', 'items', I, nameCode],
    [
      'Notes',
      'notes',
      EL.filter(function (e) {
        return e.type === 'note';
      }),
      function (o) {
        return trunc(o.text, 60);
      },
    ],
  ];
  var prev = h('div', { class: 'small', role: 'status' });
  function current() {
    var s = {};
    Object.keys(ticks).forEach(function (k) {
      s[k] = ticks[k]
        .filter(function (t) {
          return t.cb.checked;
        })
        .map(function (t) {
          return t.id;
        });
    });
    return s;
  }
  function preview() {
    var pl = splitPlan(current(), cross),
      n = {};
    pl.moves.forEach(function (m) {
      n[m.k] = (n[m.k] || 0) + 1;
    });
    var parts = [
      ['pgs', 'pages'],
      ['cns', 'containers'],
      ['items', 'elements'],
      ['els', 'notes and board links'],
      ['rels', 'relationships'],
      ['lay', 'positions'],
      ['cms', 'comments'],
    ]
      .filter(function (x) {
        return n[x[0]];
      })
      .map(function (x) {
        return n[x[0]] + ' ' + x[1];
      });
    prev.replaceChildren.apply(
      prev,
      [
        h('p', { text: pl.moves.length ? 'Moves ' + parts.join(', ') + '.' : 'Tick what to move.' }),
        pl.drop.length
          ? h('p', {
              class: 'mute',
              text:
                pl.drop.length +
                ' link' +
                (pl.drop.length > 1 ? 's' : '') +
                ' or position' +
                (pl.drop.length > 1 ? 's' : '') +
                ' that would cross workspaces will be removed (Undo brings them back).',
            })
          : null,
        pl.crossing.length
          ? h(
              'div',
              null,
              h('h4', { text: 'Relationships that cross workspaces' }),
              pl.crossing.map(function (r) {
                var a = itemById(r.from),
                  b = itemById(r.to),
                  sl = h(
                    'select',
                    { 'aria-label': 'Decision' },
                    h('option', { value: 'bring', text: 'Bring the other item along' }),
                    h('option', { value: 'drop', text: 'Drop this relationship' }),
                  );
                sl.value = cross[r.id] || 'bring';
                sl.addEventListener('change', function () {
                  cross[r.id] = sl.value;
                  preview();
                });
                return h(
                  'div',
                  { class: 'frow' },
                  h('span', { text: (a ? a.name : '?') + ' ' + (r.label || 'relates to') + ' ' + (b ? b.name : '?') }),
                  sl,
                );
              }),
            )
          : null,
      ].filter(Boolean),
    );
  }
  groups.forEach(function (g) {
    if (!g[2].length) return;
    box.append(h('h4', { text: g[0] }));
    g[2].forEach(function (o) {
      var id = 'ws_' + g[1] + '_' + o.id,
        cb = h('input', { type: 'checkbox', id: id });
      cb.addEventListener('change', preview);
      ticks[g[1]].push({ id: o.id, cb: cb });
      box.append(h('label', { class: 'chk', for: id }, cb, g[3](o) || '(untitled)'));
    });
  });
  box.append(
    prev,
    h(
      'div',
      { class: 'frow' },
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: function () {
          dlg.close();
        },
        text: 'Cancel',
      }),
      h('button', {
        class: 'btn primary',
        type: 'button',
        onclick: guard(function () {
          var nm = name.value.trim();
          if (!nm) throw new Error('Give the new workspace a name.');
          var pl = splitPlan(current(), cross);
          if (!pl.moves.length) throw new Error('Tick at least one thing to move.');
          var old = T,
            nid = uid(),
            w = old.w5 || {};
          var ops = [
            {
              set: pPath('topics') + '/' + nid,
              data: {
                name: nm,
                w5: { who: w.who || '', what: '', when: '', where: '', why: w.why || '', how: '' },
                asOf: old.asOf || '',
                rules: (old.rules || []).slice(),
                reviewers: [],
                splitFrom: old.id,
                createdAt: now(),
                updatedAt: now(),
              },
              undo: { del: pPath('topics') + '/' + nid },
            },
          ].concat(moveOps(pl.moves, old.id, nid, 'p'), dropOps(pl.drop), patchOps(pl.patches));
          return runOps(ops).then(function (log) {
            S.wantTopic = nid;
            S.topicId = nid;
            save();
            finish('Split', log);
            WS.last.topic = old.id;
          }, fail);
        }),
        text: 'Split',
      }),
    ),
  );
  preview();
  modal('Split "' + T.name + '"', box);
}
function mergeDialog() {
  var others = S.topics.filter(function (t) {
      return t.id !== T.id && canChange(t);
    }),
    sel = h(
      'select',
      { id: 'f_wsfrom' },
      others.map(function (t) {
        return h('option', { value: t.id, text: t.name });
      }),
    );
  var prev = h('div', { class: 'small', role: 'status' }),
    A = T;
  function preview() {
    var b = others.find(function (t) {
        return t.id === sel.value;
      }),
      pl = mergePlan(sel.value);
    prev.replaceChildren(
      h('p', {
        text:
          'Moves ' +
          pl.moves.length +
          ' records from "' +
          (b && b.name) +
          '" into "' +
          A.name +
          '", then removes the empty "' +
          (b && b.name) +
          '".' +
          (A._home === 's'
            ? ' This workspace is shared, so they become visible to everyone who can open the app.'
            : ''),
      }),
      pl.dups.length
        ? h(
            'div',
            null,
            h('h4', {
              text:
                pl.dups.length +
                ' possible duplicate' +
                (pl.dups.length > 1 ? 's' : '') +
                ' (kept apart, flagged for review)',
            }),
            h(
              'ul',
              null,
              pl.dups.slice(0, 30).map(function (d) {
                return h('li', { text: nameCode(d.b) + ' looks like ' + nameCode(d.a) });
              }),
            ),
          )
        : h('p', { class: 'mute', text: 'No look-alike items found.' }),
    );
  }
  sel.addEventListener('change', preview);
  var box = h(
    'div',
    { class: 'stack' },
    h(
      'div',
      { class: 'fld' },
      h('label', { for: 'f_wsfrom', text: 'Merge this workspace into "' + A.name + '"' }),
      sel,
    ),
    prev,
    h(
      'div',
      { class: 'frow' },
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: function () {
          dlg.close();
        },
        text: 'Cancel',
      }),
      h('button', {
        class: 'btn primary',
        type: 'button',
        onclick: guard(function () {
          var B = others.find(function (t) {
            return t.id === sel.value;
          });
          if (!B) throw new Error('Pick a workspace to merge.');
          var pl = mergePlan(B.id),
            dupOf = {};
          pl.dups.forEach(function (d) {
            dupOf[d.b.id] = d.a.id;
          });
          var home = A._home === 's' ? 's' : 'p';
          var ops = moveOps(pl.moves, B.id, A.id, home, function (x) {
            return x.k === 'items' && dupOf[x.o.id] ? { dupOf: dupOf[x.o.id] } : null;
          });
          var rules = (A.rules || []).slice(),
            seen = {};
          rules.forEach(function (r) {
            seen[normName(r.text)] = 1;
          });
          (B.rules || []).forEach(function (r) {
            if (!seen[normName(r.text)]) rules.push(r);
          });
          var ap = storePath('topics', A._home) + '/' + A.id,
            bp = storePath('topics', B._home) + '/' + B.id;
          ops.push({
            upd: ap,
            data: { rules: rules, mergedFrom: (A.mergedFrom || []).concat([B.id]), updatedAt: now() },
            undo: { set: ap, data: bare(A) },
          });
          if (pl.dups.length) {
            var pid = uid(),
              pp = storePath('plans', home) + '/' + pid;
            ops.push({
              set: pp,
              data: {
                topic: A.id,
                pri: 'Medium',
                action: 'Review ' + pl.dups.length + ' possible duplicate items from merging "' + B.name + '"',
                why: pl.dups
                  .slice(0, 10)
                  .map(function (d) {
                    return nameCode(d.b) + ' / ' + nameCode(d.a);
                  })
                  .join('; '),
                where: 'Master data',
                when: '',
                status: 'Open',
                note: 'Each flagged item carries dupOf. Join them by hand or clear the flag.',
                createdAt: now(),
                updatedAt: now(),
              },
              undo: { del: pp },
            });
          }
          ops.push({ del: bp, undo: { set: bp, data: bare(B) } });
          return runOps(ops).then(function (log) {
            finish('Merge', log);
          }, fail);
        }),
        text: 'Merge',
      }),
    ),
  );
  preview();
  modal('Merge into "' + A.name + '"', box);
}
(function () {
  var b = h('button', { class: 'btn', id: 'wsBtn', type: 'button', onclick: wsDialog, text: 'Split or merge' });
  var sb = $('#shareBtn') || $('#newTopic');
  if (sb) sb.after(document.createTextNode(' '), b);
})();
