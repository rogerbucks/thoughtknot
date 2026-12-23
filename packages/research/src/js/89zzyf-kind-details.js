/* A note with a kind in the note editor (spec/54). Its words are its name and its note. What its kind adds, such as an
   owner or a source link, is a list of details under them. The rules are those of the item form (12). The name is needed,
   and no other may have it. A changed detail of an official item makes it not checked. */
/* the words of any note, as the editor shows them */
function kdText(n) {
  if (!n || !n.kind || n.type === 'note') return String((n && n.text) || '');
  return String(n.name || '') + (n.note ? '\n\n' + n.note : '');
}
/* the first line is the name, in plain words */
function kdSplit(text) {
  var o = elmSplit(text);
  return { name: mdPlain(o.name).trim(), note: o.note };
}
/* the fields of a kind are in the details, not among the pieces */
function pzShown(b) {
  return b.t !== 'field';
}
/* the details as one line, for a summary */
function kdLine(it) {
  return [it.kind, it.definition, it.owner, it.version, it.asOf, validSay(it), extraLine(it)].filter(Boolean).join(' \u00b7 ');
}

/* ---------- saves ---------- */
/* what each field holds now. Dates and the definition are read as they were saved. */
function kdValues(it, fields) {
  var v = {};
  fields.forEach(function (d) {
    v[d.id] = d.type === 'check' ? !!d.value : d.value == null ? '' : String(d.value);
  });
  ['definition', 'note', 'asOf', 'start', 'due', 'validFrom', 'validTo'].forEach(function (k) {
    v[k] = String(it[k] || '');
  });
  return v;
}
var KD_TRUST = ['name', 'owner', 'version', 'asOf', 'url', 'status', 'start', 'due', 'validFrom', 'validTo'];
/* the change that some new values make. Only what a person changed is checked and saved, so an old value that breaks a
   rule does not stop the rest. */
function kdPatch(it, change) {
  var was = kdValues(it, itemFields(it.kind, it)),
    f = {};
  Object.keys(was).forEach(function (k) {
    if (!(k in change) && KD_TRUST.indexOf(k) < 0) was[k] = '';
  });
  var next = Object.assign({}, was, change);
  itemCheck(it, next, function (k) {
    return k in change;
  });
  var a = itemRead(it.kind, it, was),
    b = itemRead(it.kind, it, next);
  Object.keys(b).forEach(function (k) {
    if (k !== 'f' && JSON.stringify(a[k]) !== JSON.stringify(b[k])) f[k] = b[k];
  });
  Object.keys(Object.assign({}, a.f, b.f)).forEach(function (k) {
    if (a.f[k] === b.f[k]) return;
    f.f = f.f || Object.assign({}, it.f || {});
    if (k in b.f) f.f[k] = b.f[k];
    else delete f.f[k];
  });
  return f;
}
/* One save, with one Undo. It goes through patch, as the item form's save does, so the checks on who may change a
   vocabulary run (73). Undo puts back only what this changed. */
function kdWrite(id, f, msg) {
  var it = recNow('items', id),
    was = {};
  if (!it) return Promise.reject(new Error('That note is not here any more.'));
  Object.keys(f).forEach(function (k) {
    var none = Array.isArray(f[k]) ? [] : { string: '', boolean: false }[typeof f[k]];
    was[k] = k in it ? it[k] : none == null ? {} : none;
  });
  return patch('items', id, f)
    .then(function () {
      return pzArrived(id, (it.rev || 0) + 1);
    })
    .then(function () {
      bev('You edited ' + nameCode(recNow('items', id) || it) + ' (note ' + id + ')');
      toastUndo(msg, function () {
        return patch('items', id, was);
      });
      render();
    });
}
function kdSaveNow(id, change) {
  var it = recNow('items', id);
  if (!it) throw new Error('That note is not here any more.');
  var f = kdPatch(it, change);
  if (!Object.keys(f).length) return Promise.resolve();
  return kdWrite(
    id,
    f,
    it.status === 'official' && f.status ? 'Saved. It was official, so it needs your Confirm again.' : 'Saved.',
  );
}
/* the same, after the saves before it */
function kdSave(id, change) {
  var job = PZ.chain.then(function () {
    return kdSaveNow(id, change);
  });
  PZ.chain = job.catch(function () {});
  return job;
}
/* what changed in the words: the name, the note or both */
function kdWords(text, base) {
  var a = kdSplit(text),
    b = kdSplit(base),
    f = {};
  if (a.name !== b.name) f.name = a.name;
  if (a.note !== b.note) f.note = a.note;
  return f;
}

