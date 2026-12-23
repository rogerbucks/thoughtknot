/* ---------- Graph, what it holds (spec/44) ----------
   What a page holds, how those elements link, and which of them belong together. Everything here is read from the page
   each time and never saved. The drawing is in 89zn. */

/* a page's own elements, each once: items, notes and, on a Kanban, its cards. What a person hid stays out. */
function pageContents(pid) {
  var pg = pageById(pid),
    seen = {},
    els = [];
  if (!pg) return { page: null, els: [], by: {}, links: [] };
  var take = function (coll, o, full, text, c, extra) {
    if (!o || seen[o.id]) return;
    var e = {
      id: o.id,
      coll: coll,
      full: full,
      name: grShort(full),
      text: trunc(text, 280),
      status: coll === 'items' ? o.status || 'not checked' : '',
      kind: extra.kind,
      stage: extra.stage || '',
      sec: c.id,
      rec: o,
    };
    seen[o.id] = e;
    els.push(e);
  };
  pageParts(pg).forEach(function (p) {
    if (p.c.kind === 'kanban') {
      var ex = tvDrawing();
      (ex ? tvKeep(ex, P) : P).forEach(function (r) {
        take('plans', r, r.action || '(no action)', r.why, p.c, { kind: 'to-do', stage: r.stage || 'Backlog' });
      });
      return;
    }
    p.items.forEach(function (i) {
      take('items', i, i.name, i.definition || i.note, p.c, { kind: kindName(i.kind) });
    });
    p.notes.forEach(function (n) {
      take('boardels', n, noteText(n), n.text, p.c, { kind: 'note' });
    });
  });
  /* two elements whose short names match keep their full ones */
  var times = {};
  els.forEach(function (e) {
    times[e.name] = (times[e.name] || 0) + 1;
  });
  els.forEach(function (e) {
    if (times[e.name] > 1) e.name = trunc(e.full, 60);
  });
  return { page: pg, els: els, by: seen, links: grLinks(seen) };
}
/* "Backup: how it works (draft)" reads as "Backup" under a dot; the card has the full name */
function grShort(t) {
  t = String(t || '').replace(/ \([^()]{1,60}\)$/, '');
  var i = t.indexOf(':');
  return i > 2 && i < 60 ? t.slice(0, i) : trunc(t, 60);
}
function grKey(a, b) {
  return a < b ? a + '|' + b : b + '|' + a;
}
/* Every link between two elements on the page, one per pair: relations, a canvas's own lines, and the items a note
   is about. two = each names the other. heads = the ends an arrow points to, as in linkHeads.
   flow = the ends that dots travel to, when a person asked for that on the link (89zzze). */
function grLinks(by) {
  var out = {},
    list = [];
  var link = function (from, to, verb, coll, rec) {
    if (!by[from] || !by[to] || from === to) return;
    var k = grKey(from, to),
      l = out[k],
      h = linkHeads(rec),
      f = linkFlow(rec) ? h : { from: false, to: false };
    if (l) {
      var turned = l.a !== from;
      l.flow = { from: l.flow.from || (turned ? f.to : f.from), to: l.flow.to || (turned ? f.from : f.to) };
      if (turned) l.two = true;
      l.heads = { from: l.heads.from || (turned ? h.to : h.from), to: l.heads.to || (turned ? h.from : h.to) };
      return;
    }
    l = out[k] = { k: k, a: from, b: to, verb: verb, two: false, heads: h, flow: f, coll: coll, id: rec.id };
    list.push(l);
  };
  R.forEach(function (r) {
    link(r.from, r.to, relLabel(r) || 'relates to', 'relations', r);
  });
  EL.forEach(function (e) {
    if (e.type === 'link') link(e.from, e.to, e.label || 'links to', 'boardels', e);
    else if (e.type === 'note')
      (e.itemIds || (e.itemId ? [e.itemId] : [])).forEach(function (x) {
        link(e.id, x, 'is about', 'boardels', e);
      });
  });
  return list;
}
function grDegree(links) {
  var d = {};
  links.forEach(function (l) {
    d[l.a] = (d[l.a] || 0) + 1;
    d[l.b] = (d[l.b] || 0) + 1;
  });
  return d;
}
/* Elements that link to each other more than chance would give. Each starts on its own, then the two groups
   that gain the most are joined, again and again (greedy modularity). The same page always gives the same groups. */
