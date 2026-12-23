/* Document shows a note's drawings where they are (spec/56). A drawing that keeps to a word lies on that word there too,
   also while the words are typed. One below the words, and a picture, come under them. A slide keeps each piece apart,
   because it can stand on another slide than its word. */
var NDC = { asked: 0, see: null };

/* where each word of a note is in Document, from the corner of its text */
function ndWords(root, box) {
  var walk = document.createTreeWalker(box, 4),
    R = root.getBoundingClientRect(),
    at = document.createRange(),
    out = [],
    n;
  while ((n = walk.nextNode())) {
    var re = /\S+/g,
      m;
    while ((m = re.exec(n.nodeValue))) {
      at.setStart(n, m.index);
      at.setEnd(n, m.index + m[0].length);
      var r = at.getBoundingClientRect();
      out.push({ t: m[0], x: r.left - R.left, y: r.top - R.top });
    }
  }
  return out;
}
function ndPlace() {
  document.querySelectorAll('#view .tk-docel>.tk-doctext').forEach(function (root) {
    var ink = root.querySelectorAll(':scope>.tk-docink');
    if (!ink.length) return;
    var box = root.firstElementChild,
      words = ndWords(root, box),
      p = box.querySelector('p') || box,
      k = parseFloat(getComputedStyle(p).fontSize) / 13;
    ink.forEach(function (fig) {
      var on = fig.ndOn,
        w = nkWord(words, on);
      /* its word is gone: it comes under the words. It never goes up over what is above the note. */
      fig.classList.toggle('tk-docfree', !w);
      fig.style.left = w ? w.x + on.dx * k + 'px' : '';
      fig.style.top = w ? Math.max(-6, w.y + on.dy * k) + 'px' : '';
      fig.style.width = on.w * k + 'px';
    });
    if (NDC.see) NDC.see.observe(root);
  });
}
function ndSoon() {
  if (NDC.asked) return;
  NDC.asked = 1;
  requestAnimationFrame(function () {
    NDC.asked = 0;
    ndPlace();
  });
}
/* the pieces of a note's body in the order they have on the note, from the top down, also on a slide (50i) */
function nkOrder(r, body) {
  var m = nkRoom(r),
    y = {};
  if (!m) return body;
  m.list.concat(nkPics(m)).forEach(function (f) {
    y[f.b.id] = f.y;
  });
  var put = body
    .filter(function (b) {
      return y[b.id] != null;
    })
    .sort(function (a, b) {
      return y[a.id] - y[b.id];
    });
  return body.map(function (b) {
    return y[b.id] != null ? put.shift() : b;
  });
}
(function () {
  var pic = prtPic;
  prtPic = function (b) {
    var fig = pic.apply(this, arguments);
    if (!b.on || b.t !== 'sketch') return fig;
    /* the drawing names itself to a screen reader */
    fig.classList.add('tk-docdrawn');
    if (b.on.q == null) return fig;
    fig.classList.add('tk-docink');
    fig.ndOn = b.on;
    return fig;
  };
  var doc = docNote;
  docNote = function (n) {
    var el = doc.apply(this, arguments),
      m = nkRoom(n),
      words = m && m.bare && el.querySelector('.tk-docwords');
    if (words) words.hidden = true;
    return el;
  };
  /* its margin has Edit already */
  var edit = docPartEdit;
  docPartEdit = function (r) {
    return cvRec(r.id) && nkRoom(r) ? null : edit.apply(this, arguments);
  };
  var draw_ = draw;
  draw = function () {
    if (NDC.see) NDC.see.disconnect();
    var r = draw_.apply(this, arguments);
    ndPlace();
    return r;
  };
  if (window.ResizeObserver) NDC.see = new ResizeObserver(ndSoon);
  ['input', 'focusin', 'focusout'].forEach(function (t) {
    document.addEventListener(t, function (e) {
      if (e.target.closest && e.target.closest('.tk-docel')) ndSoon();
    });
  });
})();
