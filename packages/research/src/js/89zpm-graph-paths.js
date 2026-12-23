/* ---------- Graph, ways through the links (spec/62): how one note reaches another, and a path a person walks ---------- */
/* the notes one link away: {id: [{id, l}]}. With arrows on, a link is only followed the way it points. */
function glNext(v, arrows) {
  var out = {},
    add = function (a, b, l) {
      (out[a] = out[a] || []).push({ id: b, l: l });
    };
  v.M.C.links.forEach(function (l) {
    var h_ = l.heads || {},
      free = !arrows || (!h_.to && !h_.from);
    if (free || h_.to) add(l.a, l.b, l);
    if (free || h_.from) add(l.b, l.a, l);
  });
  return out;
}
function glReach(next, from) {
  var d = {},
    todo = [from];
  d[from] = 0;
  for (var i = 0; i < todo.length; i++)
    (next[todo[i]] || []).forEach(function (x) {
      if (d[x.id] != null) return;
      d[x.id] = d[todo[i]] + 1;
      todo.push(x.id);
    });
  return d;
}
/* The two ends: the ones a person chose, or the best-linked note and the one furthest from it within six steps. */
function glEnds(v, next) {
  var by = v.M.G.of,
    a = glGet(v, 'wayFrom'),
    b = glGet(v, 'wayTo');
  if (!a || !by[a]) a = glCentre(v);
  if (!b || !by[b] || b === a) {
    var d = glReach(next, a),
      far = -1;
    b = '';
    glIds(v).forEach(function (id) {
      if (id === a) return;
      var n = d[id] == null || d[id] > 6 ? 0 : d[id];
      if (n > far) ((far = n), (b = id));
    });
  }
  return [a, b];
}
/* Every way from one note to another that visits no note twice, shortest first. {far, ways: [[{id, l}]], cut}.
   far is the least number of steps, or null. cut says the search stopped before it had tried everything. */
