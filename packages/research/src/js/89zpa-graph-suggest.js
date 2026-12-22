/* ---------- Graph, links that are suggested (spec/44).
   A suggestion is a pair of items that nothing links yet, with the reason it is offered. The app works most of them out
   itself, from shared links and shared words (89c). Claude adds more only when a person asks. Nothing is linked until a
   person accepts. */
var GR_SUG = { key: '', list: [] };

/* the words around a shared word, as they stand in the item */
function grQuote(i, word) {
  var t = [i.definition, i.note, i.name]
      .map(function (x) {
        return String(x || '').replace(/\s+/g, ' ');
      })
      .find(function (x) {
        return x.toLowerCase().indexOf(word) >= 0;
      }),
    at = t ? t.toLowerCase().indexOf(word) : -1;
  if (at < 0) return '';
  var from = Math.max(0, t.lastIndexOf(' ', Math.max(0, at - 40)));
  return i.name + ': "' + (from ? '\u2026' : '') + trunc(t.slice(from).trim(), 100) + '"';
}
/* Every suggestion in the workspace. The app's own come best first, and each item keeps the two closest to it. */
function grSuggestAll() {
  var probes = probesOf(T).filter(function (p) {
      return p.type === 'bridge';
    }),
    rev = function (l) {
      return l
        .map(function (x) {
          return x.id + '.' + (x.rev || 0) + '.' + (x.updatedAt || '');
        })
        .join();
    },
    key = [T.id, rev(I), rev(R), JSON.stringify(probes)].join('|');
  if (GR_SUG.key === key) return GR_SUG.list;
  var out = [],
    times = {},
    tied = {};
  R.forEach(function (r) {
    tied[bridgeKey(r.from, r.to)] = 1;
  });
  probes.forEach(function (p) {
    var ids = p.key.slice(2).split('|');
    if (p.state !== 'new' || tied[p.key] || !itemById(ids[0]) || !itemById(ids[1])) return;
    out.push({
      key: p.key,
      a: ids[0],
      b: ids[1],
      why: p.why,
      sure: 'Claude\u2019s own judgement. Nobody has checked it.',
      from: 'Claude',
    });
  });
  bridgePairs().forEach(function (b) {
    var x = b.a.id,
      y = b.b.id;
    if (times[x] >= 2 || times[y] >= 2) return;
    times[x] = (times[x] || 0) + 1;
    times[y] = (times[y] || 0) + 1;
    out.push({
      key: b.key,
      a: x,
      b: y,
      why: b.why,
      sure: b.words ? 'A hint. It rests on shared words only.' : 'Fairly. They already share links.',
      evidence: b.words ? [grQuote(b.a, b.words[0]), grQuote(b.b, b.words[0])].filter(Boolean) : [],
      from: 'the app',
    });
  });
  GR_SUG = { key: key, list: out };
  return out;
}
/* adds to the drawing's model the suggestions whose two ends are shown, and a highway for each pair of groups */
function grSugModel(M) {
  var st = M.st,
    by = {};
  M.sug = st.quiet
    ? []
    : grInkFirst(grSuggestAll()).filter(function (s) {
        return M.G.of[s.a] && M.G.of[s.b];
      });
  M.roads.forEach(function (r) {
    r.sug = [];
    by[r.k] = r;
  });
  M.sug.forEach(function (s) {
    var a = M.G.of[s.a],
      b = M.G.of[s.b],
      k = grKey(a, b);
    if (a === b) {
      M.by[a].sug = (M.by[a].sug || 0) + 1;
      return;
    }
    /* close to one idea, only its own suggestions make a highway */
    if (st.zoom === 'idea' && s.a !== st.centre && s.b !== st.centre) return;
    if (!by[k]) {
      by[k] = { k: k, a: a < b ? a : b, b: a < b ? b : a, links: [], to: {}, sug: [] };
      M.roads.push(by[k]);
    }
    by[k].sug.push(s);
  });
  return M;
}
function grSugOf(M, id) {
  return M.sug.filter(function (s) {
    return s.a === id || s.b === id;
  });
}
function grSugKeep(M, keep, road) {
  (M.st.sel ? grSugOf(M, M.st.sel) : road ? road.sug : []).forEach(function (s) {
    keep[s.a] = keep[s.b] = 1;
  });
  return keep;
}

