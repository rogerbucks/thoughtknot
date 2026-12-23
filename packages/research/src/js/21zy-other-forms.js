/* ---------- other forms of one note (spec/36) ----------
 A note can have other forms. A picture has alt text and findings; a drawing has a name; a note has translations.
 formsOf lists them in one shape, read from where each is kept today, so nothing is moved or copied. Each form says
 its value, its trust status, who made it and when, and whether its original has changed since. Search reads the
 words of a picture, as the spec asks. Only a person's Confirm makes a form official. */
var FORMS = { len: 4000 };

/* [{form, value, status, by, at, stale}] for the note, picture or drawing with this id */
function formsOf(id) {
  var e = recNow('boardels', id),
    out = [];
  if (!e) return out;
  var add = function (form, value, status, by, at, stale) {
    if (value == null || value === '') return;
    out.push({
      form: form,
      value: String(value),
      status: status || 'not checked',
      by: by || '',
      at: at || 0,
      stale: !!stale,
    });
  };
  if (e.type === 'image') {
    /* alt text is typed by a person: it is their own link to the picture */
    add('Alt text', e.alt, 'my link', 'you', e.updatedAt || e.createdAt);
    var print = typeof iaPrint === 'function' ? iaPrint(e) : '';
    (typeof IA === 'object' ? IA.keys : []).forEach(function (k) {
      var v = e.props && e.props[k],
        i = iaInfo(e, k) || {};
      if (v == null) return;
      add(IA.names[k], typeof v === 'string' ? v : JSON.stringify(v), i.status, i.by, i.at, i.pic && i.pic !== print);
    });
  }
  if (e.type === 'ink' && e.nm) add('Drawing name', e.nm, 'not checked', 'claude', e.updatedAt || e.createdAt);
  Object.keys(e.tr || {}).forEach(function (code) {
    var t = e.tr[code];
    add(
      'Translation (' + code + ')',
      t.text,
      t.state === 'verified' ? 'my link' : 'not checked',
      t.by,
      t.at,
      typeof trCurrent === 'function' && !trCurrent(e, t),
    );
  });
  return out;
}
/* the words of a picture that search reads: its name, alt text and what was read from it */
function formsWords(e) {
  var p = e.props || {};
  return trunc(
    [e.name, e.alt, p.text, p.objects, p.data]
      .map(function (v) {
        return v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v);
      })
      .join(' '),
    FORMS.len,
  );
}
var forms0 = sqRecords;
sqRecords = function (tids) {
  var out = forms0.apply(this, arguments);
  sqOf(S.els, tids).forEach(function (e) {
    if (e.type !== 'image') return;
    out.push({
      kind: 'note',
      id: e.id,
      topic: e.topic,
      label: 'Picture: ' + imgLabel(e),
      text: formsWords(e),
      cid: e.container || 'main',
    });
  });
  return out;
};
if (window.__calls && window.__store)
  window.__forms = {
    of: formsOf,
    search: function (q) {
      return sqExact(sqRecords({ t1: 1 }), q);
    },
  };
