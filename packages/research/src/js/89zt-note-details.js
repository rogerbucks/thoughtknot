/* Note details (spec/46): one note's words, tags and pages first, and the rest under More. This file holds the panel,
   the words and the ways in. The parts are in 89zu, and the panel for several notes is in 89zv.
   A part shows when the note uses it, so nothing that is there is ever hidden. */
var NP = { id: '', ids: [], show: {}, add: '', more: false, menu: false, words: null, sig: '', undo: null };
/* true while a mouse button or finger is down */
var NP_DOWN = false;

function npOn() {
  return dlg.open && !!document.getElementById('tkNote');
}
function npCanEdit() {
  return canChange(T);
}

/* ---------- what the panel says: it covers the page's own messages, so it shows them, Undo included ---------- */
function npSay(text, undo) {
  var el = document.getElementById('tkNoteSay');
  if (!el) return;
  el.replaceChildren(h('span', { text: text || '' }));
  if (undo)
    el.append(
      tbtn(
        'Undo',
        'quiet',
        guard(function () {
          return Promise.resolve(undo()).then(function () {
            npSay('Undone.');
            render();
          });
        }),
        'tkNoteUndo',
      ),
    );
}
/* one change to a note, with one Undo */
function npSave(id, f, label, msg) {
  if (itemById(id)) return kdWrite(id, f, msg).catch(handleErr);
  return elRun(
    function () {
      return [opUpd('boardels', cvRec(id), f)];
    },
    label,
    msg,
  )
    .then(render)
    .catch(handleErr);
}

/* ---------- the words ---------- */
/* Clicking outside saves, and Escape puts the old words back. A note keeps some words, unless it holds pieces. */
function npWords(n) {
  var w = { id: n.id, was: kdText(n), el: h('div', { class: 'tk-npwords' }) };
  w.dirty = function () {
    return w.R.md() !== w.R.base.trim();
  };
  w.fill = function (text) {
    w.was = String(text || '');
    w.R = richSurface(w.was, 'Words', { key: w.key });
    w.R.ed.setAttribute('contenteditable', npCanEdit() ? 'true' : 'false');
    w.R.wrap.classList.add('rich-dlg');
    w.el.replaceChildren(w.R.wrap);
  };
  w.key = function (e) {
    if (NP.fresh && nnKey(e)) return true;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (w.dirty()) npSay('The old words are back.');
      w.fill(w.was);
      npHead('focus');
      return true;
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      npHead('focus');
      return true;
    }
  };
  /* words typed on the canvas, saved from here (89zzya) */
  w.put = function (text) {
    var was = w.was;
    w.fill(text);
    w.was = was;
    w.R.base = was;
    return w.save();
  };
  w.save = function () {
    if (!w.dirty()) return Promise.resolve();
    var text = w.R.md(),
      was = w.was;
    if (!text && (itemById(w.id) || !pzBody(w.id).length)) {
      w.fill(was);
      npSay('A note needs some words, so the old ones are back.');
      return Promise.resolve();
    }
    var base = w.R.base;
    w.was = text;
    w.R.base = text;
    w.busy = true;
    /* a new note shows its words on the canvas while they are being saved */
    var o = nnOwn(w.id);
    if (o && !o.saving) {
      o.due = true;
      o.rec.text = text;
    }
    /* pieces added now wait for the words, and the words for the pieces before them */
    var job = PZ.chain
      .then(function () {
        return nnFirst(w.id, { text: text });
      })
      .then(function (first) {
        if (first) return render();
        if (itemById(w.id)) return kdSaveNow(w.id, kdWords(text, base));
        var rev = ((recNow('boardels', w.id) || {}).rev || 0) + 1;
        return patch('boardels', w.id, { text: text }).then(function () {
          return pzArrived(w.id, rev).then(function () {
            return w.said(text, was);
          });
        });
      });
    PZ.chain = job.catch(function () {});
    return job
      .catch(function (e) {
        /* the words stay in the editor, and the next click outside tries again */
        w.was = was;
        w.R.base = was;
        handleErr(e);
        npSay('Not saved: ' + String((e && e.message) || 'try again').replace(/\.$/, '') + '.');
        if (o) nnFailed(w.id, was, text);
      })
      .then(function () {
        w.busy = false;
      });
  };
  w.said = function (text, was) {
    bev('You edited a note: "' + trunc(text, 140) + '" (note ' + w.id + ')');
    toastUndo('Saved.', function () {
      return patch('boardels', w.id, { text: was });
    });
    render();
  };
  w.el.addEventListener('focusout', function (e) {
    if (!w.el.contains(e.relatedTarget)) w.save();
  });
  w.fill(w.was);
  return w;
}

