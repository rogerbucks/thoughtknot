/* ---------- Live lists and the property grid (spec/36) ----------
 A Live list is a saved query: a scope, filters written as words, a sort and columns. Its rows are worked out each
 time, never stored. Shown as a table it is the property grid. Each cell edits the element's own field or property,
 so each edit is a content change with provenance. A change to many rows is one change with one Undo. A grid never
 marks anything official: only Confirm does. */
COLL.lls = 'livelists';
S.lls = S.lls || [];
var LL = {
  open: '',
  picked: {},
  draft: '',
  builtIn: ['name', 'kind', 'status', 'owner', 'start', 'due', 'asOf', 'url', 'tags'],
};

gw.schema('livelists', function (o, partial) {
  if (!partial || 'name' in o) {
    if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 200)
      throw IntegrityError('A Live list needs a short name.');
  }
  if ('query' in o && (typeof o.query !== 'string' || o.query.length > 2000))
    throw IntegrityError('A Live list query must be text.');
  if ('scope' in o && ['page', 'subpages', 'ws', 'all'].indexOf(o.scope) < 0)
    throw IntegrityError('Unknown Live list scope: ' + o.scope);
  return o;
});
gw.cascade('pages', function (id) {
  return (S.lls || [])
    .filter(function (l) {
      return l.page === id;
    })
    .map(function (l) {
      return ['livelists', l.id];
    });
});

/* the query words. kind:standard  status:"not checked"  #cloud  -#draft  due<2027-03-01  owner=Ana  plain words.
 A key with = < > or : compares a field or property; a #tag needs the tag; a leading - turns a part around. */
