/* Browse (spec/41): what the workspace holds, and what is on this canvas already. The panel itself is 89zc. */
var BR = { open: null, q: '', shut: {}, kids: {}, from: null, drag: null, pick: null };

/* ---------- what there is ---------- */
/* the first line of a note, without its formatting marks */
function brLine(text) {
  var l = String(text || '')
    .split('\n')
    .map(function (x) {
      return x
        .replace(/[*_`~]/g, '')
        .replace(/^[#>\s-]+/, '')
        .trim();
    })
    .find(Boolean);
  return trunc(l || 'Empty note', 90);
}
/* where each element sits: id -> {cid: canvases, page: pages in their order}. Built once for each drawing. */
function brWhere() {
  var pagesOf = {},
    out = {};
  PG.forEach(function (p) {
    (p.containers || []).forEach(function (cid) {
      (pagesOf[cid] = pagesOf[cid] || []).push(p.id);
    });
  });
  var put = function (id, cid) {
    var w = (out[id] = out[id] || { cid: {}, page: [] });
    w.cid[cid] = 1;
    (pagesOf[cid] || []).forEach(function (pid) {
      if (w.page.indexOf(pid) < 0) w.page.push(pid);
    });
  };
  var notes = {};
  EL.forEach(function (e) {
    if (e.type !== 'note') return;
    notes[e.id] = e.container || 'main';
    put(e.id, notes[e.id]);
  });
  LY.forEach(function (l) {
    put(l.item, l.container || 'main');
  });
  I.forEach(function (i) {
    if (i.fromNote && notes[i.fromNote]) put(i.id, notes[i.fromNote]);
  });
  return out;
}
/* one element as the panel shows it */
function brEl(o, where) {
  var note = o.type === 'note',
    w = where[o.id] || { cid: {}, page: [] };
  return {
    id: o.id,
    o: o,
    note: note,
    name: note ? brLine(o.text) : nameCode(o),
    ref: note ? '' : o.ref || '',
    where: w,
    words: (note ? o.text : [o.name, o.code, o.ref, o.owner, o.note].join(' ')) || '',
  };
}
/* every element, in groups: notes, then each kind the workspace uses */
function brGroups(where) {
  var by = {},
    out = [];
  EL.forEach(function (e) {
    if (e.type === 'note') (by.note = by.note || []).push(brEl(e, where));
  });
  I.forEach(function (i) {
    var k = kindIds().indexOf(i.kind) < 0 ? 'other' : i.kind;
    (by['k:' + k] = by['k:' + k] || []).push(brEl(i, where));
  });
  [['note', 'Notes']]
    .concat(
      KINDS.map(function (k) {
        return ['k:' + k[0], k[1]];
      }),
      [['k:other', 'Other items']],
    )
    .forEach(function (g) {
      if (by[g[0]]) out.push({ id: g[0], label: g[1], els: by[g[0]] });
    });
  return out;
}
/* what sits inside what (spec/36): id -> its parts in order, and part -> parent. Built once for each drawing. */
function brParts() {
  var all = {},
    out = { kids: {}, parent: {} };
  I.concat(
    EL.filter(function (e) {
      return e.type === 'note';
    }),
  ).forEach(function (o) {
    all[o.id] = o;
  });
  Object.keys(all).forEach(function (id) {
    var up = all[id].parent;
    if (!up || !all[up]) return;
    out.parent[id] = up;
    (out.kids[up] = out.kids[up] || []).push(all[id]);
  });
  Object.keys(out.kids).forEach(function (id) {
    out.kids[id].sort(function (a, b) {
      return (a.at || 0) - (b.at || 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  });
  return out;
}
/* every word typed must be somewhere in the text */
function brHit(q, text) {
  var t = String(text).toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every(function (w) {
      return t.indexOf(w) >= 0;
    });
}
/* where it is, in a few words */
function brPlaces(w) {
  var names = w.page.map(function (pid) {
    return (pageById(pid) || {}).name || '';
  });
  return names.length ? 'On ' + names.join(', ') : 'Not on a page';
}

/* ---------- the canvas things are added to ---------- */
/* The canvas on screen. A page shown as a document or an outline gives its first canvas. */
function brTarget() {
  var bd = uiBoard();
  if (bd) return bd.c;
  var pg = uiPage(),
    c =
      pg &&
      (pg.containers || []).map(cById).find(function (x) {
        return x && x.kind === 'board';
      });
  return c ? { cid: c.id, filter: c.filter || {} } : null;
}
/* the ids of everything on a canvas */
function brHere(c) {
  var here = {};
  if (!c) return here;
  itemsIn(c).forEach(function (i) {
    here[i.id] = 1;
  });
  EL.forEach(function (e) {
    if (noteOn(e, c)) here[e.id] = 1;
  });
  return here;
}
/* the middle of the part of the canvas that can be seen: on a phone the panel covers the lower part */
function brMiddle(v) {
  var m = cvMiddle(v),
    side = document.getElementById('tkSide');
  if (side && uiPhone()) m.y = (v.wrap.getBoundingClientRect().top + side.getBoundingClientRect().top) / 2;
  return m;
}
function brSize(id) {
  var n = cvRec(id);
  return n && n.type === 'note' ? { w: noteW(n), h: noteBoxH(n) } : itemSize({});
}
/* the free place nearest the middle of the view for a box of size z, looking outwards in rings */
function brSpot(c, z) {
  z = z || itemSize({});
  var v = cvFirst(),
    bs = allBoxes(null, c);
  if (!v || (v.svg.__c || MAIN).cid !== c.cid) return freeSlot(bs, null);
  var m = brMiddle(v),
    p = svgPt(v.svg, { clientX: m.x, clientY: m.y }),
    x0 = p.x - z.w / 2,
    y0 = p.y - z.h / 2;
  for (var r = 0; r < 12; r++)
    for (var i = -r; i <= r; i++)
      for (var j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        var x = x0 + j * (z.w + 24),
          y = y0 + i * (z.h + 24),
          hit = bs.some(function (b) {
            return x < b.x + b.w + 12 && x + z.w + 12 > b.x && y < b.y + b.h + 12 && y + z.h + 12 > b.y;
          });
        if (!hit) return { x: x, y: y };
      }
  return freeSlot(bs, null);
}
/* the steps that give elements a place on a canvas; list: { id, x, y } */
function brPutOps(list, c) {
  var r = recNow('containers', c.cid),
    was = (r && r.hidden) || [],
    ops = [],
    ids = list.map(function (o) {
      var k = lkey(o.id, c),
        at = { x: Math.round(o.x), y: Math.round(o.y) };
      if (!recNow('layout', k))
        ops.push(opNew('layout', T.id, k, Object.assign({ topic: T.id, item: o.id, container: c.cid, by: 'you' }, at)));
      return o.id;
    }),
    /* what was taken off a canvas that shows it by a filter comes off that list */
    off = was.filter(function (i) {
      return ids.indexOf(i) < 0;
    });
  return off.length < was.length ? ops.concat([opUpd('containers', r, { hidden: off })]) : ops;
}
/* Puts an element that exists already on a canvas, at `at` or in the nearest free place. It is not copied: the
   canvas gets a place for it, as one change with one Undo. */
function brAdd(id, c, at) {
  var it = itemById(id) || cvRec(id);
  if (!it || !c || brHere(c)[id]) return Promise.resolve();
  if (!canChange(T)) {
    toast('Only the person who shared this workspace can add to it.');
    return Promise.resolve();
  }
  var p = at || offPlace(id, c) || brSpot(c, brSize(id)),
    note = it.type === 'note',
    name = note ? brLine(it.text) : it.name;
  return elRun(
    function () {
      return brPutOps([{ id: id, x: p.x, y: p.y }], c);
    },
    'Add to canvas',
    'Added "' + trunc(name, 60) + '". It is the same ' + (note ? 'note' : 'item') + ', not a copy.',
  )
    .then(function () {
      bev('You brought ' + (note ? 'note "' + name + '"' : nameCode(it)) + ' onto canvas "' + cName(c.cid) + '"');
      S.multi = [];
      S.sel = id;
      /* something hidden here before Hide went shows again when it is added */
      if (bHidden(c, id)) return brUnhide(c, [id]);
      render();
    })
    .catch(handleErr);
}

/* ---------- going to an element ---------- */
/* scrolls the canvas so that a box is in the middle of what can be seen */
function brCentre(id) {
  var v = cvFirst(),
    b = v && boxOf(id, v.svg.__c || MAIN);
  if (!b) return;
  var m = brMiddle(v),
    r = v.wrap.getBoundingClientRect(),
    k = svgScale(v.svg);
  cvScrollTo(v, { x: b.x + b.w / 2 - (m.x - r.left) * k, y: b.y + b.h / 2 - (m.y - r.top) * k });
}
/* shows an element where it is: on this canvas, on its first page, or in its own window when it is on no page */
function brGo(e) {
  var bd = uiBoard(),
    pg = uiPage(),
    here = pg && e.where.page.indexOf(pg.id) >= 0;
  if (uiPhone()) brShow(false);
  if (!(bd && brHere(bd.c)[e.id])) {
    var to = here ? pg.id : e.where.page[0];
    if (!to) {
      if (e.note) noteForm(e.o, 0, 0, MAIN);
      else itemForm(e.o.kind, e.o);
      return;
    }
    if (pmodeOf(to) !== 'whiteboard') setPmode(to, 'whiteboard');
    if (!here) openPage(to);
  }
  S.multi = [];
  S.sel = e.id;
  draw();
  brCentre(e.id);
}
/* opens a page once the store has sent it back; before that the app would show another page instead */
function brOpenNew(id, t0) {
  if (pageById(id)) openPage(id);
  else if (now() - t0 < CVM.wait)
    setTimeout(function () {
      brOpenNew(id, t0);
    }, 40);
}
/* a new page, inside another one when `parent` is given, with a canvas ready to use */
function brNewPage(parent) {
  var up = parent && pageById(parent);
  openForm(
    up ? 'New page inside "' + trunc(up.name, 40) + '"' : 'New page',
    [{ id: 'name', label: 'Page name', value: '' }],
    'Add page',
    function (v) {
      if (!v.name) throw new Error('Name the page.');
      var id = uid(),
        cid = uid(),
        t = now();
      return runOps(
        [
          opNew('containers', T.id, cid, {
            topic: T.id,
            name: v.name + ' canvas',
            kind: 'board',
            filter: {},
            createdAt: t,
          }),
          opNew('pages', T.id, id, {
            topic: T.id,
            name: v.name,
            parent: up ? up.id : '',
            at: t,
            containers: [cid],
            createdAt: t,
          }),
        ],
        'New page',
      ).then(function (log) {
        if (uiPhone()) brShow(false);
        toastUndo('Page "' + trunc(v.name, 40) + '" added.', function () {
          return undoOps(log);
        });
        brOpenNew(id, now());
      });
    },
  );
}
