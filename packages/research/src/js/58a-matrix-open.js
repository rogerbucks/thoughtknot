/* ---------- Matrix, with nothing to compare yet (spec/38) ----------
   The matrix always has two fields to show. Fields that compare things come first. Then come Effort and Value, two
   plain Low, Medium or High fields that any note can have, and every other field that can be an axis.
   A field gets its first value when a note is dropped on the matrix. */
var MX_BLANK = ['p:Effort', 'p:Value'],
  MX_LMH = ['Low', 'Medium', 'High'];

/* one field by its key, with or without values */
function mxField(rows, key) {
  var same = function (f) {
      return f.key.toLowerCase() === key.toLowerCase();
    },
    has = mxFields(rows).find(same);
  if (has) return has;
  if (key.indexOf('f:') === 0) return mxEmpty(rows).find(same) || null;
  if (key.indexOf('own:') === 0) {
    var o = MX_OWN.find(function (x) {
      return 'own:' + x[0] === key;
    });
    return o
      ? {
          key: key,
          label: o[1],
          levels: o[0] === 'owner' ? null : MX_LMH,
          get: function (r) {
            return (!o[2] || r.ref.c === o[2]) && r.rec[o[0]] != null ? r.rec[o[0]] : '';
          },
        }
      : null;
  }
  var name = key.slice(2);
  return {
    key: key,
    label: name,
    levels: MX_LMH,
    get: function (r) {
      return (r.rec.props || {})[name] != null ? r.rec.props[name] : '';
    },
  };
}
/* the fields of the kinds here that can be an axis, whether or not a thing has a value */
function mxEmpty(rows) {
  return mxTyped(rows)
    .filter(function (f) {
      return ['number', 'percent', 'select', 'bool'].indexOf(f.type) >= 0;
    })
    .map(function (f) {
      return {
        key: 'f:' + f.id,
        label: f.label,
        type: f.type,
        kinds: f.kinds,
        levels: f.levels,
        get: function (r) {
          return r.rec.f && r.rec.f[f.id] != null ? r.rec.f[f.id] : '';
        },
      };
    });
}
/* every axis on offer, best first; the chosen two always stay */
function mxOffer(rows, rc) {
  var out = mxAxes(rows, [rc.x, rc.y]),
    add = function (f) {
      if (
        f &&
        !out.some(function (a) {
          return a.key.toLowerCase() === f.key.toLowerCase();
        })
      )
        out.push(f);
    };
  [rc.x, rc.y]
    .filter(Boolean)
    .concat(MX_BLANK)
    .forEach(function (k) {
      add(mxField(rows, k));
    });
  mxFields(rows)
    .filter(function (f) {
      return (
        !CMP_SKIP.test(f.key) &&
        rows.some(function (r) {
          return mxAt(r, f) != null;
        })
      );
    })
    .forEach(add);
  mxEmpty(rows).forEach(add);
  return out;
}
/* what the picker says after a field's name */
function mxHint(rows, a, other) {
  if (mxShare(rows, a, other)) return '';
  return mxShare(rows, a, a) ? ' (nothing in common)' : ' (no values yet)';
}
/* a field of the person's own, shown at once */
function mxNewField(A, key) {
  return btn('New field', function () {
    openForm(
      'New field',
      [
        { id: 'name', label: 'Name', placeholder: 'Risk' },
        {
          id: 'at',
          label: 'Show it',
          type: 'select',
          options: [
            ['y', 'Up'],
            ['x', 'Across'],
          ],
          value: 'y',
        },
      ],
      'Add',
      function (v) {
        var name = String(v.name || '').trim();
        if (!name) throw new Error('Give the field a name.');
        var o = { x: A.X.key, y: A.Y.key };
        o[v.at] = 'p:' + name;
        setViewRecipe(key, 'matrix', o);
      },
    );
  });
}
/* where a dragged name would land: the two values there */
function mxOver(A) {
  return function (x, y, r) {
    var svg = document.querySelector('#view svg.mx'),
      p = svg && plPoint(svg, x, y);
    if (!p || p.x < 10 || p.x > MX_W || p.y < 10 || p.y > MX_H - 10) return null;
    var to = function (t) {
        return Math.max(0, Math.min(1, t));
      },
      vx = mxValue(to((p.x - MX_PAD) / (MX_W - 2 * MX_PAD)), A.sx, A.X, r.rec.kind),
      vy = mxValue(to((MX_H - MX_PAD - p.y) / (MX_H - 2 * MX_PAD)), A.sy, A.Y, r.rec.kind);
    return {
      el: svg.querySelector('.mx-frame'),
      say: A.X.label + ' ' + mxSaid(vx) + ', ' + A.Y.label + ' ' + mxSaid(vy),
      v: [
        { row: r, role: A.X.key, src: A.X.key, value: vx },
        { row: r, role: A.Y.key, src: A.Y.key, value: vy },
      ],
    };
  };
}
function mxDropped(r, hit) {
  plSet(hit.v, '"' + trunc(r.title, 40) + '" placed on the matrix');
}
/* the fields a comparison shows for one kind: those things share, or else the two on the matrix */
function cmpRows(things, rc) {
  var out = cmpFields(things);
  if (out.length >= 2 || !things.length) return out;
  var A = mxPair(mxOffer(things, rc), things, rc);
  [A.X, A.Y].forEach(function (f) {
    if (
      mxTakes(things[0], f) &&
      !out.some(function (o) {
        return o.key === f.key;
      })
    )
      out.push(f);
  });
  return out;
}
