/* ---------- Tree: one kind of link, from the top down (spec/60) ---------- */
/* words where the first note sits under the second */
var GL_UNDER = /part of|belongs|^is a\b|kind of|type of|under|narrower|child|reports to|supports|is about|depends on/i;
function glVerbs(v) {
  var n = {};
  v.M.C.links.forEach(function (l) {
    n[l.verb] = (n[l.verb] || 0) + 1;
  });
  return Object.keys(n).sort(function (a, b) {
    return n[b] - n[a];
  });
}
/* the links a tree is made of; a note keeps the first one above it, and no link may close a loop */
function glTree(v) {
  var want = glGet(v, 'tree') || '',
    turn = !!glGet(v, 'treeTurn'),
    up = {},
    kids = {},
    used = {},
    verbs = glVerbs(v);
  if (verbs.indexOf(want) < 0) want = '';
  v.M.C.links.forEach(function (l) {
    if (want && l.verb !== want) return;
    var low = GL_UNDER.test(l.verb) !== turn ? l.a : l.b,
      top = low === l.a ? l.b : l.a;
    if (up[low]) return;
    for (var x = top; x; x = up[x]) if (x === low) return;
    up[low] = top;
    (kids[top] = kids[top] || []).push(low);
    used[l.k] = 1;
  });
  return { up: up, kids: kids, used: used, want: want, verbs: verbs };
}
regLook('tree', {
  label: 'Tree',
  about: 'What sits under what',
  words: 'tree hierarchy parent child family top down levels',
  sketch: glPic([[80, 16], [44, 48], [116, 48], [24, 82], [62, 82], [100, 82], [136, 82]], [[0, 1], [0, 2], [1, 3], [1, 4], [2, 5], [2, 6]]), // prettier-ignore
  key: function (v) {
    return [glGet(v, 'tree'), glGet(v, 'treeTurn'), v.M.C.links.map(function (l) {
      return l.verb;
    })]; // prettier-ignore
  },
  place: function (v, W) {
    var t = glTree(v),
      ids = glIds(v),
      L = { W: W, H: 0, dots: {}, used: t.used },
      x = 0,
      put_ = function (id, d) {
        var ks = (t.kids[id] || []).map(function (k) {
            return put_(k, d + 1);
          }),
          at = ks.length ? (ks[0] + ks[ks.length - 1]) / 2 : (x += 132) - 66;
        L.dots[id] = [at, 40 + d * 112];
        L.H = Math.max(L.H, 40 + d * 112 + 76);
        return at;
      };
    ids
      .filter(function (id) {
        return !t.up[id] && t.kids[id];
      })
      .forEach(function (id) {
        put_(id, 0);
        x += 24;
      });
    L.W = Math.max(W, x);
    Object.keys(L.dots).forEach(function (id) {
      L.dots[id][0] += (L.W - x) / 2;
    });
    L.H = glLoose(
      L,
      ids.filter(function (id) {
        return !L.dots[id];
      }),
      W,
      L.H,
      'Not in the tree',
    );
    return L;
  },
  line: function (v, L, l) {
    var on = v.M.st.sel && (l.a === v.M.st.sel || l.b === v.M.st.sel);
    if (!L.used[l.k]) return on ? Object.assign(glStraight(v, L, l), { cls: 'loop' }) : null;
    var p = L.dots[l.a],
      q = L.dots[l.b],
      m = (p[1] + q[1]) / 2 + (p[1] < q[1] ? 16 : -16);
    return { d: 'M' + p + ' C' + [p[0], m] + ' ' + [q[0], m] + ' ' + q, a: [p[0], m], b: [q[0], m] };
  },
  back: glSays,
  ctl: function (v, L) {
    var t = glTree(v),
      left = v.M.C.links.length - Object.keys(L.used).length,
      pick = h(
        'select',
        {
          'data-k': 'tree',
          onchange: function () {
            glSet(v, 'tree', pick.value);
          },
        },
        h('option', { value: '', text: 'Any link' }),
        t.verbs.map(function (x) {
          return h('option', { value: x, text: x });
        }),
      );
    pick.value = t.want;
    return [
      h('label', { class: 'small' }, 'Follow ', pick),
      btn('Turn it over', function () {
        glSet(v, 'treeTurn', !glGet(v, 'treeTurn'));
      }),
      left
        ? h('span', {
            class: 'small mute',
            text: nOf(left, 'other link is', 'other links are') + ' not in the tree. Press a note to see its own.',
          })
        : null,
    ];
  },
});
