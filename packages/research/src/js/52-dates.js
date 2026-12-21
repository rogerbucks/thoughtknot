/* ---------- dates and the planning views' shared layer (spec/38) ----------
   Elements and to-dos carry `start` and `due` (ISO dates). Planning views (timeline, project plan, matrix,
   decision table, workflow) never read records directly. They read rows from planEls(scope).
   Each value is found by ROLE. The record's own field comes first, then the kind's typed field with
   that role, then a property with a matching name. Views write back with setRoles(), one change with Undo.
   The change goes into the field the value came from, so a drag edits that field everywhere.
   Nothing here marks anything official. Per page view settings (axes, zoom, lanes) are presentation:
   viewRecipe() keeps them per person until the page model's recipes take them over. */
var DAY = 864e5;
function isoOk(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
}
function dayNum(s) {
  return isoOk(s) ? Math.round(Date.parse(s + 'T00:00:00Z') / DAY) : null;
}
function fromDay(n) {
  return new Date(n * DAY).toISOString().slice(0, 10);
}
function addDays(s, n) {
  var d = dayNum(s);
  return d == null ? '' : fromDay(d + n);
}
function dayLabel(s) {
  var d = dayNum(s);
  if (d == null) return '';
  return new Date(d * DAY).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
/* overdue: due before today and not done; soon: due within 7 days */
var DONE_WORDS = ['done', 'complete', 'completed', 'closed'];
function isDone(row) {
  return DONE_WORDS.indexOf(String(row.status || '').toLowerCase()) >= 0 || row.percent === 100;
}
function dueState(row) {
  var d = dayNum(row.end),
    t = dayNum(today());
  if (d == null || isDone(row)) return '';
  return d < t ? 'overdue' : d - t <= 7 ? 'soon' : '';
}
function dueWord(row) {
  var s = dueState(row);
  return s === 'overdue' ? 'Overdue' : s === 'soon' ? 'Due soon' : '';
}
/* ---------- roles: where each value lives ---------- */
var ROLE_OWN = { start: 'start', end: 'due' };
var ROLE_PROPS = {
  start: ['start', 'starts', 'begin'],
  end: ['due', 'end', 'ends', 'deadline'],
  date: ['date', 'when', 'on'],
  duration: ['duration', 'days'],
  milestone: ['milestone'],
  percent: ['percent', 'progress', 'done'],
  status: ['state', 'stage', 'phase'],
  owner: ['assignee', 'who'],
  dependsOn: ['depends on', 'dependsOn', 'after'],
  actor: ['actor', 'lane', 'role'],
  next: ['next', 'then', 'next step'],
  order: ['order', 'step'],
};
function propOf(rec, keys) {
  var p = rec.props || {},
    ks = Object.keys(p);
  for (var i = 0; i < keys.length; i++) {
    var want = keys[i].toLowerCase(),
      k = ks.find(function (x) {
        return x.toLowerCase() === want;
      });
    if (k && p[k] !== '' && p[k] != null) return { v: p[k], src: 'p:' + k };
  }
  return null;
}
/* {v, src} for one role on one record; `src` names the field to write back to */
function roleOf(rec, role, coll) {
  var own = ROLE_OWN[role];
  if (own && rec[own]) return { v: rec[own], src: 'own:' + own };
  if (coll === 'items' && typeof fieldByRole === 'function') {
    var f = fieldByRole(rec.kind, role);
    if (f && fval(rec, f) !== '') return { v: fval(rec, f), src: 'f:' + f.id };
  }
  return ROLE_PROPS[role] ? propOf(rec, ROLE_PROPS[role]) : null;
}
function roleV(rec, role, coll) {
  var r = roleOf(rec, role, coll);
  return r ? r.v : '';
}
function listOf(v) {
  return v === '' || v == null
    ? []
    : (Array.isArray(v) ? v : String(v).split(','))
        .map(String)
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
}
/* ---------- rows: what planning views read ---------- */
var NEXT_VERBS = ['next', 'then', 'leads to', 'followed by'];
function itemRow(i) {
  var r = baseRow('items', i, typeof itemLabel === 'function' ? itemLabel(i) : i.name, i.kind);
  r.status = roleV(i, 'status', 'items') || i.status || '';
  r.owner = roleV(i, 'owner', 'items') || i.owner || '';
  return r;
}
function noteRow(n) {
  return baseRow('boardels', n, typeof noteText === 'function' ? noteText(n) : trunc(n.text, 80), 'note');
}
function todoRow(p) {
  var r = baseRow('plans', p, p.action || '(no action)', 'to-do');
  r.status = p.stage || p.status || 'Open';
  r.owner = p.owner || '';
  r.deps = listOf(p.after);
  return r;
}
function baseRow(coll, rec, title, kind) {
  var r = { ref: { c: coll, id: rec.id }, rec: rec, title: title, kind: kind };
  r.start = String(roleV(rec, 'start', coll) || '');
  r.end = String(roleV(rec, 'end', coll) || '');
  r.date = String(roleV(rec, 'date', coll) || '');
  var dur = Number(roleV(rec, 'duration', coll));
  if (!isoOk(r.end) && isoOk(r.start) && dur > 0) ((r.end = addDays(r.start, dur)), (r.endCalc = true));
  r.milestone = roleV(rec, 'milestone', coll) === true;
  var pv = roleV(rec, 'percent', coll),
    pc = pv === '' || pv === true || pv === false ? NaN : Number(pv);
  r.percent = isNaN(pc) ? null : Math.max(0, Math.min(100, pc));
  r.status = String(roleV(rec, 'status', coll) || '');
  r.owner = String(roleV(rec, 'owner', coll) || '');
  r.deps = listOf(roleV(rec, 'dependsOn', coll));
  r.actor = String(roleV(rec, 'actor', coll) || '');
  r.next = listOf(roleV(rec, 'next', coll));
  var o = Number(roleV(rec, 'order', coll));
  r.order = isNaN(o) || roleV(rec, 'order', coll) === '' ? null : o;
  r.when = [r.start, r.end, r.date].filter(isoOk)[0] || '';
  return r;
}
/* scope: {page: id} (the page and its sub-pages), {todos: true} (this workspace's to-dos) or {} (whole workspace) */
function scopePages(pid) {
  var out = [],
    walk = function (p, d) {
      out.push(p);
      if (d < 12)
        kidsOf(p.id).forEach(function (k) {
          walk(k, d + 1);
        });
    },
    pg = pageById(pid);
  if (pg) walk(pg, 0);
  return out;
}
function planEls(scope) {
  scope = scope || {};
  if (!T) return [];
  if (scope.todos) return P.map(todoRow);
  if (!scope.page) return I.map(itemRow).concat(EL.filter(isNote).map(noteRow), P.map(todoRow));
  var pages = scopePages(scope.page),
    ids = {},
    notes = {},
    todos = {};
  pages.forEach(function (pg) {
    Object.assign(ids, pageItemIds(pg, false));
    pageParts(pg).forEach(function (part) {
      part.notes.forEach(function (n) {
        notes[n.id] = n;
      });
    });
    plansAt({ k: 'page', id: pg.id }).forEach(function (r) {
      todos[r.id] = r;
    });
  });
  var vals = function (o) {
    return Object.keys(o).map(function (k) {
      return o[k];
    });
  };
  return I.filter(function (i) {
    return ids[i.id];
  })
    .map(itemRow)
    .concat(vals(notes).filter(isNote).map(noteRow), vals(todos).map(todoRow));
}
function isNote(e) {
  return e && e.type === 'note';
}
/* relations between rows, for dependency arrows and workflow steps */
function rowLinks(rows) {
  var byId = {},
    out = [];
  rows.forEach(function (r) {
    byId[r.ref.id] = r;
  });
  var findT = function (t) {
    return (
      byId[t] ||
      rows.find(function (r) {
        var lt = String(t).toLowerCase();
        return (
          [r.title, r.rec.name, r.rec.action].some(function (x) {
            return x && String(x).toLowerCase() === lt;
          }) ||
          (r.rec.ref && r.rec.ref === t)
        );
      })
    );
  };
  rows.forEach(function (r) {
    r.deps.forEach(function (d) {
      var a = findT(d);
      if (a && a !== r) out.push({ from: a, to: r, kind: 'dep' });
    });
    r.next.forEach(function (d) {
      var b = findT(d);
      if (b && b !== r) out.push({ from: r, to: b, kind: 'next' });
    });
  });
  R.forEach(function (x) {
    var a = byId[x.from],
      b = byId[x.to],
      l = String(x.label || '').toLowerCase();
    if (!a || !b) return;
    if (l === 'depends on') out.push({ from: b, to: a, kind: 'dep' });
    else if (NEXT_VERBS.indexOf(l) >= 0) out.push({ from: a, to: b, kind: 'next' });
  });
  return out;
}
/* ---------- writing back: one change, with Undo ---------- */
/* fixed: a field named outright ('own:impact', 'f:<field id>' or 'p:<property>'), for views that edit any field */
function roleFields(row, role, value, fixed) {
  var rec = row.rec,
    c = row.ref.c,
    cur = fixed ? null : roleOf(rec, role, c),
    src = fixed || (cur ? cur.src : ROLE_OWN[role] ? 'own:' + ROLE_OWN[role] : 'p:' + role),
    o = {};
  if (row.endCalc && role === 'end') src = 'own:due';
  if (src.indexOf('own:') === 0) o[src.slice(4)] = value;
  else if (src.indexOf('f:') === 0) ((o.f = Object.assign({}, rec.f || {})), (o.f[src.slice(2)] = value));
  else ((o.props = Object.assign({}, rec.props || {})), (o.props[src.slice(2)] = value));
  return o;
}
function mergeFields(a, b) {
  var o = Object.assign({}, a);
  Object.keys(b).forEach(function (k) {
    o[k] = (k === 'f' || k === 'props') && a[k] ? Object.assign({}, a[k], b[k]) : b[k];
  });
  return o;
}
/* changes: [{row, role, value}] -> one journaled change with an Undo message */
function setRoles(changes, label) {
  var by = {};
  changes.forEach(function (ch) {
    var k = ch.row.ref.c + '/' + ch.row.ref.id;
    var isDate = ch.role === 'start' || ch.role === 'end';
    if (isDate && ch.value && !isoOk(ch.value))
      throw new Error('Dates are written as year-month-day, for example 2027-01-31.');
    var x = by[k] || (by[k] = { row: ch.row, f: {} });
    x.f = mergeFields(x.f, roleFields(x.row, ch.role, ch.value, ch.src));
  });
  var ops = Object.keys(by).map(function (k) {
    var x = by[k],
      after = Object.assign({}, x.row.rec, x.f),
      s = String(roleV(after, 'start', x.row.ref.c) || ''),
      e = String(roleV(after, 'end', x.row.ref.c) || '');
    if (isoOk(s) && isoOk(e) && dayNum(s) > dayNum(e))
      throw new Error('"' + trunc(x.row.title, 40) + '" would start after it is due.');
    return opUpd(x.row.ref.c, x.row.rec, x.f);
  });
  return opsRun(ops, label || 'Changed ' + ops.length + (ops.length === 1 ? ' date' : ' dates'));
}
/* a small dialog for start and due on any row */
function datesForm(row) {
  openForm(
    'Dates: ' + trunc(row.title, 50),
    [
      { id: 'start', label: 'Start', type: 'date', value: isoOk(row.start) ? row.start : '' },
      {
        id: 'due',
        label: 'Due',
        type: 'date',
        value: isoOk(row.end) ? row.end : '',
        hint: 'Leave both empty to take the dates off.',
      },
    ],
    'Save',
    function (v) {
      return setRoles(
        [
          { row: row, role: 'start', value: v.start },
          { row: row, role: 'end', value: v.due },
        ],
        'Dates saved',
      );
    },
  );
}
/* ---------- presentation: per page view settings, per person until the page model's recipes ---------- */
function recipeAll() {
  try {
    return JSON.parse(localStorage.getItem('rb.vrecipe') || '{}') || {};
  } catch (e) {
    return {};
  }
}
function viewRecipe(key, view) {
  return Object.assign({}, (recipeAll()[key] || {})[view] || {});
}
function setViewRecipe(key, view, o) {
  var all = recipeAll(),
    k = all[key] || (all[key] = {});
  k[view] = Object.assign({}, k[view] || {}, o);
  try {
    localStorage.setItem('rb.vrecipe', JSON.stringify(all));
  } catch (e) {}
  render();
}
function scopeKey(scope) {
  return scope.page ? 'page:' + scope.page : scope.todos ? 'todos' : 'ws';
}
/* ---------- planning views as page modes ----------
   A planning view shows only when the page's data fits.
   Each view module adds PMODE_VIEW[id] = {label, icon, fit(rows) -> {ok, why}, render(scope, page)}. */
var PMODE_VIEW = {};
function planModeFits(pid, id) {
  var v = PMODE_VIEW[id];
  return !!(v && v.fit(planEls({ page: pid })).ok);
}
/* [[id, label, icon]]: the fixed modes, then every planning view the page's data supports */
function pageModesFor(pg) {
  var rows = planEls({ page: pg.id });
  return PMODES.map(function (m) {
    return [m[0], m[1], m[0] === 'whiteboard' ? 'boards' : m[0]];
  }).concat(
    Object.keys(PMODE_VIEW)
      .filter(function (k) {
        return PMODE_VIEW[k].fit(rows).ok;
      })
      .map(function (k) {
        return [k, PMODE_VIEW[k].label, PMODE_VIEW[k].icon];
      }),
  );
}
/* icons for the planning views, on the 24 px grid of the interface kit */
var PV_ICONS = {
  timeline: 'M3 12h18M6 8v8M12 6v12M18 9v6',
  gantt: 'M4 4h8v3H4zM8 10h10v3H8zM6 16h8v3H6z',
  matrix: 'M4 4h16v16H4zM12 4v16M4 12h16',
  flow: 'M3 9h5v6H3zM16 9h5v6h-5zM8 12h8M13 9l3 3l-3 3',
};
/* the view switch rows for a page: the interface's own names for the fixed views, then each view that fits */
function uiModesFor(pg) {
  Object.keys(PV_ICONS).forEach(function (k) {
    if (!ICONS[k]) ICONS[k] = PV_ICONS[k];
  });
  return pageModesFor(pg).map(function (m) {
    var own = UI_MODES.find(function (u) {
      return u[0] === m[0];
    });
    return own || m;
  });
}
/* the desktop bar shows three views; the rest, such as the planning views that fit, sit in one list */
function uiMoreViews(pg, rest) {
  var cur = pmodeOf(pg.id),
    s = h(
      'select',
      { class: 'tk-more', 'aria-label': 'More views' },
      h('option', { value: '', text: 'More views' }),
      rest.map(function (m) {
        return h('option', { value: m[0], text: m[1] });
      }),
    );
  s.value = rest.some(function (m) {
    return m[0] === cur;
  })
    ? cur
    : '';
  s.addEventListener('change', function () {
    if (s.value) setPmode(pg.id, s.value);
  });
  return s;
}
/* a planning view that does not fit says why, and how to make it fit */
function noFit(label, why) {
  return sec(label, h('p', { class: 'empty', text: why }));
}
