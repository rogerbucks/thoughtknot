/* A drawing as an element (spec/52): ink with a name, an intent, a reason and its own discussion.
   Ink is loose until someone gives it one of these; that is what makes it an item of the kind "drawing". Its strokes
   point to it by the group they are in, so one click takes them all. Nobody is asked, and nothing is official. */
var INKD = { kind: 'drawing', want: null };
var INKD_FIELDS = [
  { id: 'intent', label: 'What it is for', type: 'text', role: '', options: [] },
  { id: 'why', label: 'Why', type: 'text', role: '', options: [] },
];

/* ---------- the kind ---------- */
function inkKindReady() {
  return kindIds().indexOf(INKD.kind) >= 0 && extraFields(INKD.kind).length >= INKD_FIELDS.length;
}
/* the kind comes into a workspace with its first drawing */
function inkKindMake() {
  if (inkKindReady()) return Promise.resolve();
  var m = topicModel(T),
    kinds = m.kinds.slice(),
    fields = Object.assign({}, m.fields || {}),
    own = (fields[INKD.kind] || []).slice();
  if (kindIds().indexOf(INKD.kind) < 0)
    kinds.push({ id: INKD.kind, label: 'Drawings', prefix: 'I', meaning: 'Ink that someone gave a name or a reason.' });
  INKD_FIELDS.forEach(function (f) {
    if (
      !own.some(function (x) {
        return x.id === f.id;
      })
    )
      own.push(f);
  });
  fields[INKD.kind] = own;
  return saveTopicModel({ kinds: kinds, verbs: m.verbs, fields: fields }).then(function () {
    T.model = Object.assign({}, T.model || {}, { kinds: kinds, fields: fields });
    applyTopicModel(T);
  });
}

/* ---------- a drawing and its strokes ---------- */
function inkIsDrawing(x) {
  return !!x && x.kind === INKD.kind;
}
function inkStrokesOf(id) {
  return (S.els || []).filter(function (e) {
    return isInk(e) && e.ig === id;
  });
}
/* the drawing the picked ink is, or null while it is only ink */
function inkDrawingNow() {
  var l = inkRaws(inkPicked()),
    ig = l.length ? l[0].ig : '';
  return ig &&
    l.every(function (e) {
      return e.ig === ig;
    })
    ? recNow('items', ig)
    : null;
}
/* a first name that says what it is on */
function inkFirstName(list) {
  var at = list[0].at,
    n =
      I.filter(inkIsDrawing).reduce(function (m, i) {
        return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
      }, 0) + 1,
    named = list.filter(function (e) {
      return e.nm;
    })[0],
    on = at && (at.id || at.from || at.ids[0]);
  return (named ? named.nm : 'Drawing ' + n) + (on ? ' on ' + trunc(inkNameOf(on), 60) : '');
}
/* Makes the picked strokes a drawing, or changes the one they are: one change, with one Undo. v: {name, intent, why} */
function inkDrawingSave(list, id, v, msg) {
  return inkKindMake().then(function () {
    var was = recNow('items', id),
      f = Object.assign({}, was && was.f, { intent: v.intent || '', why: v.why || '' });
    return inkRun(
      list,
      function (l) {
        var ops = [];
        if (was) ops.push(opUpd('items', was, { name: v.name || was.name, f: f }));
        else
          ops.push(
            opNew('items', T.id, id, {
              topic: T.id,
              kind: INKD.kind,
              ref: elmRef(T.id, INKD.kind),
              name: v.name || inkFirstName(l),
              code: '',
              owner: '',
              version: '',
              asOf: '',
              url: '',
              impact: 'Medium',
              status: 'not checked',
              key: false,
              own: true,
              note: '',
              f: f,
              by: 'you',
              createdAt: now(),
            }),
          );
        return ops.concat(
          l
            .filter(function (e) {
              return e.ig !== id;
            })
            .map(function (e) {
              return opUpd('boardels', e, { ig: id });
            }),
        );
      },
      'Describe a drawing',
      msg,
    );
  });
}
/* the drawing's own window. Nothing is made until something is written in it. */
function inkDetails() {
  var list = inkRaws(inkPicked()),
    it = inkDrawingNow(),
    c = INKP.c,
    ids = INKP.ids.slice();
  if (!list.length) return;
  uiMenuClose();
  var ig = list[0].ig,
    id =
      it || (ig && !recNow('items', ig) && inkSame(inkIds(inkStrokesOf(ig)), inkIds(list)) && ig)
        ? (it && it.id) || ig
        : uid(),
    f = (it && it.f) || {};
  /* the first comment makes the drawing, just before it is saved */
  INKD.want = it
    ? null
    : {
        id: id,
        make: function () {
          return inkDrawingSave(list, id, {});
        },
      };
  var on = list[0].at ? inkSay(list[0]) : '';
  modal(
    it ? it.name : 'About this ink',
    h(
      'div',
      { class: 'inkabout' },
      h('div', { class: 'inkthumb' }, inkThumb(inkPicked(), 320, 160)),
      on ? h('p', { class: 'small mute', text: 'You ' + on + '.' }) : null,
      formEl(
        [
          { id: 'name', label: 'Name', value: it ? it.name : '', placeholder: inkFirstName(list) },
          { id: 'intent', label: 'What it is for', type: 'textarea', value: f.intent || '' },
          { id: 'why', label: 'Why', type: 'textarea', value: f.why || '' },
        ],
        'Save',
        function (v) {
          return inkDrawingSave(list, id, v, 'Saved. This drawing is now a note of its own, not checked.').then(
            function () {
              INKD.want = null;
              if (INKP.c === c) inkTake(ids, c);
            },
          );
        },
      ),
      commentsUI(id, 'drawing'),
    ),
  );
}
(function () {
  var save = put;
  put = function (c, id, o) {
    var w = INKD.want,
      me = this,
      args = arguments;
    if (c !== 'comments' || !w || !o || o.target !== w.id) return save.apply(me, args);
    INKD.want = null;
    return w.make().then(function () {
      return save.apply(me, args);
    });
  };
})();

