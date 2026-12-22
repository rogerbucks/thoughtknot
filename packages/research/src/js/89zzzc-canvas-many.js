/* Canvas, one bar for several picked objects (spec/40). It says how many are picked and what can be done with them all.
   Everything acts at once and has one Undo. On a phone the sign stays, and its Tools button lists the same actions. */
Object.assign(ICONS, {
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  pageadd: 'M6 3h8l4 4v5M6 3v18h6M14 3v4h4M18 15v6M15 18h6',
  summary: 'M4 6h16M4 11h16M4 16h8M17 14l1 2.5l2.500 1l-2.500 1l-1 2.500l-1-2.500l-2.500-1l2.500-1z',
});

/* ---------- a new page with these ---------- */
/* What brings the picked things to canvas `to`. Notes and items get a place there and stay here: they are not copies.
   A picture lives on one canvas, so it is copied. Links between two placed things show by themselves. */
function cvPlaceOps(ids, c, to) {
  var bs = cvWithin(ids)
      .filter(function (id) {
        return !grpById(id);
      })
      .map(function (id) {
        return boxOf(id, c);
      })
      .filter(Boolean),
    out = { ops: [], placed: 0, copied: 0, left: 0 },
    least = function (k) {
      return Math.min.apply(
        null,
        bs.map(function (b) {
          return b[k];
        }),
      );
    },
    dx = 80 - least('x'),
    dy = 80 - least('y'),
    pic = {},
    here = {};
  bs.forEach(function (b) {
    var id = b.o.id,
      x = Math.round(b.x + dx),
      y = Math.round(b.y + dy);
    if (b.kind === 'note' || b.kind === 'item') {
      var l = b.kind === 'item' ? layOf(id, c) : null,
        size = l && l.w ? { w: l.w, h: l.h } : {},
        rec = { topic: T.id, item: id, container: to.cid, x: x, y: y, by: 'you' };
      out.ops.push(opNew('layout', T.id, lkey(id, to), Object.assign(rec, size)));
      here[id] = id;
      out.placed++;
    } else if (b.kind === 'image') {
      pic[id] = here[id] = uid();
      out.ops.push(elAdd(pic[id], cvCopyRec(b.o, to, x - (b.o.x || 0), y - (b.o.y || 0))));
      out.copied++;
    } else out.left++;
  });
  EL.forEach(function (e) {
    if (e.type !== 'link' || !here[e.from] || !here[e.to] || !(pic[e.from] || pic[e.to])) return;
    var o = Object.assign(copyBare(e), { container: to.cid, from: here[e.from], to: here[e.to], createdAt: now() });
    out.ops.push(elAdd(uid(), o));
  });
  return out;
}
/* the name of the group when one whole group is picked, or else where the things came from */
function cvPageName(ids, c) {
  var g = ids.length === 1 && grpById(ids[0]),
    pg = uiPage(),
    base = g ? g.label : 'From ' + (pg ? pg.name : cName(c.cid)),
    name = base,
    n = 2;
  while (
    PG.some(function (p) {
      return p.name === name;
    })
  )
    name = base + ' ' + n++;
  return name;
}
function cvNewPage(ids, c) {
  if (!canChange(T)) {
    toast('Only the person who shared this workspace can add to it.');
    return Promise.resolve();
  }
  var pid = uid(),
    cid = uid(),
    t = now(),
    name = cvPageName(ids, c),
    up = uiPage(),
    p = cvPlaceOps(ids, c, { cid: cid, filter: {} }),
    n = p.placed + p.copied;
  if (!n) {
    toast('Pick notes, items or pictures for the new page.');
    return Promise.resolve();
  }
  return elRun(
    function () {
      return [
        opNew('containers', T.id, cid, {
          topic: T.id,
          name: name + ' canvas',
          kind: 'board',
          filter: {},
          createdAt: t,
        }),
        opNew('pages', T.id, pid, {
          topic: T.id,
          name: name,
          parent: (up && up.parent) || '',
          at: t,
          containers: [cid],
          createdAt: t,
        }),
      ].concat(p.ops);
    },
    'New page with ' + cvBoxes(n),
    'Page "' +
      trunc(name, 40) +
      '" has ' +
      cvBoxes(n) +
      '. They are still on the page you came from.' +
      (p.copied ? ' Pictures are copies.' : '') +
      (p.left ? ' ' + cvBoxes(p.left) + ' left out.' : ''),
  )
    .then(function () {
      bev('You made page "' + name + '" with ' + cvBoxes(n));
      S.multi = [];
      S.sel = '';
      if (up) CV_PAGE_FROM[pid] = up.id;
      brOpenNew(pid, now());
    })
    .catch(handleErr);
}

