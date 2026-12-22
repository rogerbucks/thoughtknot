/* Smart templates, choosing and saving (spec/48): one gallery holds the built-in templates and the person's own.
   Picking one makes it at once, where there is room. Any picked boxes save as a template in one press, with Undo. */
ICONS.template = 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7';

/* ---------- what may be used where ---------- */
/* Why content of one workspace may not be put in another, or '' when it may. Private work stays out of a workspace
   others can see, and one client's work stays out of another client's. */
function reuseWhy(fromId, toId) {
  if (fromId === toId) return '';
  var find = function (id) {
      return (S.topics || []).find(function (t) {
        return t.id === id;
      });
    },
    from = find(fromId),
    to = find(toId);
  if (!to || !canChange(to) || to._home === 'g') return 'You cannot add to that workspace.';
  if (!from || from._home === 'g') return 'That content belongs to someone else, so it stays where it is.';
  if (shareState(to) !== 'private' || nsGrantsFor(to.id).length)
    return 'Others can see "' + to.name + '", so private content is kept out of it.';
  if (wsClient(from) && wsClient(from) !== wsClient(to))
    return '"' + from.name + '" is client work, so it stays with that client.';
  return '';
}
var smUseRaw = tplUse;
tplUse = function (id, target) {
  var t = recNow('templates', id),
    why = t ? reuseWhy(t.topic, target.topic) : '';
  return why ? Promise.reject(new Error(why)) : smUseRaw.apply(this, arguments);
};
/* Content held back from sharing (spec/19) stays held in every template and copy. A note has no mark of its own.
   So one that points at a held item is given the mark as it is taken, and so is an item from a held vocabulary. A
   clearance was given for the original only, so it does not travel. */
var smRec = tplRec;
tplRec = function (k, o) {
  var r = smRec.apply(this, arguments),
    held = k === 'items' ? vpFrom(o) || shareBlocked(o) : k !== 'lay' && vpHeldRec(COLL[k], o, vpHeldIds());
  if (held) r.d.obsidian = { at: (o.obsidian && o.obsidian.at) || now(), fields: [] };
  return r;
};
var smHeld = vpHeldRec;
vpHeldRec = function (c, o, ids) {
  if (c === 'templates')
    return arr(o.recs).some(function (r) {
      return vpHeldRec(COLL[r.k], Object.assign({ id: r.id }, r.d), ids) || (r.k === 'items' && vpHeld(r.d));
    });
  return (c === 'boardels' && !!o.obsidian && !o.obsidian.shareOk) || smHeld.apply(this, arguments);
};

/* ---------- saving an arrangement ---------- */
/* the picked boxes, what is inside picked groups, the parts of items, and the links between them all */
function smPickRecs(ids, c) {
  var out = [],
    seen = {},
    add = function (r) {
      if (seen[r.k + r.id]) return;
      seen[r.k + r.id] = 1;
      out.push(r);
    },
    all = {};
  ids.forEach(function (id) {
    var g = grpById(id);
    [id]
      .concat(
        g ? leaves(g) : [],
        g
          ? subGroups(g).map(function (x) {
              return x.id;
            })
          : [],
      )
      .forEach(function (x) {
        all[x] = 1;
      });
  });
  /* each box is kept at the place it has on this canvas */
  Object.keys(all).forEach(function (id) {
    var b = boxOf(id, c),
      r = cvRec(id);
    if (!b) return;
    if (r) add(tplRec('els', Object.assign({}, r, b.kind === 'group' ? {} : { x: b.x, y: b.y })));
    else {
      add(tplRec('lay', { id: lkey(id, c), topic: T.id, item: id, container: c.cid, x: b.x, y: b.y }));
      tplElementRecs(id).forEach(add);
    }
  });
  EL.forEach(function (e) {
    if (e.type === 'link' && inC(e, c) && all[e.from] && all[e.to]) add(tplRec('els', e));
  });
  return out;
}
function smPickName(ids) {
  var g = ids.map(grpById).find(Boolean),
    first = g ? g.label : smText(ids[0]);
  return trunc(first || 'My template', 60);
}
function smSave(ids, c) {
  var recs = smPickRecs(ids, c),
    id = uid(),
    name = smPickName(ids);
  if (!recs.length) return Promise.reject(new Error('Pick some boxes first.'));
  return gw
    .put(
      'templates',
      id,
      { topic: T.id, name: name, what: 'arrangement', recs: recs, by: 'you', createdAt: now() },
      { by: 'you', why: 'Save as template' },
    )
    .then(function () {
      toastUndo('Saved the template "' + name + '". Find it under Templates.', function () {
        return del('templates', id);
      });
      return id;
    });
}

