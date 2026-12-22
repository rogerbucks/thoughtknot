/* Canvas, flow on a link (spec/40): dots that travel along the line to its arrow. It is a way to show a link, off until
   the person asks. It says nothing new about the two ends, so it never changes the label, the direction or the status. */
var FLOW = { step: 22, ms: 900, many: 150, in: 5 };

/* true when a link shows flow. A link with no arrow has nowhere to flow to, so it stays still. */
function linkFlow(l) {
  var on = linkHeads(l);
  return !!(l && l.flow === true && (on.from || on.to));
}
/* The two halves of a line, each from its middle to its end. A straight line and one curve are cut exactly. Any other
   line is followed point by point. */
function flowHalves(d) {
  if (!/^M[^A-Z]*[LC][^A-Z]*$/i.test(d) || /[a-z]/.test(d.replace(/e-/g, ''))) return flowTraced(d);
  var n = (String(d).match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number),
    mid = function (p, q) {
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    },
    p = [n[0], n[1]],
    q = [n[n.length - 2], n[n.length - 1]];
  if (n.length === 4) return ['M' + mid(p, q) + ' L' + p, 'M' + mid(p, q) + ' L' + q];
  if (n.length !== 8) return flowTraced(d);
  var a = [n[2], n[3]],
    b = [n[4], n[5]],
    pa = mid(p, a),
    ab = mid(a, b),
    bq = mid(b, q),
    l = mid(pa, ab),
    r = mid(ab, bq),
    m = mid(l, r);
  return ['M' + m + ' C' + l + ' ' + pa + ' ' + p, 'M' + m + ' C' + r + ' ' + bq + ' ' + q];
}
function flowTraced(d) {
  var p = s('path', { d: d }),
    long = p.getTotalLength(),
    half = function (way) {
      var out = [];
      for (var i = 0; i <= 24; i++) {
        var q = p.getPointAtLength(long * (0.5 + (way * i) / 48));
        out.push(Math.round(q.x * 10) / 10 + ',' + Math.round(q.y * 10) / 10);
      }
      return 'M' + out.join(' L');
    };
  return long ? [half(-1), half(1)] : [];
}
/* The two ends of a line, a little further on, under the boxes it joins. A dot then slides out from one box and in
   under the other, and none blinks on or off at an edge. '' where the line has no plain last point. */
function flowBeyond(d) {
  var n = /[a-df-z]/.test(d) ? [] : (d.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number),
    k = n.length,
    on = function (x, y, fx, fy) {
      var far = Math.hypot(x - fx, y - fy);
      return far ? x + ((x - fx) / far) * FLOW.in + ' ' + (y + ((y - fy) / far) * FLOW.in) : '';
    };
  return k < 4 ? ['', ''] : [on(n[0], n[1], n[2], n[3]), on(n[k - 2], n[k - 1], n[k - 4], n[k - 3])];
}
/* The dots to lay over a line whose path is d, for heads as linkHeads gives them. With an arrow at both ends they leave
   a dot that rests in the middle, for each end. They are drawn for the eye only. */
function flowPaths(d, heads) {
  if (!heads.from && !heads.to) return [];
  var end = flowBeyond(d),
    more = function (path, e) {
      return e ? path + ' L' + e : path;
    },
    both = heads.from && heads.to ? flowHalves(d) : null,
    ways = both
      ? both.map(function (w, i) {
          return more(w, end[i]);
        })
      : [more(end[0] ? d.replace(/^M/, 'M' + end[0] + ' L') : d, end[1])],
    /* the clock sets where the dots are, so a redraw goes on from the same place and all links keep one beat */
    at = -(now() % FLOW.ms),
    draw = function (path, cls, style) {
      return s('path', {
        class: cls,
        d: path,
        fill: 'none',
        'aria-hidden': 'true',
        'pointer-events': 'none',
        style: style,
      });
    };
  var out = ways.map(function (w) {
    return draw(w, 'tkflow', 'animation-delay:' + at + 'ms');
  });
  if (both && both[0]) out.push(draw(both[0].split(/ [CL]/)[0] + ' h0.01', 'tkflow-mid', null));
  return out;
}

/* ---------- on the canvas ---------- */
/* the class travels with the line, so a link keeps its flow while a box is dragged */
var flowHeads = cvHeads,
  flowEdge = edgeEl;
cvHeads = function (l) {
  return flowHeads(l) + (linkFlow(l) ? ' hasflow' : '');
};
edgeEl = function (a, b, label, cls) {
  var g = flowEdge.apply(this, arguments);
  if (!/\bhasflow\b/.test(cls)) return g;
  var line = g.querySelector('path');
  line.after.apply(
    line,
    flowPaths(line.getAttribute('d'), { from: line.hasAttribute('marker-start'), to: line.hasAttribute('marker-end') }),
  );
  return g;
};
/* with very many in view the dots move 30 times a second in place of every frame, so a large canvas stays quick */
var flowBoard = boardSvg;
boardSvg = function () {
  var st = flowBoard.apply(this, arguments),
    svg = st.querySelector('svg.board');
  if (svg && svg.querySelectorAll('.tkflow').length > FLOW.many) svg.classList.add('tk-manyflow');
  return st;
};

