/* The eraser (spec/14): it takes away only the part of a line it touches. A line rubbed in the middle becomes two. */
/* What is left of a line after a round eraser of radius r went straight from a to b: a list of lines. */
function inkCut(ps, a, b, r) {
  if (ps.length === 1) return inkSegDist(a, b, ps[0], ps[0]) <= r ? [] : [ps];
  var out = [],
    run = [];
  var next = function (p, keep) {
    if (keep) run.push(p);
    else if (run.length) {
      out.push(run);
      run = [];
    }
  };
  next(ps[0], inkSegDist(a, b, ps[0], ps[0]) > r);
  for (var i = 1; i < ps.length; i++) {
    var u = ps[i - 1],
      v = ps[i];
    /* a part of the line the eraser never came near is kept as it is */
    if (inkSegDist(a, b, u, v) > r) {
      next(v, true);
      continue;
    }
    var n = Math.max(1, Math.ceil(Math.hypot(v.x - u.x, v.y - u.y)));
    for (var k = 1; k <= n; k++) {
      var p = k === n ? v : { x: u.x + ((v.x - u.x) * k) / n, y: u.y + ((v.y - u.y) * k) / n };
      next(p, inkSegDist(a, b, p, p) > r);
    }
  }
  if (run.length) out.push(run);
  return out.filter(function (l) {
    return inkLen(l) >= 1;
  });
}
/* one rub, from the press to the lift: at(point) for every place, then done() saves it as one change with one Undo */
function inkRub(svg, c) {
  var left = {},
    was = null,
    trail = [],
    size = inkSize('eraser') / 2,
    ring = s('circle', { class: 'inkrub', r: size });
  svg.append(ring);
  return {
    at: function (q) {
      var a = was || q;
      was = q;
      trail.push(q);
      ring.setAttribute('cx', q.x);
      ring.setAttribute('cy', q.y);
      inksAll(c).forEach(function (e) {
        var r = size + inkWide(e) / 2,
          now_ = left[e.id] || [inkPts(e)],
          hit = now_.some(function (l) {
            return l.some(function (p, i) {
              return inkSegDist(a, q, p, l[i + 1] || p) <= r;
            });
          });
        if (!hit) return;
        left[e.id] = [].concat.apply(
          [],
          now_.map(function (l) {
            return inkCut(l, a, q, r);
          }),
        );
        var path = svg.querySelector('path.ink[data-id="' + e.id + '"]');
        if (path) inkTrace(path, left[e.id]);
      });
    },
    done: function () {
      ring.remove();
      var ids = Object.keys(left);
      if (!ids.length && !inkUnmarkOps(c, trail, size).length) {
        render();
        return Promise.resolve();
      }
      /* the saved change draws the canvas again; only a save that failed has to put the lines back */
      return inkRubbed(ids, left, c, trail, size).catch(function (er) {
        render();
        throw er;
      });
    },
  };
}
/* a stroke still being saved is saved first, so a change to it comes after */
function inkSaved(ids) {
  var wait = ids.filter(function (id) {
    return INK_WAIT[id];
  });
  return Promise.all(
    wait.map(function (id) {
      return INK_WAIT[id].p;
    }),
  ).then(function () {
    return wait.length ? cvArrived(wait) : null;
  });
}
function inkRubbed(ids, left, c, trail, size) {
  return inkSaved(ids).then(function () {
    var gone = ids.filter(function (id) {
      return !left[id].length;
    }).length;
    return elRun(
      function () {
        var ops = [];
        inksAll(c).forEach(function (e) {
          if (!left[e.id]) return;
          var parts = left[e.id].map(function (l) {
            return [].concat.apply(
              [],
              inkSimplify(l, 0.3).map(function (p) {
                return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
              }),
            );
          });
          if (!parts.length) {
            ops.push(elDel(e));
            return;
          }
          ops.push(opUpd('boardels', e, { pts: parts[0] }));
          parts.slice(1).forEach(function (pts) {
            ops.push(elAdd(uid(), Object.assign(copyBare(e), { pts: pts })));
          });
        });
        return ops.concat(inkUnmarkOps(c, trail, size));
      },
      'Erase ink',
      ids.length && gone === ids.length ? gone + ' stroke' + (gone > 1 ? 's' : '') + ' erased.' : 'Erased.',
    );
  });
}