/* ---------- making one ---------- */
/* room for a w by h shape: the middle of the view, else the first free place below what is there */
function smRoom(c, w, hh) {
  var v = cvFirst(),
    m = v && cvMiddle(v),
    p = m ? svgPt(v.svg, { clientX: m.x, clientY: m.y }) : { x: w / 2 + 24, y: hh / 2 + 24 },
    x = Math.max(24, Math.round(p.x - w / 2)),
    y = Math.max(24, Math.round(p.y - hh / 2)),
    bs = allBoxes(null, c).concat(
      groupsIn(c)
        .map(function (g) {
          return groupBox(g, c);
        })
        .filter(Boolean),
    ),
    hit = function (b) {
      return b.x < x + w + 24 && b.x + b.w > x - 24 && b.y < y + hh + 24 && b.y + b.h > y - 24;
    };
  for (var i = 0, b; i < 500 && (b = bs.find(hit)); i++) y = Math.round(b.y + b.h + 25);
  return { x: x, y: y };
}
function smShow(id, p) {
  return cvArrived([id]).then(function () {
    S.sel = id;
    S.multi = [];
    render();
    var v = cvFirst();
    if (v && !S.fit) cvScrollTo(v, { x: p.x - 40, y: p.y - 40 });
    return id;
  });
}
function smMake(k, c, at) {
  var P = smPlan(k),
    p = at || smRoom(c, P.w, P.h),
    made = smMakeOps(k, c, p.x, p.y);
  return elRun(
    function () {
      return made.ops;
    },
    'New from template',
    'Made "' + SM[k].title + '". Type over any note.',
  ).then(function () {
    bev('You added the template "' + SM[k].label + '"');
    return smShow(made.id, p);
  });
}
/* the size of a saved arrangement, for finding room */
function smSize(t) {
  var at = tplCorner(t),
    w = 0,
    hh = 0;
  t.recs.forEach(function (r) {
    if (typeof r.d.x !== 'number') return;
    w = Math.max(w, r.d.x - at.x + (r.d.w || TW));
    hh = Math.max(hh, r.d.y - at.y + (r.d.h || 80));
  });
  return { w: w + 32, h: hh + 50 };
}
function smUseOwn(t, c, at) {
  var z = smSize(t),
    p = at || smRoom(c, z.w, z.h);
  return tplUse(t.id, { topic: T.id, container: c.cid, x: p.x + 16, y: p.y + 34 }).then(function (id) {
    var v = cvFirst();
    if (v && !S.fit) cvScrollTo(v, { x: p.x - 40, y: p.y - 40 });
    return id;
  });
}

/* ---------- the gallery ---------- */
function smThumb(k) {
  var P = smPlan(k),
    svg = s('svg', { viewBox: '0 0 ' + P.w + ' ' + P.h, 'aria-hidden': 'true', class: 'sm-thumb' });
  var note = function (at) {
    svg.append(s('rect', { class: 'sm-tn', x: at[0], y: at[1], width: TW, height: 44, rx: 8 }));
  };
  var line = function (a, b) {
    svg.append(s('path', { d: 'M' + (a[0] + TW / 2) + ' ' + (a[1] + 22) + 'L' + (b[0] + TW / 2) + ' ' + (b[1] + 22) }));
  };
  (P.zones || []).forEach(function (z) {
    svg.append(s('rect', { class: 'sm-tz', x: z[0], y: z[1], width: SM.w, height: z[2], rx: 14 }));
  });
  var ends = (P.kids || []).concat(
    (P.zones || []).map(function (z) {
      return [z[0] + 16, z[1] + 40];
    }),
  );
  if (P.hub)
    ends.forEach(function (e) {
      line(e, P.hub);
    });
  ends.concat(P.hub ? [P.hub] : []).forEach(note);
  return svg;
}
function smCard(label, about, pic, run) {
  return h(
    'button',
    { type: 'button', class: 'sm-card', onclick: run },
    pic,
    h('b', { text: label }),
    h('span', { class: 'small mute', text: about }),
  );
}
/* the person's own, for an element or an arrangement, that may be used here */
function smOwn() {
  return tplList('arrangement')
    .concat(tplList('element'))
    .filter(function (t) {
      return !reuseWhy(t.topic, T.id);
    });
}
function smOwnRow(t, c, at, again) {
  var name = h('input', { type: 'text', value: t.name, maxlength: 80, 'aria-label': 'Name of ' + t.name });
  name.addEventListener('change', function () {
    var v = name.value.trim();
    if (!v) name.value = t.name;
    else if (v !== t.name) gw.patch('templates', t.id, { name: v }, { by: 'you', why: 'Rename' }).catch(handleErr);
  });
  return h(
    'li',
    { 'data-id': t.id },
    name,
    btn('Use', function () {
      dlg.close();
      smUseOwn(t, c, at).catch(handleErr);
    }),
    btn('Remove', function () {
      var keep = bare(t);
      del('templates', t.id)
        .then(function () {
          again(t.id);
          toastUndo('Removed the template "' + t.name + '".', function () {
            return put('templates', t.id, keep);
          });
        })
        .catch(handleErr);
    }),
  );
}
function smGallery(c, at) {
  var mine = h('ul', { class: 'sm-own' }),
    fill = function (gone) {
      var list = smOwn().filter(function (t) {
        return t.id !== gone;
      });
      mine.replaceChildren.apply(
        mine,
        list.length
          ? list.map(function (t) {
              return smOwnRow(t, c, at, fill);
            })
          : [h('li', { class: 'mute', text: 'None yet. Pick some boxes, then press Template.' })],
      );
    };
  fill();
  modal(
    'Templates',
    h(
      'div',
      { class: 'sm-gallery' },
      h(
        'div',
        { class: 'sm-cards' },
        SM_KINDS.map(function (k) {
          return smCard(SM[k].label, SM[k].about, smThumb(k), function () {
            dlg.close();
            smMake(k, c, at).catch(handleErr);
          });
        }),
      ),
      h('h3', { text: 'Yours' }),
      mine,
    ),
  );
}

