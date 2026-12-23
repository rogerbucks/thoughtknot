/* ---------- Project plan (Gantt) view (spec/38) ----------
   One row per thing with a start and a due date, or a start and a duration. A bar runs from start to due,
   filled to its percent done. A milestone with one date is a diamond. An arrow runs from the end of what a
   thing depends on to its start. A thing that starts before what it depends on ends is flagged in words. Drag a bar to
   move it, or its right end to change the due date; arrow keys do the same. Everything has Undo. */
var GT_ROW = 30;
/* the names' column; narrow on a phone, so there is room to draw beside it */
function gtLeft() {
  return window.innerWidth < 700 ? 116 : 230;
}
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
/* the row of a thing with no bar: drag across it to draw one, or press it to type the dates */
function gtBlank(r, sc, y, W) {
  var g = svgEl('g', {
      class: 'gt-blank',
      tabindex: '0',
      role: 'button',
      'data-id': r.ref.id,
      'aria-label': r.title + ', no bar yet. Drag across its row to draw one. Enter types the dates.',
    }),
    bar = svgEl('rect', { y: y - 8, height: 16, rx: 4, class: 'gt-bar gt-ghost', width: 0, x: 0 }),
    say = svgEl('text', { y: y + 4, class: 'tl-label' }),
    one = dayNum(r.when);
  g.append(
    svgEl('rect', { x: gtLeft(), y: y - GT_ROW / 2, width: W - gtLeft(), height: GT_ROW, class: 'gt-hit' }),
    bar,
    say,
  );
  /* one date is not a bar, but it shows where the bar could start */
  if (one != null) g.append(svgEl('circle', { cx: sc.x(one) + sc.ppd / 2, cy: y, r: 5, class: 'tl-dot' }));
  g.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    datesForm(r);
  });
  g.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    var svg = g.ownerSVGElement,
      day = function (ev) {
        var b = svg.getBoundingClientRect();
        return Math.max(sc.lo, Math.min(sc.hi, Math.floor(sc.lo + (ev.clientX - b.left - gtLeft()) / sc.ppd)));
      },
      d0 = day(e),
      span = null;
    if (e.clientX - svg.getBoundingClientRect().left < gtLeft()) return;
    g.setPointerCapture(e.pointerId);
    S.dragging = true;
    var move = function (ev) {
        if (!span && Math.abs(ev.clientX - e.clientX) < 5) return;
        var d = day(ev);
        span = [Math.min(d0, d), Math.max(d0, d)];
        bar.setAttribute('x', sc.x(span[0]));
        bar.setAttribute('width', sc.x(span[1] + 1) - sc.x(span[0]));
        say.setAttribute('x', sc.x(span[1] + 1) + 8);
        say.textContent = dayLabel(fromDay(span[0])) + ' to ' + dayLabel(fromDay(span[1]));
      },
      stop = function (ev) {
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', stop);
        g.removeEventListener('pointercancel', stop);
        document.removeEventListener('keydown', esc, true);
        S.dragging = false;
        if (S.missed) ((S.missed = false), render());
        bar.setAttribute('width', 0);
        say.textContent = '';
        if (ev.type !== 'pointerup') return;
        if (!span) return datesForm(r);
        S.pvFocus = r.ref.id;
        plSet(
          [
            { row: r, role: 'start', value: fromDay(span[0]) },
            { row: r, role: 'end', value: fromDay(span[1]) },
          ],
          '"' + trunc(r.title, 40) + '" runs ' + dayLabel(fromDay(span[0])) + ' to ' + dayLabel(fromDay(span[1])),
        );
      },
      esc = function (ev) {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        stop(ev);
      };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', stop);
    g.addEventListener('pointercancel', stop);
    document.addEventListener('keydown', esc, true);
  });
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
/* wait: the things with no bar yet, each with a row of its own to draw one in */
function gtPicture(rows, links, rc, wait, key) {
  var sc0 = tlScale(
      plRoom(
        'gt:' + key,
        rows.map(function (r) {
          return { a: dayNum(r.start || r.when), b: dayNum(r.end || r.when) + 1 };
        }),
        wait.length || !rows.length,
      ),
      rc.zoom,
      720,
    ),
    sc = {
      lo: sc0.lo,
      hi: sc0.hi,
      ppd: sc0.ppd,
      x: function (d) {
        return gtLeft() + sc0.x(d);
      },
    },
    top = 30,
    H = top + Math.max(4, rows.length + wait.length) * GT_ROW + 14,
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
  rows.concat(wait).forEach(function (r, i) {
    var y = top + i * GT_ROW + GT_ROW / 2;
    pos[r.ref.id] = y;
    svg.append(
      svgEl('rect', { x: 0, y: y - GT_ROW / 2, width: W, height: GT_ROW, class: 'gt-stripe' + (i % 2 ? ' alt' : '') }),
    );
    var t = svgEl('text', { x: 6, y: y + 4, class: 'gt-name' });
    t.textContent = trunc(r.title, gtLeft() < 200 ? 14 : 30);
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
  wait.forEach(function (r) {
    svg.append(gtBlank(r, sc, pos[r.ref.id], W));
  });
  return plFrame('Project plan', svg);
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
    key = scopeKey(scope),
    rc = viewRecipe(key, 'plan'),
    shown = all.filter(function (r) {
      return rc.done !== false || !isDone(r);
    }),
    rows = gtSort(gtPlanned(shown), rc.sort),
    wait = shown.filter(function (r) {
      return rows.indexOf(r) < 0;
    }),
    links = rowLinks(rows),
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
        '.' +
        (rows.length ? ' Drag a bar to move it, or its right end to change the due date.' : '') +
        (wait.length
          ? ' ' +
            nOf(wait.length, 'note has', 'notes have') +
            ' no bar yet. Drag across ' +
            (wait.length === 1 ? 'its row' : 'a row') +
            ' to draw one.'
          : ''),
    }),
    h(
      'div',
      { class: 'row tl-ctl' },
      segOf('Scale', TL_ZOOM, rc.zoom || 'fit', function (v) {
        delete PL.range['gt:' + key];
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
    all.length && !shown.length
      ? h('p', { class: 'empty', text: 'Every task is done.' })
      : gtPicture(rows, links, rc, wait, key),
    all.length ? null : plAdd(scope),
    rows.length ? gtTable(rows, links) : null,
  );
}
regPlanView('plan', {
  label: 'Project plan',
  icon: 'gantt',
  fit: function (rows) {
    return { ok: gtPlanned(rows).length > 0 };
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
    var cur = viewRecipe('todos', 'show').as || 'list',
      bar = segOf('Show as', TODO_SHOW, cur, function (v) {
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