/* ---------- drawing ---------- */
function npHead(what) {
  var el = document.getElementById('tkNoteTitle');
  if (el && what === 'focus') el.focus();
}
/* everything the panel shows, as text: it is drawn again only when this changes. The saved copy can be newer than the
 one the parts are drawn from. So both count, or a draw in between would keep the older one on show. */
function npSign() {
  var where = brWhere();
  return JSON.stringify([
    NP.ids.map(function (id) {
      return [recNow(tblColl(id), id), ntRec(id), where[id], plansAt({ k: 'el', id: id }, true)];
    }),
    NP.ids.length === 1 ? derKids(NP.id) : 0,
    PG.map(function (p) {
      return [p.id, p.name, p.containers];
    }),
    wsSet('trLangs'),
    NP.show,
    NP.add,
    NP.more,
    NP.menu,
  ]);
}
/* a person is typing in one of the panel's fields */
function npTyping() {
  var a = document.activeElement;
  /* a detail that was just emptied counts too */
  return (
    !!a &&
    !!a.closest('#tkNoteParts') &&
    !!a.closest('input:not([type="checkbox"]),textarea') &&
    (!!a.value || !!a.closest('.tk-kd'))
  );
}
function npDraw(force) {
  if (!npOn()) return;
  var box = document.getElementById('tkNoteParts'),
    a = document.activeElement,
    k = a && box.contains(a) ? a.dataset.k : '';
  NP.ids = NP.ids.filter(ntRec);
  if (!NP.ids.length) return dlg.close();
  if (NP.words) {
    var n = ntRec(NP.id);
    /* words on their way to the store are not taken back by the older copy */
    if (!NP.words.busy && kdText(n) !== NP.words.was && !NP.words.el.contains(a)) NP.words.fill(kdText(n));
    var more = document.getElementById('tkNoteMore');
    if (more) more.hidden = nnNew(NP.id);
  }
  var sig = npSign();
  /* a button that is being pressed stays where it is until the press is over */
  if (!force && (sig === NP.sig || npTyping() || NP_DOWN)) return;
  NP.sig = sig;
  box.replaceChildren.apply(box, (NP.ids.length > 1 ? nmParts() : npParts(ntRec(NP.id))).filter(Boolean));
  /* the button that was pressed keeps the focus after its part is drawn again */
  var to = k && box.querySelector('[data-k="' + CSS.escape(k) + '"]');
  if (to) to.focus();
}
/* what changes how the panel looks, not what is saved */
function npSet(o) {
  Object.assign(NP, o);
  npDraw(true);
}
function npShow(part) {
  NP.show[part] = true;
  NP.add = ['tags', 'pages', 'todo'].indexOf(part) >= 0 ? part : '';
  NP.more = false;
  npDraw(true);
  var el = document.querySelector('#tkNoteParts [data-part="' + part + '"]'),
    f = el && el.querySelector('input,textarea,select,button');
  if (el) el.scrollIntoView({ block: 'nearest' });
  if (f) f.focus();
}