/* ---------- the list of details ---------- */
var KD_LABEL = { key: 'Key item', own: 'My suggestion', props: 'Properties', status: 'Label' };
/* true when a detail says something */
function kdUsed(d, v) {
  if (d.type === 'check') return !!d.value;
  if (d.id === 'impact') return v !== '' && v !== 'Medium';
  if (d.id === 'status') return v !== 'not checked';
  return v !== '';
}
function kdRow(id, d, v, fields, inputs) {
  var tag = d.type === 'textarea' ? 'textarea' : d.type === 'select' ? 'select' : 'input',
    a = {
      'data-k': 'kd.' + d.id,
      placeholder: d.id === 'props' ? 'One on each line, such as floors: 2' : d.placeholder || null,
    },
    label = KD_LABEL[d.id] || d.label;
  if (tag === 'textarea') a.rows = d.rows || 3;
  /* a date written in another way stays as it is until it is changed */
  if (tag === 'input')
    a.type = d.type === 'check' ? 'checkbox' : d.type === 'date' && v && !isoOk(v) ? 'text' : d.type || 'text';
  var inp = h(
    tag,
    a,
    (d.options || []).map(function (o) {
      return h('option', { value: Array.isArray(o) ? o[0] : o, text: Array.isArray(o) ? o[1] : o });
    }),
  );
  if (d.type === 'check') inp.checked = !!d.value;
  else inp.value = v;
  inp.disabled = !npCanEdit();
  inputs[d.id] = inp;
  if (tag === 'select') talkField(inp, d, fields, inputs);
  inp.addEventListener('change', function () {
    var f = {};
    f[d.id] = d.type === 'check' ? inp.checked : inp.value.trim();
    kdSave(id, f).catch(function (e) {
      /* what was typed stays, with the reason */
      npSay('Not saved: ' + String((e && e.message) || 'try again').replace(/\.$/, '') + '.');
    });
  });
  /* a draw that waited for the typing happens now */
  inp.addEventListener('blur', function () {
    setTimeout(npDraw, 0);
  });
  return h(
    'label',
    { class: 'tk-npprop tk-kd' + (tag === 'textarea' ? ' tk-kdlong' : ''), 'data-kd': d.id },
    h('span', { text: label }),
    inp,
    d.hint && NP.show.details && d.id !== 'status' ? h('small', { class: 'tk-mute', text: d.hint }) : null,
  );
}
function kdDetails(it) {
  var inputs = {},
    fields = itemFields(it.kind, it).filter(function (d) {
      return ['name', 'note'].indexOf(d.id) < 0 && !(d.id === 'status' && it.status === 'official');
    }),
    vals = kdValues(it, fields),
    /* what belongs to the kind always shows; the rest shows once it says something */
    kept = fields.filter(function (d) {
      return /^x_/.test(d.id) || (d.id === 'definition' && it.kind === 'term') || kdUsed(d, vals[d.id]);
    }),
    list = NP.show.details ? fields : kept,
    left = fields.length - kept.length;
  if (!npCanEdit() && !kept.length) return null;
  return npPart(
    'details',
    'Details',
    list.map(function (d) {
      return kdRow(it.id, d, vals[d.id], fields, inputs);
    }),
    left && npCanEdit()
      ? npBtn(
          NP.show.details ? 'Show fewer details' : 'More details: owner, version, source link and others',
          'details.more',
          function () {
            NP.show.details = !NP.show.details;
            npDraw(true);
          },
          'quiet',
        )
      : null,
  );
}
/* its kind, how sure it is, and the way to make it official */
function kdKind(it) {
  return npPart(
    'kind',
    'Kind',
    h(
      'div',
      { class: 'tk-nprow' },
      npChip(it.kind.charAt(0).toUpperCase() + it.kind.slice(1)),
      pill(it.status),
      it.status !== 'official' && npCanEdit()
        ? npBtn('Confirm\u2026', 'kind.confirm', function () {
            confirmItem(it, it);
          })
        : null,
    ),
  );
}

/* ---------- its pages ---------- */
/* What takes it off some canvases. One brought there by hand loses its place. One that a filter shows is listed as
   taken off (89ze). The Main canvas shows every note with a kind, so it is never taken off there. */
function kdOffOps(id, cids) {
  if (cids.indexOf('main') >= 0) return [];
  var own = cids.filter(function (cid) {
      return plfOwnBoard(id, { cid: cid, filter: (cById(cid) || {}).filter || {} });
    }),
    lays = LY.filter(function (l) {
      return l.item === id && own.indexOf(l.container) >= 0;
    }).map(function (l) {
      return { k: 'lay', o: l };
    });
  return cids.reduce(
    function (ops, cid) {
      return own.indexOf(cid) < 0 && recNow('containers', cid) ? ops.concat(itemListOps([id], cid)) : ops;
    },
    dropOps(lays).concat(groupLeaveOps([id], own)),
  );
}

(function () {
  var parts = npParts;
  npParts = function (n) {
    if (n.type === 'note' || !n.kind) return parts.apply(this, arguments);
    var todo = npTodos(n),
      talk = npComments(n);
    return [
      kdKind(n),
      kdDetails(n),
      npTags(n),
      npPages(n),
      todo,
      talk,
      npMore({ todo: todo, version: true, comments: talk, dates: true }),
    ];
  };
  /* every place that edited one in the item form opens it in the editor; the form is still where a new one is made */
  var form = itemForm;
  itemForm = function (kind, it) {
    if (!uiNew() || !it || !it.id || !itemById(it.id)) return form.apply(this, arguments);
    openNoteAt(it.id);
  };
  var click = clickBox;
  clickBox = function (id, c) {
    if (!uiNew() || !UIB.details || S.connect || !itemById(id)) return click.apply(this, arguments);
    S.sel = id;
    render();
    openNoteAt(id);
  };
})();
