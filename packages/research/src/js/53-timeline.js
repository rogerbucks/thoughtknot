/* ---------- Timeline view (spec/38) ----------
   Things with a date along one axis, in lanes by kind, owner or status. Drag a mark, or use the arrow keys, to
   move its dates, with Undo. A list under the picture says the same in words. */
var TL_ZOOM = [
  ['fit', 'Fit'],
  ['week', 'Weeks'],
  ['month', 'Months'],
  ['quarter', 'Quarters'],
];
var TL_PPD = { week: 22, month: 6, quarter: 2 };
var TL_LANES = [
  ['kind', 'Kind'],
  ['owner', 'Owner'],
  ['status', 'Status'],
  ['none', 'One lane'],
];
function tlDated(rows) {
  return rows.filter(function (r) {
    return r.when;
  });
}
function tlSpan(r) {
  var a = dayNum(r.start) != null ? dayNum(r.start) : dayNum(r.date) != null ? dayNum(r.date) : dayNum(r.end),
    b = dayNum(r.end) != null ? dayNum(r.end) : a;
  return { a: Math.min(a, b), b: Math.max(a, b), range: dayNum(r.start) != null && dayNum(r.end) != null && b !== a };
}
/* the axis: first and last day shown, and pixels per day */
function tlScale(spans, zoom, width) {
  var lo = Math.min.apply(
      null,
      spans.map(function (s) {
        return s.a;
      }),
    ),
    hi = Math.max.apply(
      null,
      spans.map(function (s) {
        return s.b;
      }),
    ),
    t = dayNum(today());
  if (t >= lo - 30 && t <= hi + 30) ((lo = Math.min(lo, t)), (hi = Math.max(hi, t)));
  lo -= 3;
  hi += 3;
  var ppd = TL_PPD[zoom] || Math.max(1.5, Math.min(40, width / Math.max(1, hi - lo)));
  return {
    lo: lo,
    hi: hi,
    ppd: ppd,
    x: function (d) {
      return (d - lo) * ppd;
    },
  };
}
function tlTicks(sc) {
  var out = [];
  for (var d = sc.lo; d <= sc.hi; d++) {
    var s = fromDay(d),
      first = s.slice(8) === '01',
      monday = new Date(d * DAY).getUTCDay() === 1;
    if (first)
      out.push({
        d: d,
        major: true,
        text: new Date(d * DAY).toLocaleDateString(undefined, {
          month: 'short',
          year: s.slice(5, 7) === '01' || out.length === 0 ? 'numeric' : undefined,
          timeZone: 'UTC',
        }),
      });
    else if (sc.ppd >= 12 && monday && +s.slice(8) > 3) out.push({ d: d, major: false, text: s.slice(8) });
  }
  return out;
}
function tlAxis(svg, sc, top, height) {
  tlTicks(sc).forEach(function (t) {
    var x = sc.x(t.d);
    svg.append(svgEl('line', { x1: x, y1: top, x2: x, y2: height, class: t.major ? 'tl-tick major' : 'tl-tick' }));
    var tx = svgEl('text', { x: x + 3, y: top - 6, class: 'tl-ticktext' });
    tx.textContent = t.text;
    svg.append(tx);
  });
  var td = dayNum(today());
  if (td >= sc.lo && td <= sc.hi) {
    var tl = svgEl('line', { x1: sc.x(td), y1: top - 2, x2: sc.x(td), y2: height, class: 'tl-today' });
    var tt = svgEl('text', { x: sc.x(td) + 3, y: height - 4, class: 'tl-ticktext' });
    tt.textContent = 'Today';
    svg.append(tl, tt);
  }
}
/* move a row's dates by n days: start, due and a single date move together */
function shiftChanges(r, n) {
  var ch = [];
  ['start', 'end', 'date'].forEach(function (role) {
    var v = role === 'end' && r.endCalc ? '' : r[role];
    if (isoOk(v)) ch.push({ row: r, role: role, value: addDays(v, n) });
  });
  return ch;
}
function shiftRow(r, n, endOnly) {
  if (!n) return Promise.resolve();
  var ch = endOnly ? [{ row: r, role: 'end', value: addDays(r.end, n) }] : shiftChanges(r, n);
  var what = endOnly ? 'Due date' : 'Dates';
  return setRoles(
    ch,
    what +
      ' of "' +
      trunc(r.title, 40) +
      '" moved ' +
      Math.abs(n) +
      (Math.abs(n) === 1 ? ' day ' : ' days ') +
      (n > 0 ? 'later' : 'earlier'),
  ).catch(handleErr);
}
/* drag a mark sideways; a click without movement opens the dates dialog */
function dragDays(g, ppd, onDone, onClick) {
  g.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    var x0 = e.clientX,
      moved = false,
      target = e.target;
    g.setPointerCapture(e.pointerId);
    var move = function (ev) {
      var dx = ev.clientX - x0;
      if (Math.abs(dx) > 3) moved = true;
      g.setAttribute('transform', 'translate(' + Math.round(dx / ppd) * ppd + ',0)');
    };
    var up = function (ev) {
      g.removeEventListener('pointermove', move);
      g.removeEventListener('pointerup', up);
      g.removeAttribute('transform');
      var n = Math.round((ev.clientX - x0) / ppd);
      if (moved && n) onDone(n, target);
      else if (!moved && onClick) onClick();
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', up);
  });
}
/* a redraw after a save replaces the marks, so the focused one takes focus back */
function markKeys(g, r, onEnter) {
  g.setAttribute('data-start', r.start || r.when);
  g.setAttribute('data-end', r.end || r.when);
  g.addEventListener('focus', function () {
    S.pvFocus = r.ref.id;
  });
  g.addEventListener('blur', function () {
    if (S.pvFocus === r.ref.id) S.pvFocus = '';
  });
  if (S.pvFocus === r.ref.id)
    setTimeout(function () {
      if (g.isConnected) g.focus({ preventScroll: true });
    }, 0);
  g.addEventListener('keydown', function (e) {
    var step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step) {
      e.preventDefault();
      shiftRow(r, step * (e.altKey ? 7 : 1), e.shiftKey && isoOk(r.end) && !r.endCalc);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onEnter();
    }
  });
}
function rowAria(r) {
  var d = isoOk(r.start) && isoOk(r.end) ? dayLabel(r.start) + ' to ' + dayLabel(r.end) : dayLabel(r.when);
  return (
    r.title +
    ', ' +
    r.kind +
    ', ' +
    d +
    (dueWord(r) ? ', ' + dueWord(r) : '') +
    '. Arrow keys move it a day, Alt+arrows a week, Shift+arrows the due date. Enter edits the dates.'
  );
}
/* pack marks into sub-rows inside a lane so labels never overlap */
function tlPack(marks) {
  var ends = [];
  marks.forEach(function (m) {
    var i = ends.findIndex(function (e) {
      return e < m.x0;
    });
    if (i < 0) ((i = ends.length), ends.push(0));
    ends[i] = m.x1 + 8;
    m.sub = i;
  });
  return Math.max(1, ends.length);
}
function tlLaneOf(r, lane) {
  return lane === 'none'
    ? ''
    : lane === 'owner'
      ? r.owner || 'No owner'
      : lane === 'status'
        ? r.status || 'No status'
        : r.kind;
}
function tlMark(r, s, sc, y) {
  var g = svgEl('g', {
      class: 'tl-mark' + (dueState(r) ? ' ' + dueState(r) : '') + (isDone(r) ? ' done' : ''),
      tabindex: '0',
      role: 'button',
      'data-id': r.ref.id,
      'aria-label': rowAria(r),
    }),
    x = sc.x(s.a),
    label = svgEl('text', { y: y + 4, class: 'tl-label' });
  if (s.range)
    g.append(svgEl('rect', { x: x, y: y - 6, width: Math.max(4, sc.x(s.b) - x), height: 12, rx: 6, class: 'tl-bar' }));
  else g.append(svgEl('circle', { cx: x, cy: y, r: 6, class: 'tl-dot' }));
  label.setAttribute('x', (s.range ? sc.x(s.b) : x) + 9);
  label.textContent = trunc(r.title, 32) + (dueWord(r) ? ' \u00b7 ' + dueWord(r) : '');
  g.append(label);
  var open = function () {
    datesForm(r);
  };
  dragDays(
    g,
    sc.ppd,
    function (n) {
      shiftRow(r, n);
    },
    open,
  );
  markKeys(g, r, open);
  return g;
}
function tlPicture(rows, rc, sc) {
  var spans = rows.map(tlSpan),
    lane = rc.lane || 'kind',
    lanes = {},
    order = [];
  rows.forEach(function (r, i) {
    var k = tlLaneOf(r, lane);
    if (!lanes[k]) ((lanes[k] = []), order.push(k));
    lanes[k].push({
      r: r,
      s: spans[i],
      x0: sc.x(spans[i].a),
      x1: sc.x(spans[i].b) + 9 + 7 * Math.min(32, String(r.title).length),
    });
  });
  var top = 30,
    y = top + 10,
    laneTop = [],
    marks = [];
  order.sort().forEach(function (k) {
    var ms = lanes[k].sort(function (a, b) {
        return a.s.a - b.s.a;
      }),
      n = tlPack(ms);
    laneTop.push({ k: k, y: y, h: n * 26 + 14 });
    ms.forEach(function (m) {
      marks.push({ m: m, y: y + 18 + m.sub * 26 });
    });
    y += n * 26 + 14;
  });
  /* room to drop the first ones */
  y = Math.max(y, top + 150);
  var W = Math.max(sc.x(sc.hi) + (rows.length ? 220 : 20), 400),
    svg = svgEl('svg', {
      class: 'tl',
      width: W,
      height: y + 18,
      viewBox: '0 0 ' + W + ' ' + (y + 18),
      role: 'group',
      'aria-label': 'Timeline of ' + nOf(rows.length, 'thing', 'things'),
    });
  laneTop.forEach(function (l, i) {
    svg.append(svgEl('rect', { x: 0, y: l.y, width: W, height: l.h, class: 'tl-lane' + (i % 2 ? ' alt' : '') }));
    var t = svgEl('text', { x: 4, y: l.y + 12, class: 'tl-lanename' });
    t.textContent = l.k;
    if (l.k) svg.append(t);
  });
  tlAxis(svg, sc, top, y + 4);
  marks.forEach(function (x) {
    svg.append(tlMark(x.m.r, x.m.s, sc, x.y));
  });
  return plFrame('Timeline', svg);
}
function segOf(label, opts, cur, onPick) {
  return h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': label },
    h('span', { class: 'small mute', text: label + ' ' }),
    opts.map(function (o) {
      return h('button', {
        type: 'button',
        class: 'btn small' + (o[0] === cur ? ' primary' : ''),
        'aria-pressed': o[0] === cur ? 'true' : 'false',
        text: o[1],
        onclick: function () {
          onPick(o[0]);
        },
      });
    }),
  );
}
function tlList(rows) {
  var sorted = rows.slice().sort(function (a, b) {
    return tlSpan(a).a - tlSpan(b).a;
  });
  return tbl(
    ['When', 'What', 'Kind', 'Owner', 'Status', ''],
    sorted.map(function (r) {
      var s = tlSpan(r);
      return h(
        'tr',
        { 'data-id': r.ref.id },
        td(s.range ? dayLabel(fromDay(s.a)) + ' to ' + dayLabel(fromDay(s.b)) : dayLabel(fromDay(s.a))),
        td(r.title),
        td(r.kind),
        td(r.owner),
        td(
          r.status,
          dueWord(r)
            ? h('span', { class: 'pill ' + (dueState(r) === 'overdue' ? 'bad' : 'todo'), text: dueWord(r) })
            : null,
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
function timelineView(scope) {
  var all = planEls(scope),
    rows = tlDated(all),
    key = scopeKey(scope),
    rc = viewRecipe(key, 'timeline'),
    wait = all.filter(function (r) {
      return !r.when;
    }),
    spans = plRoom('tl:' + key, rows.map(tlSpan), wait.length || !all.length),
    sc = tlScale(spans, rc.zoom, wait.length ? 620 : 860);
  return sec(
    'Timeline',
    h('p', {
      class: 'sowhat',
      text:
        nOf(rows.length, 'thing', 'things') + ' with a date.' + (rows.length ? ' Drag a mark to move its dates.' : ''),
    }),
    h(
      'div',
      { class: 'row tl-ctl' },
      segOf('Lanes by', TL_LANES, rc.lane || 'kind', function (v) {
        setViewRecipe(key, 'timeline', { lane: v });
      }),
      segOf('Scale', TL_ZOOM, rc.zoom || 'fit', function (v) {
        delete PL.range['tl:' + key];
        setViewRecipe(key, 'timeline', { zoom: v });
      }),
    ),
    plSide(
      tlPicture(rows, rc, sc),
      plWait({
        key: 'tl:' + key,
        title: 'No date yet',
        hint: 'Drag one onto a day, or press it to type its dates.',
        rows: wait,
        always: !all.length,
        scope: scope,
        does: 'Type its dates.',
        open: datesForm,
        over: tlOver(sc),
        drop: function (r, hit) {
          plSet(
            [{ row: r, role: hit.role, value: hit.day }],
            '"' + trunc(r.title, 40) + '" is on ' + dayLabel(hit.day),
          );
        },
      }),
    ),
    rows.length ? [h('h3', { text: 'In date order' }), tlList(rows)] : null,
  );
}
regPlanView('timeline', {
  label: 'Timeline',
  icon: 'timeline',
  fit: function (rows) {
    return { ok: tlDated(rows).length >= 2 };
  },
  render: function (scope) {
    return timelineView(scope);
  },
});