/* ---------- opening ---------- */
function npMenu() {
  var one = NP.ids.length === 1,
    c = (uiBoard() || {}).c,
    /* only where taking it off keeps the note: this never deletes it */
    item = one && itemById(NP.id),
    off = item ? itemCanLeave(NP.id, c) : one && noteCanLeave(NP.id, c);
  var act = function (label, fn) {
    return h('button', {
      type: 'button',
      class: 'tk-btn tk-quiet',
      text: label,
      onclick: function () {
        dlg.close();
        fn();
      },
    });
  };
  return h(
    'div',
    { id: 'tkNoteMenu', class: 'tk-npmenu', hidden: true },
    off
      ? act(offLabel(), function () {
          (item ? offItem : noteOff)(NP.id, c);
        })
      : null,
    act(one ? 'Duplicate' : 'Duplicate all', function () {
      var at = c || { cid: ntRec(NP.ids[0]).container || 'main', filter: {} };
      cvCopy(NP.ids, at, 24, 24).catch(handleErr);
    }),
    one && cvRec(NP.id)
      ? act('Make a version from several\u2026', function () {
          deriveForm([NP.id], cvRec(NP.id).container);
        })
      : null,
  );
}
function npOpen(ids) {
  NP = { id: ids[0], ids: ids, show: {}, add: '', more: false, menu: false, words: null, sig: '' };
  if (ids.length === 1) NP.words = npWords(ntRec(ids[0]));
  var menu = npCanEdit() ? npMenu() : null,
    more =
      menu &&
      ibtn({
        icon: 'more',
        label: 'More actions',
        expanded: false,
        id: 'tkNoteMore',
        onclick: function () {
          menu.hidden = !menu.hidden;
          more.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true');
        },
      });
  modal(
    ids.length > 1 ? ids.length + ' notes' : 'Note',
    h(
      'div',
      { id: 'tkNote', class: 'tk-np' },
      menu,
      h('div', { id: 'tkNoteSay', class: 'tk-npsay tk-mute', role: 'status' }),
      NP.words ? NP.words.el : null,
      h('div', { id: 'tkNoteParts', class: 'tk-npparts' }),
    ),
  );
  var head = dlg.querySelector('.dhead'),
    title = head.querySelector('h2');
  title.id = 'tkNoteTitle';
  title.tabIndex = -1;
  if (more) title.after(more);
  npDraw(true);
  title.focus();
}
/* Opens a note's details, at one part when it is named: words, tags, pages, lang, todo, version, comments or dates.
   A note with a kind has details in place of versions and dates (89zzyf). */
function openNoteAt(id, part) {
  if (!trNote(id) && !itemById(id)) return toast('That note is not here any more.');
  npOpen([id]);
  if (part === 'words') NP.words.R.ed.focus();
  else if (part === 'dates' && itemById(id)) npShow('details');
  else if (['tags', 'pages', 'lang', 'todo', 'version', 'comments', 'dates'].indexOf(part) >= 0) npShow(part);
}
(function () {
  var form = noteForm;
  noteForm = function (n) {
    if (!uiNew() || !n || !n.id || !trNote(n.id)) return form.apply(this, arguments);
    openNoteAt(n.id);
  };
  /* a draw reads the saved data again, so the panel follows it */
  var draw_ = draw;
  draw = function () {
    var r = draw_.apply(this, arguments);
    npDraw();
    return r;
  };
  var undo_ = toastUndo;
  toastUndo = function (msg, fn) {
    if (npOn()) npSay(msg, fn);
    return undo_.apply(this, arguments);
  };
  var toast_ = toast;
  toast = function (msg) {
    if (npOn() && msg) npSay(msg);
    return toast_.apply(this, arguments);
  };
  /* a click beside the panel closes it. The words are saved first. */
  dlg.addEventListener('pointerdown', function (e) {
    NP_DOWN = true;
    /* the words keep their tools until the press is over, so the button under it does not move away */
    var held = document.activeElement && document.activeElement.closest('.tk-npwords');
    if (held) held.classList.add('tk-npheld');
    if (e.target === dlg && npOn()) dlg.close();
  });
  ['pointerup', 'pointercancel'].forEach(function (k) {
    window.addEventListener(
      k,
      function () {
        if (!NP_DOWN) return;
        setTimeout(function () {
          NP_DOWN = false;
          dlg.querySelectorAll('.tk-npheld').forEach(function (el) {
            el.classList.remove('tk-npheld');
          });
          npDraw();
        }, 0);
      },
      true,
    );
  });
  dlg.addEventListener('close', function () {
    if (NP.words && !dlg.open) {
      NP.words.save();
      NP.words = null;
    }
  });
})();