/* ---------- on the map ---------- */
/* dashed amber lines, for the element or the highway that is picked */
function grSugLines(v, L, way, at) {
  var M = v.M,
    st = M.st;
  if (L.blocks) return [];
  return M.sug
    .filter(function (s) {
      var a = M.G.of[s.a],
        b = M.G.of[s.b];
      return st.sel ? s.a === st.sel || s.b === st.sel : a !== b && st.road === grKey(a, b);
    })
    .map(function (x) {
      var a = M.G.of[x.a],
        b = M.G.of[x.b],
        p = L.dots[x.a],
        q = L.dots[x.b];
      if (a !== b)
        return way[grKey(a, b)] ? s('path', { class: 'gr-l gr-hint', d: grRoute(x, way[grKey(a, b)], M.G, at) }) : null;
      return p && q
        ? s('path', { class: 'gr-l gr-hint', d: 'M' + p + ' ' + grBend(p, q, L.dots[M.by[a].ids[0]]) })
        : null;
    })
    .filter(Boolean);
}

/* ---------- on the card ---------- */
function grSugAccept(v, x, why) {
  var id = uid(),
    st = v.M.st,
    sel = st.sel;
  return put('relations', id, {
    topic: T.id,
    from: x.a,
    to: x.b,
    label: 'relates to',
    status: 'my link',
    by: 'you',
    why: why || x.why,
    createdAt: now(),
  }).then(function () {
    st.sel = sel === x.b ? x.b : x.a;
    st.road = st.group = '';
    st.made = id;
    toastUndo('Linked. Saved as your own link.', function () {
      return del('relations', id);
    });
    render();
  });
}
function grSugDrop(x) {
  var was = probesOf(T).slice(),
    a = itemById(x.a),
    b = itemById(x.b),
    rest = was.filter(function (p) {
      return p.key !== x.key;
    });
  return saveProbes(
    rest.concat({
      type: 'bridge',
      key: x.key,
      text: a.name + ' \u2194 ' + b.name,
      why: x.why,
      state: 'dismissed',
      by: 'you',
    }),
  ).then(function () {
    toastUndo('Turned down. It will not be suggested again.', function () {
      return saveProbes(was).then(render);
    });
    render();
  });
}
/* one suggestion, on the card every screen uses (18b) */
function grSugCard(v, x) {
  var M = v.M;
  return linkSuggestion({
    a: grSugItem(M, x.a),
    b: grSugItem(M, x.b),
    whereA: 'In ' + M.by[M.G.of[x.a]].name,
    whereB: 'In ' + M.by[M.G.of[x.b]].name,
    key: x.key,
    why: x.why,
    sure: x.sure,
    evidence: x.evidence,
    about: 'A link suggested by ' + x.from,
    effect: x.ink
      ? grInkEffect(M, x)
      : 'the two are linked as "relates to", as your own link. You can then say more about it, and undo it.',
    acts: [
      {
        label: 'Accept',
        cls: 'primary',
        run: function (why) {
          return (x.ink ? grInkAccept : grSugAccept)(v, x, why);
        },
      },
      {
        label: 'Turn down',
        run: function (why) {
          return x.ink ? grInkDrop(v, x, why) : grSugDrop(x);
        },
      },
    ],
  });
}
/* a list of suggestions; a long one loads as it is scrolled */
function grSugSec(v, list) {
  if (!list.length) return null;
  return h(
    'div',
    { class: 'gr-sug' },
    h('h4', { text: 'Suggested links' }),
    grLazy(h('ul', { class: 'gr-list' }), list, function (x) {
      return h('li', { 'data-sug': x.key }, grSugCard(v, x));
    }),
  );
}
function grSugSay(M, x) {
  return [
    h('span', { text: M.C.by[x.a].name }),
    h('i', { text: ' may link to ' }),
    h('span', { text: M.C.by[x.b].name }),
    h('span', { class: 'gr-plus small', text: ' Suggested' }),
  ];
}
function grSugIn(M, g) {
  return M.sug.filter(function (s) {
    return M.G.of[s.a] === g.id || M.G.of[s.b] === g.id;
  });
}
/* the button that shows or hides them, with how many there are */
function grSugBtn(v) {
  var st = v.M.st,
    n = v.M.sug.length;
  return h('button', {
    type: 'button',
    class: 'btn small',
    'data-k': 'sug',
    'aria-pressed': st.quiet ? 'false' : 'true',
    text: 'Suggested links' + (st.quiet ? '' : ' ' + n),
    onclick: function () {
      st.quiet = !st.quiet;
      grShow(v);
    },
  });
}