function glWays(v) {
  var next = glNext(v, glGet(v, 'wayArrows')),
    back = {},
    e = glEnds(v, next),
    out = { from: e[0], to: e[1], far: null, ways: [], cut: false };
  Object.keys(next).forEach(function (a) {
    next[a].forEach(function (x) {
      (back[x.id] = back[x.id] || []).push({ id: a });
    });
  });
  if (!e[0] || !e[1]) return out;
  var left = glReach(back, e[1]),
    far = left[e[0]];
  if (far == null || far > 6) return out;
  out.far = far;
  var most = Math.min(6, Math.max(far, Number(glGet(v, 'wayMost')) || 0)),
    seen = {},
    tries = 0,
    way = [{ id: e[0] }],
    walk = function (id, room) {
      if (id === e[1]) return out.ways.push(way.slice());
      seen[id] = 1;
      (next[id] || []).forEach(function (x) {
        if (seen[x.id] || left[x.id] == null || left[x.id] >= room) return;
        if (++tries > 20000) return (out.cut = true);
        way.push(x);
        walk(x.id, room - 1);
        way.pop();
      });
      delete seen[id];
    };
  walk(e[0], most);
  out.ways.sort(function (a, b) {
    return a.length - b.length;
  });
  return out;
}
function glNoteSelect(v, key, value, label, set) {
  var pick = h(
    'select',
    {
      'data-k': key,
      'aria-label': label,
      onchange: function () {
        set(pick.value);
      },
    },
    glIds(v).map(function (id) {
      return h('option', { value: id, text: trunc(v.M.C.by[id].name, 40) });
    }),
  );
  pick.value = value;
  return pick;
}
function glWayCtl(v) {
  var w = GL.way,
    many = h(
      'select',
      {
        'data-k': 'wayMost',
        'aria-label': 'Which ways',
        onchange: function () {
          glSet(v, 'wayMost', many.value);
        },
      },
      h('option', { value: '', text: 'Shortest ways' }),
      [2, 3, 4, 5, 6].map(function (n) {
        return h('option', { value: String(n), text: 'Up to ' + n + ' steps' });
      }),
    ),
    arrows = h('input', {
      type: 'checkbox',
      'data-k': 'wayArrows',
      onchange: function () {
        glSet(v, 'wayArrows', arrows.checked);
      },
    });
  many.value = glGet(v, 'wayMost') || '';
  arrows.checked = !!glGet(v, 'wayArrows');
  if (!w.from || !w.to) return [];
  return [
    h('label', { class: 'small' }, 'From ', glNoteSelect(v, 'wayFrom', w.from, 'From', function (id) { glEndsSet(v, id, w.to === id ? w.from : w.to); })),
    h('label', { class: 'small' }, 'to ', glNoteSelect(v, 'wayTo', w.to, 'To', function (id) { glEndsSet(v, w.from === id ? w.to : w.from, id); })),
    btn('Swap', function () {
      glEndsSet(v, w.to, w.from);
    }),
    many,
    h('label', { class: 'small chk' }, arrows, 'Follow the arrows'),
    h('span', { class: 'small', role: 'status', 'data-k': 'waySay', text: glWaySay(w) }),
  ]; // prettier-ignore
}
function glEndsSet(v, a, b) {
  setViewRecipe('page:' + v.pg.id, 'graph', { wayFrom: a, wayTo: b });
}
function glWaySay(w) {
  if (w.far == null) return 'No way between them in 6 steps.';
  return (
    nOf(w.far, 'step', 'steps') +
    ' at least. ' +
    nOf(w.ways.length, 'way', 'ways') +
    ' shown.' +
    (w.cut ? ' There are more ways than can be tried.' : '')
  );
}
/* the ways in words, each a row of names */
function glWayList(v) {
  var w = GL.way;
  if (!w.ways.length) return [];
  return [
    h(
      'div',
      { class: 'gl-under' },
      h('h4', { text: 'The ways in words' }),
      h(
        'ol',
        null,
        growList('way:' + v.pg.id, w.ways, function (way) {
          return h('li', {
            text: way
              .map(function (x, i) {
                if (!i) return v.M.C.by[x.id].name;
                /* the arrows show which way the link reads */
                var a = x.l.b === x.id ? ' \u2192 ' : ' \u2190 ';
                return a + (x.l.verb || 'linked to') + a + v.M.C.by[x.id].name;
              })
              .join(''),
          });
        }),
      ),
    ),
  ];
}
regLook('path', {
  label: 'Path between two',
  about: 'How one note reaches another, in 1 to 6 steps',
  words: 'path way route between reach reaches connects connection steps shortest how',
  sketch: glPic([[18, 50, 8], [58, 26], [58, 74], [100, 26], [100, 74], [142, 50, 8]], [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5]]), // prettier-ignore
  key: function (v) {
    GL.way = glWays(v);
    return [GL.way.from, GL.way.to, GL.way.ways.map(function (w) { return w.map(function (x) { return x.id; }); })]; // prettier-ignore
  },
  place: function (v, W) {
    var w = GL.way,
      cols = [],
      at = {},
      used = {};
    w.ways.forEach(function (way) {
      way.forEach(function (x, i) {
        if (x.l) used[x.l.k] = 1;
        if (at[x.id] == null) at[x.id] = i;
      });
    });
    /* the note a person asked for is always last */
    if (w.far != null) at[w.to] = Math.max.apply(null, Object.keys(at).map(function (id) { return at[id]; }).concat(w.far)); // prettier-ignore
    if (w.far == null && w.to) ((at[w.from] = 0), (at[w.to] = 1));
    Object.keys(at).forEach(function (id) {
      if (id !== w.to && w.far != null && at[id] === at[w.to]) at[id]--;
      (cols[at[id]] = cols[at[id]] || []).push(id);
    });
    var most = Math.max.apply(null, cols.map(function (c) { return (c || []).length; }).concat(1)), // prettier-ignore
      n = Math.max(1, cols.length),
      /* on a narrow screen the steps run down instead of across */
      down = n * 150 > W,
      wide = down ? Math.max(120, W / most) : Math.min(260, W / n),
      L = {
        W: Math.max(W, (down ? most : n) * wide),
        H: (down ? n : most) * 92 + 40,
        dots: {},
        used: used,
        down: down,
      };
    cols.forEach(function (c, i) {
      c.forEach(function (id, k) {
        var x = L.W / 2 + (down ? k - (c.length - 1) / 2 : i - (n - 1) / 2) * wide,
          y = down ? 34 + i * 92 : L.H / 2 + (k - (c.length - 1) / 2) * 92 - 12;
        L.dots[id] = [Math.round(x), Math.round(y)];
      });
    });
    L.H = glLoose(
      L,
      glIds(v).filter(function (id) {
        return !L.dots[id];
      }),
      W,
      L.H,
      'Not on the way',
    );
    return L;
  },
  line: function (v, L, l) {
    var sel = v.M.st.sel;
    if (L.used[l.k]) return Object.assign(glStraight(v, L, l), { cls: 'gl-way' });
    return sel && (l.a === sel || l.b === sel) ? Object.assign(glStraight(v, L, l), { cls: 'loop' }) : null;
  },
  back: glSays,
  ctl: glWayCtl,
  under: glWayList,
});

