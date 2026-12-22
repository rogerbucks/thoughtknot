/* ---------- typing in Document (spec/41) ----------
   Edit on a note opens its words for typing in their place, as on the canvas (77). So does a double click on them.
   A click elsewhere, Escape or Ctrl and Enter keeps the words.
   A double click on an item's name or definition opens the box of Outline (21t).
   Each save is one change with Undo, seen in every view. */
function docNoteWords(n) {
  var text = String(n.text || ''),
    words = h('div', { class: 'tk-docwords' }),
    show = function (v) {
      var nodes = v.trim() ? [].slice.call(mdDom(v).childNodes) : [h('p', { class: 'mute', text: noWords(n) })];
      words.replaceChildren.apply(words, nodes);
    };
  show(text);
  words.docType = function () {
    if (!words.isConnected) return;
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
      edSave('boardels', n.id, { text: v }, 'Edited note').catch(function (e) {
        show(text);
        handleErr(e);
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
    r.selectNodeContents(R0.ed);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  };
  docOnDouble(words, words.docType);
  return words;
}
function docOnDouble(node, run) {
  if (!canChange(T)) return;
  node.addEventListener('dblclick', function (e) {
    if (!e.target.closest('a,button,input')) run();
  });
}
/* an item's name or definition */
function docItemWords(i, field) {
  var name = field === 'name',
    label = name ? 'Name' : 'Definition',
    words = h(name ? 'b' : 'p', { class: 'tk-docwords', text: name ? nameCode(i) : i.definition });
  docOnDouble(words, function () {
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
