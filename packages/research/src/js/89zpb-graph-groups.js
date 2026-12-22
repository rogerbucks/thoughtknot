/* ---------- Graph, groups a person arranges (spec/44).
   Groups come from the links, so they change as links change. A person can name a group and move an element to another
   one. Both are part of the page's Graph recipe, and no element or link changes. Each choice hangs on an element, not
   on a group, so it holds when the groups are worked out again. */

/* names: element -> the name of the group it is in. moved: element -> an element of the group it goes to. */
function grOwn(pid) {
  var r = viewRecipe('page:' + pid, 'graph');
  return { names: r.names || {}, moved: r.moved || {} };
}
function grOwnSave(pid, change) {
  return Promise.resolve(setViewRecipe('page:' + pid, 'graph', change));
}
/* the page's groups, with what the person arranged on top */
function grPageGroups(pg, C) {
  var G = graphGroups(C, grAlone(pg.id)),
    own = grOwn(pg.id),
    find = function (id) {
      return G.list.find(function (g) {
        return g.id === id;
      });
    };
  /* sections, columns and kinds are facts about the elements, so only groups made from links can be arranged */
  if (G.how !== 'links') return G;
  G.list.forEach(function (g) {
    g.hub = g.ids[0];
  });
  var take = function (x, to) {
    var was = find(G.of[x]);
    if (was === to) return;
    was.ids = was.ids.filter(function (y) {
      return y !== x;
    });
    to.ids.push(x);
    G.of[x] = to.id;
  };
  var movers = Object.keys(own.moved).filter(function (x) {
    return G.of[x] && G.of[own.moved[x]];
  });
  movers.forEach(function (x) {
    if (own.moved[x] !== x) return;
    var g = { id: 'own:' + x, name: 'Around ' + C.by[x].name, ids: [], lone: false };
    G.list.push(g);
    take(x, g);
  });
  movers.forEach(function (x) {
    var to = find(G.of[own.moved[x]]);
    if (own.moved[x] !== x && to && !to.lone) take(x, to);
  });
  G.list = G.list.filter(function (g) {
    return g.ids.length;
  });
  /* loose elements stay last */
  G.list.sort(function (a, b) {
    return (a.lone ? 1 : 0) - (b.lone ? 1 : 0);
  });
  G.list.forEach(function (g) {
    if (g.lone) return;
    /* a group is named after its best-linked element, so it takes another name when that element leaves */
    if (g.id === 'hub:' + g.hub && g.ids.indexOf(g.hub) < 0) g.name = 'Around ' + C.by[g.ids[0]].name;
    var named = g.ids.find(function (x) {
      return own.names[x];
    });
    g.auto = g.name;
    g.canName = true;
    if (named) g.name = own.names[named];
  });
  return G;
}
function grRename(v, g, name) {
  var pid = v.M.pg.id,
    was = grOwn(pid).names,
    names = Object.assign({}, was);
  name = trunc(String(name).trim().replace(/\s+/g, ' '), 60);
  g.ids.forEach(function (x) {
    delete names[x];
  });
  if (name && name !== g.auto) names[g.ids[0]] = name;
  if (JSON.stringify(names) === JSON.stringify(was)) return Promise.resolve();
  return grOwnSave(pid, { names: names }).then(function () {
    toastUndo(name ? 'Group renamed.' : 'The group has its own name back.', function () {
      return grOwnSave(pid, { names: was }).then(render);
    });
    render();
  });
}
/* to: an element of the group it goes to, itself for a new group, or '' to let the links decide */
function grMoveTo(v, id, to) {
  var pid = v.M.pg.id,
    was = grOwn(pid).moved,
    moved = Object.assign({}, was),
    old = grOwn(pid).names,
    names = Object.assign({}, old),
    left = v.M.by[v.M.G.of[id]].ids.find(function (x) {
      return x !== id;
    });
  delete moved[id];
  if (to) moved[id] = to;
  /* the name stays with the group the element leaves */
  if (names[id]) {
    if (left) names[left] = names[id];
    delete names[id];
  }
  return grOwnSave(pid, { moved: moved, names: names }).then(function () {
    toastUndo(
      to ? 'Moved to another group. Its links are the same.' : 'Its links decide its group again.',
      function () {
        return grOwnSave(pid, { moved: was, names: old }).then(render);
      },
    );
    render();
  });
}
/* the name of a group, edited in place */
function grNameField(v, g) {
  if (!g.canName) return null;
  var i = h('input', {
    'data-k': 'gname',
    maxlength: '60',
    placeholder: g.auto,
    onchange: function () {
      grRename(v, g, i.value).catch(handleErr);
    },
  });
  i.value = g.name === g.auto ? '' : g.name;
  return grHold(v, h('div', { class: 'gr-to' }, h('label', null, 'Name of this group', i)));
}
/* the group an element is in, as a choice */
function grGroupField(v, e) {
  var M = v.M,
    mine = M.by[M.G.of[e.id]],
    moved = grOwn(M.pg.id).moved[e.id];
  if (M.G.how !== 'links' || M.st.zoom === 'idea') return null;
  var list = M.G.list.filter(function (g) {
    return g.canName && g !== mine;
  });
  var pick = h(
    'select',
    {
      'data-k': 'ggroup',
      onchange: function () {
        var to = pick.value;
        if (to !== '-') grMoveTo(v, e.id, to === 'auto' ? '' : to).catch(handleErr);
      },
    },
    h('option', { value: '-', text: mine.name }),
    list.map(function (g) {
      return h('option', { value: g.ids[0], text: g.name });
    }),
    mine.ids.length > 1 || mine.lone ? h('option', { value: e.id, text: 'A new group' }) : null,
    moved ? h('option', { value: 'auto', text: 'Let its links decide' }) : null,
  );
  return pick.options.length > 1 ? h('label', { class: 'gr-in' }, 'Group', pick) : null;
}
/* a dot dropped on the empty part of another group moves there */
function grDropOn(v, id, e) {
  var M = v.M,
    t = document.elementsFromPoint(e.clientX, e.clientY).find(function (x) {
      return x.closest && x.closest('.gr-g');
    }),
    g = t && M.by[t.closest('.gr-g').getAttribute('data-k').slice(2)];
  if (!g || !g.canName || M.G.of[id] === g.id || M.G.how !== 'links') return;
  grMoveTo(v, id, g.ids[0]).catch(handleErr);
}
