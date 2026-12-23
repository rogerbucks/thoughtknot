/* ---------- Graph, highways and the card beside the map (spec/44) ---------- */
function grRoad(v, L, r, w, lines, marks, pan) {
  var M = v.M,
    st = M.st,
    mine = st.sel
      ? r.links.filter(function (l) {
          return l.a === st.sel || l.b === st.sel;
        }).length
      : 0,
    /* one that only carries suggestions lights up for them too */
    on =
      mine ||
      st.road === r.k ||
      r.sug.some(function (x) {
        return st.sel && (x.a === st.sel || x.b === st.sel);
      }),
    dim = M.keep && !on ? ' dim' : '',
    n = r.links.length,
    wide = n ? 5 + Math.min(6, n) * 4 : 3,
    in1 = r.to[w.p],
    in2 = r.to[w.q],
    P = in1 ? [w.s[0] + w.u[0] * 13, w.s[1] + w.u[1] * 13] : w.s,
    /* the arrow head takes the last stretch, so the band stops short of it */
    mid = in2 ? w.mid.replace(/[^ L]+$/, [w.e[0] + w.v[0] * 13, w.e[1] + w.v[1] * 13].join(',')) : w.mid;
  lines.append(
    s(
      'g',
      { class: 'gr-r' + dim + (on ? ' on' : '') + (n ? '' : ' hint') },
      s('path', { class: 'gr-hw', 'stroke-width': wide, d: 'M' + P + ' ' + mid }),
      in1 ? grHead(w.s, w.u, wide) : null,
      in2 ? grHead(w.e, w.v, wide) : null,
    ),
  );
  /* an opened highway shows its links in place of its count */
  if (pan && L.pan) {
    var x = L.one ? 8 : (L.W - L.pan.w) / 2;
    if (w.at[1] > L.pan.y - 20 && w.at[1] < L.pan.y + L.pan.h + 20 && w.at[0] > x - 40 && w.at[0] < x + L.pan.w + 20)
      return;
  }
  var more = r.sug.length,
    t = !n ? '' : mine ? mine + ' of ' + n : nOf(n, 'link', 'links'),
    plus = more ? '+' + more : '',
    /* read out as it is shown, then explained */
    said = [t, plus].filter(Boolean).join(' ') + (plus ? ', with ' + more + ' suggested' : mine ? ' links' : ''),
    half = (t.length + plus.length + (t && plus ? 1 : 0)) * 4 + 11,
    cx = Math.min(w.at[0], L.W - half - 3),
    cy = w.at[1],
    g = grBtn('gr-c' + (on ? ' on' : dim), 'r:' + r.k, grPair(M, w.p, w.q) + ': ' + said, function () {
      grPick(v, 'road', r.k);
    });
  g.setAttribute('aria-expanded', st.road === r.k ? 'true' : 'false');
  g.append(
    s('rect', { class: 'gr-hit', x: cx - half - 6, y: cy - 22, width: half * 2 + 12, height: 44 }),
    s('rect', { x: cx - half, y: cy - 14, width: half * 2, height: 28, rx: 14 }),
    s(
      'text',
      { x: cx, y: cy + 5, 'text-anchor': 'middle' },
      t + (t && plus ? ' ' : ''),
      plus ? s('tspan', { class: 'gr-plus' }, plus) : null,
    ),
  );
  marks.append(g);
}
function grPair(M, a, b) {
  return [a, b]
    .map(function (g) {
      return M.by[g].name.replace(/^Around /, '');
    })
    .join(' and ');
}
function grSay(M, l) {
  var a = M.C.by[l.a].name,
    b = M.C.by[l.b].name;
  return [
    h('span', { text: a }),
    h('i', {
      text: ' ' + l.verb + (l.heads.from && l.heads.to ? ', both ways, ' : l.heads.to ? ' ' : ', no direction, '),
    }),
    h('span', { text: b }),
  ];
}
function grGo(v, key, id, kids) {
  return h(
    'button',
    {
      type: 'button',
      class: 'gr-go',
      'data-k': key,
      onclick: function () {
        if (v.M.st.sel !== id) grPick(v, 'sel', id);
      },
    },
    kids,
  );
}
/* an opened highway: its links, one by one, in a gap made for them on the map */
function grPanel(v) {
  var M = v.M,
    r = M.road;
  return h(
    'div',
    { class: 'gr-pan', role: 'group', 'aria-label': 'Links on this highway' },
    h(
      'div',
      { class: 'gr-panh' },
      h('b', { text: grPair(M, r.a, r.b) }),
      h('button', {
        type: 'button',
        class: 'btn small ghost',
        'aria-label': 'Close this highway',
        text: '\u00d7',
        onclick: function () {
          grPick(v, 'road', r.k);
        },
      }),
    ),
    h(
      'ul',
      null,
      r.links.map(function (l, i) {
        return h('li', null, grGo(v, 'p:' + i, l.a, grSay(M, l)));
      }),
      r.sug.map(function (x, i) {
        return h('li', { class: 'gr-hinted' }, grGo(v, 'q:' + i, x.a, grSugSay(M, x)));
      }),
    ),
  );
}

