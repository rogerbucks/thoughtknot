/* Canvas, the size and the place of a box without dragging (spec/05, WCAG 2.5.7). Size and place, under More actions,
   opens number fields and Fit to content. A size is saved the way an edge that was dragged saves it, and a place the way
   a drop does, so the same rules and the same Undo apply. */
Object.assign(ICONS, { size: 'M4 14v6h6M20 10V4h-6M4 20L20 4' });

/* moves a box so that its top left corner is at x, y; a group takes everything in it along */
function szMove(b, x, y, c) {
  var dx = Math.round(x) - Math.round(b.x),
    dy = Math.round(y) - Math.round(b.y);
  if (!dx && !dy) return Promise.resolve();
  var list = cvWithin([b.o.id])
    .map(function (id) {
      var m = boxOf(id, c);
      return m && m.kind !== 'group' ? { id: id, kind: m.kind, x: m.x + dx, y: m.y + dy } : null;
    })
    .filter(Boolean);
  return cvMoveMany(list, c, '');
}
/* v is {x, y, w, h}. A side that keeps its number is not touched, so a height that follows the words goes on following
   them. */
function szSave(id, c, v) {
  var b = boxOf(id, c);
  if (!b) return Promise.resolve();
  var w = Math.max(MINW[b.kind], Math.round(v.w)),
    hh = Math.max(MINH[b.kind], Math.round(v.h)),
    edge = (w === Math.round(b.w) ? '' : 'r') + (hh === Math.round(b.h) ? '' : 'b');
  return szMove(b, v.x, v.y, c)
    .then(function () {
      var at = boxOf(id, c);
      return edge && at && resizeTo(id, c, { x: at.x, y: at.y, w: w, h: hh }, edge);
    })
    .then(function () {
      if (edge && b.kind === 'group') clearSoon(id, c);
      if (edge) toast('Now ' + w + ' wide and ' + hh + ' high.');
      render();
    });
}
function szForm(id, c) {
  var b = boxOf(id, c);
  if (!b) return;
  uiMenuClose();
  uiStripClose();
  var num = function (name, label, hint) {
    return { id: name, label: label, type: 'number', value: Math.round(b[name]), hint: hint };
  };
  openForm(
    'Size and place of ' + (uiTitleOf(b) || 'this box'),
    [
      num('w', 'Width', 'At least ' + MINW[b.kind] + '.'),
      num('h', 'Height', 'At least ' + MINH[b.kind] + '.'),
      num('x', 'From the left'),
      num('y', 'From the top'),
    ],
    'Apply',
    function (v) {
      var n = { w: +v.w, h: +v.h, x: parseFloat(v.x), y: parseFloat(v.y) };
      if (!(n.w > 0) || !(n.h > 0)) throw new Error('Type a width and a height, such as 240 and 120.');
      if (isNaN(n.x) || isNaN(n.y)) throw new Error('Type a number for each place, such as 40.');
      return szSave(id, c, n);
    },
  );
  dlg.querySelector('.frow').prepend(
    btn('Fit to content', function () {
      dlg.close();
      return fitBox(id, c);
    }),
  );
  dlg.querySelector('input').select();
}
(function () {
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      b = boxOf(id, c);
    if (b && MINW[b.kind])
      A.extra = (A.extra || []).concat([
        uiAct('size', 'Size and place', function () {
          szForm(id, c);
        }),
      ]);
    return A;
  };
})();
