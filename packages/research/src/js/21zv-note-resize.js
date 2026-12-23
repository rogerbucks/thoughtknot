/* ---------- resizing a note changes what it holds (spec/36) ----------
 With contains links on, a note holds the notes and items whose middle sits inside it. Making it
 larger takes in what it now surrounds. Making it smaller lets go of what it held inside its old edges and no longer
 surrounds. What it lets go of stays on the page and in any other note that holds it, so nothing is binned. The new
 size and the links are one change with one Undo. While the edge is dragged, what will join or leave is outlined. */
var NRZ = { join: [], leave: [] };

function nrzMid(b, r) {
  var x = b.x + b.w / 2,
    y = b.y + b.h / 2;
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}
/* what a note at a new size takes in and lets go of: {join: boxes, leave: links} */
function nrzPlan(id, c, r, skip) {
  var me = boxOf(id, c);
  if (!me || me.kind !== 'note' || !ctnOn(me.o.topic)) return { join: [], leave: [] };
  var held = {},
    above = ctnAbove(id),
    join = [],
    leave = [];
  ctnStored(ctnIn(id)).forEach(function (l) {
    held[ctnPart(l)] = l;
  });
  allBoxes(id, c).forEach(function (b) {
    var k = b && b.o && b.o.id;
    if (!k || held[k] || above[k] || (skip && skip.indexOf(k) >= 0) || (b.kind !== 'note' && b.kind !== 'item')) return;
    if (nrzMid(b, r)) join.push(b);
  });
  Object.keys(held).forEach(function (k) {
    var b = boxOf(k, c);
    if (b && nrzMid(b, me) && !nrzMid(b, r)) leave.push(held[k]);
  });
  return { join: join, leave: leave, me: me };
}
/* the steps for the new size, as the canvas would write it (37) */
function nrzSizeData(b, r, edge) {
  r = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
  if (nkRoom(b.o)) return Object.assign({ x: r.x, y: r.y }, nkSize(b, r, edge));
  return { x: r.x, y: r.y, w: /[lr]/.test(edge) ? r.w : b.o.w || null, h: /[tb]/.test(edge) ? r.h : b.o.h || null };
}
/* the link steps a resize brings: what joins and what leaves */
function nrzLinkOps(id, c, r, skip) {
  var pl = nrzPlan(id, c, r, skip),
    ops = ctnLinkOps(pl.leave);
  /* a note that may not go in, such as one that holds this note, is left where it is */
  pl.join.forEach(function (b) {
    try {
      ops = ops.concat(ctnPutOps(b.o.id, id));
    } catch (e) {
      /* skipped */
    }
  });
  return ops;
}
/* on a page's own canvas the size is written by 22a: its steps carry the links too */
var nrzPageSize0 = cplSizeOps;
cplSizeOps = function (pid, b, c, r) {
  var ops = nrzPageSize0.apply(this, arguments);
  return b && b.kind === 'note' ? ops.concat(nrzLinkOps(b.o.id, c, r)) : ops;
};
var nrzResize0 = resizeTo;
resizeTo = function (id, c, r, edge) {
  var pl = nrzPlan(id, c, r);
  NRZ.join = [];
  NRZ.leave = [];
  if ((!pl.join.length && !pl.leave.length) || noteAway(id, c)) return nrzResize0.apply(this, arguments);
  var ops;
  try {
    ops = [opUpd('boardels', pl.me.o, nrzSizeData(pl.me, r, edge))].concat(nrzLinkOps(id, c, r));
  } catch (e) {
    return Promise.reject(e);
  }
  var label = 'Resize note';
  return gw.run(ops, label, { by: 'you', why: 'Resize to hold' }).then(function (log) {
    WS.last = { label: label, log: log };
    bev(
      'You resized a note: ' +
        [pl.join.length ? pl.join.length + ' joined' : '', pl.leave.length ? pl.leave.length + ' left' : '']
          .filter(Boolean)
          .join(', '),
    );
    return log;
  });
};

/* while an edge is dragged, outline what will join and what will leave */
var nrzPreview0 = previewFrames;
previewFrames = function (id, r, c) {
  var out = nrzPreview0.apply(this, arguments),
    b = boxOf(id, c),
    sized = !!b && (Math.round(r.w) !== Math.round(b.w) || Math.round(r.h) !== Math.round(b.h)),
    pl = S.dragging && sized ? nrzPlan(id, c, r) : { join: [], leave: [] };
  NRZ.join = pl.join;
  NRZ.leave = pl.leave
    .map(function (l) {
      return boxOf(ctnPart(l), c);
    })
    .filter(Boolean);
  return out;
};
var nrzGuides0 = drawGuides;
drawGuides = function (svg) {
  nrzGuides0.apply(this, arguments);
  var L = svg.querySelector('g.guides');
  if (!L) return;
  [
    [NRZ.join, 'gjoin', ''],
    [NRZ.leave, 'gleave', '6 4'],
  ].forEach(function (x) {
    x[0].forEach(function (b) {
      L.append(
        s('rect', {
          class: x[1],
          x: b.x - 4,
          y: b.y - 4,
          width: b.w + 8,
          height: b.h + 8,
          rx: 10,
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 2,
          'stroke-dasharray': x[2],
        }),
      );
    });
  });
};

if (window.__calls && window.__store)
  window.__nrz = {
    plan: function (id, r) {
      var pl = nrzPlan(id, MAIN, r);
      return {
        join: pl.join.map(function (b) {
          return b.o.id;
        }),
        leave: pl.leave.map(ctnPart),
      };
    },
    resize: function (id, r, edge) {
      return resizeTo(id, MAIN, r, edge || 'rb');
    },
  };
