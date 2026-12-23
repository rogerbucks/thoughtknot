/* A note as a page, where it shows (spec/54): the ways in, its card, its details, the way back, and what is inside. */
ICONS.page = 'M4 4h16v16H4zM8 8h4v4H8zM14 8h2M14 11h2M8 15h8';

/* ---------- the card ---------- */
/* a button on the card's lower edge, and a small picture of the page above it */
function ntSign(b) {
  var id = b.o.id,
    p = ntPage(id);
  if (!p || nwHere(id)) return null;
  var c = ntCanvas(p),
    boxes = c
      ? allBoxes(id, { cid: c.id, filter: c.filter || {} }).filter(function (x) {
          return x.kind !== 'group' && x.kind !== 'card';
        })
      : [],
    g = s('g', { class: 'tk-ntpage' }),
    lines = b.kind === 'note' ? Math.max(1, wrapPx(ntName(b.o), b.w - 20, 13).length) : 0,
    top = 26 + lines * 17 + 2,
    room = b.h - top - 28,
    say = 'Page' + (boxes.length ? ' \u00b7 ' + boxes.length : ''),
    wide = 32 + say.length * 6;
  if (b.kind === 'note' && room >= 24 && boxes.length && !nwOn(id)) g.append(ntThumb(boxes, 10, top, b.w - 20, room));
  var open = function (e) {
    e.stopPropagation();
    e.preventDefault();
    ntOpen(id, ntCard(id));
  };
  var sign = s(
    'g',
    { class: 'tk-ntsign', transform: 'translate(8 ' + (b.h - 24) + ')' },
    s('title', null, 'Open page'),
    s('rect', { x: 0, y: 0, width: wide, height: 18, rx: 9 }),
    s('text', { x: 22, y: 13, 'font-size': 11 }, say),
  );
  var ic = icon('page', 12);
  ic.setAttribute('x', 6);
  ic.setAttribute('y', 3);
  sign.append(ic);
  /* a press here opens the page; it does not start a drag */
  sign.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
  });
  sign.addEventListener('click', open);
  g.append(sign);
  return g;
}
function ntThumb(boxes, x, y, w, high) {
  var x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  boxes = boxes.slice(0, 60);
  boxes.forEach(function (b) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  });
  var k = Math.min((w - 8) / Math.max(1, x1 - x0), (high - 8) / Math.max(1, y1 - y0));
  return s(
    'g',
    { class: 'tk-ntthumb', 'aria-hidden': 'true' },
    s('rect', { class: 'tk-ntback', x: x, y: y, width: w, height: high, rx: 4 }),
    boxes.map(function (b) {
      return s('rect', {
        x: Math.round((x + 4 + (b.x - x0) * k) * 10) / 10,
        y: Math.round((y + 4 + (b.y - y0) * k) * 10) / 10,
        width: Math.max(2, Math.round(b.w * k * 10) / 10),
        height: Math.max(2, Math.round(b.h * k * 10) / 10),
        rx: 1,
      });
    }),
  );
}

/* ---------- its details ---------- */
/* the note's page, and what is on it, in place of the pieces that moved there */
function ntInside(id) {
  var p = ntPage(id),
    list = ntOn(p),
    ul = h('ul', { class: 'tk-ntlist' });
  ul.append.apply(
    ul,
    growList('ntin:' + id, list, function (e) {
      return h('li', { text: e.name || (isImg(e) ? imgLabel(e) : noteText(e)) });
    }),
  );
  return h(
    'section',
    { id: 'tkNoteInside', class: 'tk-ntinside', 'aria-label': 'On its page' },
    h('h3', { text: 'On its page' }),
    list.length ? ul : h('p', { class: 'tk-mute', text: 'Nothing yet.' }),
  );
}
/* from the details: the words are saved first, and a new note is stored first */
function ntFromPanel() {
  var id = NP.id,
    box = dlg.getBoundingClientRect(),
    words = NP.words.R.md();
  if (voOn(id)) return npSay('Stop the recording first.');
  if (nnNew(id) && !words && !nnOwn(id).saving) return npSay('Type or draw something first.');
  NP.words.save();
  dlg.close();
  return PZ.chain
    .then(function () {
      return nnStored(id);
    })
    .then(function () {
      if (ntRec(id)) return ntOpen(id, box);
    })
    .catch(handleErr);
}

