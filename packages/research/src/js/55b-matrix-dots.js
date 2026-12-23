/* ---------- Matrix view, part 3: the dots, and moving them (spec/38) ----------
   Things at the same spot share one dot with a count. A drag changes only the axis it clearly moved along, so a
   small slip changes nothing. */
var MX_NEAR = 20,
  MX_SLIP = 10;
function mxAt(r, fd) {
  var v = fd.get(r);
  return v === '' ? null : mxNum(v, fd);
}
function mxShare(rows, a, b) {
  return rows.filter(function (r) {
    return mxAt(r, a) != null && mxAt(r, b) != null;
  }).length;
}
function mxByKey(axes, key) {
  return axes.find(function (a) {
    return a.key === key;
  });
}
/* the chosen two fields; for one not chosen, the first field that shares things with the other */
function mxPair(axes, rows, rc) {
  var X = mxByKey(axes, rc.x),
    Y = mxByKey(axes, rc.y),
    mate = function (a) {
      var rest = axes.filter(function (b) {
        return b !== a;
      });
      return (
        rest.find(function (b) {
          return mxShare(rows, a, b) >= 2;
        }) || rest[0]
      );
    };
  if (Y === X) Y = null;
  if (!X && !Y)
    X =
      axes.find(function (a) {
        return mxShare(rows, a, mate(a)) >= 2;
      }) || axes[0];
  return { X: X || mate(Y), Y: Y || mate(X) };
}
/* can this thing have the field at all? A typed field belongs to some kinds only. */
function mxTakes(r, fd) {
  if (fd.kinds) return r.ref.c === 'items' && !!fd.kinds[r.rec.kind];
  if (fd.key.indexOf('p:') === 0) return true;
  if (fd.key === 'own:impact') return r.ref.c === 'items';
  return fd.key === 'own:pri' ? r.ref.c === 'plans' : fd.key === 'own:owner';
}
/* where a thing sits: 0 to 1 along each axis, and the point in the picture */
function mxSpot(r, A) {
  var tx = (mxAt(r, A.X) - A.sx.lo) / (A.sx.hi - A.sx.lo),
    ty = (mxAt(r, A.Y) - A.sy.lo) / (A.sy.hi - A.sy.lo);
  return {
    r: r,
    tx: tx,
    ty: ty,
    px: MX_PAD + tx * (MX_W - 2 * MX_PAD),
    py: MX_H - MX_PAD - ty * (MX_H - 2 * MX_PAD),
  };
}
/* things closer than a dot's width share one dot; a thing being moved by keys leads its dot */
function mxDots(rows, A) {
  var piles = [],
    taken = [];
  rows
    .map(function (r) {
      return mxSpot(r, A);
    })
    .sort(function (a, b) {
      return (b.r.ref.id === S.mxLead) - (a.r.ref.id === S.mxLead);
    })
    .forEach(function (s) {
      var pile = piles.find(function (p) {
        return Math.hypot(p[0].px - s.px, p[0].py - s.py) < MX_NEAR;
      });
      if (pile) pile.push(s);
      else piles.push([s]);
    });
  piles.forEach(function (p) {
    taken.push([p[0].px - 8, p[0].py - 8, 16, 16]);
  });
  return piles.map(function (p) {
    return mxDot(p, A, p.length > 1 ? 1 : mxLabelAt(p[0], mxPileName(p), taken));
  });
}
function mxPileName(p) {
  return p.length > 1 ? nOf(p.length, 'thing', 'things') : trunc(p[0].r.title, 26);
}
/* room for a name on the right, or else on the left; with neither, the name shows on hover and in the table */
function mxLabelAt(s, text, taken) {
  var w = text.length * 6.6,
    clash = function (b) {
      return taken.some(function (t) {
        return b[0] < t[0] + t[2] && t[0] < b[0] + b[2] && b[1] < t[1] + t[3] && t[1] < b[1] + b[3];
      });
    },
    right = [s.px + 13, s.py - 6, w, 12],
    left = [s.px - 13 - w, s.py - 6, w, 12];
  if (!clash(right)) return (taken.push(right), 1);
  if (left[0] > MX_PAD && !clash(left)) return (taken.push(left), -1);
  return 0;
}
function mxSaid(v) {
  return v === true ? 'Yes' : v === false ? 'No' : String(v);
}
function mxDot(pile, A, side) {
  var s = pile[0],
    r = s.r,
    many = pile.length > 1,
    place = A.X.label + ' ' + mxSaid(A.X.get(r)) + ', ' + A.Y.label + ' ' + mxSaid(A.Y.get(r)),
    name = mxPileName(pile),
    g = svgEl('g', {
      class: 'mx-card' + (many ? ' mx-pile' : ''),
      tabindex: '0',
      role: 'button',
      'data-id': r.ref.id,
      'data-n': String(pile.length),
      'data-x': String(A.X.get(r)),
      'data-y': String(A.Y.get(r)),
      'aria-label': many
        ? name + ' near ' + place + '. Open the list.'
        : r.title + ': ' + place + '. Arrow keys change them; Enter types them.',
    }),
    t = svgEl('text', {
      x: s.px + (side < 0 ? -13 : 13),
      y: s.py + 4,
      class: 'tl-label',
      'text-anchor': side < 0 ? 'end' : 'start',
    }),
    tip = svgEl('title', {});
  tip.textContent = many
    ? pile
        .map(function (p) {
          return p.r.title;
        })
        .join('\n')
    : r.title + '\n' + place;
  t.textContent = side && !many ? name : '';
  g.append(
    tip,
    svgEl('circle', { cx: s.px, cy: s.py, r: 18, class: 'mx-hit' }),
    svgEl('circle', { cx: s.px, cy: s.py, r: many ? 11 : 7, class: 'mx-dot' }),
    t,
  );
  if (many) {
    var n = svgEl('text', { x: s.px, y: s.py + 4, class: 'mx-count', 'text-anchor': 'middle' });
    n.textContent = pile.length;
    g.append(n);
  }
  mxPress(g, pile, A, t);
  return g;
}
/* open, move by keys, and move by dragging */
function mxPress(g, pile, A, text) {
  var s = pile[0],
    r = s.r,
    dragged = false,
    open = function () {
      if (pile.length > 1) mxPileList(pile, A);
      else mxEdit(r, A);
    };
  g.addEventListener('focus', function () {
    S.pvFocus = r.ref.id;
  });
  if (S.pvFocus === r.ref.id)
    setTimeout(function () {
      if (g.isConnected) g.focus({ preventScroll: true });
    }, 0);
  g.addEventListener('click', function () {
    if (!dragged) open();
    dragged = false;
  });
  g.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') return (e.preventDefault(), open());
    if (pile.length > 1 && S.mxLead !== r.ref.id) return;
    var step = function (sc) {
        return sc.words ? 1 / Math.max(1, sc.hi - sc.lo) : 0.1;
      },
      m = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!m) return;
    e.preventDefault();
    S.mxLead = r.ref.id;
    mxSave(mxMoved(s, A, m[0] * step(A.sx), m[1] * step(A.sy)), r);
  });
  g.addEventListener('pointerdown', function () {
    dragged = false;
  });
  if (pile.length === 1)
    mxDrag(g, function (dx, dy, done) {
      dragged = true;
      var ch = mxMoved(s, A, dx / (MX_W - 2 * MX_PAD), -dy / (MX_H - 2 * MX_PAD));
      if (done) return mxSave(ch, r);
      text.textContent = ch.length
        ? ch
            .map(function (c) {
              return c.label + ' ' + mxSaid(c.value);
            })
            .join(', ')
        : trunc(r.title, 26);
    });
}
/* the changes a move makes; an axis that did not move is not touched */
function mxMoved(s, A, mx, my) {
  return [
    [A.X, A.sx, s.tx, mx],
    [A.Y, A.sy, s.ty, my],
  ]
    .filter(function (a) {
      return a[3];
    })
    .map(function (a) {
      var v = mxValue(Math.max(0, Math.min(1, a[2] + a[3])), a[1], a[0], s.r.rec.kind);
      return { row: s.r, role: a[0].key, src: a[0].key, label: a[0].label, value: v, was: a[0].get(s.r) };
    })
    .filter(function (c) {
      return String(c.value) !== String(c.was);
    });
}
function mxSave(ch, r) {
  if (ch.length) setRoles(ch, '"' + trunc(r.title, 40) + '" moved on the matrix').catch(handleErr);
}
/* A drag in screen pixels, scaled to the drawing. An axis counts once the pointer went a clear way along it.
   The wobble of a move along the other axis does not count. Escape, or a lost pointer, changes nothing. */