/* ---------- the ways in ---------- */
/* this replaces the plain list the element templates came with */
ctxAction({
  id: 'tpl.here',
  group: 'a',
  label: 'Add from a template\u2026',
  when: function (t) {
    return t.kind === 'board';
  },
  run: function (t) {
    var p = svgPt(t.svg, { clientX: t.x, clientY: t.y });
    smGallery(ctxBoardC(t), { x: Math.round(p.x), y: Math.round(p.y) });
  },
});
ctxAction({
  id: 'smart.save',
  group: 'c',
  label: function () {
    return S.multi.length > 1 ? 'Save these ' + S.multi.length + ' boxes as a template' : 'Save group as template';
  },
  when: function (t) {
    return t.kind === 'group' || (isBox(t) && S.multi.length > 1 && S.multi.indexOf(t.id) >= 0);
  },
  run: function (t) {
    return smSave(S.multi.length > 1 ? S.multi.slice() : [t.id], ctxBoardC(t));
  },
});
(function () {
  UI_TOOLS.push(['template', 'Templates', 'template']);
  var run0 = uiToolRun;
  uiToolRun = function (id) {
    if (id !== 'template') return run0.apply(this, arguments);
    uiStripClose();
    var bd = uiBoard();
    if (bd) smGallery(bd.c);
    else toast('Open a canvas first.');
  };
  var parts0 = uiSignParts;
  uiSignParts = function () {
    var p = parts0.apply(this, arguments),
      bd = uiBoard();
    if (!p || !bd || S.multi.length < 2 || S.connect || S.btool === 'pan' || S.btool === 'lasso') return p;
    /* before Delete and Clear, which stay last */
    p.splice(p.length - 2, 0, [
      'Template',
      function () {
        smSave(cvPicked(bd.c), bd.c).catch(handleErr);
      },
    ]);
    return p;
  };
  var cmds0 = uiCommands;
  uiCommands = function () {
    var out = cmds0.apply(this, arguments);
    if (T && uiBoard())
      out.push({
        label: 'Templates',
        hint: 'Canvas',
        icon: 'template',
        run: function () {
          uiToolRun('template');
        },
      });
    return out;
  };
})();

/* the mock runtime's scenarios reach the reads and the changes */
if (window.__calls && window.__store)
  window.__smart = {
    read: function (id) {
      return smRead(grpById(id));
    },
    make: smMake,
    save: smSave,
    own: smOwn,
    why: reuseWhy,
    show: setPmode,
    gallery: smGallery,
    rec: function (id) {
      return (recNow('items', id) ? tplRec('items', recNow('items', id)) : tplRec('els', recNow('boardels', id))).d;
    },
    held: function (id) {
      return vpHeldRec('templates', recNow('templates', id), vpHeldIds());
    },
  };
