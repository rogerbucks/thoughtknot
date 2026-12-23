/* ---------- Petri net (spec/61) ----------
   Events are places, drawn as circles, and hold tokens. Steps are bars. A step can run when every place before it has
   a token: it takes one from each and gives one to each place after it. A net always goes
   from a place to a bar and on to a place. So two steps in a row get a small place between them, and two events a
   small bar. The tokens at the start are kept on the notes. Trying it out is only a look, and is saved nowhere. */
var PN = { runs: {} };
function pnTokens(r) {
  var p = propOf(r.rec, ['tokens']),
    n = p ? Math.floor(Number(p.v)) : 0;
  return n > 0 ? n : 0;
}
/* {nodes: {id: {id, row, place, name}}, arcs: [{k, a, b, back}]} */
function pnNet(P) {
  var N = { nodes: {}, arcs: [], start: {} },
    entry = {},
    node = function (id, place, row, name) {
      return (N.nodes[id] = { id: id, place: place, row: row || null, name: row ? row.title : name });
    },
    arc = function (a, b, back) {
      N.arcs.push({ k: a + '>' + b, a: a, b: b, back: !!back });
    },
    loop = function (l) {
      return P.rk.back.indexOf(l) >= 0;
    };
  P.steps.forEach(function (r) {
    node(r.ref.id, efIs(r), r);
  });
  P.rk.starts.forEach(function (r) {
    if (efIs(r)) return;
    var id = 'in:' + r.ref.id;
    node(id, true, null, 'Before ' + r.title);
    arc(id, r.ref.id);
    entry[r.ref.id] = id;
  });
  P.links
    .filter(function (l) {
      return !loop(l);
    })
    .concat(P.links.filter(loop))
    .forEach(function (l, i) {
      var a = l.from.ref.id,
        b = l.to.ref.id,
        pa = N.nodes[a].place;
      if (pa !== N.nodes[b].place) {
        arc(a, b, loop(l));
        if (pa) entry[b] = entry[b] || a;
        return;
      }
      /* a step that is come back to waits in the place it was first started from */
      if (!pa && loop(l) && entry[b]) return arc(a, entry[b], true);
      var id = 'mid:' + i;
      node(id, !pa, null, pa ? 'Goes on to ' + l.to.title : 'Between ' + l.from.title + ' and ' + l.to.title);
      arc(a, id, loop(l) && !pa);
      arc(id, b, loop(l) && pa);
      if (!pa) entry[b] = entry[b] || id;
    });
  P.ends.forEach(function (r) {
    if (efIs(r)) return;
    var id = 'out:' + r.ref.id;
    node(id, true, null, 'After ' + r.title);
    arc(r.ref.id, id);
  });
  pnStart(P, N);
  return N;
}
/* the tokens at the start: those on the notes, or one in each place nothing leads to */
function pnStart(P, N) {
  var ids = Object.keys(N.nodes).filter(function (id) {
      return N.nodes[id].place;
    }),
    any = false;
  ids.forEach(function (id) {
    var r = N.nodes[id].row,
      n = r ? pnTokens(r) : 0;
    if (n) ((N.start[id] = n), (any = true));
  });
  if (any) return;
  var into = {};
  N.arcs.forEach(function (x) {
    if (!x.back) into[x.b] = 1;
  });
  ids.forEach(function (id) {
    if (!into[id]) N.start[id] = 1;
  });
}
function pnSides(N, id) {
  return {
    from: N.arcs.filter(function (x) {
      return x.b === id;
    }),
    to: N.arcs.filter(function (x) {
      return x.a === id;
    }),
  };
}
/* the bars that can run now */
function pnReady(N, marks) {
  return Object.keys(N.nodes).filter(function (id) {
    if (N.nodes[id].place) return false;
    var f = pnSides(N, id).from;
    return (
      f.length > 0 &&
      f.every(function (x) {
        return marks[x.a] > 0;
      })
    );
  });
}
function pnFire(N, marks, id) {
  var m = Object.assign({}, marks),
    e = pnSides(N, id);
  e.from.forEach(function (x) {
    m[x.a]--;
  });
  e.to.forEach(function (x) {
    m[x.b] = (m[x.b] || 0) + 1;
  });
  return m;
}
/* what a run belongs to: when the net or its tokens change, it starts again */
function pnPrint(N) {
  return JSON.stringify([Object.keys(N.nodes), N.arcs, N.start]);
}
function pnRun(P, N) {
  var print = pnPrint(N),
    run = PN.runs[P.key];
  if (!run || run.print !== print) run = PN.runs[P.key] = { print: print, marks: Object.assign({}, N.start), did: [] };
  return run;
}
