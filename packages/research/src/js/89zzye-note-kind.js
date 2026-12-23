/* The kind of a note, in its details (spec/54). A plain note is a note with no kind. Picking one keeps the same note: its
   place, links, tags, pieces and page. It is never official by this, and it opens again with its details (89zzyf). */
function ntKindGive(id, kind) {
  if (voOn(id)) return npSay('Stop the recording first.');
  NP.words.save();
  dlg.close();
  return PZ.chain
    .then(function () {
      return nnStored(id);
    })
    .then(function () {
      if (!cvRec(id)) return;
      return elmGiveKind(id, kind)
        .then(function () {
          return ntKindHere(id);
        })
        .then(function (here) {
          if (!here) return;
          openNoteAt(id);
          npSay('Now a ' + kind + ', not checked.', function () {
            return undoLast().then(function (r) {
              return r === false ? r : ntKindOver(id);
            });
          });
        });
    })
    .catch(handleErr);
}
/* after Undo it is a plain note again, and its details stay open */
function ntKindOver(id) {
  return ntKindHere(id, cvRec).then(function (here) {
    if (here) openNoteAt(id);
  });
}
/* true once this page has the note with its kind, or without one */
function ntKindHere(id, find) {
  find = find || itemById;
  var t0 = now();
  return new Promise(function (ok) {
    (function look() {
      if (find(id) || now() - t0 > PZ.wait) ok(!!find(id));
      else setTimeout(look, 30);
    })();
  });
}
function ntKindPart(n) {
  var one = function (label, k) {
    var b = npBtn(label, 'kind.' + k, function () {
      if (k) ntKindGive(n.id, k);
    });
    b.setAttribute('aria-pressed', k ? 'false' : 'true');
    return b;
  };
  return npPart(
    'kind',
    'Kind',
    h(
      'div',
      { class: 'tk-npchips', role: 'group', 'aria-label': 'Kind' },
      one('None', ''),
      KINDS.map(function (k) {
        return one(k[1], k[0]);
      }),
    ),
  );
}
(function () {
  var parts = npParts;
  npParts = function (n) {
    var out = parts.apply(this, arguments);
    if (nnNew(n.id) || !npCanEdit() || shapeOf(n) || (UI.scratch && UI.scratch.is(T.id))) return out;
    return [ntKindPart(n)].concat(out);
  };
  /* the pictures an item holds show in Document, as those of a note do */
  var item = docItem;
  docItem = function (i) {
    var el = item.apply(this, arguments);
    (Array.isArray(i.body) ? i.body : []).forEach(function (b) {
      if (b.t === 'image') el.querySelector('.tk-doctext').append(pzPicture(b));
    });
    return el;
  };
})();