/* ---------- the card ---------- */
function grCard(v) {
  var M = v.M,
    st = M.st;
  if (st.sel) return grCardEl(v, M.C.by[st.sel]);
  if (M.road) return grCardRoad(v);
  if (st.group) return (M.by[st.group].page ? grCardOther : grCardGroup)(v, M.by[st.group]);
  if (st.zoom === 'out' || st.zoom === 'all') return grCardFar(v);
  return grCardPage(v);
}
function grList(rows) {
  return h('ul', { class: 'gr-list' }, rows);
}
function grEdit(e) {
  if (e.coll === 'items') itemForm(e.rec.kind, e.rec);
  else if (e.coll === 'plans') planForm(e.rec);
  else noteForm(e.rec, 0, 0, { cid: e.rec.container || 'main', filter: {} });
}
function grCardEl(v, e) {
  var M = v.M,
    st = M.st,
    g = M.by[M.G.of[e.id]],
    near = [],
    far = [],
    away = [];
  M.C.links.forEach(function (l, i) {
    if (l.a !== e.id && l.b !== e.id) return;
    var o = l.a === e.id ? l.b : l.a;
    (M.G.of[o] === g.id ? near : far).push(
      h(
        'li',
        null,
        grGo(v, 'c:' + i, o, M.C.by[o].name),
        h('span', { class: 'small mute', text: l.verb }),
        grEditLink(v, l),
      ),
    );
  });
  R.forEach(function (r) {
    var o = r.from === e.id ? r.to : r.to === e.id ? r.from : '';
    if (!o || M.C.by[o] || !itemById(o)) return;
    away.push(
      h(
        'li',
        null,
        h('span', { text: grNameOf(M, o) }),
        h('span', { class: 'small mute', text: relLabel(r) || 'relates to' }),
        grEditLink(v, { coll: 'relations', id: r.id }),
      ),
    );
  });
  return [
    grMade(v),
    h('h3', { text: e.full }),
    h(
      'p',
      { class: 'small mute' },
      e.kind.charAt(0).toUpperCase() + e.kind.slice(1) + ', in ' + g.name + ' ',
      e.status ? pill(e.status) : null,
    ),
    e.text && e.text !== e.full ? h('p', { text: e.text }) : null,
    h(
      'div',
      { class: 'row' },
      btn('Edit', function () {
        grEdit(e);
      }),
      e.coll !== 'plans'
        ? btn(st.aim ? 'Cancel linking' : 'Link to\u2026', function () {
            grAim(st, st.aim ? '' : e.id);
            grShow(v);
            grFindFocus(v);
          })
        : null,
    ),
    st.aim === e.id ? grLinkTo(v, e) : null,
    grGroupField(v, e),
    near.length ? h('h4', { text: 'In the same group' }) : null,
    near.length ? grList(near) : null,
    far.length ? h('h4', { text: glLook(v) ? 'In other groups' : 'By highway' }) : null,
    far.length ? grList(far) : null,
    grSugSec(v, grSugOf(M, e.id)),
    away.length ? h('h4', { text: 'On other pages' }) : null,
    away.length ? grList(away) : null,
    near.length || far.length ? null : grLone(v, e, true),
  ];
}
function grCardRoad(v) {
  var M = v.M,
    r = M.road;
  return [
    h('h3', { text: grPair(M, r.a, r.b) }),
    h('p', { class: 'small mute', text: nOf(r.links.length, 'link', 'links') + ' on this highway' }),
    grList(
      r.links.map(function (l) {
        return grLinkRow(v, l);
      }),
    ),
    grSugSec(v, r.sug),
  ];
}
function grLinkRow(v, l) {
  return h('li', null, h('div', null, grSay(v.M, l)), grEditLink(v, l));
}
function grCardGroup(v, g) {
  var M = v.M;
  if (g.lone)
    return [
      h('h3', { text: g.name }),
      h('p', {
        text: g.sub
          ? 'No page holds these. Link one to a note, or place it on a page.'
          : 'Nothing on this page links to these yet. Each one is either a gap in your research, or fine on its own.',
      }),
    ].concat(
      g.ids.map(function (id) {
        return grLone(v, M.C.by[id]);
      }),
      grSugSec(v, grSugIn(M, g)),
    );
  var inside = M.C.links.filter(function (l) {
    return M.G.of[l.a] === g.id && M.G.of[l.b] === g.id;
  });
  return [
    h('h3', { text: g.name }),
    h('p', {
      class: 'small mute',
      text: nOf(g.ids.length, 'note', 'notes') + ', ' + nOf(inside.length, 'link', 'links') + ' between them',
    }),
    grNameField(v, g),
    grList(
      inside.map(function (l) {
        return grLinkRow(v, l);
      }),
    ),
    grSugSec(v, grSugIn(M, g)),
  ];
}
/* the page as a whole: how the groups were made, what was set aside, and the links that leave the page */
function grCardPage(v) {
  var M = v.M,
    out = pageSphere(M.pg),
    subs = kidsOf(M.pg.id),
    how = {
      links: 'Notes that link to each other sit in one group, named after the best-linked one.',
      section: 'Few of these notes are linked, so they are grouped by section.',
      stage: 'Few of these cards are linked, so they are grouped by column.',
      kind: 'Few of these notes are linked, so they are grouped by kind.',
    }[M.G.how];
  return [
    h('h3', { text: M.pg.name }),
    h('p', { text: how }),
    h('p', {
      class: 'small mute',
      text: glLook(v)
        ? 'Press a note to see what it touches. Drag one onto another to link them.'
        : 'Press a note to see what it touches. Press a highway to list its links.',
    }),
    grLookBtn(v),
    grSugSec(v, M.sug),
    M.G.alone.length ? grAside(v) : null,
    subs.length ? h('h3', { text: 'Sub-pages' }) : null,
    subs.length
      ? grList(
          subs.map(function (pg) {
            return h(
              'li',
              null,
              h('button', {
                type: 'button',
                class: 'gr-go',
                text: pg.name,
                onclick: function () {
                  openPage(pg.id);
                },
              }),
            );
          }),
        )
      : null,
    out.links.length ? h('h3', { text: 'Links out of this page' }) : null,
    out.links.length
      ? grList(
          out.links.map(function (l) {
            var w = out.where(l.to.id),
              sign = linkSign(l),
              arrow = ' ' + (sign === '\u2192' && !l.outward ? '\u2190' : sign) + ' ';
            return h(
              'li',
              null,
              itemLabel(l.from) + arrow + l.label + arrow + itemLabel(l.to),
              h('span', { class: 'small mute', text: w.length ? ' (on ' + w.join(', ') + ')' : ' (on no other page)' }),
            );
          }),
        )
      : null,
  ];
}
function grSetAlone(v, list, msg) {
  var pid = v.M.pg.id,
    was = grAlone(pid);
  return Promise.resolve(setViewRecipe('page:' + pid, 'graph', { alone: list })).then(function () {
    if (msg)
      toastUndo(msg, function () {
        return setViewRecipe('page:' + pid, 'graph', { alone: was });
      });
  });
}
function grAside(v) {
  var M = v.M;
  return h(
    'div',
    null,
    h('h3', { text: 'Fine on their own' }),
    grList(
      M.G.alone.map(function (id) {
        return h(
          'li',
          null,
          M.C.by[id].name,
          btn('Put back', function () {
            grSetAlone(
              v,
              grAlone(M.pg.id).filter(function (x) {
                return x !== id;
              }),
            );
          }),
        );
      }),
    ),
  );
}