/* ---------- on and off ---------- */
/* list: [{k, o}], the store and the record of each link */
function flowSet(list, on) {
  var todo = list.filter(function (x) {
    return (x.o.flow === true) !== on;
  });
  return elRun(
    function () {
      return patchOps(
        todo.map(function (x) {
          return { k: x.k, o: x.o, f: { flow: on } };
        }),
      );
    },
    on ? 'Show flow' : 'Stop flow',
    (on ? 'Flow shown on ' : 'Flow stopped on ') + (todo.length === 1 ? 'the link.' : todo.length + ' links.'),
  ).then(function (log) {
    if (todo.length) bev('You ' + (on ? 'showed' : 'stopped') + ' flow on ' + todo.length + ' of the links');
    return log;
  });
}
/* the button on a link's own bar; none where the link has no arrow. x is the link as the bar shows it. */
function flowBarAct(key, x, c) {
  var on = linkHeads(x.l);
  if (!on.from && !on.to) return [];
  var is = x.l.flow === true;
  return [
    {
      icon: 'lineflow',
      label: is ? 'Stop flow' : 'Show flow',
      run: function () {
        flowSet([{ k: x.k, o: x.l }], !is)
          .then(function () {
            cvLinkBar(key, c, { k: x.k, l: Object.assign({}, x.l, { flow: !is }) });
          })
          .catch(handleErr);
      },
    },
  ];
}
/* the links with an arrow that are drawn between the picked boxes */
function flowAmong(ids, c) {
  var has = {},
    svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]');
  cvWithin(ids).forEach(function (id) {
    has[id] = 1;
  });
  return (svg ? [].slice.call(svg.querySelectorAll('.bedge[data-id]')) : [])
    .map(function (g) {
      return cvLinkRec(g.getAttribute('data-id'));
    })
    .filter(function (x) {
      var on = x && linkHeads(x.l);
      return x && has[x.l.from] && has[x.l.to] && (on.from || on.to);
    })
    .map(function (x) {
      return { k: x.k, o: x.l };
    });
}
var flowMany = cvManyActs;
cvManyActs = function (ids, c) {
  var acts = flowMany.apply(this, arguments),
    links = flowAmong(ids, c);
  if (!links.length) return acts;
  var is = links.every(function (x) {
      return x.o.flow === true;
    }),
    at = acts.findIndex(function (a) {
      return a.id === 'link';
    });
  acts.splice(at + 1, 0, {
    id: 'lineflow',
    icon: 'lineflow',
    label: is ? 'Stop flow' : 'Show flow',
    run: function () {
      flowSet(links, !is).catch(handleErr);
    },
  });
  return acts;
};
ICONS.lineflow = 'M4 12h.01M9 12h.01M14 12h6M15 7l5 5l-5 5';

/* On a canvas, Undo also takes back the look and the arrow of a relation. No other change to a relation is a step. */
var flowStep = cvIsStep,
  FLOW_STEP = { flow: 1, arrow: 1, from: 1, to: 1, status: 1, updatedAt: 1 };
cvIsStep = function (ops) {
  if (flowStep.apply(this, arguments)) return true;
  if (CVU.off || !uiNew() || !T || !uiBoard() || writeSrc() !== 'you' || !(ops || []).length) return false;
  return ops.every(function (op) {
    var p = op.upd && binPathParts(op.upd),
      d = op.data || {};
    return (
      !!p &&
      p.c === 'relations' &&
      ('flow' in d || 'arrow' in d) &&
      Object.keys(d).every(function (k) {
        return FLOW_STEP[k];
      })
    );
  });
};

/* the menu of a link, which the keyboard opens too */
function flowMenu(on) {
  return {
    id: on ? 'link.flow' : 'link.still',
    group: 'a',
    label: on ? 'Show flow' : 'Stop flow',
    when: function (t) {
      var x = (t.kind === 'link' || t.kind === 'relation') && cvLinkRec((t.kind === 'link' ? 'l:' : 'r:') + t.id),
        h = x && linkHeads(x.l);
      return !!x && (h.from || h.to) && (x.l.flow === true) !== on;
    },
    run: function (t) {
      var x = cvLinkRec((t.kind === 'link' ? 'l:' : 'r:') + t.id);
      return x && flowSet([{ k: x.k, o: x.l }], on).catch(handleErr);
    },
  };
}
ctxAction(flowMenu(true));
ctxAction(flowMenu(false));

/* on or off and nothing else, and only when a person asks */
function flowCheck(c) {
  return function (o) {
    if (!('flow' in o)) return;
    if (o.flow != null && typeof o.flow !== 'boolean') throw IntegrityError('Flow on a link is on or off.');
    if (writeSrc() === 'ai' && !!o.flow !== !!(recNow(c, o.id) || {}).flow)
      throw IntegrityError('Only a person shows flow on a link.', 'trust');
  };
}
gw.schema('relations', flowCheck('relations'));
gw.schema('boardels', flowCheck('boardels'));
if (window.__calls && window.__store)
  window.__flow = {
    paths: function (d, h) {
      return flowPaths(d, h).map(function (p) {
        return p.getAttribute('d');
      });
    },
    ai: function (c, id, o) {
      return asSrc('ai', function () {
        return patch(c, id, o);
      });
    },
    set: function (c, id, o) {
      return patch(c, id, o);
    },
  };
