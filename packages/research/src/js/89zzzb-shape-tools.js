/* Canvas, making shapes (spec/40): Shapes in the dock and in Tools, and the shape of a note that exists. */
Object.assign(ICONS, { shape: 'M4 4h8v8H4zM17 11a4.500 4.500 0 1 0 0 9a4.500 4.500 0 0 0 0-9z' });
Object.keys(SHAPES).forEach(function (k) {
  ICONS['shape' + k] = SHAPES[k][5];
});
/* the shapes in a strip. pick(shape) runs with the one chosen. now is the shape something has already. */
function shapeStrip(pick, key, now_) {
  var chips = Object.keys(SHAPES).map(function (k) {
    return {
      id: k,
      icon: 'shape' + k,
      label: SHAPES[k][0],
      pressed: now_ == null ? null : now_ === k,
      run: function () {
        uiStripClose();
        pick(k);
      },
    };
  });
  if (now_ != null)
    chips.unshift({
      id: 'note',
      icon: 'note',
      label: 'Plain note',
      pressed: !now_,
      run: function () {
        uiStripClose();
        pick('');
      },
    });
  uiStripOpen(chips, 'center', key);
}
/* Shapes: press one for the middle of the view, or drag it to its place */
function shapeTools() {
  var open = UIB.strip && UIB.strip.dataset.key === 'shapes',
    bd = uiBoard();
  uiStripClose();
  if (open) return;
  if (!bd) {
    toast('Open a canvas first.');
    return;
  }
  shapeStrip(function (k) {
    cvNewHere(uiBoard().c, k);
  }, 'shapes');
}
/* Gives a note another shape, or none. Its words, links, tags and colours stay. */
function shapeSet(id, k) {
  var n = cvRec(id);
  if (!n || shapeOf(n) === k) return Promise.resolve();
  return elRun(
    function () {
      return patchOps([{ k: 'els', o: n, f: { shape: k } }]);
    },
    'Shape',
    k ? 'Made it a ' + SHAPES[k][0].toLowerCase() + ' shape.' : 'Made it a plain note.',
  ).catch(handleErr);
}
(function () {
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      b = boxOf(id, c);
    if (b && b.kind === 'note')
      A.extra = (A.extra || []).concat([
        uiAct('shape', 'Shape', function () {
          uiMenuClose();
          shapeStrip(
            function (k) {
              shapeSet(id, k);
            },
            'shape',
            shapeOf(b.o),
          );
        }),
      ]);
    return A;
  };
})();
