/* The buttons of a sketch inside a note (spec/47): its pen, highlighter, eraser, colours, Undo and room. */
function skOpenBtn(w) {
  return tbtn('Draw', 'secondary', function () {
    var was = PZ.rows[SK.open];
    SK.open = w.b.id;
    if (was && was.v.bar) skDraw(was.v);
    skDraw(w);
    w.bar.querySelector('button').focus();
  });
}
function skTools(w) {
  var kind = SK.tool === 'hl' ? 'hl' : 'pen',
    pick = function (ic, label, k) {
      return ibtn({
        icon: ic,
        label: label,
        pressed: SK.tool === k,
        bar: k === 'eraser' ? null : uiColGet(k),
        onclick: function () {
          SK.tool = k;
          skDraw(w);
        },
      });
    },
    dot = function (c) {
      return h('button', {
        type: 'button',
        class: 'tk-skcol',
        style: 'color:' + c,
        'aria-label': uiColName(c),
        title: uiColName(c),
        'aria-pressed': uiHex(uiColGet(kind)) === uiHex(c) ? 'true' : 'false',
        onclick: function () {
          uiColSet(kind, c);
          skDraw(w);
        },
      });
    };
  return [pick('pen', 'Pen', 'pen'), pick('highlighter', 'Highlighter', 'hl'), pick('eraser', 'Eraser', 'eraser')]
    .concat(SK.tool === 'eraser' ? [] : UI_COLS[kind].quick.map(dot), [
      ibtn({
        icon: 'undo',
        label: w.face ? 'Undo the last stroke' : 'Undo in this sketch',
        onclick: function () {
          skUndo(w);
        },
      }),
      w.face
        ? null
        : tbtn('Taller', 'secondary', function () {
            var high = Math.min(10, Math.round((w.b.h + 0.25) * 100) / 100);
            if (PZ.draft && PZ.draft.id === w.b.id) PZ.draft.h = high;
            else pzSet(w.id, w.b.id, { h: high }).catch(handleErr);
            w.b = Object.assign({}, w.b, { h: high });
            skDraw(w);
          }),
      tbtn('Done', 'primary', function () {
        SK.open = '';
        skDraw(w);
        if (w.face) NP.words.R.ed.focus();
        else w.bar.querySelector('button').focus();
      }),
    ])
    .filter(Boolean);
}
/* the sketch as a picture on white paper, for Claude to look at */
function skCanvas(b, wide) {
  var cv = document.createElement('canvas'),
    g = cv.getContext('2d'),
    k = wide / 1000;
  cv.width = wide;
  cv.height = Math.round(wide * b.h);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, cv.width, cv.height);
  g.scale(k, k);
  g.lineCap = g.lineJoin = 'round';
  b.s.forEach(function (x) {
    g.globalAlpha = x.h ? 0.35 : 1;
    g.strokeStyle = uiHex(x.c);
    g.lineWidth = x.w;
    g.beginPath();
    inkPts({ pts: x.p }).forEach(function (p, i) {
      if (i) g.lineTo(p.x, p.y);
      else g.moveTo(p.x, p.y);
    });
    g.stroke();
  });
  return cv;
}