(function () {
  var draw_ = draw;
  draw = function () {
    ntNames();
    return draw_.apply(this, arguments);
  };
  var note = noteG;
  noteG = function (b) {
    var g = note.apply(this, arguments);
    if (g && b && b.o && b.o.id) g.append(ntSign(b) || '');
    return g;
  };
  var item = itemG;
  itemG = function (b) {
    var g = item.apply(this, arguments);
    if (g && b && b.o && b.o.id) g.append(ntSign(b) || '');
    return g;
  };
  /* a double press on such a card goes into it, as it does on a page's own card */
  var edit = inlineEdit;
  inlineEdit = function (svg, id, c) {
    if (!uiNew() || !ntPage(id) || nwHere(id)) return edit.apply(this, arguments);
    if (S.endEdit) S.endEdit();
    ntOpen(id, ntCard(id, c));
  };
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments);
    if (!ntCan(id) || nwHere(id)) return A;
    A.page = uiAct('page', ntLabel(id), function () {
      var from = ntCard(id, c);
      uiMenuClose();
      uiStripClose();
      ntOpen(id, from);
    });
    A.extra = [A.page].concat(A.extra || []);
    if (ntPage(id))
      A.edit = uiAct('edit', 'Edit', function () {
        uiMenuClose();
        openNoteAt(id, 'words');
      });
    return A;
  };
})();
(function () {
  /* on the menu itself, before More */
  var menu = uiElMenu;
  uiElMenu = function (id, c) {
    menu.apply(this, arguments);
    var m = document.getElementById('tkElMenu');
    if (!m || !ntCan(id) || nwHere(id)) return;
    m.lastChild.before(
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: 'tk-elbtn',
          'aria-label': ntLabel(id),
          title: ntLabel(id),
          onclick: function () {
            var from = ntCard(id, c);
            uiMenuClose();
            ntOpen(id, from);
          },
        },
        icon('page', 18),
        h('span', { class: 'tk-lab', text: ntLabel(id) }),
      ),
    );
    var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]'),
      r = ntCard(id, c);
    if (svg && r) cvBarPlace(m, r, svg);
  };
})();
(function () {
  var open = npOpen;
  npOpen = function (ids) {
    var r = open.apply(this, arguments),
      id = ids[0];
    if (ids.length !== 1 || !(ntCan(id) || nnNew(id)) || (UI.scratch && UI.scratch.is(T.id))) return r;
    var b = ibtn({ icon: 'page', label: ntLabel(id), id: 'tkNotePage', onclick: ntFromPanel });
    dlg.querySelector('.dhead > button:last-child').before(b);
    if (nwHere(id)) b.remove();
    if (ntPage(id) && PZ.el && (!nwOn(id) || ntOn(ntPage(id)).length)) {
      PZ.el.hidden = !nwOn(id);
      PZ.el.after(ntInside(id));
    }
    return r;
  };
})();
(function () {
  /* its own card already stands for the page, so the canvas does not show the page a second time */
  var refs = pcRefs;
  pcRefs = function (pg, home) {
    return refs.apply(this, arguments).filter(function (x) {
      var p = x.k === 'p' && pageById(x.id),
        rec = p && p.note && ntPage(p.note) === p && ntRec(p.note);
      return (
        !rec ||
        !boardBoxes({ cid: home, filter: (cById(home) || {}).filter || {} }).some(function (b) {
          return b.o && b.o.id === p.note;
        })
      );
    });
  };
  /* the way back to the page it came from */
  var top = uiTop;
  uiTop = function () {
    var r = top.apply(this, arguments),
      pg = uiPage(),
      up = pg && pg.note && pageById(pg.parent),
      bar = document.getElementById('tkTop');
    if (up && bar)
      bar.prepend(
        ibtn({
          icon: 'back',
          label: 'Back to ' + up.name,
          id: 'tkUp',
          onclick: function () {
            S.sel = '';
            openPage(up.id);
          },
        }),
      );
    return r;
  };

  /* the button says it, so the line above the canvas does not */
  var part = parentLink;
  parentLink = function (pg) {
    return pg && pg.note && uiNew() ? null : part.apply(this, arguments);
  };
})();
(function () {
  /* ---------- one name ---------- */
  var save_ = edSave;
  edSave = function (c, id, f, label) {
    var p = c === 'pages' && 'name' in f && recNow('pages', id);
    if (!p || !ntNamed(p)) return save_.apply(this, arguments);
    return gw.run(ntNameOps(p, f.name), label, { by: 'you', route: 'view', why: 'Edit in place' }).then(function (log) {
      toastUndo(label + '.', function () {
        return undoOps(log).catch(handleErr);
      });
      return log;
    });
  };
  var form = pageForm;
  pageForm = function (p) {
    if (!p || !ntNamed(p)) return form.apply(this, arguments);
    var under = PG.filter(function (x) {
      return x.id !== p.id && !pageUnder(x.id, p.id);
    }).map(function (x) {
      return [x.id, x.name];
    });
    openForm(
      'Edit page',
      [
        { id: 'name', label: 'Page name', value: p.name, hint: 'The first line of its note says the same.' },
        {
          id: 'parent',
          label: 'Sits under',
          type: 'select',
          options: [['', '(top level)']].concat(under),
          value: p.parent || '',
        },
      ],
      'Save',
      function (v) {
        if (!v.name) throw new Error('Name the page.');
        var ops = ntNameOps(p, v.name);
        ops[1] = opUpd('pages', p, { name: v.name, parent: v.parent || '' });
        return opsRun(ops, 'Edited page');
      },
    );
  };
})();
(function () {
  /* ---------- what is inside, read as the note's own ---------- */
  var text = cardText;
  cardText = function (id) {
    var p = ntPage(id);
    if (!p || NTP.in[id]) return text.apply(this, arguments);
    NTP.in[id] = 1;
    try {
      var own = nwOn(id) ? [text.apply(this, arguments)] : [];
      return own
        .concat(
          ntOn(p).map(function (e) {
            return isImg(e) ? imgLabel(e) : e.kind ? [e.name, e.note].filter(Boolean).join('\n\n') : noteWhole(e);
          }),
        )
        .filter(Boolean)
        .join('\n\n');
    } finally {
      delete NTP.in[id];
    }
  };
  var whole = noteWhole;
  noteWhole = function (n) {
    if (!n || !ntPage(n.id)) return whole.apply(this, arguments);
    return [n.text, cardText(n.id)].filter(Boolean).join('\n\n');
  };
  /* Document and Slides show what is on the page under the note, pictures and tables too, each once */
  var parts = prtOf;
  prtOf = function (r, o, depth) {
    var p = ntPage(r.id);
    if (!p || NTP.in[r.id]) return parts.apply(this, arguments);
    NTP.in[r.id] = 1;
    try {
      var on = prtTop(ntOn(p)).filter(function (e) {
          return !NTP.in[e.id] && (!o || !o.may || o.may(e));
        }),
        skip = {};
      (Array.isArray(r.body) ? r.body : []).concat(ntOn(p)).forEach(function (b) {
        skip[b.t === 'el' ? b.e : b.id] = 1;
      });
      return on.reduce(
        function (out, e) {
          return out.concat(isImg(e) ? prtImage(e) : prtOne(e, o || {}, depth || 0));
        },
        parts(r, Object.assign({}, o, { skip: skip }), depth),
      );
    } finally {
      delete NTP.in[r.id];
    }
  };
  var doc = docNote;
  docNote = function (n) {
    var el = doc.apply(this, arguments),
      p = ntPage(n.id),
      words = el.querySelector('.tk-doctext'),
      edit = words && [].slice.call(words.children).pop();
    if (!p || !words || nwHere(n.id)) return el;
    if (edit.classList.contains('tk-docpart')) edit.remove();
    words.append(
      tbtn('Open page', 'quiet', function () {
        ntOpen(n.id);
      }),
    );
    return el;
  };
})();
(function () {
  /* ---------- deleting ---------- */
  /* the note's page goes with it, and the notes on that page are kept */
  var gone = brDeleteOps;
  brDeleteOps = function (id) {
    var p = ntPage(id),
      seen = {},
      ops = gone.apply(this, arguments);
    if (!p) return ops;
    return brPageOps(p)
      .ops.concat(ops)
      .filter(function (op) {
        if (!op.del) return true;
        return seen[op.del] ? false : (seen[op.del] = true);
      });
  };
})();

/* the mock runtime's scenarios reach the reads */
if (window.__calls && window.__store)
  window.__ntp = {
    page: ntPage,
    whole: noteWhole,
    copy: function (pid) {
      return navCopyPage(pid, { tid: T.id, parent: '', i: 0 });
    },
  };
