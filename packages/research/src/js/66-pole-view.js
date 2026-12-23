/* ---------- Pole (spec/62) ----------
   A note marked as a goal is a pole that stays put. Every other note sits near the goals it is for, and away from
   those it is against. Which it is comes from its links: "supports" is for, and "works against" is against. */
var PO = {
  pick: {},
  goal: ['goal'],
  say: {
    1: ['supports', 'helps', 'contributes to', 'is for'],
    '-1': ['works against', 'contradicts', 'hinders', 'conflicts with', 'is against'],
  },
  w: 156,
  h: 44,
};
function poIsGoal(r) {
  var p = propOf(r.rec, PO.goal);
  if (p) return p.v === true || /^(yes|true|1)$/i.test(String(p.v).trim());
  return ['goal', 'intent', 'objective'].indexOf(String(r.kind).toLowerCase()) >= 0;
}
/* {rows, goals, of: {note: {goal: {say, ties}}}} */
function poRead(scope) {
  var M = { scope: scope, key: scopeKey(scope), rows: planEls(scope), goals: [], by: {}, of: {} };
  M.rows.forEach(function (r) {
    M.by[r.ref.id] = r;
    if (poIsGoal(r)) M.goals.push(r);
  });
  var add = function (from, to, say, tie) {
    var r = M.by[from],
      g = M.by[to];
    if (!r || !g || r === g || M.goals.indexOf(g) < 0) return;
    var o = (M.of[from] = M.of[from] || {}),
      t = (o[to] = o[to] || { say: say, ties: [] });
    t.ties.push(tie);
  };
  [1, -1].forEach(function (say) {
    var words = PO.say[say],
      link = function (k) {
        return function (x) {
          if (words.indexOf(String(x.label || '').toLowerCase()) >= 0) add(x.from, x.to, say, { k: k, o: x });
        };
      };
    R.forEach(link('rels'));
    EL.filter(function (e) {
      return e.type === 'link';
    }).forEach(link('els'));
    M.rows.forEach(function (r) {
      var p = propOf(r.rec, [words[0]]);
      listOf(p ? p.v : '').forEach(function (t) {
        var g =
          M.by[t] ||
          M.goals.find(function (x) {
            return x.title.toLowerCase() === t.toLowerCase();
          });
        if (g) add(r.ref.id, g.ref.id, say, { k: 'p', tok: t, src: p.src.slice(2) });
      });
    });
  });
  M.near = M.rows.filter(function (r) {
    return M.of[r.ref.id] && M.goals.indexOf(r) < 0;
  });
  M.wait = M.rows.filter(function (r) {
    return M.goals.indexOf(r) < 0 && !M.of[r.ref.id];
  });
  return M;
}
function poSay(M, r, g) {
  var t = (M.of[r.ref.id] || {})[g.ref.id];
  return t ? t.say : 0;
}
/* the changes that make a note for a goal (1), against it (-1) or neither (0) */
function poOps(M, r, g, say) {
  var t = (M.of[r.ref.id] || {})[g.ref.id],
    ops = [],
    props = null,
    own = function () {
      return (props = props || Object.assign({}, r.rec.props || {}));
    };
  ((t && t.ties) || []).forEach(function (x) {
    if (x.k !== 'p') ops = ops.concat(dropOps([{ k: x.k, o: x.o }].concat(gwDependents(COLL[x.k], x.o.id))));
    else {
      own()[x.src] = listOf(own()[x.src]).filter(function (v) {
        return v !== x.tok;
      });
    }
  });
  var a = r.ref.c,
    b = g.ref.c,
    word = say ? PO.say[say][0] : '',
    base = { topic: r.rec.topic, from: r.ref.id, to: g.ref.id, label: word, by: 'you', createdAt: now() };
  if (say && a === 'items' && b === 'items')
    ops.push(opNew('relations', r.rec.topic, uid(), Object.assign({ status: 'my link', note: '' }, base)));
  else if (say && a === 'boardels' && b === 'boardels' && (r.rec.container || 'main') === (g.rec.container || 'main'))
    ops.push(elAdd(uid(), Object.assign({ type: 'link', container: r.rec.container || 'main' }, base)));
  else if (say) own()[word] = listOf(own()[word]).concat(g.ref.id);
  if (props) ops.push(opUpd(a, r.rec, { props: props }));
  return ops;
}
function poSet(M, r, g, say) {
  if (r === g || poSay(M, r, g) === say) return;
  S.pvFocus = r.ref.id;
  Promise.resolve()
    .then(function () {
      return opsRun(
        poOps(M, r, g, say),
        wfTitle(r) + (say > 0 ? ' is for ' : say < 0 ? ' is against ' : ' is neither for nor against ') + wfTitle(g),
      );
    })
    .catch(handleErr);
}
function poGoal(M, r, on) {
  var p = propOf(r.rec, PO.goal);
  S.pvFocus = r.ref.id;
  plSet([{ row: r, role: 'goal', src: p ? p.src : 'p:goal', value: on }], wfTitle(r) + (on ? ' is a goal' : ' is no longer a goal')); // prettier-ignore
}
function poPick(M, id) {
  PO.pick[M.key] = PO.pick[M.key] === id ? '' : id;
  S.pvFocus = id;
  render();
}
document.addEventListener(
  'keydown',
  function (e) {
    if (e.key !== 'Escape' || dlg.open || !document.querySelector('#view .po-card')) return;
    e.preventDefault();
    e.stopPropagation();
    PO.pick = {};
    render();
  },
  true,
);