/* Taking the new page back also goes back to the page it was made on. By id: the page each one came from. */
var CV_PAGE_FROM = {};
(function () {
  var undo = undoOps;
  undoOps = function (log) {
    var id = S.view === 'pages' && S.page,
      to = CV_PAGE_FROM[id],
      it = (log || []).some(function (op) {
        return [op.set, op.del, op.undo && op.undo.del].some(function (p) {
          return (
            String(p || '')
              .split('/')
              .pop() === id
          );
        });
      }),
      job = undo.apply(this, arguments);
    if (!to || !it) return job;
    return job.then(function (r) {
      if (S.page === id) openPage(to);
      return r;
    });
  };
})();

/* ---------- summarise ---------- */
/* One note beside the picked ones, made by Claude, linked to each of them, and not checked. */
function cvSummarise(ids, c) {
  var from = cvWithin(ids)
    .map(function (id) {
      var r = cvRec(id);
      return r ? (r.type === 'note' && String(r.text || '').trim() ? id : '') : itemById(id) ? 'item:' + id : '';
    })
    .filter(Boolean);
  if (!from.length) {
    toast('Pick notes or items with words to summarise.');
    return Promise.resolve();
  }
  toast('Claude is summarising ' + from.length + (from.length === 1 ? ' thing\u2026' : ' things\u2026'));
  return derCreate(from, 'p-clevel', c.cid)
    .then(function (id) {
      bev('You asked for a summary of ' + from.length + ' picked things');
      return cvArrived([id]).then(function () {
        S.multi = [];
        S.sel = id;
        render();
      });
    })
    .catch(handleErr);
}

/* ---------- group ---------- */
/* Groups at once and opens the name for typing. A group inside a group stays inside it. */
function cvGroup(ids, c) {
  var gid = uid(),
    pars = {},
    ops = [];
  ids.forEach(function (id) {
    var pg = parentGroup(id);
    pars[pg ? pg.id : ''] = pg || null;
  });
  var keys = Object.keys(pars),
    common = keys.length === 1 && pars[keys[0]];
  keys.forEach(function (k) {
    var pg = pars[k],
      rest =
        pg &&
        (pg.members || []).filter(function (m) {
          return ids.indexOf(m) < 0;
        });
    if (!pg) return;
    if (common) rest.push(gid);
    ops.push(rest.length ? opUpd('boardels', pg, { members: rest }) : elDel(pg));
  });
  return elRun(
    function () {
      var g = { topic: T.id, type: 'group', container: c.cid, label: 'Group', members: ids.slice() };
      return [elAdd(gid, Object.assign(g, { uid: S.me || '', createdAt: now() }))].concat(ops);
    },
    'Group ' + cvBoxes(ids.length),
    'Grouped ' + cvBoxes(ids.length) + '.',
  )
    .then(function () {
      bev('You grouped ' + cvBoxes(ids.length));
      S.multi = [];
      S.sel = gid;
      render();
      clearSoon(gid, c);
      uiEditSoon(gid, c);
    })
    .catch(handleErr);
}

/* ---------- link ---------- */
/* Links the picked things one to the next, in the order they were picked. Two that are linked already are left. */
function cvLinkMany(ids, c) {
  var list = cvWithin(ids).filter(function (id) {
      return !grpById(id);
    }),
    ops = [];
  list.slice(1).forEach(function (to, i) {
    var from = list[i],
      had = EL.some(function (e) {
        return e.type === 'link' && ((e.from === from && e.to === to) || (e.from === to && e.to === from));
      }),
      l = { topic: T.id, type: 'link', container: c.cid, from: from, to: to, label: '', by: 'you', createdAt: now() };
    if (!had) ops.push(elAdd(uid(), l));
  });
  if (!ops.length) {
    toast('These are linked already.');
    return Promise.resolve();
  }
  return elRun(
    function () {
      return ops;
    },
    'Link ' + cvBoxes(list.length),
    'Linked ' + cvBoxes(list.length) + ' in the order you picked them.',
  )
    .then(function () {
      bev('You linked ' + cvBoxes(list.length));
      render();
    })
    .catch(handleErr);
}
