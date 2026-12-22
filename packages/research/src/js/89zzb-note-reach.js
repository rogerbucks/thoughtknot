/* Where a note's pieces are read outside its own panel (spec/47): search, the Document view, exports and what Claude is
   told about the canvas. Words that nobody checked say so everywhere. */
function noteWhole(n) {
  var more = n && Array.isArray(n.body) && n.body.length ? cardText(n.id) : '';
  return more ? [n.text, more].filter(Boolean).join('\n\n') : (n && n.text) || '';
}
(function () {
  /* a copy has the same words, and nobody has checked it yet */
  var bare_ = copyBare;
  copyBare = function () {
    var o = bare_.apply(this, arguments);
    if (Array.isArray(o.body))
      o.body = o.body.map(function (b) {
        return b.ok ? Object.assign({}, b, { ok: null }) : b;
      });
    return o;
  };
  var recs = sqRecords;
  sqRecords = function () {
    var out = recs.apply(this, arguments);
    out.forEach(function (r) {
      if (r.kind !== 'note' && r.kind !== 'link') return;
      var n = recNow('boardels', r.id);
      if (n && n.body) r.text = [r.text, cardText(n.id)].join(' ');
    });
    return out;
  };
  var note = docNote;
  docNote = function (n) {
    var el = note.apply(this, arguments);
    if (Array.isArray(n.body) && n.body.length) el.querySelector('.tk-doctext').append(mdDom(cardText(n.id)));
    return el;
  };
  var state = boardState;
  boardState = function () {
    var st = state.apply(this, arguments);
    st.notes.forEach(function (x) {
      var n = recNow('boardels', x.id);
      if (n && n.body) x.more = trunc(cardText(x.id), 4000);
    });
    return st;
  };
})();
/* the mock runtime's scenarios read a note the way the rest of the app does */
if (window.__calls && window.__store)
  window.__pieces = {
    reads: function (id, page) {
      var n = cvRec(id);
      return {
        search: sqRecords({ [T.id]: 1 })
          .filter(function (r) {
            return r.id === id;
          })
          .map(function (r) {
            return r.text;
          })
          .join(),
        export: JSON.stringify(xBlocks({ kind: 'page', id: page })),
        document: docNote(n, null).textContent,
        claude: JSON.stringify(boardState().notes),
      };
    },
    copy: function (id) {
      return cvCopy([id], uiBoard().c, 300, 0);
    },
  };
