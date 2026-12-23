/* Canvas, adding ideas (spec/40). A new note opens for typing at once and is saved with its words, as one change.
   The link dot makes the next note, already linked. Pasted lines become notes. */
var CVA = { own: {}, max: 50, tapped: false };

/* ---------- notes this screen has before the store does ---------- */
/* own[id] = {rec, link}: a note being typed, or on its way to the store */
function cvOwnShow() {
  var have = {};
  S.els.forEach(function (e) {
    have[e.id] = 1;
  });
  var more = [];
  Object.keys(CVA.own).forEach(function (id) {
    var o = CVA.own[id];
    if (!have[id]) more.push(o.rec);
    if (o.link && !have[o.link.id] && !have[id]) more.push(o.link);
  });
  if (more.length) S.els = S.els.concat(more);
}
function cvOwnDrop(id) {
  var o = CVA.own[id];
  if (!o) return;
  delete CVA.own[id];
  S.els = S.els.filter(function (e) {
    return e !== o.rec && e !== o.link;
  });
}
var cvMerge = mergeStores;
mergeStores = function (k) {
  cvMerge.apply(this, arguments);
  if (k !== 'els') return;
  /* the store has it now, so the store's copy is the one to show */
  S.els.forEach(function (e) {
    if (CVA.own[e.id]) delete CVA.own[e.id];
  });
  cvOwnShow();
};

/* ---------- a new note, ready to type ---------- */
/* x, y is the middle of the note's top line. from is the box to link it to, if any. shape makes it a shape (88r). */
var cvOldNote = uiNewNote;
uiNewNote = function (c, x, y, from, shape) {
  if (!T || !uiNew()) return cvOldNote.apply(this, arguments);
  if (S.endEdit) S.endEdit();
  /* a click still waiting for a second one would pick its box again, and end the typing */
  clearTimeout(S.tapT);
  S.lastTap = null;
  var id = uid(),
    base = { topic: T.id, container: c.cid, by: 'you', createdAt: now() },
    rec = Object.assign({}, base, {
      type: 'note',
      uid: S.me || '',
      text: '',
      x: Math.round(x - (shape ? SHAPES[shape][1] : TW) / 2),
      y: Math.round(y - 20),
    }),
    link = from ? Object.assign({}, base, { type: 'link', from: cdlEnd(from), to: id, label: '' }) : null,
    home = homeOf('boardels', id, rec);
  if (shape) rec.shape = shape;
  CVA.own[id] = {
    rec: Object.assign({ id: id, _home: home }, rec),
    link: link && Object.assign({ id: uid(), _home: home }, link),
  };
  cvOwnShow();
  S.sel = id;
  S.multi = [];
  uiMenuClose();
  draw();
  var svg = document.querySelector('#view svg.board[data-cid="' + c.cid + '"]');
  CVA.tapped = UIB.lastType === 'touch';
  /* a note opens in the editor (89zzyb), a shape is typed in place */
  if (!shape) nnOpen(id, c);
  else if (svg) inlineEdit(svg, id, c);
  return Promise.resolve();
};
/* the editor of a new note closed: save it with its words, or let it go when there are none */
function cvOwnDone(id, text) {
  var o = CVA.own[id];
  uiEditBack();
  /* a shape may stay without words, a note may not */
  if (!text && !o.rec.shape) {
    cvOwnDrop(id);
    if (S.sel === id) S.sel = '';
    render();
    return;
  }
  o.rec.text = text;
  render();
  elRun(
    function () {
      var ops = [elAdd(id, o.rec)];
      if (o.link && (boxOf(o.link.from, { cid: o.rec.container }) || cvRec(o.link.from)))
        ops.push(elAdd(o.link.id, o.link));
      return ops;
    },
    o.rec.shape ? 'New shape' : 'New note',
    o.rec.shape ? 'Shape added.' : 'New note added.',
  )
    .then(function () {
      bev('You added a note: "' + trunc(text, 140) + '" (note ' + id + ')');
    })
    .catch(function (e) {
      /* nothing was saved, so the note goes, and a window gives the words back */
      cvOwnDrop(id);
      render();
      handleErr(e);
      cvLost(o, text);
    });
}
/* a note that could not be saved: its words are offered back, never dropped */
function cvLost(o, text) {
  modal(
    'This note was not saved',
    h(
      'div',
      null,
      h('p', { text: 'Your words are below. Save again, or copy them.' }),
      h('textarea', { rows: 6, readonly: true, 'aria-label': 'Your words', style: 'width:100%' }, text),
      h('button', {
        class: 'btn primary',
        type: 'button',
        text: 'Save again',
        onclick: function () {
          dlg.close();
          CVA.own[o.rec.id] = o;
          cvOwnShow();
          cvOwnDone(o.rec.id, text);
        },
      }),
    ),
  );
}