function llParse(q) {
  var parts = [],
    re = /(-?)(?:(#[\w\/-]+)|([\w.]+)\s*(<=|>=|!=|=|<|>|:)\s*("[^"]*"|\S+)|("[^"]*"|\S+))/g,
    m;
  while ((m = re.exec(String(q || '')))) {
    var neg = m[1] === '-',
      unq = function (s) {
        return String(s || '').replace(/^"|"$/g, '');
      };
    if (m[2]) parts.push({ neg: neg, tag: m[2].slice(1).toLowerCase() });
    else if (m[3]) parts.push({ neg: neg, key: m[3], op: m[4] === ':' ? '=' : m[4], val: unq(m[5]) });
    else parts.push({ neg: neg, word: unq(m[6]).toLowerCase() });
  }
  return parts;
}
/* a value by name: the element's own box, then a typed field of its kind (by id, label or role), then a property */
function llVal(rec, key) {
  if (!rec) return '';
  var k = String(key).toLowerCase();
  if (k === 'tags') return typeof tagsOf === 'function' ? tagsOf(rec) : [];
  if (k === 'name') return rec.name || rec.text || '';
  if (k in rec && LL.builtIn.indexOf(k) >= 0) return rec[k];
  var f = llField(rec, key);
  if (f && rec.f && f.id in rec.f) return rec.f[f.id];
  var p = rec.props || {},
    pk = Object.keys(p).find(function (x) {
      return x.toLowerCase() === k;
    });
  return pk ? p[pk] : rec[key] != null && typeof rec[key] !== 'object' ? rec[key] : '';
}
function llField(rec, key) {
  if (!rec.kind || typeof fieldsFor !== 'function') return null;
  var k = String(key).toLowerCase();
  return (
    fieldsFor(rec.kind).find(function (f) {
      return f.id.toLowerCase() === k || String(f.label || '').toLowerCase() === k || f.role === k;
    }) || null
  );
}
function llCmp(a, op, b) {
  var na = parseFloat(a),
    nb = parseFloat(b),
    num = !isNaN(na) && !isNaN(nb) && /^-?[\d.]+$/.test(String(b)),
    x = num ? na : String(a == null ? '' : a).toLowerCase(),
    y = num ? nb : String(b).toLowerCase();
  if (Array.isArray(a)) return op === '!=' ? a.map(String).indexOf(b) < 0 : a.map(String).indexOf(b) >= 0;
  if (op === '=') return x === y;
  if (op === '!=') return x !== y;
  if (x === '' || x == null) return false;
  return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
}
function llMatch(rec, parts) {
  return parts.every(function (p) {
    var ok;
    if (p.tag)
      ok = llVal(rec, 'tags').some(function (t) {
        return t === p.tag || t.indexOf(p.tag + '/') === 0;
      });
    else if (p.key) ok = llCmp(llVal(rec, p.key), p.op, p.val);
    else
      ok = JSON.stringify([rec.name, rec.text, rec.note, rec.definition, rec.props]).toLowerCase().indexOf(p.word) >= 0;
    return p.neg ? !ok : ok;
  });
}

/* the records in a scope: items, notes and pages. A page scope reads the page's placements; sub-pages add theirs. */
function llPool(ll) {
  var tid = ll.topic,
    mine = function (o) {
      return ll.scope === 'all' || o.topic === tid;
    },
    as = function (c, extra) {
      return function (o) {
        return { c: c, o: extra ? Object.assign({}, extra, o) : o };
      };
    };
  var pool = (S.items || []).filter(mine).map(as('items'));
  pool = pool.concat(
    (S.els || [])
      .filter(function (e) {
        return e.type === 'note' && mine(e);
      })
      .map(as('boardels')),
  );
  pool = pool.concat(
    (S.pgs || [])
      .filter(function (p) {
        return mine(p) && String(p.name || '').charAt(0) !== '.';
      })
      .map(as('pages', { kind: 'page' })),
  );
  if (ll.scope !== 'page' && ll.scope !== 'subpages') return pool;
  var pages = [ll.page].concat(ll.scope === 'subpages' ? llSubpages(ll.page) : []),
    onPage = {};
  pages.forEach(function (pid) {
    (typeof placementsOn === 'function' ? placementsOn(pid) : []).forEach(function (p) {
      onPage[p.el.id] = 1;
    });
  });
  return pool.filter(function (x) {
    return onPage[x.o.id] || (x.c === 'pages' && pages.indexOf(x.o.id) > 0);
  });
}
function llSubpages(pid) {
  var out = [];
  (S.pgs || []).forEach(function (p) {
    if (p.parent === pid) out = out.concat([p.id], llSubpages(p.id));
  });
  return out;
}
function llRows(ll) {
  var parts = llParse(ll.query),
    sort = ll.sort || 'name',
    dir = ll.desc ? -1 : 1;
  return llPool(ll)
    .filter(function (x) {
      return llMatch(x.o, parts);
    })
    .sort(function (a, b) {
      var x = String(llVal(a.o, sort) || ''),
        y = String(llVal(b.o, sort) || '');
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
}
/* columns: the list's own, else name, kind and status, then typed fields and properties in use (at most 8) */
function llCols(ll, rows) {
  if (ll.cols && ll.cols.length) return ll.cols.slice(0, 8);
  var cols = ['name', 'kind', 'status'],
    add = function (k) {
      if (cols.indexOf(k) < 0 && cols.length < 8) cols.push(k);
    };
  rows.forEach(function (x) {
    if (x.o.kind && typeof fieldsFor === 'function')
      fieldsFor(x.o.kind).forEach(function (f) {
        add(f.label || f.id);
      });
  });
  rows.forEach(function (x) {
    Object.keys(x.o.props || {}).forEach(add);
  });
  return cols;
}

/* ---------- edits from the grid ---------- */
/* the change one cell makes to one record, or an error that says why it cannot */
function llChange(c, rec, key, raw) {
  var k = String(key).toLowerCase(),
    v = String(raw == null ? '' : raw).trim();
  if (k === 'name') return c === 'boardels' ? { text: v } : { name: v };
  if (k === 'status') {
    if (c !== 'items') throw IntegrityError('Only items have a trust status.');
    if (v === 'official') throw IntegrityError('Only Confirm makes something official.', 'trust');
    if (TRUST.indexOf(v) < 0) throw IntegrityError('Unknown trust label: ' + v);
    return { status: v };
  }
  if (k === 'tags')
    return {
      tags: v
        .split(/[,\s]+/)
        .map(function (t) {
          return t.replace(/^#/, '').toLowerCase();
        })
        .filter(Boolean),
    };
  if (LL.builtIn.indexOf(k) >= 0) {
    var o = {};
    o[k] = v;
    return o;
  }
  var f = llField(rec, key);
  if (f) {
    var nf = Object.assign({}, rec.f || {});
    if (v === '') delete nf[f.id];
    else nf[f.id] = f.type === 'number' || f.type === 'percent' ? Number(v) : f.type === 'bool' ? v === 'true' : v;
    return { f: nf };
  }
  var props = Object.assign({}, rec.props || {}),
    pk =
      Object.keys(props).find(function (x) {
        return x.toLowerCase() === k;
      }) || propKey(key);
  if (v === '') delete props[pk];
  else props[pk] = propVal(v);
  return { props: props };
}
/* one value into one column on many rows: one change, one Undo */
function llSet(rows, key, raw) {
  var ops;
  try {
    ops = rows.map(function (x) {
      var old = recNow(x.c, x.o.id);
      return opUpd(x.c, old, llChange(x.c, old, key, raw));
    });
  } catch (e) {
    return Promise.reject(e);
  }
  if (!ops.length) return Promise.resolve();
  var label = rows.length === 1 ? 'Edit ' + key : 'Set ' + key + ' on ' + rows.length + ' rows';
  return gw.run(ops, label, { by: 'you', why: 'Property grid' }).then(function (log) {
    WS.last = { label: label, log: log };
    toastUndo(label + '.', undoLast);
  });
}
function llSave(o) {
  var id = o.id || uid(),
    rec = Object.assign({ topic: T.id, scope: 'ws', query: '', page: '' }, o);
  delete rec.id;
  var old = recNow('livelists', id);
  return (old ? gw.patch('livelists', id, rec, { by: 'you' }) : gw.put('livelists', id, rec, { by: 'you' })).then(
    function () {
      return id;
    },
  );
}

/* ---------- the Live lists view ---------- */
regView('lists', { label: 'Live lists' });
function llCell(x, key, rows) {
  var v = llVal(x.o, key),
    txt = Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v),
    ro = (key === 'status' && x.c !== 'items') || key === 'kind';
  if (ro) return h('td', { text: txt });
  return h(
    'td',
    null,
    h('input', {
      value: txt,
      'aria-label': key + ' of ' + (x.o.name || x.o.text || 'row'),
      onchange: guard(function (e) {
        var pick = rows.filter(function (r) {
          return LL.picked[r.o.id];
        });
        return llSet(LL.picked[x.o.id] && pick.length > 1 ? pick : [x], key, e.target.value);
      }),
    }),
  );
}
function llGrid(ll) {
  var rows = llRows(ll),
    cols = llCols(ll, rows);
  if (!rows.length) return h('p', { class: 'empty', text: 'No rows match. Change the query or the scope.' });
  var grid = h(
    'table',
    { class: 'tbl llgrid' },
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { text: 'Pick' }),
        cols.map(function (k) {
          return h('th', { text: k });
        }),
      ),
    ),
    h(
      'tbody',
      null,
      capRows(
        'live:' + (ll.id || ''),
        rows,
        function (x) {
          return h(
            'tr',
            { 'data-id': x.o.id },
            h(
              'td',
              null,
              h('input', {
                type: 'checkbox',
                checked: !!LL.picked[x.o.id],
                'aria-label': 'Pick ' + (x.o.name || x.o.text || 'row'),
                onchange: function (e) {
                  LL.picked[x.o.id] = e.target.checked;
                },
              }),
            ),
            cols.map(function (k) {
              return llCell(x, k, rows);
            }),
          );
        },
        cols.length + 1,
      ),
    ),
  );
  return [growCount(rows), grid];
}
function llForm(ll) {
  var name = h('input', { id: 'llname', value: ll.name || '', placeholder: 'Name', 'aria-label': 'Live list name' }),
    q = h('input', {
      id: 'llq',
      value: ll.query || '',
      placeholder: 'kind:standard status:"not checked" #cloud due<2027-03-01',
      'aria-label': 'Query',
    }),
    scope = h(
      'select',
      { id: 'llscope', 'aria-label': 'Scope' },
      [
        ['ws', 'This workspace'],
        ['all', 'Every workspace'],
      ].map(function (s) {
        return h('option', { value: s[0], selected: ll.scope === s[0], text: s[1] });
      }),
    );
  return h(
    'div',
    { class: 'row' },
    name,
    q,
    scope,
    h('button', {
      class: 'btn',
      type: 'button',
      text: ll.id ? 'Save' : 'Save as Live list',
      onclick: guard(function () {
        if (!name.value.trim()) throw IntegrityError('A Live list needs a short name.');
        return llSave({ id: ll.id, name: name.value.trim(), query: q.value, scope: scope.value }).then(function (id) {
          LL.open = id;
          render();
        });
      }),
    }),
  );
}
VIEWS.lists = function () {
  if (!T) return noTopic();
  var mine = (S.lls || []).filter(function (l) {
      return l.topic === T.id;
    }),
    open = mine.find(function (l) {
      return l.id === LL.open;
    }),
    cur = open || { topic: T.id, scope: 'ws', query: LL.draft, name: '' };
  return h(
    'div',
    { class: 'stack' },
    sec(
      'Live lists',
      h('p', {
        class: 'sowhat',
        text: 'A Live list is a saved query. Its rows are worked out each time, so they stay current. Each cell edits the thing itself, with Undo. Pick rows to change many at once. Only Confirm makes something official.',
      }),
      mine.length
        ? h(
            'ul',
            { class: 'navl', id: 'lllist' },
            mine.map(function (l) {
              return h(
                'li',
                null,
                h('a', {
                  href: '#',
                  text: l.name,
                  onclick: function (e) {
                    e.preventDefault();
                    LL.open = l.id;
                    LL.picked = {};
                    render();
                  },
                }),
                h('span', { class: 'mute small', text: '  ' + l.query }),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'None yet. Write a query below and press Save as Live list.' }),
    ),
    sec(open ? open.name : 'New Live list', llForm(cur), llGrid(cur)),
  );
};

/* the mock runtime's scenarios reach the query engine */
if (window.__calls && window.__store) window.__ll = { parse: llParse, rows: llRows, set: llSet, save: llSave };