/* ---------- drawings among the other elements ---------- */
(function () {
  /* a drawing on a canvas counts among what the canvas holds, in its table, outline, document and slides */
  var elems = elemsOf;
  elemsOf = function (c) {
    var E = elems.apply(this, arguments),
      here = {};
    if (c.kind !== 'board') return E;
    inksIn({ cid: c.id }).forEach(function (e) {
      if (e.ig) here[e.ig] = 1;
    });
    var more = I.filter(function (i) {
      return inkIsDrawing(i) && here[i.id] && E.items.indexOf(i) < 0;
    });
    if (more.length) E.items = E.items.concat(more);
    return E;
  };
  /* the ink is the drawing, so a canvas needs no box for it as well */
  var items = itemsIn;
  itemsIn = function (c) {
    var l = items.apply(this, arguments);
    if (c && c.view) return l;
    return l.filter(function (i) {
      return !inkIsDrawing(i) || !!layOf(i.id, c);
    });
  };
  var doc = docItem;
  docItem = function (i) {
    var out = doc.apply(this, arguments),
      list = inkIsDrawing(i) ? inkStrokesOf(i.id) : [],
      words = out.querySelector('.tk-doctext'),
      f = i.f || {};
    if (!list.length || !words) return out;
    words.prepend(inkThumb(inkFramed(list), 480, 240));
    [
      ['For', f.intent],
      ['Why', f.why],
    ].forEach(function (x) {
      if (x[1]) words.append(h('p', null, h('b', { text: x[0] + ': ' }), x[1]));
    });
    return out;
  };
  /* a slide shows the drawing beside its name, its intent and its reason */
  var slide = sldEl;
  sldEl = function (i) {
    var out = slide.apply(this, arguments),
      list = inkIsDrawing(i) ? inkStrokesOf(i.id) : [],
      f = i.f || {};
    if (!list.length) return out;
    [
      ['For', f.intent],
      ['Why', f.why],
    ].forEach(function (x) {
      if (x[1]) out.push({ id: i.id, of: i.id + ':' + x[0], node: h('p', null, h('b', { text: x[0] + ': ' }), x[1]) });
    });
    return out.concat(sldPic(i, inkThumb(inkFramed(list), 480, 240), 'Drawing: ' + i.name));
  };
  var label = cmLabel;
  cmLabel = function (target) {
    var i = itemById(target);
    return inkIsDrawing(i) ? 'drawing "' + i.name + '"' : label.apply(this, arguments);
  };
  /* going to a drawing opens the view it is drawn in, with its ink picked */
  var to = openTarget;
  openTarget = function (id) {
    return inkIsDrawing(itemById(id)) && inkShowDrawing(id) ? undefined : to.apply(this, arguments);
  };
  /* the last stroke takes the drawing with it, unless someone has built on it */
  var run = inkRun;
  inkRun = function (list, ops, label, msg) {
    return run.call(
      this,
      list,
      function (l) {
        return inkWithDrawings(ops(l), l);
      },
      label,
      msg,
    );
  };
  var gone = inkRemove;
  inkRemove = function (list, msg) {
    var raws = inkRaws(list),
      drawn = raws.some(function (e) {
        return e.ig;
      });
    if (!drawn) return gone.apply(this, arguments);
    return inkRun(
      raws,
      function (l) {
        return l.map(elDel);
      },
      'Erase strokes',
      msg,
    );
  };
  var chips = inkMoreChips;
  inkMoreChips = function () {
    var list = chips.apply(this, arguments);
    if (INKP.c && INKP.c.sheet)
      list = list.filter(function (x) {
        return x.label !== 'Copy';
      });
    return list.concat([
      {
        icon: 'note',
        label: 'Name, reason and comments',
        run: function () {
          uiStripClose();
          inkDetails();
        },
      },
    ]);
  };
  var acts = inkActs;
  inkActs = function () {
    var list = acts.apply(this, arguments);
    if (!INKP.c || !INKP.c.sheet) return list;
    return list.map(function (a) {
      return a.icon === 'ask' ? uiAct('note', 'Name, reason and comments', inkDetails) : a;
    });
  };
})();
/* adds the removal of each drawing whose last strokes these steps remove */
function inkWithDrawings(ops, list) {
  var going = list.filter(function (e) {
    return ops.some(function (o) {
      return o.del && o.del.split('/').pop() === e.id;
    });
  });
  return ops.concat(
    going
      .map(function (e) {
        return e.ig;
      })
      .filter(function (ig, i, a) {
        return ig && a.indexOf(ig) === i && inkBare(ig, going);
      })
      .map(function (id) {
        var it = recNow('items', id),
          p = opPath('items', it._home, id);
        return { del: p, undo: { set: p, data: bare(it) } };
      }),
  );
}
/* true when nothing but the ink holds a drawing up: not confirmed, linked, commented on or placed anywhere */
function inkBare(id, going) {
  var it = recNow('items', id);
  return (
    inkIsDrawing(it) &&
    it.status !== 'official' &&
    !inkStrokesOf(id).some(function (e) {
      return !going.some(function (g) {
        return g.id === e.id;
      });
    }) &&
    !(S.cms || []).some(function (x) {
      return x.target === id;
    }) &&
    !(S.rels || []).some(function (r) {
      return r.from === id || r.to === id;
    }) &&
    !(S.plc || []).some(function (p) {
      return p.el && p.el.id === id;
    })
  );
}
/* opens the canvas or view a drawing is in, and picks it there. False when it has no ink left. */
function inkShowDrawing(id) {
  var e = inkStrokesOf(id)[0],
    at = e && e.at;
  if (!e) return false;
  if (!at) {
    var pg = pagesShowing(e.container || 'main')[0];
    S.sel = '';
    if (pg) {
      if (pmodeOf(pg.id) !== 'whiteboard') setPageViewOf(pg.id, 'whiteboard');
      openPage(pg.id);
    } else go('map');
  } else if (at.v === 'reader') rdOpen(String(at.id || at.from || at.ids[0]).split(':')[1]);
  else if (at.k === 'place') inkPicOpen(at.id, '');
  else if (at.page && pageById(at.page)) {
    if (pageViewEntry(at.v)) setPageViewOf(at.page, at.v);
    openPage(at.page);
  } else go(VIEWS[at.v] ? at.v : 'overview');
  inkPickSoon(id, 0);
  return true;
}
/* picks the drawing as soon as its view has been drawn */
function inkPickSoon(id, n) {
  requestAnimationFrame(function () {
    var bd = inkBoard(),
      ids =
        bd &&
        inkIds(
          inksIn(bd.c).filter(function (e) {
            return e.ig === id;
          }),
        );
    if (ids && ids.length) inkTake(ids, bd.c);
    else if (n < 60) inkPickSoon(id, n + 1);
  });
}
/* for the scenarios in tests/ */
if (window.__calls && window.__store)
  window.__ink = {
    all: function () {
      return inkImplied(T.id);
    },
    accept: inkImpliedAccept,
    drop: inkImpliedDrop,
    told: function () {
      return boardState();
    },
    open: openTarget,
  };
