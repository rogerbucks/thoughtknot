/* ---------- groups ---------- */
function groupsIn(c) {
  return EL.filter(function (e) {
    return e.type === 'group' && inC(e, c);
  });
}
function grpById(id) {
  return EL.find(function (e) {
    return e.id === id && e.type === 'group';
  });
}
function groupBox(g, c, d, ex, nomin) {
  d = d || 0;
  if (d > 6) return null;
  var bs = (g.members || [])
    .filter(function (id) {
      return id !== ex;
    })
    .map(function (id) {
      var sg = grpById(id);
      return sg ? groupBox(sg, c, d + 1, ex) : boxOf(id, c);
    })
    .filter(Boolean);
  if (!bs.length) return null;
  var x0 = Math.min.apply(
      null,
      bs.map(function (b) {
        return b.x;
      }),
    ),
    y0 = Math.min.apply(
      null,
      bs.map(function (b) {
        return b.y;
      }),
    ),
    x1 = Math.max.apply(
      null,
      bs.map(function (b) {
        return b.x + b.w;
      }),
    ),
    y1 = Math.max.apply(
      null,
      bs.map(function (b) {
        return b.y + b.h;
      }),
    );
  var w = x1 - x0 + 32,
    hh = y1 - y0 + 50;
  if (!nomin) {
    w = Math.max(w, g.minW || 0);
    hh = Math.max(hh, g.minH || 0);
  }
  return { x: x0 - 16, y: y0 - 34, w: w, h: hh, kind: 'group', o: g };
}
function groupSel(c) {
  openForm(
    'Group ' + S.multi.length + ' boxes',
    [{ id: 'label', label: 'Group name', placeholder: 'What do these have in common?' }],
    'Group',
    function (v) {
      if (!v.label) throw new Error('Name the group.');
      var m = S.multi.slice();
      S.multi = [];
      var gid = uid();
      var pars = {};
      m.forEach(function (id) {
        var pg = parentGroup(id);
        pars[pg ? pg.id : ''] = pg || null;
      });
      var keys = Object.keys(pars),
        common = keys.length === 1 && keys[0] ? pars[keys[0]] : null;
      var jobs = keys.filter(Boolean).map(function (k) {
        var pg = pars[k],
          rest = (pg.members || []).filter(function (x) {
            return m.indexOf(x) < 0;
          });
        if (common && pg.id === common.id) rest.push(gid);
        return rest.length ? patch('boardels', pg.id, { members: rest }) : del('boardels', pg.id);
      });
      return Promise.all(jobs)
        .then(function () {
          return put('boardels', gid, {
            topic: T.id,
            type: 'group',
            container: c.cid,
            label: v.label,
            members: m,
            uid: S.me || '',
            createdAt: now(),
          });
        })
        .then(function () {
          clearSoon(gid, c);
          bev(
            'You grouped ' +
              m.length +
              ' boxes as "' +
              v.label +
              '"' +
              (common ? ' inside "' + common.label + '"' : ''),
          );
        });
    },
  );
}
function groupForm(g) {
  var f = formEl([{ id: 'label', label: 'Group name', value: g.label }], 'Save', function (v) {
    if (!v.label) throw new Error('Name the group.');
    if (v.label !== g.label)
      return patch('boardels', g.id, { label: v.label }).then(function () {
        bev('You renamed a group to "' + v.label + '"');
      });
  });
  modal(
    'Group',
    h(
      'div',
      null,
      f,
      commentsUI(g.id, 'group "' + g.label + '"'),
      h(
        'div',
        { class: 'frow', style: 'margin-top:8px' },
        h('button', {
          class: 'btn small',
          type: 'button',
          onclick: function () {
            dlg.close();
            var pg = parentGroup(g.id);
            (pg
              ? patch('boardels', pg.id, {
                  members: (pg.members || [])
                    .filter(function (x) {
                      return x !== g.id;
                    })
                    .concat(g.members || []),
                })
              : Promise.resolve()
            )
              .then(function () {
                return del('boardels', g.id);
              })
              .then(function () {
                bev('You ungrouped "' + g.label + '"');
              })
              .catch(handleErr);
          },
          text: 'Ungroup (keeps the boxes)',
        }),
      ),
    ),
  );
}
function leaves(g, d) {
  d = d || 0;
  if (d > 6) return [];
  var out = [];
  (g.members || []).forEach(function (m) {
    var sg = grpById(m);
    if (sg) out = out.concat(leaves(sg, d + 1));
    else out.push(m);
  });
  return out;
}
function subGroups(g, d) {
  d = d || 0;
  if (d > 6) return [];
  var out = [];
  (g.members || []).forEach(function (m) {
    var sg = grpById(m);
    if (sg) out = [sg].concat(out, subGroups(sg, d + 1));
  });
  return out;
}
function parentGroup(id) {
  return EL.find(function (e) {
    return e.type === 'group' && (e.members || []).indexOf(id) >= 0;
  });
}
/* drop a box into the smallest group whose frame it lands in; drag it clear of its group to take it out */
function dropGroup(id, cx, cy, c) {
  var self = grpById(id),
    bad = {};
  if (self) {
    bad[id] = 1;
    subGroups(self).forEach(function (x) {
      bad[x.id] = 1;
    });
  }
  var cands = groupsIn(c)
    .filter(function (g) {
      return !bad[g.id] && (leaves(g).indexOf(id) < 0 || (g.members || []).indexOf(id) >= 0);
    })
    .map(function (g) {
      var b = groupBox(g, c, 0, id);
      return b && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h ? { g: g, a: b.w * b.h } : null;
    })
    .filter(Boolean)
    .sort(function (a, b) {
      return a.a - b.a;
    });
  return cands.length ? cands[0].g : null;
}
function regroup(id, cx, cy, c) {
  var self = grpById(id),
    to = dropGroup(id, cx, cy, c),
    from = parentGroup(id);
  if ((to && from && to.id === from.id) || (!to && !from)) return;
  var jobs = [],
    fromWas = from ? bare(from) : null,
    toWas = to ? (to.members || []).slice() : null,
    gone = false;
  if (from) {
    var fm = (from.members || []).filter(function (m) {
      return m !== id;
    });
    gone = !fm.length;
    jobs.push(fm.length ? patch('boardels', from.id, { members: fm }) : del('boardels', from.id));
  }
  if (to) jobs.push(patch('boardels', to.id, { members: (to.members || []).concat([id]) }));
  var what = self ? 'group "' + self.label + '"' : 'the box';
  Promise.all(jobs)
    .then(function () {
      bev(
        to
          ? 'You moved ' + (self ? 'group "' + self.label + '"' : 'a box') + ' into group "' + to.label + '"'
          : 'You took a box out of group "' + from.label + '"',
      );
      if (to) clearSoon(to.id, c);
      toastUndo(
        (to ? 'Moved ' + what + ' into "' + to.label + '"' : 'Took ' + what + ' out of "' + from.label + '"') +
          (gone ? '. The empty group "' + from.label + '" was removed' : '') +
          '.',
        function () {
          var u = [];
          if (from) u.push(put('boardels', from.id, fromWas));
          if (to) u.push(patch('boardels', to.id, { members: toWas }));
          return Promise.all(u);
        },
      );
    })
    .catch(handleErr);
}
/* a frame that grew must not sit on other boxes: push boxes that are not in it to just below it */
function clearSoon(gid, c) {
  setTimeout(function () {
    if (S.dragging) return;
    pick();
    var g = grpById(gid);
    if (g) clearOfFrame(gid, groupBox(g, c), c);
  }, 400);
}
function clearOfFrame(gid, f, c) {
  if (!f) return;
  var g = grpById(gid),
    mine = {};
  if (g)
    leaves(g).forEach(function (m) {
      mine[m] = 1;
    });
  var hit = boardBoxes(c).filter(function (b) {
    return !mine[b.o.id] && b.x < f.x + f.w && b.x + b.w > f.x && b.y < f.y + f.h && b.y + b.h > f.y;
  });
  if (!hit.length) return;
  var prev = hit.map(function (b) {
      return [b.o.id, b.kind, b.x, b.y];
    }),
    dy =
      f.y +
      f.h +
      16 -
      Math.min.apply(
        null,
        hit.map(function (b) {
          return b.y;
        }),
      );
  Promise.all(
    hit.map(function (b) {
      return moveBox(b.o.id, b.kind, b.x, b.y + dy, c);
    }),
  )
    .then(function () {
      toastUndo(
        'Moved ' + hit.length + ' box' + (hit.length > 1 ? 'es' : '') + ' clear of the group frame.',
        function () {
          return Promise.all(
            prev.map(function (p) {
              return moveBox(p[0], p[1], p[2], p[3], c);
            }),
          );
        },
      );
    })
    .catch(handleErr);
}
