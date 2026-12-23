/* The tools of a note while it is typed on the canvas (spec/47). Talk, Photo, Timeline and Sketch are there from the
   first moment. One of them opens the note's details with that tool started and the words typed so far.
   A new note stays on this screen only until it holds something: words, or a piece. That is its first save. */
var NN = { id: '', text: '', late: {}, thin: {} };

/* ---------- the first save ---------- */
function nnOwn(id) {
  return CVA.own[id] || NN.late[id] || null;
}
/* the store does not have this note yet */
function nnNew(id) {
  return !!nnOwn(id);
}
/* the store's copy is here, so the next change has something to change */
function nnStored(id) {
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      if (!nnOwn(id) || now() - t0 > PZ.wait) ok();
      else setTimeout(look, 30);
    })();
  });
}
/* Saves a note for the first time, with f in it. False when it is saved already, or is being saved: then f still has
   to be saved, as a change. A note and the link it came with are one change with one Undo. */
function nnFirst(id, f) {
  var o = nnOwn(id);
  if (!o) return Promise.resolve(false);
  if (o.saving)
    return o.saving.then(function () {
      return false;
    });
  if (NN.late[id]) {
    /* the note was closed while something was still on its way into it */
    delete NN.late[id];
    CVA.own[id] = o;
    cvOwnShow();
  }
  var rec = Object.assign({}, o.rec, f);
  o.saving = elRun(
    function () {
      var ops = [elAdd(id, rec)];
      if (o.link && cvRec(o.link.from)) ops.push(elAdd(o.link.id, o.link));
      return ops;
    },
    rec.shape ? 'New shape' : 'New note',
    rec.shape ? 'Shape added.' : 'New note added.',
  )
    .then(function () {
      bev('You added a note' + (rec.text ? ': "' + trunc(rec.text, 140) + '"' : '') + ' (note ' + id + ')');
      return nnStored(id);
    })
    .then(
      function () {
        o.saved = true;
        return true;
      },
      function (e) {
        o.saving = null;
        throw e;
      },
    );
  return o.saving;
}
/* The words of a new note could not be saved. They are still in its details. When those are closed, the note goes and a
   window gives the words back. */
function nnFailed(id, was, text) {
  var o = nnOwn(id);
  if (!o) return;
  o.due = false;
  o.rec.text = was;
  if (npOn() && NP.id === id) return;
  cvOwnDrop(id);
  delete NN.late[id];
  render();
  /* the next note is open already: what it holds is kept first */
  if (npOn() && NP.words) nnLeave();
  cvLost(o, text);
}
/* the note's details closed */
function nnClosed(id) {
  var o = CVA.own[id];
  if (o && !o.saving && !o.due) {
    if (o.rec.shape) return nnFirst(id, {}).then(render).catch(handleErr);
    NN.late[id] = o;
    cvOwnDrop(id);
    if (S.sel === id) S.sel = '';
    render();
  }
  if (NN.thin[id]) nnThin(id);
}
/* A timeline is saved when it starts, and goes away when nothing was added. The note made for it goes too. */
function nnThin(id) {
  var job = PZ.chain;
  job.then(function () {
    setTimeout(function () {
      if (npOn() && NP.id === id) return;
      if (PZ.chain !== job || voOn(id)) return nnThin(id);
      var n = recNow('boardels', id);
      if (!NN.thin[id] || !n || n.text || n.shape || (n.body || []).length) return;
      delete NN.thin[id];
      /* there is nothing in it to recover, so no copy goes to the recycle bin */
      S.binOff = true;
      try {
        del('boardels', id).catch(handleErr).then(render);
      } finally {
        S.binOff = false;
      }
    }, 30);
  });
}

/* ---------- the tools ---------- */
function nnGo(id, R, run) {
  var words = R.md();
  NN.id = id;
  NN.text = '';
  if (S.endEdit) S.endEdit();
  /* the note went away meanwhile: its words were dealt with as at any other end of typing */
  if (NN.id) {
    NN.id = '';
    return;
  }
  draw();
  openNoteAt(id);
  if (!npOn() || !NP.words) return;
  if (NN.text) NP.words.put(words);
  if (run) run();
  else NP.words.R.ed.focus();
}
function nnTools(id, R) {
  var one = function (ic, label, title, fn, data) {
    return h(
      'button',
      {
        type: 'button',
        class: 'tk-nntool',
        title: title,
        'aria-label': title,
        'data-tool': data,
        /* the typing goes on until the press is done */
        onmousedown: function (e) {
          e.preventDefault();
        },
        onclick: function (e) {
          e.preventDefault();
          fn(e.currentTarget);
        },
      },
      icon(ic),
      h('span', { text: label }),
    );
  };
  var adds = pzAdds(id)
    .filter(function (a) {
      return a.id !== 'tkPzType';
    })
    .map(function (a) {
      return one(
        a.icon,
        a.short || a.label,
        a.label,
        function () {
          nnGo(id, R, a.run);
        },
        a.id,
      );
    });
  var format = one(
    'textcol',
    'Format',
    'Formatting',
    function (b) {
      var on = R.wrap.classList.toggle('tk-nnformat');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      R.ed.focus();
      /* the box makes room for the buttons */
      R.ed.dispatchEvent(new Event('input'));
    },
    'format',
  );
  format.setAttribute('aria-pressed', 'false');
  return h(
    'div',
    { class: 'tk-nnbar', role: 'toolbar', 'aria-label': 'Add to this note' },
    adds,
    format,
    one(
      'more',
      'More',
      'Everything in this note',
      function () {
        nnGo(id, R);
      },
      'more',
    ),
  );
}

/* ---------- a note without words goes by its first piece ---------- */
function nnLead(n) {
  var b = n && !shapeOf(n) && Array.isArray(n.body) ? n.body.filter(nkLoose)[0] : null;
  if (!b) return '';
  var said = b.t === 'voice' && b.p.length ? b.p[0].x : '',
    name = b.t === 'image' ? b.alt || b.name : b.t === 'file' ? b.name : b.t === 'text' ? mdPlain(b.text) : said;
  return trunc(
    String(name || (b.t === 'sketch' ? 'Sketch' : pzName(n.id, b)))
      .trim()
      .split('\n')[0],
    26,
  );
}
(function () {
  S.noteTools = function (id, R) {
    if (!uiNew() || !npCanEdit()) return null;
    R.wrap.classList.add('tk-nn');
    return nnTools(id, R);
  };
  var edited = S.edited;
  S.edited = function (id, text) {
    if (NN.id !== id || !cvRec(id)) return edited ? edited.apply(this, arguments) : false;
    NN.id = '';
    NN.text = text;
    UIB.fresh = '';
    uiEditBack();
    return true;
  };
  var none = noWords;
  noWords = function (n) {
    return nnLead(n) || none.apply(this, arguments);
  };
  var note = noteG;
  noteG = function (b) {
    var lead = b && b.o && !String(b.o.text || '').trim() ? nnLead(b.o) : '';
    if (!lead) return note.apply(this, arguments);
    var a = [].slice.call(arguments);
    a[0] = Object.assign({}, b, { o: Object.assign({}, b.o, { text: lead }) });
    return note.apply(this, a);
  };
  /* tags, pages and the rest belong to a note that is saved */
  var parts = npParts;
  npParts = function (n) {
    return nnNew(n.id) ? [] : parts.apply(this, arguments);
  };
  dlg.addEventListener('close', function () {
    if (!dlg.open && NP.id) nnClosed(NP.id);
  });
})();