function grCommunities(ids, links) {
  var m = links.length,
    deg = grDegree(links),
    of = {},
    G = {},
    W = {};
  ids.forEach(function (id, n) {
    of[id] = n;
    G[n] = { n: n, ids: [id], d: deg[id] || 0 };
    W[n] = {};
  });
  links.forEach(function (l) {
    var a = of[l.a],
      b = of[l.b];
    W[a][b] = (W[a][b] || 0) + 1;
    W[b][a] = (W[b][a] || 0) + 1;
  });
  for (;;) {
    var best = null,
      gain = 1e-9;
    Object.keys(W).forEach(function (a) {
      Object.keys(W[a]).forEach(function (b) {
        if (+a >= +b) return;
        var g = W[a][b] / m - (G[a].d * G[b].d) / (2 * m * m);
        if (g > gain + 1e-12) {
          gain = g;
          best = [a, b];
        }
      });
    });
    if (!best) break;
    grJoin(G, W, best[0], best[1]);
  }
  return Object.keys(G).map(function (n) {
    return G[n].ids;
  });
}
function grJoin(G, W, a, b) {
  G[a].ids = G[a].ids.concat(G[b].ids);
  G[a].d += G[b].d;
  Object.keys(W[b]).forEach(function (c) {
    delete W[c][b];
    if (c === a) return;
    W[a][c] = (W[a][c] || 0) + W[b][c];
    W[c][a] = W[a][c];
  });
  delete W[b];
  delete G[b];
}
/* what to group by when few elements are linked: the page's sections, a Kanban's columns, or the kinds */
function grOther(C) {
  var count = function (f) {
    var s = {};
    C.els.forEach(function (e) {
      s[f(e)] = 1;
    });
    return Object.keys(s).length;
  };
  var bySec = function (e) {
      return e.sec;
    },
    byStage = function (e) {
      return e.stage || e.kind;
    },
    byKind = function (e) {
      return e.kind;
    };
  if (count(bySec) > 1) return { how: 'section', of: bySec, name: cName };
  if (
    C.els.some(function (e) {
      return e.stage;
    }) &&
    count(byStage) > 1
  )
    return { how: 'stage', of: byStage, name: String };
  if (count(byKind) > 1)
    return {
      how: 'kind',
      of: byKind,
      name: function (k) {
        return k.charAt(0).toUpperCase() + k.slice(1);
      },
    };
  return null;
}
var GR_LONE = 'lone';
/* The groups a page falls into. Mostly linked pages group by their links, and each group is named after its best-linked
   element. Other pages group by what they already have. Elements nothing links to sit in a group of their own, unless a
   person marked them as fine on their own (alone). */
function graphGroups(C, alone) {
  var deg = grDegree(C.links),
    out = [],
    of = {},
    off = {};
  (alone || []).forEach(function (id) {
    if (!deg[id]) off[id] = 1;
  });
  var els = C.els.filter(function (e) {
      return !off[e.id];
    }),
    linked = els.filter(function (e) {
      return deg[e.id];
    }),
    other = linked.length < els.length * 0.3 ? grOther({ els: els }) : null;
  var order = {};
  C.els.forEach(function (e, n) {
    order[e.id] = n;
  });
  var add = function (id, name, ids, lone) {
    ids.sort(function (a, b) {
      return (deg[b] || 0) - (deg[a] || 0) || order[a] - order[b];
    });
    out.push({ id: id, name: name, ids: ids, lone: !!lone });
    ids.forEach(function (x) {
      of[x] = id;
    });
  };
  if (other) {
    var box = {};
    els.forEach(function (e) {
      (box[other.of(e)] = box[other.of(e)] || []).push(e.id);
    });
    var keys = Object.keys(box);
    if (other.how === 'stage')
      keys.sort(function (a, b) {
        return STAGES.indexOf(a) - STAGES.indexOf(b);
      });
    keys.forEach(function (k) {
      add(other.how + ':' + k, other.name(k), box[k]);
    });
  } else {
    grCommunities(
      linked.map(function (e) {
        return e.id;
      }),
      C.links,
    ).forEach(function (ids) {
      add('', '', ids);
      var g = out[out.length - 1];
      g.id = 'hub:' + ids[0];
      g.name = 'Around ' + C.by[ids[0]].name;
      ids.forEach(function (x) {
        of[x] = g.id;
      });
    });
    var rest = els
      .filter(function (e) {
        return !deg[e.id];
      })
      .map(function (e) {
        return e.id;
      });
    if (rest.length) add(GR_LONE, 'Not connected yet', rest, true);
  }
  return { list: out, of: of, how: other ? other.how : 'links', deg: deg, alone: Object.keys(off) };
}
/* links between groups, merged into one highway per pair of groups */
function graphRoads(C, G) {
  var by = {},
    out = [];
  C.links.forEach(function (l) {
    var a = G.of[l.a],
      b = G.of[l.b];
    if (!a || !b || a === b) return;
    var k = grKey(a, b),
      r = by[k];
    if (!r) {
      r = by[k] = { k: k, a: a < b ? a : b, b: a < b ? b : a, links: [], to: {} };
      out.push(r);
    }
    r.links.push(l);
    if (l.heads.to) r.to[b] = 1;
    if (l.heads.from) r.to[a] = 1;
  });
  return out;
}
