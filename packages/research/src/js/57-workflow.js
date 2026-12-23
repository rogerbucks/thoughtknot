/* ---------- Workflow view (spec/38) ----------
   Steps in swimlanes, one lane per actor, left to right in the order the steps run. A step is a thing with a
   next step: a "next" property, or a "next", "then", "leads to" or "followed by" relationship. A step that
   leads back to an earlier one is a loop, drawn as a dashed arc. Drag a step to another lane, or focus it and
   press the up or down arrow, to change who does it, with Undo. A table under the picture says the same in
   words. The summary names the start and the ends, and warns when there is more than one start. */
var WF_NO = 'No actor';
function wfGraph(rows) {
  var links = rowLinks(rows).filter(function (l) {
      return l.kind === 'next';
    }),
    ids = {};
  links.forEach(function (l) {
    ids[l.from.ref.id] = ids[l.to.ref.id] = 1;
  });
  var steps = rows.filter(function (r) {
    return ids[r.ref.id] || (r.actor && r.order != null);
  });
  return { steps: steps, links: links };
}
/* columns: the longest path from a start, skipping links that loop back */
function wfRanks(g) {
  var out = {},
    rank = {},
    back = [],
    state = {};
  g.steps.forEach(function (s) {
    out[s.ref.id] = [];
  });
  g.links.forEach(function (l) {
    if (out[l.from.ref.id]) out[l.from.ref.id].push(l);
  });
  var visit = function (s, d) {
    var id = s.ref.id;
    if (state[id] === 1) return;
    state[id] = 1;
    out[id].forEach(function (l) {
      if (state[l.to.ref.id] === 1) back.push(l);
      else visit(l.to, d + 1);
    });
    state[id] = 2;
  };
  var into = {};
  g.links.forEach(function (l) {
    into[l.to.ref.id] = 1;
  });
  var starts = g.steps.filter(function (s) {
    return !into[s.ref.id];
  });
  /* a loop with no way in still has a first step: the first one not reached, in the page's order */
  for (var seen = wfReach(g, starts), k = 0; k < g.steps.length; k++)
    if (!seen[g.steps[k].ref.id]) (starts.push(g.steps[k]), (seen = wfReach(g, starts)));
  starts.concat(g.steps).forEach(function (s) {
    if (!state[s.ref.id]) visit(s, 0);
  });
  var fwd = g.links.filter(function (l) {
    return back.indexOf(l) < 0;
  });
  g.steps.forEach(function (s) {
    rank[s.ref.id] = s.order != null && !fwd.length ? s.order : 0;
  });
  for (var pass = 0; pass < g.steps.length; pass++) {
    var moved = false;
    fwd.forEach(function (l) {
      if (rank[l.to.ref.id] < rank[l.from.ref.id] + 1) ((rank[l.to.ref.id] = rank[l.from.ref.id] + 1), (moved = true));
    });
    if (!moved) break;
  }
  return { rank: rank, back: back, starts: starts };
}
function wfReach(g, starts) {
  var seen = {},
    todo = starts.slice();
  while (todo.length) {
    var s = todo.pop();
    if (seen[s.ref.id]) continue;
    seen[s.ref.id] = 1;
    g.links.forEach(function (l) {
      if (l.from === s) todo.push(l.to);
    });
  }
  return seen;
}
var WF_COL = 190,
  WF_LANE = 74,
  WF_LEFT = 120;