/* ---------- the link dot makes the next note ---------- */
/* the first free place to the right of a box, looking down */
function cvNextTo(b, c) {
  var x = b.x + b.w + 60,
    y = b.y,
    bs = boardBoxes(c),
    hit = function (q) {
      return q.o.id !== b.o.id && q.x < x + TW + 12 && q.x + q.w > x - 12 && q.y < y + 60 && q.y + q.h > y - 12;
    };
  for (var i = 0, q; i < 200 && (q = bs.find(hit)); i++) y = q.y + q.h + 24;
  return { x: x, y: y };
}
/* p is where the dot was dropped, or null for a tap */
function cvLinkNew(from, c, p) {
  var b = boxOf(from, c);
  if (!b) return;
  if (!p) {
    var n = cvNextTo(b, c);
    p = { x: n.x + TW / 2, y: n.y + 20 };
  }
  uiNewNote(c, p.x, p.y, from);
}

/* ---------- paste: a note for each line ---------- */
/* Blank lines split the text when there are any, else each line is a note. List marks go. */
function cvPasteParts(t) {
  t = String(t || '')
    .replace(/\r\n?/g, '\n')
    .trim();
  return (/\n[ \t]*\n/.test(t) ? t.split(/\n[ \t]*\n/) : t.split('\n'))
    .map(function (x) {
      return x
        .trim()
        .replace(/^(?:[-*\u2022]|\d{1,3}[.)])[ \t]+/, '')
        .trim();
    })
    .filter(Boolean);
}
function cvPaste(text, c) {
  var all = cvPasteParts(text),
    list = all.slice(0, CVA.max),
    v = cvFirst();
  if (!list.length || !v) return Promise.resolve();
  var cols = Math.min(5, Math.ceil(Math.sqrt(list.length))),
    m = cvMiddle(v),
    p = svgPt(v.svg, { clientX: m.x, clientY: m.y }),
    x0 = Math.round(p.x - (cols * (TW + 24) - 24) / 2),
    y = Math.round(p.y - 60),
    row = 0,
    ids = [];
  var recs = list.map(function (t, i) {
    var r = {
      topic: T.id,
      type: 'note',
      container: c.cid,
      uid: S.me || '',
      text: t,
      x: x0 + (i % cols) * (TW + 24),
      y: y,
      by: 'you',
      createdAt: now() + i,
    };
    row = Math.max(row, noteContentH(r));
    if (i % cols === cols - 1) {
      y += row + 24;
      row = 0;
    }
    ids.push(uid());
    return r;
  });
  return elRun(
    function () {
      return recs.map(function (r, i) {
        return elAdd(ids[i], r);
      });
    },
    'Paste ' + cvBoxes(list.length),
    (list.length === 1 ? '1 note' : list.length + ' notes') +
      ' added from what you pasted.' +
      (all.length > list.length ? ' The other ' + (all.length - list.length) + ' lines were left out.' : ''),
  )
    .then(function () {
      bev('You pasted ' + cvBoxes(list.length));
      return cvArrived(ids);
    })
    .then(function () {
      S.sel = ids.length === 1 ? ids[0] : '';
      S.multi = ids.length > 1 ? ids : [];
      render();
    });
}
(function () {
  /* a box that is gone is not selected any more, so the next click on the canvas is not spent on it */
  var drop = uiDropGone;
  uiDropGone = function () {
    var id = S.sel,
      has = function (e) {
        return e.id === id;
      };
    if (id && id.indexOf(':') < 0 && uiGone(id) && !S.els.some(has) && !S.items.some(has)) S.sel = '';
    return drop.apply(this, arguments);
  };
  var edited = S.edited;
  S.edited = function (id, text) {
    if (!CVA.own[id]) return edited ? edited.apply(this, arguments) : false;
    cvOwnDone(id, text);
    return true;
  };
  /* After a tap the browser sends a mouse press of its own. It would take the typing away from the new note. */
  window.addEventListener(
    'mousedown',
    function (e) {
      if (CVA.tapped && S.endEdit) e.preventDefault();
      CVA.tapped = false;
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    function () {
      CVA.tapped = false;
    },
    true,
  );
  document.addEventListener('paste', function (e) {
    var bd = uiNew() && uiBoard(),
      t = e.target,
      d = e.clipboardData;
    if (!bd || !d || e.defaultPrevented || d.files.length || dlg.open || S.endEdit) return;
    if (t && t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;
    var text = d.getData('text/plain');
    if (!text.trim()) return;
    e.preventDefault();
    cvPaste(text, bd.c).catch(handleErr);
  });
})();
