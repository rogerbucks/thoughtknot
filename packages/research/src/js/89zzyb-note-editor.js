/* A new note opens in the editor (spec/47). The cursor is in the words. An empty sketch under them is ready for a pen
   or a finger. It is the note's details, set out for a start. What is empty is never saved. */
function nnOpen(id, c) {
  openNoteAt(id);
  if (!npOn() || NP.id !== id) return;
  NP.fresh = c;
  var box = document.getElementById('tkNote'),
    bar = PZ.el.querySelector('.tk-pzbar'),
    title = document.getElementById('tkNoteTitle'),
    close = dlg.querySelector('.dhead > button:last-child');
  box.classList.add('tk-npfresh');
  title.textContent = 'New note';
  close.before(tbtn('Next note', 'quiet', nnNext, 'tkNoteNext'));
  /* the tools come first, where the keyboard of a phone leaves them in view */
  var sound = bar.querySelector('.tk-pzsound');
  if (sound) PZ.el.append(sound);
  bar.append(nnFormat());
  bar.addEventListener('mousedown', function (e) {
    e.preventDefault();
  });
  NP.words.el.before(bar);
  /* what the panel says goes below, so nothing moves under a pen */
  PZ.el.after(document.getElementById('tkNoteSay'));
  /* drawing leaves the words: they are saved, and a phone puts its keyboard away */
  PZ.list.addEventListener('pointerdown', function (e) {
    if (e.target.closest('svg.tk-sk') && NP.words) NP.words.R.ed.blur();
  });
  if (SK.tool === 'eraser') SK.tool = 'pen';
  skNew(id, uiPhone() ? 0.7 : 0.6);
  /* the pad was here before anything else, so its moment is that of its first stroke */
  PZ.draft.first = true;
  NP.words.el.addEventListener('input', nnBlank);
  nnBlank();
  dlg.querySelector('.dbox').scrollTop = 0;
  NP.words.R.ed.focus();
}
/* an empty note says where to type */
function nnBlank() {
  if (NP.words) NP.words.el.classList.toggle('tk-nnblank', !NP.words.R.md());
}
function nnFormat() {
  var b = h(
    'button',
    {
      type: 'button',
      class: 'tk-btn tk-secondary',
      id: 'tkNoteFormat',
      'aria-pressed': 'false',
      onclick: function () {
        var on = NP.words.el.classList.toggle('tk-nnformat');
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        NP.words.R.ed.focus();
      },
    },
    icon('textcol'),
    h('span', { text: 'Format' }),
  );
  return b;
}
/* Escape and Ctrl+Enter keep the words and close, as typing on the canvas does. With Shift, the next note opens. */
function nnKey(e) {
  var enter = e.key === 'Enter' && (e.metaKey || e.ctrlKey);
  if (e.key !== 'Escape' && !enter) return false;
  e.preventDefault();
  if (enter && e.shiftKey) nnNext();
  else dlg.close();
  return true;
}
/* Saves this note and opens another just under it, in the same place on the screen. */
function nnNext() {
  var id = NP.id,
    c = NP.fresh,
    b = boxOf(id, c),
    o = nnOwn(id),
    blank = o && !o.saving && !o.due && !NP.words.dirty();
  if (!b || !c) return dlg.close();
  /* nothing in this one yet: it is the next note already */
  if (blank && !voOn(id)) return NP.words.R.ed.focus();
  var at = nnUnder(b, c);
  nnLeave();
  uiNewNote(c, at.x, at.y);
}
/* the first free place under a box */
function nnUnder(b, c) {
  var y = b.y + Math.max(b.h, 60) + 24,
    bs = boardBoxes(c),
    hit = function (q) {
      return q.o.id !== b.o.id && q.x < b.x + TW + 12 && q.x + q.w > b.x - 12 && q.y < y + 72 && q.y + q.h > y - 12;
    };
  for (var i = 0, q; i < 200 && (q = bs.find(hit)); i++) y = q.y + q.h + 24;
  return { x: b.x + TW / 2, y: y + 20 };
}
/* what closing the note does, while the panel stays open for the next one */
function nnLeave() {
  var id = NP.id;
  NP.words.save();
  NP.words = null;
  Object.keys(PZ.rows).forEach(function (k) {
    if (PZ.rows[k].v.save) PZ.rows[k].v.save();
  });
  PZ.el = null;
  voStop();
  nnClosed(id);
}
(function () {
  /* a note that holds pieces opens in the editor too, where they are */
  var edit = inlineEdit;
  inlineEdit = function (svg, id) {
    var n = uiNew() && (trNote(id) || itemById(id));
    if (!n || shapeOf(n) || !(n.body || []).some(pzShown)) return edit.apply(this, arguments);
    if (S.endEdit) S.endEdit();
    openNoteAt(id, 'words');
  };
})();