/* ---------- ask Claude to look harder ---------- */
/* Claude reads the items shown, never one held back from Obsidian. It answers with pairs by number. */
function grLookPrompt(list) {
  var at = {};
  list.forEach(function (i, n) {
    at[i.id] = n;
  });
  var pair = function (a, b) {
    return at[a] == null || at[b] == null ? null : [at[a], at[b]];
  };
  return (
    'Find links that are missing in a piece of research. Workspace: ' +
    T.name +
    '.\nElements: ' +
    JSON.stringify(
      list.map(function (i, n) {
        return { n: n, kind: kindName(i.kind), name: i.name, says: trunc(i.definition || i.note || '', 300) };
      }),
    ) +
    '\nLinked already: ' +
    JSON.stringify(
      R.map(function (r) {
        var p = pair(r.from, r.to);
        return p && p.concat(r.label || '', linkArrow(r) || 'direction not stated');
      }).filter(Boolean),
    ) +
    '\nSuggested or turned down already, do not repeat: ' +
    JSON.stringify(
      probesOf(T)
        .filter(function (p) {
          return p.type === 'bridge';
        })
        .map(function (p) {
          return pair.apply(null, p.key.slice(2).split('|'));
        })
        .filter(Boolean),
    ) +
    sayBrief() +
    '\n' +
    LINK_RULE +
    '\nSuggest up to 10 pairs that a careful researcher would link. Begin with elements that have no link. Suggest none ' +
    'that only share a word. Each reason is one plain sentence on what the two have to do with each other, from what ' +
    'the elements say.\nReturn ONLY JSON: {"links":[{"a":0,"b":1,"why":""}]}'
  );
}
function grLookRead(got, list) {
  var seen = {};
  R.forEach(function (r) {
    seen[bridgeKey(r.from, r.to)] = 1;
  });
  probesOf(T).forEach(function (p) {
    if (p.key) seen[p.key] = 1;
  });
  return arr(got)
    .map(function (x) {
      var a = x && list[x.a],
        b = x && list[x.b],
        why = str(x && x.why).trim(),
        k = a && b && a !== b ? bridgeKey(a.id, b.id) : '';
      if (!k || !why || seen[k]) return null;
      seen[k] = 1;
      return { type: 'bridge', key: k, text: a.name + ' \u2194 ' + b.name, why: why, state: 'new', by: 'claude' };
    })
    .filter(Boolean)
    .slice(0, 10);
}
function grLook(v) {
  var list = v.M.C.els
    .filter(function (e) {
      return e.coll === 'items' && !shareBlocked(e.rec);
    })
    .map(function (e) {
      return e.rec;
    });
  if (list.length < 2) return Promise.reject(new Error('There are fewer than two items here to compare.'));
  return ask(grLookPrompt(list), { modelTier: 'complex', cache: false }).then(function (r) {
    var add = grLookRead(r.data && r.data.links, list);
    if (!add.length) {
      toast('Claude found no other links worth suggesting.');
      return;
    }
    return asSrc('ai', function () {
      return saveProbes(add.concat(probesOf(T)));
    }).then(function () {
      v.M.st.quiet = false;
      toast(nOf(add.length, 'more suggested link', 'more suggested links') + ', for you to check.');
      render();
    });
  });
}
function grLookBtn(v) {
  var b = btn('Ask Claude to look harder', function () {
    b.disabled = true;
    b.textContent = 'Looking\u2026';
    return grLook(v).finally(function () {
      b.disabled = false;
      b.textContent = 'Ask Claude to look harder';
    });
  });
  return b;
}
