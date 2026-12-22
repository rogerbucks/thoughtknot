/* ---------- a new workspace from a template (spec/36) ----------
 New workspace offers what to start from. That is nothing, a ready-made set of pages, or the person's own template.
 A workspace template holds the workspace's pages, sections, notes, elements, links and lists, with its own rules and
 its own kinds and verbs. It leaves out to-dos, decisions, questions, sources, comments and the history, because those
 belong to the work and not to its shape. The new workspace is private, and nothing in it is official. */
var WT_KEEP = ['pgs', 'cns', 'els', 'lay', 'items', 'rels', 'lls', 'rcp', 'lyt'];
/* ---------- saving ---------- */
function wtCan(t) {
  return !!t && canChange(t) && t._home !== 'g' && !isVocab(t);
}
function wtRecs(tid) {
  var out = [];
  WT_KEEP.forEach(function (k) {
    inTopic(k, tid).forEach(function (o) {
      out.push(k === 'rels' ? wtRel(o) : tplRec(k, o));
    });
  });
  return out;
}
/* a relationship keeps its ends, its words and its strength, never its evidence or its standing */
function wtRel(o) {
  var r = tplRec('rels', o),
    d = { topic: o.topic, status: 'my link' };
  ['from', 'to', 'label', 'why', 'strength', 'obsidian'].forEach(function (k) {
    if (r.d[k] != null) d[k] = r.d[k];
  });
  return { k: 'rels', id: r.id, d: d };
}
function wtSave(t, name) {
  var recs = wtRecs(t.id);
  if (!recs.length) return Promise.reject(new Error('This workspace is empty, so there is nothing to save.'));
  if (recs.length > TPL.max)
    return Promise.reject(
      new Error(
        'This workspace holds ' +
          recs.length +
          ' things, and a template holds up to ' +
          TPL.max +
          '. Save one of its pages as a template instead.',
      ),
    );
  var id = uid(),
    doc = { topic: t.id, name: name, what: 'workspace', recs: recs, ws: wtSetup(t), by: 'you', createdAt: now() };
  return gw.put('templates', id, doc, { by: 'you', why: 'Save as template' }).then(function () {
    return id;
  });
}
/* how a workspace is set up: its own rules, kinds and verbs, and whose work it is */
function wtSetup(t) {
  var out = {};
  ['rules', 'ruleOrder', 'model', 'client'].forEach(function (k) {
    if (t[k] != null) out[k] = JSON.parse(JSON.stringify(t[k]));
  });
  return out;
}
function wtAskName(t) {
  modal(
    'Save workspace as a template',
    h(
      'div',
      { class: 'stack' },
      h('p', {
        class: 'small',
        text:
          'Keeps the pages, sections, notes, elements, links and lists, with the workspace\u2019s own rules and kinds. ' +
          'Leaves out to-dos, decisions, questions, sources and comments.',
      }),
      formEl([{ id: 'name', label: 'Template name', value: t.name.slice(0, 80) }], 'Save', function (v) {
        var name = (v.name || t.name).slice(0, 80);
        return wtSave(t, name).then(function () {
          toast('Saved the template "' + name + '". New workspace offers it.');
        });
      }),
    ),
  );
}

/* ---------- using ---------- */
/* the person's own workspace and page templates that may be used: content shared by someone else stays with them */
function wtOwn() {
  return tplList('workspace')
    .concat(tplList('page'))
    .filter(function (t) {
      return wtCan(topicOf(t.topic));
    });
}
/* the changes that make the workspace: its own record first, then a fresh copy of each saved record */
function wtOps(tid, topic, t) {
  var from = topicOf(t.topic) || {},
    set = t.ws || wtSetup(from),
    recs = wtOrder(t.recs),
    made = tplUseOps({ what: 'page', recs: recs }, { topic: tid, parent: '' }),
    ids = {};
  Object.keys(made.map).forEach(function (k) {
    ids[made.map[k]] = 1;
  });
  /* a new workspace has no other references, so the saved ones still hold. An order names only what came along. */
  made.ops.forEach(function (op, i) {
    if (recs[i].k === 'items' && recs[i].d.ref) op.data.ref = recs[i].d.ref;
    if (Array.isArray(op.data.order))
      op.data.order = op.data.order.filter(function (x) {
        return ids[x];
      });
  });
  return {
    ops: [opNew('topics', tid, tid, Object.assign({}, topic, set))].concat(made.ops),
    page: (
      recs.find(function (r) {
        return r.k === 'pgs';
      }) || { id: '' }
    ).id,
    map: made.map,
  };
}
/* the first top page leads, because using a page template places its first record */
function wtOrder(recs) {
  var ids = {};
  recs.forEach(function (r) {
    ids[r.id] = 1;
  });
  var top = recs
    .filter(function (r) {
      return r.k === 'pgs' && !ids[r.d.parent];
    })
    .sort(function (a, b) {
      return (a.d.at || 0) - (b.d.at || 0);
    })[0];
  return top
    ? [top].concat(
        recs.filter(function (r) {
          return r !== top;
        }),
      )
    : recs;
}
function wtMake(pickId, topic) {
  var tid = uid(),
    ready = WT_READY.find(function (d) {
      return 'r:' + d.id === pickId;
    }),
    own =
      !ready &&
      wtOwn().find(function (t) {
        return 't:' + t.id === pickId;
      });
  if (!ready && !own) return Promise.reject(new Error('That template is gone. Pick another one.'));
  if (own && !plcLoaded()) return Promise.reject(plcNotLoaded());
  var made = ready ? wtReadyOps(tid, topic, ready) : wtOps(tid, topic, own),
    page = ready ? made.page : made.map[made.page] || '';
  var label = 'Workspace "' + trunc(topic.name, 60) + '" made';
  return opsRun(made.ops, label).then(function (log) {
    WS.last = { label: label, log: log };
    if (page) obGo(tid, page);
    else {
      S.wantTopic = tid;
      save();
      go('overview');
    }
    return tid;
  });
}