/* ---------- where things go ---------- */
/* {W, H, at: {id: [x, y]}}. A note is pulled to each goal it is for and pushed from each it is against. Then notes
   move apart until every name has room, and off the goals. */
function poPlace(M) {
  var W = mpSize().w,
    n = M.goals.length,
    H = Math.max(n < 3 ? 380 : 460, 180 + M.near.length * 26),
    C = [W / 2, H / 2],
    rx = Math.max(100, W / 2 - PO.w / 2 - 14),
    ry = H / 2 - PO.h / 2 - 14,
    at = {},
    side = n === 2 && W > 620 ? Math.PI : -Math.PI / 2;
  M.goals.forEach(function (g, i) {
    var t = side + (i / n) * 2 * Math.PI;
    at[g.ref.id] = [C[0] + rx * Math.cos(t), C[1] + ry * Math.sin(t)];
  });
  var F = { X: [], Y: [] };
  /* with one goal or two, every line would lie on the one between them, so the notes fan out to its sides */
  var flat = n === 2 && side === Math.PI,
    fan = function (i) {
      if (n > 2) return 0;
      if (!flat) return (i % 2 ? 1 : -1) * Math.min(150, W / 2 - 80);
      return (i - (M.near.length - 1) / 2) * Math.min(56, (H - 60) / M.near.length);
    };
  M.near.forEach(function (r, i) {
    var ties = M.of[r.ref.id],
      ids = Object.keys(ties),
      x = 0,
      y = 0;
    ids.forEach(function (id) {
      var k = ties[id].say > 0 ? 0.6 : -0.5;
      x += (at[id][0] - C[0]) * k;
      y += (at[id][1] - C[1]) * k;
    });
    F.X.push(C[0] + x / ids.length + (flat ? 0 : fan(i)));
    F.Y.push(C[1] + y / ids.length + (flat ? fan(i) : 0));
  });
  for (var t = 0; t < 12; t++) {
    glApart(F, 142, 40);
    var hit = false;
    F.X.forEach(function (x, i) {
      M.goals.forEach(function (g) {
        var p = at[g.ref.id],
          oy = PO.h / 2 + 26 - Math.abs(F.Y[i] - p[1]);
        if (Math.abs(x - p[0]) >= PO.w / 2 + 72 || oy <= 0) return;
        hit = true;
        F.Y[i] += p[1] > C[1] + 1 || (Math.abs(p[1] - C[1]) <= 1 && i % 2) ? -oy : oy;
      });
    });
    if (!hit) break;
  }
  M.near.forEach(function (r, i) {
    at[r.ref.id] = [F.X[i], F.Y[i]];
  });
  /* the drawing grows to hold what moved out */
  var ids = Object.keys(at),
    lo = [0, 0],
    hi = [W, H];
  ids.forEach(function (id) {
    lo = [Math.min(lo[0], at[id][0] - 82), Math.min(lo[1], at[id][1] - 30)];
    hi = [Math.max(hi[0], at[id][0] + 82), Math.max(hi[1], at[id][1] + 30)];
  });
  ids.forEach(function (id) {
    at[id] = [Math.round(at[id][0] - lo[0]), Math.round(at[id][1] - lo[1])];
  });
  return { W: Math.round(hi[0] - lo[0]), H: Math.round(hi[1] - lo[1]), at: at };
}
