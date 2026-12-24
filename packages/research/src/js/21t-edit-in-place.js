/* ---------- Edit in place, in every view (spec/36). ----------
 Whatever a view shows can be edited where it is. Click a line, or press Enter on it, to edit it there.
 Enter or clicking away saves. Escape puts the words back. Shift and Enter starts a new line in a note.
 The ⋯ button opens the element's details for everything else. Each save is one change with Undo, and an edit
 never makes anything official. Views call edEdit for a line and edMore for its ⋯ button. */
var ED = { open: null, missed: false, exp: {}, refocus: '' };

/* one save of some fields of a record, as one change with Undo */
function edSave(c, id, f, label) {
  var r = recNow(c, id);
  if (!r) return Promise.reject(new Error('That is gone.'));
  return gw.run([opUpd(c, r, f)], label, { by: 'you', route: 'view', why: 'Edit in place' }).then(function (log) {
    toastUndo(label + '.', function () {
      return undoOps(log).catch(handleErr);
    });
    return log;
  });
}
/* A line that turns into a box when clicked. o: {text, label, save(v), multi} */
function edEdit(o) {
  var shown = h('span', {
    class: 'edLine',
    tabindex: '0',
    role: 'button',
    text: o.show || o.text || o.empty || '',
    'data-ed': o.key || '',
  });
  var name = function () {
    shown.setAttribute('aria-label', (shown.textContent || o.label) + ', edit ' + o.label.toLowerCase());
  };
  name();
  var start = function (e) {
    if (e) e.stopPropagation();
    var box = o.multi
      ? h('textarea', { class: 'edBox', rows: Math.min(6, String(o.text || '').split('\n').length + 1) })
      : h('input', { class: 'edBox', type: 'text' });
    box.value = o.text || '';
    box.setAttribute('aria-label', o.label);
    var done = false;
    var finish = function (keep) {
      if (done) return;
      done = true;
      ED.open = null;
      var v = box.value;
      if (ED.missed) setTimeout(render, 0);
      ED.missed = false;
      box.replaceWith(shown);
      if (keep && v !== (o.text || '') && (v.trim() || o.multi)) {
        shown.textContent = v.split('\n')[0] || o.empty || '';
        name();
        Promise.resolve(o.save(v)).catch(function (er) {
          shown.textContent = o.show || o.text || o.empty || '';
          name();
          handleErr(er);
        });
      }
      ED.refocus = o.key || '';
      shown.focus();
    };
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === 'Enter' && !(o.multi && e.shiftKey)) {
        e.preventDefault();
        finish(true);
      }
    });
    box.addEventListener('blur', function () {
      finish(true);
    });
    shown.replaceWith(box);
    ED.open = box;
    box.focus();
    if (box.select) box.select();
  };
  shown.addEventListener('click', start);
  shown.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      start(e);
    }
  });
  return shown;
}
/* one field of a record as an editable line */
function edField(c, r, field, label, multi) {
  return edEdit({
    key: c + ':' + r.id + ':' + field,
    label: label,
    text: String(r[field] || ''),
    multi: multi,
    save: function (v) {
      var f = {};
      f[field] = v;
      return edSave(c, r.id, f, 'Edited ' + label.toLowerCase());
    },
  });
}
/* the ⋯ button: the note's details panel where that exists, else the edit form */
function edMore(id, c, label) {
  return h('button', {
    type: 'button',
    class: 'btn ghost small edMore',
    'aria-label': 'Details for ' + label,
    onclick: function (e) {
      e.stopPropagation();
      edOpen(id, c);
    },
  });
}
function edOpen(id, c, part) {
  if (c === 'boardels') {
    if (typeof openNoteAt === 'function') return openNoteAt(id, part);
    var n = recNow('boardels', id);
    if (n) noteForm(n);
    return;
  }
  var it = recNow('items', id);
  if (it) itemForm(it.kind, it);
}
/* the store redraws a view after each save; while a box is typed in, that redraw waits until the box closes */
function edWaits() {
  if (!ED.open || !document.contains(ED.open)) return false;
  return (ED.missed = true);
}
var edRender = render;
render = function () {
  if (edWaits()) return;
  var r = edRender.apply(this, arguments),
    k = ED.refocus;
  if (k) {
    var el = document.querySelector('.edLine[data-ed="' + k + '"]');
    if (el && document.activeElement !== el) el.focus();
    if (el) ED.refocus = '';
  }
  return r;
};