/* ---------- the ways in ---------- */
function wtChoices() {
  var own = wtOwn();
  return [['', 'Nothing: an empty workspace']]
    .concat(
      WT_READY.map(function (d) {
        return ['r:' + d.id, d.name];
      }),
    )
    .concat(
      own.map(function (t) {
        return ['t:' + t.id, 'Yours: ' + t.name + (t.what === 'page' ? ' (a page)' : '')];
      }),
    );
}
function wtAbout(id) {
  var ready = WT_READY.find(function (d) {
      return 'r:' + d.id === id;
    }),
    own = wtOwn().find(function (t) {
      return 't:' + t.id === id;
    });
  if (ready) return ready.about + '. The notes are questions to type over.';
  if (!own) return 'You add the pages and notes yourself.';
  var n = own.recs.filter(function (r) {
      return r.k === 'pgs';
    }).length,
    cl = (own.ws || topicOf(own.topic) || {}).client;
  return (
    'Copies ' +
    n +
    (n === 1 ? ' page' : ' pages') +
    ' and what is on ' +
    (n === 1 ? 'it' : 'them') +
    '. Every element starts not checked.' +
    (cl ? ' It stays work for the same client.' : '')
  );
}
newTopic = function () {
  openForm(
    'New workspace',
    [
      { id: 'name', label: 'Workspace name' },
      { id: 'start', label: 'Start from', type: 'select', options: wtChoices(), value: '', hint: wtAbout('') },
      { id: 'what', label: 'What is this about?', type: 'textarea', rows: 2 },
      { id: 'who', label: 'Who will read it?' },
      { id: 'why', label: 'Why: what does it feed into?' },
    ],
    'Create',
    function (v) {
      if (!v.name) throw new Error('Give the workspace a name.');
      var topic = {
        name: v.name,
        w5: { who: v.who, what: v.what, when: '', where: '', why: v.why, how: '' },
        asOf: '',
        rules: [],
        reviewers: [],
        createdAt: now(),
      };
      if (v.start) return wtMake(v.start, topic);
      var id = uid();
      return put('topics', id, topic).then(function () {
        S.topicId = id;
        save();
        go('overview');
      });
    },
  );
  var sel = dlg.querySelector('#f_start');
  sel.addEventListener('change', function () {
    sel.closest('.fld').querySelector('small').textContent = wtAbout(sel.value);
  });
  if (wtOwn().length)
    sel.closest('.fld').append(
      btn('Rename or remove your templates', function () {
        wtManage();
      }),
    );
};
function wtRow(t) {
  var name = h('input', { type: 'text', value: t.name, maxlength: 80, 'aria-label': 'Name of ' + t.name });
  name.addEventListener('change', function () {
    var v = name.value.trim();
    if (!v) name.value = t.name;
    else if (v !== t.name) gw.patch('templates', t.id, { name: v }, { by: 'you', why: 'Rename' }).catch(handleErr);
  });
  return h(
    'li',
    { 'data-id': t.id },
    name,
    h('span', { class: 'small mute', text: t.what === 'page' ? 'A page' : 'A workspace' }),
    btn('Remove', function () {
      var is = recNow('templates', t.id) || t,
        keep = bare(is);
      del('templates', t.id)
        .then(function () {
          wtManage(t.id);
          toastUndo('Removed the template "' + is.name + '".', function () {
            return put('templates', t.id, keep);
          });
        })
        .catch(handleErr);
    }),
  );
}
function wtManage(gone) {
  var list = wtOwn().filter(function (t) {
    return t.id !== gone;
  });
  modal(
    'Your workspace and page templates',
    list.length ? h('ul', { class: 'navl wtlist' }, list.map(wtRow)) : h('p', { class: 'empty', text: 'None left.' }),
  );
}
(function () {
  var cmds = uiCommands;
  uiCommands = function () {
    var out = cmds.apply(this, arguments);
    if (T && wtCan(T))
      out.push({
        label: 'Save this workspace as a template',
        hint: 'New workspace offers it',
        icon: 'boards',
        run: function () {
          wtAskName(T);
        },
      });
    return out;
  };
})();
if (window.__calls && window.__store)
  window.__wt = {
    recs: wtRecs,
    open: newTopic,
    ask: function (id) {
      wtAskName(topicOf(id));
    },
  };