function wfStep(rows, s, x, y, lanes, li) {
  var g = svgEl('g', {
      class: 'wf-step' + (isDone(s) ? ' done' : '') + (S.wfFrom === s.ref.id ? ' from' : ''),
      tabindex: '0',
      role: 'button',
      'data-id': s.ref.id,
      'data-actor': s.actor || '',
      'data-status': s.status || '',
      'aria-label':
        s.title +
        ', done by ' +
        (s.actor || 'no one named') +
        (s.status ? ', ' + s.status : '') +
        '. Up and down arrows change who does it. Enter, then Enter on another note, draws an arrow to it.',
    }),
    t = svgEl('text', { x: x + 8, y: y + 20, class: 'tl-label' }),
    st = svgEl('text', { x: x + 8, y: y + 36, class: 'tl-ticktext' });
  g.append(svgEl('rect', { x: x, y: y, width: WF_COL - 40, height: 46, rx: 8, class: 'wf-box' }));
  t.textContent = trunc(s.title, 22);
  st.textContent = trunc(s.status || '', 24);
  g.append(t, st);
  /* press a step, then the one that comes next (58c) */
  var dragged = false;
  g.addEventListener('click', function () {
    if (!dragged) wfPick(rows, s.ref.id);
    dragged = false;
  });
  g.addEventListener('pointerdown', function () {
    dragged = false;
  });
  var move = function (to) {
    if (to < 0 || to >= lanes.length || to === li) return;
    var a = lanes[to] === WF_NO ? '' : lanes[to];
    setRoles(
      [{ row: s, role: 'actor', value: a }],
      '"' + trunc(s.title, 40) + '" now done by ' + (a || 'no one named'),
    ).catch(handleErr);
  };
  g.addEventListener('focus', function () {
    S.pvFocus = s.ref.id;
  });
  if (S.pvFocus === s.ref.id)
    setTimeout(function () {
      if (g.isConnected) g.focus({ preventScroll: true });
    }, 0);
  g.addEventListener('keydown', function (e) {
    var d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (d) {
      e.preventDefault();
      move(li + d);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      wfPick(rows, s.ref.id);
    }
  });
  mxDrag(g, function (dx, dy, done) {
    dragged = true;
    if (done) move(li + Math.round(dy / WF_LANE));
  });
  return g;
}
function wfPicture(rows, g, rk, lanes) {
  var cols =
      Math.max.apply(
        null,
        g.steps
          .map(function (s) {
            return rk.rank[s.ref.id];
          })
          .concat([0]),
      ) + 1,
    W = WF_LEFT + cols * WF_COL + 20,
    H = lanes.length * WF_LANE + 30,
    svg = svgEl('svg', {
      class: 'wf',
      width: W,
      height: H,
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'group',
      'aria-label': 'Workflow of ' + nOf(g.steps.length, 'step', 'steps') + ' in ' + nOf(lanes.length, 'lane', 'lanes'),
    }),
    at = {},
    slot = {};
  var defs = svgEl('defs', {}),
    mk = svgEl('marker', {
      id: 'wfArrow',
      viewBox: '0 0 8 8',
      refX: '7',
      refY: '4',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto',
    });
  mk.append(svgEl('path', { d: 'M0 0L8 4L0 8z', class: 'gt-head' }));
  defs.append(mk);
  svg.append(defs);
  lanes.forEach(function (l, i) {
    svg.append(
      svgEl('rect', { x: 0, y: 10 + i * WF_LANE, width: W, height: WF_LANE, class: 'tl-lane' + (i % 2 ? ' alt' : '') }),
    );
    var t = svgEl('text', { x: 6, y: 10 + i * WF_LANE + WF_LANE / 2 + 4, class: 'tl-lanename' });
    t.textContent = trunc(l, 16);
    svg.append(t);
  });
  g.steps.forEach(function (s) {
    var li = lanes.indexOf(s.actor || WF_NO),
      c = rk.rank[s.ref.id],
      k = li + ':' + c,
      off = (slot[k] = (slot[k] || 0) + 1) - 1;
    at[s.ref.id] = { x: WF_LEFT + c * WF_COL + off * 10, y: 10 + li * WF_LANE + 14 + off * 6, li: li };
  });
  g.links.forEach(function (l) {
    var a = at[l.from.ref.id],
      b = at[l.to.ref.id],
      loop = rk.back.indexOf(l) >= 0;
    if (!a || !b) return;
    var x1 = a.x + WF_COL - 40,
      y1 = a.y + 23,
      x2 = b.x,
      y2 = b.y + 23;
    var d = loop
      ? 'M' +
        (a.x + 40) +
        ' ' +
        a.y +
        ' C' +
        (a.x + 40) +
        ' ' +
        (Math.min(a.y, b.y) - 30) +
        ' ' +
        (b.x + 60) +
        ' ' +
        (Math.min(a.y, b.y) - 30) +
        ' ' +
        (b.x + 60) +
        ' ' +
        b.y
      : 'M' + x1 + ' ' + y1 + ' C' + (x1 + 30) + ' ' + y1 + ' ' + (x2 - 30) + ' ' + y2 + ' ' + x2 + ' ' + y2;
    svg.append(
      svgEl('path', {
        d: d,
        class: 'wf-link' + (loop ? ' loop' : ''),
        'marker-end': 'url(#wfArrow)',
        'data-from': l.from.ref.id,
        'data-to': l.to.ref.id,
      }),
    );
  });
  g.steps.forEach(function (s) {
    var p = at[s.ref.id];
    svg.append(wfStep(rows, s, p.x, p.y, lanes, p.li), wfOut(rows, s, p.x + WF_COL - 40, p.y + 23));
  });
  return plFrame('Workflow', svg);
}
function workflowView(scope) {
  var rows = planEls(scope),
    key = scopeKey(scope),
    rc = viewRecipe(key, 'workflow'),
    g = wfGraph(rows),
    rk = wfRanks(g),
    lanes = wfLanes(g.steps, rc),
    ends = g.steps.filter(function (s) {
      return !g.links.some(function (l) {
        return l.from === s;
      });
    }),
    order = g.steps.slice().sort(function (a, b) {
      return rk.rank[a.ref.id] - rk.rank[b.ref.id];
    });
  return sec(
    'Workflow',
    h('p', {
      class: 'sowhat',
      text: !g.steps.length
        ? 'No steps yet. Draw an arrow from one note to the next.'
        : nOf(g.steps.length, 'step', 'steps') +
          ' in ' +
          nOf(lanes.length, 'lane', 'lanes') +
          '. Starts at ' +
          (rk.starts
            .map(function (s) {
              return s.title;
            })
            .join(', ') || 'a loop with no start') +
          '; ends at ' +
          (ends
            .map(function (s) {
              return s.title;
            })
            .join(', ') || 'no step') +
          '.' +
          (rk.back.length ? ' ' + nOf(rk.back.length, 'link loops', 'links loop') + ' back, dashed.' : ''),
    }),
    rk.starts.length > 1
      ? h('p', {
          class: 'xwarn',
          text:
            'More than one start: ' +
            rk.starts
              .map(function (s) {
                return s.title;
              })
              .join(', ') +
            '. Link them if one leads to the other.',
        })
      : null,
    wfSaying(rows),
    h('div', { class: 'row tl-ctl' }, wfAddLane(key, rc)),
    plSide(wfPicture(rows, g, rk, lanes), wfWait(rows, g, scope)),
    !g.steps.length
      ? null
      : tbl(
          ['Step', 'Done by', 'Next', 'Status'],
          order.map(function (s) {
            return h(
              'tr',
              { 'data-id': s.ref.id },
              td(s.title),
              td(s.actor || WF_NO),
              td(wfNexts(g, s, rk.back)),
              td(s.status || ''),
            );
          }),
        ),
  );
}
regPlanView('workflow', {
  label: 'Workflow',
  icon: 'flow',
  fit: function (rows) {
    return { ok: wfGraph(rows).links.length > 0 };
  },
  render: function (scope) {
    return workflowView(scope);
  },
});
