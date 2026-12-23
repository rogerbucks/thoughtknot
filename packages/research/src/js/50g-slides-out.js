/* ---------- PowerPoint with the same slides (spec/53). ----------
   The file of a page has the slides its Slides view shows. They are always wide and cut to fit. The deck is made inside
   the export (34), after what may not leave the app is taken out. The title slide, the citations and the references
   stay as the export makes them. */
var sldBlocks = xBlocks;
xBlocks = function (scope) {
  var B = sldBlocks.apply(this, arguments),
    pg = SLD.want && scope.kind === 'page' && pageById(scope.id);
  if (!pg || !Array.isArray(B)) return B;
  SLD.root = pg.id;
  SLD.may = sldPartMayLeave;
  try {
    var secs = sldSections(pg);
  } finally {
    SLD.may = null;
  }
  secs.forEach(function (x) {
    x.units = x.units.filter(function (u) {
      if (u.group) u.group = u.group.filter(sldMayLeave);
      return u.group ? u.group.length : sldMayLeave(u);
    });
  });
  var tried = SLD.tries[pg.id];
  delete SLD.tries[pg.id];
  try {
    var deck = sldCut(secs, { screen: 'wide', split: 'fit' }),
      marks = sldMarks(scope, B);
    B.push({ slides: pptDeck(deck, sldLines(deck, marks), marks) });
  } finally {
    if (tried) SLD.tries[pg.id] = tried;
  }
  return B;
};
function sldMayLeave(u) {
  var i = itemById(u.id);
  return !i || typeof shareBlocked !== 'function' || !shareBlocked(i);
}
/* a part is read from the store, so it must also be among the records the export left in view */
function sldPartMayLeave(r) {
  return !!(r.kind ? itemById(r.id) : cvRec(r.id)) && sldMayLeave(r);
}
/* the citation mark of each element, read from the cited rows beside the same rows without marks */
function sldMarks(scope, B) {
  var plain = ctBlocksW(scope).filter(function (b) {
      return b.ids;
    }),
    out = {};
  B.filter(function (b) {
    return b.ids;
  }).forEach(function (b, i) {
    b.ids.forEach(function (tag, k) {
      var row = function (x) {
        return x && String(x.table ? x.table.rows[k][0] : x.ul[k]);
      };
      var was = row(plain[i]),
        is = row(b);
      if (was && is.indexOf(was) === 0) out[tag.slice(2)] = is.slice(was.length);
    });
  });
  return out;
}
/* each slide as a title and its lines */
function sldLines(deck, marks) {
  return deck.slides.map(function (sl) {
    var lines = [],
      pics = [],
      group = '',
      done = {};
    sl.pieces.forEach(function (p, i) {
      if (p.g && p.g !== group) lines.push(p.g + ':');
      group = p.g;
      var held = sldHeld(p),
        n = held.node,
        text = function (e) {
          return e.textContent.replace(/\s+/g, ' ').trim();
        },
        add = [].slice.call(n.querySelectorAll('tbody tr')).map(function (r) {
          return [].slice.call(r.children).map(text).filter(Boolean).join(' \u2014 ');
        });
      if (p.pic) add = [p.say];
      else if (n.nodeName === 'UL' || n.nodeName === 'OL') add = [].slice.call(n.children).map(text);
      else if (!add.length) add = [text(n)];
      pics = pics.concat(held.pics);
      /* a picture inside a list or a paragraph: its name after the words, until the picture itself is read (50ga) */
      if (!p.pic)
        held.pics.forEach(function (x) {
          add.push(x.say);
        });
      var before = sl.pieces[i - 1];
      /* the sentences of one paragraph read on as one line */
      if (n.nodeName === 'P' && before && before.of === p.of) lines.push(lines.pop() + ' ' + add[0]);
      else lines = lines.concat(add);
      if (marks[p.id] && !done[p.id]) lines.push(lines.pop() + marks[p.id]);
      done[p.id] = 1;
    });
    return { title: sl.title + (sl.cont ? ' (cont.)' : ''), lines: lines.filter(Boolean), pics: pics };
  });
}
var sldOcSlides = ocSlides;
ocSlides = function (B, title) {
  var at = (B || []).findIndex(function (b) {
    return b && b.slides;
  });
  if (at < 0) return sldOcSlides.apply(this, arguments);
  var h2 = B.findIndex(function (b) {
      return b.h === 2;
    }),
    refs = B.findIndex(function (b, i) {
      return b.refList && i > 0;
    });
  var front = sldOcSlides(B.slice(0, h2 < 0 ? at : h2), title),
    back = (refs > 0 ? B.slice(refs - 1, refs + 1) : []).concat(B.slice(at + 1)),
    deck = B[at].slides.map(function (s0) {
      return Object.assign({}, s0, {
        lines: sldLinesLeft(s0).map(ocFnPlain),
      });
    });
  if (back.length && refs < 0) back = [{ h: 2, text: 'About this file' }].concat(back);
  return front.concat(deck, back.length ? sldOcSlides(back, title) : []);
};
var sldOffice = officeFile;
officeFile = function (scope, fmt) {
  SLD.want = fmt === 'pptx';
  try {
    return sldOffice.apply(this, arguments);
  } finally {
    SLD.want = false;
  }
};
