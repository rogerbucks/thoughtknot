/* ---------- typing in Document (spec/41) ----------
   A click on words opens them for typing in their place, as on the canvas (77).
   The caret goes where the click was. Edit beside them opens them too. A click elsewhere, Escape or Ctrl and Enter keeps the words.
   A click on an item's name or definition opens the box of Outline (21t).
   Each save is one change with Undo, seen in every view. */
function docNoteWords(n) {
  return docWords(n.text, noWords(n), function (v) {
    return edSave('boardels', n.id, { text: v }, 'Edited note');
  });
}
/* the words of a text piece inside a note or an item */
function docPieceWords(id, b) {
  return docWords(b.text, '(empty)', function (v) {
    return pzSet(id, b.id, { text: v }, 'Edited note.');
  });
}
function docWords(said, empty, save) {
  var text = String(said || ''),
    words = h('div', { class: 'tk-docwords' }),
    show = function (v) {
      var nodes = v.trim() ? [].slice.call(mdDom(v).childNodes) : [h('p', { class: 'mute', text: empty })];
      words.replaceChildren.apply(words, nodes);
    };
  show(text);
  words.docType = function (e) {
    if (!words.isConnected) return;
    var spot = docSpot(words, e);
    var row = words.closest('.tk-docel'),
      done = false,
      R0 = richSurface(text, 'Note', {
        key: function (e) {
          if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return false;
          e.preventDefault();
          finish();
          var edit = row.querySelector('.tk-docedit');
          if (edit) edit.focus({ preventScroll: true });
          return true;
        },
      });
    function finish() {
      if (done) return;
      done = true;
      S.endEdit = ED.open = null;
      var v = R0.md();
      R0.wrap.replaceWith(words);
      row.classList.remove('tk-doctyping');
      if (ED.missed) setTimeout(render, 0);
      ED.missed = false;
      if (v === R0.base.trim()) return;
      show(v);
      save(v).catch(function (er) {
        show(text);
        handleErr(er);
      });
    }
    R0.wrap.addEventListener('focusout', function () {
      setTimeout(function () {
        if (!R0.wrap.contains(document.activeElement)) finish();
      }, 0);
    });
    words.replaceWith(R0.wrap);
    row.classList.add('tk-doctyping');
    /* a redraw waits while the words are open (21t) */
    ED.open = R0.wrap;
    S.endEdit = finish;
    R0.ed.focus();
    var r = document.createRange(),
      sel = window.getSelection();
    if (!docSpotSet(r, R0.ed, spot)) {
      r.selectNodeContents(R0.ed);
      r.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(r);
  };
  docOnClick(words, words.docType);
  return words;
}
/* A click types. One that selected words, or that is on a link, does not. */
function docOnClick(node, run) {
  if (!canChange(T)) return;
  node.classList.add('tk-doccan');
  node.addEventListener('click', function (e) {
    var sel = window.getSelection();
    if (e.target.closest('a,button,input') || (sel && !sel.isCollapsed && sel.containsNode(node, true))) return;
    run(e);
  });
}
/* Where a click fell in the words, as the way down to it. The caret then goes to the same place in the typing box. */
function docSpot(words, e) {
  var d = document,
    at = null;
  if (!e || e.clientX == null) return null;
  if (d.caretPositionFromPoint) at = d.caretPositionFromPoint(e.clientX, e.clientY);
  else if (d.caretRangeFromPoint) at = d.caretRangeFromPoint(e.clientX, e.clientY);
  var n = at && (at.offsetNode || at.startContainer),
    way = [];
  if (!n || !words.contains(n)) return null;
  var off = at.offsetNode ? at.offset : at.startOffset;
  for (; n !== words; n = n.parentNode) way.unshift([].indexOf.call(n.parentNode.childNodes, n));
  return { way: way, off: off };
}
function docSpotSet(range, ed, spot) {
  if (!spot) return false;
  var n = spot.way.reduce(function (x, i) {
    return x && x.childNodes[i];
  }, ed);
  if (!n) return false;
  range.setStart(n, Math.min(spot.off, n.nodeType === 3 ? n.length : n.childNodes.length));
  range.collapse(true);
  return true;
}
/* an item's name or definition */
function docItemWords(i, field) {
  var name = field === 'name',
    label = name ? 'Name' : 'Definition',
    words = h(name ? 'b' : 'p', { class: 'tk-docwords', text: name ? nameCode(i) : i.definition });
  docOnClick(words, function () {
    var line = edEdit({
      label: label,
      text: String(i[field] || ''),
      multi: !name,
      save: function (v) {
        var f = {};
        f[field] = v;
        return edSave('items', i.id, f, 'Edited ' + label.toLowerCase());
      },
    });
    words.replaceWith(line);
    line.addEventListener('focus', function () {
      line.replaceWith(words);
    });
    line.click();
  });
  return words;
}