/* ---------- a walked path ---------- */
/* the walk so far. A note that has gone, or a link that was taken away, ends it there. */
function glWalk(v) {
  var next = glNext(v, false),
    was = glGet(v, 'walk') || [],
    out = [];
  was.some(function (id) {
    var last = out[out.length - 1];
    if (!v.M.G.of[id]) return true;
    if (last && !(next[last] || []).some(function (x) { return x.id === id; })) return true; // prettier-ignore
    out.push(id);
  });
  if (!out.length && glCentre(v)) out = [glCentre(v)];
  var end = out[out.length - 1],
    seen = {};
  return {
    ids: out,
    end: end,
    on: (next[end] || []).filter(function (x) {
      if (out.indexOf(x.id) >= 0 || seen[x.id]) return false;
      return (seen[x.id] = 1);
    }),
  };
}
function glWalkSet(v, ids) {
  glSet(v, 'walk', ids);
}
regLook('walk', {
  label: 'Walk a path',
  about: 'Go from note to note, one link at a time',
  words: 'walk walked path trail step follow journey next explore',
  sketch: glPic([[20, 26, 7], [62, 26, 7], [104, 26, 7], [140, 58], [104, 76], [66, 76]], [[0, 1], [1, 2], [2, 3], [2, 4], [2, 5]]), // prettier-ignore
  key: function (v) {
    GL.walk = glWalk(v);
    return [GL.walk.ids, GL.walk.on.map(function (x) { return x.id; })]; // prettier-ignore
  },
  place: function (v, W) {
    var w = GL.walk,
      n = Math.max(2, Math.floor((W - 20) / 150)),
      wide = (W - 20) / n,
      L = { W: W, H: 34, dots: {}, used: {}, no: [], says: [] };
    /* each row runs back the other way, so the next step is always beside the last one */
    w.ids.forEach(function (id, i) {
      var row = Math.floor(i / n),
        c = row % 2 ? n - 1 - (i % n) : i % n;
      L.dots[id] = [Math.round(10 + (c + 0.5) * wide), 46 + row * 96];
      L.H = 46 + row * 96 + 56;
      L.no.push([L.dots[id], i + 1]);
    });
    L.H = glLoose(L, w.on.map(function (x) { return x.id; }), W, L.H, 'One link further'); // prettier-ignore
    L.H = glLoose(
      L,
      glIds(v).filter(function (id) {
        return !L.dots[id];
      }),
      W,
      L.H,
      'Further away',
    );
    return L;
  },
  line: function (v, L, l) {
    var i = GL.walk.ids.indexOf(l.a),
      j = GL.walk.ids.indexOf(l.b),
      sel = v.M.st.sel;
    if (i >= 0 && j >= 0 && Math.abs(i - j) === 1) return Object.assign(glStraight(v, L, l), { cls: 'gl-way' });
    return sel && (l.a === sel || l.b === sel) ? Object.assign(glStraight(v, L, l), { cls: 'loop' }) : null;
  },
  back: function (v, L, svg) {
    glSays(v, L, svg);
    L.no.forEach(function (x) {
      svg.append(glSay(x[0][0] - 20, x[0][1] - 12, String(x[1])));
    });
  },
  ctl: function (v) {
    var w = GL.walk,
      sel = v.M.st.sel;
    if (!w.end) return [];
    return [
      h('span', { class: 'small', role: 'status', 'data-k': 'walkSay', text: nOf(w.ids.length, 'note', 'notes') + ' walked. You are at ' + trunc(v.M.C.by[w.end].name, 40) + '.' }),
      w.ids.length > 1 ? btn('Back one', function () { glWalkSet(v, w.ids.slice(0, -1)); }) : null,
      sel && sel !== w.ids[0] ? btn('Start at "' + trunc(v.M.C.by[sel].name, 30) + '"', function () { glWalkSet(v, [sel]); }) : null,
    ]; // prettier-ignore
  },
  under: function (v) {
    var w = GL.walk;
    if (!w.end) return [];
    return [
      h(
        'div',
        { class: 'gl-under' },
        h('h4', { text: w.on.length ? 'Where next?' : 'Nowhere new to go from here.' }),
        h(
          'ul',
          { class: 'gl-walk' },
          w.on.map(function (x) {
            var name = v.M.C.by[x.id].name,
              /* the link reads from its first note to its second */
              say =
                x.l.b === x.id
                  ? (x.l.verb || 'linked to') + ' ' + name
                  : name + ' ' + (x.l.verb || 'linked to') + ' this';
            return h(
              'li',
              null,
              h('button', {
                type: 'button',
                class: 'btn small',
                'data-k': 'go:' + x.id,
                text: say,
                onclick: function () {
                  glWalkSet(v, w.ids.concat(x.id));
                },
              }),
            );
          }),
        ),
      ),
    ];
  },
});
