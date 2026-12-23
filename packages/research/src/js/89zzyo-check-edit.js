/* ---------- The Check page: editing in the card (spec/58). ----------
   What is typed is kept in CK.edit, so a save from elsewhere that redraws the page takes nothing away. */
var CK_FIELDS = {
  questions: [
    ['text', 'Question', 2],
    ['why', 'Why it matters', 1],
  ],
  items: [
    ['name', 'Name', 1],
    ['definition', 'Says', 3],
    ['owner', 'Owner', 1, 1],
    ['version', 'Version', 1, 1],
    ['asOf', 'Version date', 0, 1],
    ['url', 'Source link', 1, 1],
  ],
};
/* The words a field shows. An item may say what it means in its note only. */
function ckWords(coll, r, field) {
  if (coll === 'items' && field === 'definition') return String(r.definition || r.note || '');
  return String(r[field] || '');
}
function ckEdit(coll, r) {
  var v = {};
  CK_FIELDS[coll].forEach(function (f) {
    v[f[0]] = ckWords(coll, r, f[0]);
  });
  CK.edit = { c: coll, id: r.id, v: v, first: true };
  render();
}
/* Saves only what changed, as one change with Undo. A changed official item is not checked until it is confirmed again. */
function ckSave() {
  var e = CK.edit,
    r = recNow(e.c, e.id),
    f = {};
  if (!r) throw new Error('That is gone.');
  CK_FIELDS[e.c].forEach(function (x) {
    var v = e.v[x[0]].trim();
    if (v !== ckWords(e.c, r, x[0]).trim()) f[x[0]] = v;
  });
  var done = function () {
    CK.edit = null;
    render();
  };
  if (!Object.keys(f).length) return done();
  if (e.c === 'questions' && f.text === '') throw new Error('Write the question.');
  if (e.c === 'items') {
    itemCheck(r, Object.assign({ aka: r.aka }, r, f), function (id) {
      return id in f;
    });
    if (r.status === 'official') Object.assign(f, { status: 'not checked', verifiedAt: '', verifiedBy: '' });
  }
  return edSave(e.c, e.id, f, 'Edited ' + (e.c === 'items' ? 'the item' : 'the question')).then(done);
}
function ckForm() {
  var e = CK.edit,
    r = recNow(e.c, e.id) || {},
    lr = newestReview(),
    warn = [
      r.status === 'official' ? 'This is official. A change makes it "not checked" until you confirm it again.' : '',
      lr && !sinceReview(lr) ? 'A change means the challenge has to run again.' : '',
    ]
      .filter(Boolean)
      .join(' ');
  var fields = CK_FIELDS[e.c].map(function (f) {
    var at = {
      'data-ck': 'f' + f[0],
      oninput: function () {
        e.v[f[0]] = box.value;
      },
    };
    var box = f[2] ? h('textarea', Object.assign(at, { rows: f[2] })) : h('input', Object.assign(at, { type: 'date' }));
    box.value = e.v[f[0]];
    return h('label', { class: 'ck-field' + (f[3] ? ' half' : '') }, f[1], box);
  });
  return [
    h('div', { class: 'ck-form' }, fields),
    warn ? h('p', { class: 'ck-note', text: warn }) : null,
    h('div', { class: 'sp' }),
    h(
      'div',
      { class: 'ck-acts' },
      ckBtn('Save', 'save', 'primary', guard(ckSave)),
      ckBtn('Cancel', 'cancel', '', function () {
        CK.edit = null;
        render();
      }),
    ),
  ];
}
