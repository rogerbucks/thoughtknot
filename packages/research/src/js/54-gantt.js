/* ---------- Project plan (Gantt) view (spec/38) ----------
   One row per thing with a start and a due date, or a start and a duration. A bar runs from start to due,
   filled to its percent done. A milestone with one date is a diamond. An arrow runs from the end of what a
   thing depends on to its start. A thing that starts before what it depends on ends is flagged in words. Drag a bar to
   move it, or its right end to change the due date; arrow keys do the same. Everything has Undo. */
var GT_ROW = 30,
  GT_LEFT = 230;
function gtPlanned(rows) {
  return rows.filter(function (r) {
    return (isoOk(r.start) && isoOk(r.end)) || (r.milestone && r.when);
  });
}
function gtSort(rows, by) {
  return rows.slice().sort(function (a, b) {
    if (by === 'order' && a.order != null && b.order != null) return a.order - b.order;
    return dayNum(a.start || a.when) - dayNum(b.start || b.when) || String(a.title).localeCompare(String(b.title));
  });
}
/* problems in words: overdue, due soon, or starting before something it depends on ends */
function gtIssues(r, links) {
  var out = [];
  if (dueWord(r)) out.push(dueWord(r));
  links.forEach(function (l) {
    if (
      l.to === r &&
      l.kind === 'dep' &&
      isoOk(l.from.end) &&
      isoOk(r.start || r.when) &&
      dayNum(r.start || r.when) < dayNum(l.from.end)
    )
      out.push('Starts before "' + trunc(l.from.title, 30) + '" ends');
  });
  return out;
}
function gtBar(r, sc, y) {
  var a = dayNum(r.start || r.when),
    b = dayNum(r.end || r.when),
    x = sc.x(a),
    w = Math.max(6, sc.x(b + 1) - x),
    g = svgEl('g', {
      class: 'gt-row' + (dueState(r) ? ' ' + dueState(r) : '') + (isDone(r) ? ' done' : ''),
      tabindex: '0',
      role: 'button',
      'data-id': r.ref.id,
      'aria-label': rowAria(r),
    });
  if (r.milestone && (a === b || !isoOk(r.start))) {
    var cx = sc.x(b) + sc.ppd / 2;
    g.append(svgEl('path', { d: 'M' + cx + ' ' + (y - 8) + 'l8 8l-8 8l-8 -8z', class: 'gt-ms' }));
  } else {
    g.append(svgEl('rect', { x: x, y: y - 8, width: w, height: 16, rx: 4, class: 'gt-bar' }));
    if (r.percent)
      g.append(svgEl('rect', { x: x, y: y - 8, width: (w * r.percent) / 100, height: 16, rx: 4, class: 'gt-pc' }));
    if (!r.endCalc)
      g.append(svgEl('rect', { x: x + w - 6, y: y - 8, width: 8, height: 16, class: 'gt-end', 'data-end': '1' }));
  }
  var open = function () {
    datesForm(r);
  };
  dragDays(
    g,
    sc.ppd,
    function (n, target) {
      shiftRow(r, n, !!(target && target.getAttribute && target.getAttribute('data-end')));
    },
    open,
  );
  markKeys(g, r, open);
  return g;
}
function gtArrow(l, pos, sc) {
  var a = pos[l.from.ref.id],
    b = pos[l.to.ref.id];
  if (!a || !b || l.kind !== 'dep') return null;
  var x1 = sc.x(dayNum(l.from.end || l.from.when) + 1),
    x2 = sc.x(dayNum(l.to.start || l.to.when)),
    late = x2 < x1,
    mid = Math.max(x1 + 8, late ? x1 + 8 : x2 - 8);
  return svgEl('path', {
    d: 'M' + x1 + ' ' + a + ' H' + mid + ' V' + b + ' H' + x2,
    class: 'gt-link' + (late ? ' late' : ''),
    'marker-end': 'url(#gtArrow)',
  });
}
function gtPicture(rows, links, rc) {
  var sc0 = tlScale(
      rows.map(function (r) {
        return { a: dayNum(r.start || r.when), b: dayNum(r.end || r.when) + 1 };
      }),
      rc.zoom,
      720,
    ),
    sc = {
      lo: sc0.lo,
      hi: sc0.hi,
      ppd: sc0.ppd,
      x: function (d) {
        return GT_LEFT + sc0.x(d);
      },
    },
    top = 30,
    H = top + rows.length * GT_ROW + 14,
    W = Math.max(sc.x(sc.hi) + 40, 500),
    svg = svgEl('svg', {
      class: 'gt',
      width: W,
      height: H,
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'group',
      'aria-label': 'Project plan of ' + nOf(rows.length, 'thing', 'things'),
    }),
    defs = svgEl('defs', {}),
    mk = svgEl('marker', {
      id: 'gtArrow',
      viewBox: '0 0 8 8',
      refX: '7',
      refY: '4',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto',
    }),
    pos = {};
  mk.append(svgEl('path', { d: 'M0 0L8 4L0 8z', class: 'gt-head' }));
  defs.append(mk);
  svg.append(defs);
  rows.forEach(function (r, i) {
    var y = top + i * GT_ROW + GT_ROW / 2;
    pos[r.ref.id] = y;
    svg.append(
      svgEl('rect', { x: 0, y: y - GT_ROW / 2, width: W, height: GT_ROW, class: 'gt-stripe' + (i % 2 ? ' alt' : '') }),
    );
    var t = svgEl('text', { x: 6, y: y + 4, class: 'gt-name' });
    t.textContent = trunc(r.title, 30);
    svg.append(t);
  });
  tlAxis(svg, sc, top, H - 4);
  links.forEach(function (l) {
    var p = gtArrow(l, pos, sc);
    if (p) svg.append(p);
  });
  rows.forEach(function (r) {
    svg.append(gtBar(r, sc, pos[r.ref.id]));
  });
  return h('div', { class: 'tl-wrap' }, svg);
}
function gtTable(rows, links) {
  return tbl(
    ['Task', 'Start', 'Due', 'Days', 'Done', 'Status', 'Owner', 'Depends on', 'Check', ''],
    rows.map(function (r) {
      var deps = links
          .filter(function (l) {
            return l.to === r && l.kind === 'dep';
          })
          .map(function (l) {
            return l.from.title;
          }),
        days = isoOk(r.start) && isoOk(r.end) ? dayNum(r.end) - dayNum(r.start) + 1 : r.milestone ? 'Milestone' : '',
        iss = gtIssues(r, links);
      return h(
        'tr',
        { 'data-id': r.ref.id },
        td(r.title),
        td(dayLabel(r.start)),
        td(dayLabel(r.end || r.when) + (r.endCalc ? ' (from duration)' : '')),
        td(String(days)),
        td(r.percent != null ? r.percent + '%' : ''),
        td(r.status),
        td(r.owner),
        td(deps.join(', ')),
        td(
          iss.map(function (x) {
            return h('span', { class: 'pill ' + (/^Overdue|^Starts/.test(x) ? 'bad' : 'todo'), text: x });
          }),
        ),
        td(
          btn('Dates', function () {
            datesForm(r);
          }),
        ),
      );
    }),
  );
}
var GT_SORT = [
  ['start', 'Start date'],
  ['order', 'Order number'],
];
function ganttView(scope) {
  var all = planEls(scope),
    fit = PMODE_VIEW.plan.fit(all);
  if (!fit.ok) return noFit('Project plan', fit.why);
  var key = scopeKey(scope),
    rc = viewRecipe(key, 'plan'),
    rows = gtSort(
      gtPlanned(all).filter(function (r) {
        return rc.done !== false || !isDone(r);
      }),
      rc.sort,
    ),
    links = rowLinks(rows),
    left = all.length - gtPlanned(all).length,
    late = rows.filter(function (r) {
      return gtIssues(r, links).length;
    }).length;
  return sec(
    'Project plan',
    h('p', {
      class: 'sowhat',
      text:
        nOf(rows.length, 'task', 'tasks') +
        (late ? ', ' + late + ' to look at (see Check)' : '') +
        '. Drag a bar to move it, or its right end to change the due date.' +
        (left
          ? ' ' +
            nOf(left, 'thing has', 'things have') +
            ' no start and due date, so ' +
            (left === 1 ? 'it is' : 'they are') +
            ' left out.'
          : ''),
    }),
    h(
      'div',
      { class: 'row tl-ctl' },
      segOf('Scale', TL_ZOOM, rc.zoom || 'fit', function (v) {
        setViewRecipe(key, 'plan', { zoom: v });
      }),
      segOf('Sort by', GT_SORT, rc.sort || 'start', function (v) {
        setViewRecipe(key, 'plan', { sort: v });
      }),
      h(
        'label',
        { class: 'chk small' },
        h('input', {
          type: 'checkbox',
          checked: rc.done !== false,
          onchange: function (e) {
            setViewRecipe(key, 'plan', { done: e.target.checked });
          },
        }),
        'Show done',
      ),
    ),
    rows.length ? gtPicture(rows, links, rc) : h('p', { class: 'empty', text: 'Every task is done.' }),
    rows.length ? gtTable(rows, links) : null,
  );
}
regPlanView('plan', {
  label: 'Project plan',
  icon: 'gantt',
  fit: function (rows) {
    return gtPlanned(rows).length
      ? { ok: true, why: '' }
      : {
          ok: false,
          why: 'A project plan needs at least one thing with a start and a due date, or a start and a duration in days.',
        };
  },
  render: function (scope) {
    return ganttView(scope);
  },
});
/* ---------- to-dos in this workspace, as a list, a timeline or a project plan ---------- */
var TODO_SHOW = [
  ['list', 'List'],
  ['timeline', 'Timeline'],
  ['plan', 'Project plan'],
];
(function () {
  var vPlan = VIEWS.plan;
  VIEWS.plan = function () {
    var root = vPlan();
    if (!T) return root;
    var rows = planEls({ todos: true }),
      cur = viewRecipe('todos', 'show').as || 'list',
      opts = TODO_SHOW.filter(function (o) {
        return o[0] === 'list' || PMODE_VIEW[o[0]].fit(rows).ok;
      });
    if (
      !opts.some(function (o) {
        return o[0] === cur;
      })
    )
      cur = 'list';
    var bar = segOf('Show as', opts, cur, function (v) {
      setViewRecipe('todos', 'show', { as: v });
    });
    bar.classList.add('todo-show');
    var q = [].slice.call(root.children).find(function (x) {
      var t = x.querySelector && x.querySelector('h2');
      return t && /^Work queue/.test(t.textContent);
    });
    if (!q) return root;
    q.before(bar);
    if (cur !== 'list') q.replaceWith(PMODE_VIEW[cur].render({ todos: true }));
    return root;
  };
})();