function mxDrag(g, tell) {
  g.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    var svg = g.ownerSVGElement,
      k = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width || 1,
      along = function (ev) {
        var dx = (ev.clientX - e.clientX) / k,
          dy = (ev.clientY - e.clientY) / k,
          ax = Math.abs(dx),
          ay = Math.abs(dy);
        return [ax >= MX_SLIP && ax > ay * 0.3 ? dx : 0, ay >= MX_SLIP && ay > ax * 0.3 ? dy : 0];
      },
      last = [0, 0];
    g.setPointerCapture(e.pointerId);
    var move = function (ev) {
      last = along(ev);
      g.classList.add('mx-moving');
      g.setAttribute('transform', 'translate(' + last[0] + ',' + last[1] + ')');
      if (last[0] || last[1]) tell(last[0], last[1], false);
    };
    var stop = function () {
      g.removeEventListener('pointermove', move);
      g.removeEventListener('pointerup', up);
      g.removeEventListener('pointercancel', drop);
      document.removeEventListener('keydown', esc, true);
      g.classList.remove('mx-moving');
      g.removeAttribute('transform');
    };
    var up = function (ev) {
      last = along(ev);
      stop();
      if (last[0] || last[1]) tell(last[0], last[1], true);
    };
    var drop = function () {
      stop();
      tell(0, 0, false);
    };
    var esc = function (ev) {
      if (!g.isConnected) return stop();
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      drop();
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', up);
    g.addEventListener('pointercancel', drop);
    document.addEventListener('keydown', esc, true);
  });
}
