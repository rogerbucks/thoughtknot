/* ---------- the table map (spec/55) ----------
 Tables are boxes and link columns are lines. Each table stands as many links away as it is from the list's start. A
 press on a neighbour follows the link to it, so a column can be picked by walking the map. */
var TLM = { w: 150, h: 44, gx: 56, gy: 16 };

/* the links between tables: [{a, b, col}], a holds the link column */
function tlMapLinks(tables) {
  var out = [];
  tables.forEach(function (t) {
    tblCols(t).forEach(function (c) {
      if (c.to && tables.indexOf(c.to) >= 0) out.push({ a: t, b: c.to, col: c });
    });
  });
  return out;
}
/* columns of tables: the start, then its neighbours, then theirs */
function tlMapRanks(start, links) {
  var ranks = [[start]],
    seen = {};
  seen[start] = 1;
  for (var i = 0; i < ranks.length; i++) {
    var next = [];
    ranks[i].forEach(function (t) {
      links.forEach(function (l) {
        var o = l.a === t ? l.b : l.b === t ? l.a : '';
        if (o && !seen[o]) {
          seen[o] = 1;
          next.push(o);
        }
      });
    });
    if (next.length) ranks.push(next);
  }
  return ranks;
}
function tlMap(ll, path, go) {
  if (!ll.fromTable) return null;
  var links = tlMapLinks(tlTables()),
    ranks = tlMapRanks(ll.fromTable, links),
    at = {},
    on = {},
    here = tlPlace(ll, path).table,
    most = Math.max.apply(
      null,
      ranks.map(function (r) {
        return r.length;
      }),
    );
  if (ranks.length < 2) return null;
  path.forEach(function (s, i) {
    if (s.rel) return;
    on[s.back ? s.of + s.back : tlPlace(ll, path.slice(0, i)).table + s.col] = 1;
  });
  ranks.forEach(function (r, i) {
    r.forEach(function (t, j) {
      at[t] = {
        x: 4 + i * (TLM.w + TLM.gx),
        y: 4 + (j + (most - r.length) / 2) * (TLM.h + TLM.gy),
      };
    });
  });
  var W = ranks.length * (TLM.w + TLM.gx) - TLM.gx + 8,
    H = most * (TLM.h + TLM.gy) - TLM.gy + 8,
    lines = links
      .filter(function (l) {
        return at[l.a] && at[l.b] && l.a !== l.b;
      })
      .map(function (l) {
        var a = at[l.a],
          b = at[l.b],
          y1 = a.y + TLM.h / 2,
          y2 = b.y + TLM.h / 2,
          d;
        if (a.x === b.x) d = 'M' + (a.x + TLM.w) + ' ' + y1 + 'h16V' + y2 + 'h-16';
        else {
          var x1 = a.x < b.x ? a.x + TLM.w : a.x,
            x2 = a.x < b.x ? b.x : b.x + TLM.w;
          d = 'M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2;
        }
        return s('path', { class: 'tlLine' + (on[l.a + l.col.id] ? ' on' : ''), d: d });
      });
  /* the way from the table reached so far to another one, when one link joins them */
  var way = function (t) {
    if (path.length >= TLP.max || !here) return null;
    var w = tlWays({ table: here }).find(function (x) {
      return x.table === t && !x.rel;
    });
    return w ? w.step : null;
  };
  return scrolls(
    h(
      'div',
      { class: 'tlMapBox' },
      h(
        'div',
        { class: 'tlMap', style: 'width:' + W + 'px;height:' + H + 'px' },
        s('svg', { width: W, height: H, 'aria-hidden': 'true' }, lines),
        Object.keys(at).map(function (t) {
          var step = way(t),
            ok = t === here || step;
          return h('button', {
            type: 'button',
            class: 'tlTable' + (t === here ? ' here' : ''),
            style: 'left:' + at[t].x + 'px;top:' + at[t].y + 'px;width:' + TLM.w + 'px;height:' + TLM.h + 'px',
            'aria-current': t === here ? 'true' : null,
            'aria-disabled': ok ? null : 'true',
            title: t === here ? 'You are here' : step ? 'Follow the link to ' + tlTableName(t) : 'No single link leads here from ' + tlTableName(here),
            text: tlTableName(t),
            onclick: function () {
              if (step && t !== here) go(path.concat([step]));
            },
          });
        }),
      ),
    ),
    'Table map',
  );
}
