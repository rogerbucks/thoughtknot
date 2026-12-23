/* ---------- the pictures of a slide, in the PowerPoint file (spec/53). ----------
   Each picture, sketch and drawing is a picture of its own in the file, so it can be moved there. The deck is made
   first (50g). Its pictures are then read into image files, and the file is packed again with them. A picture that
   cannot be read, such as one on a website not allowed yet, stays as its name in words. */
var SLP = { wide: 1600, heavy: 800000, again: null, deck: [], recs: null };

/* While a file is made, a stored picture is marked with its record. Slides copy their nodes, and a mark is copied too. */
function slpMark(node, rec) {
  if (rec && SLP.recs) node.setAttribute('data-pic', SLP.recs.push(rec) - 1);
  return node;
}
/* a piece as the file needs it: its node without pictures, and the pictures it holds */
function sldHeld(p) {
  if (p.pic) return { node: p.node, pics: [{ say: p.say, of: p.node.firstChild }] };
  var figs = [].slice.call(p.node.querySelectorAll('.tk-partpic'));
  if (!figs.length) return { node: p.node, pics: [] };
  var node = p.node.cloneNode(true);
  node.querySelectorAll('.tk-partpic').forEach(function (f) {
    f.remove();
  });
  return {
    node: node,
    pics: figs.map(function (f) {
      return { say: f.lastChild.textContent, of: f.firstChild };
    }),
  };
}
/* the lines of a slide without the names of the pictures that are in the file; a name with a citation stays */
function sldLinesLeft(s0) {
  var gone = {};
  ocPicked(s0).forEach(function (p) {
    gone[p.say] = (gone[p.say] || 0) + 1;
  });
  return s0.lines.filter(function (l) {
    return !(gone[l] && gone[l]--);
  });
}

/* ---------- reading a picture ---------- */
/* a drawing has no size of its own, so it is painted large enough to stay sharp */
function slpPaint(src, shape) {
  return new Promise(function (ok, no) {
    var im = new Image();
    im.onload = function () {
      var cv = document.createElement('canvas'),
        g = cv.getContext('2d'),
        k = SLP.wide / Math.max(shape, 1);
      cv.width = Math.max(1, Math.round(k * shape));
      cv.height = Math.max(1, Math.round(k));
      g.fillStyle = '#fff';
      g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(im, 0, 0, cv.width, cv.height);
      ok(cv);
    };
    im.onerror = no;
    im.src = src;
  });
}
/* a sketch or a drawing as it is on the slide; what the page's styles add is written into the copy */
function slpInk(svg) {
  var c = svg.cloneNode(true),
    b = svg.getAttribute('viewBox').split(' '),
    shape = b[2] / b[3];
  c.removeAttribute('style');
  c.setAttribute('xmlns', NS);
  c.setAttribute('width', Math.round(1000 * shape));
  c.setAttribute('height', 1000);
  c.querySelectorAll('path').forEach(function (p) {
    if (!p.getAttribute('fill')) p.setAttribute('fill', 'none');
  });
  c.querySelectorAll('.inkhl').forEach(function (g) {
    g.setAttribute('opacity', '0.6');
  });
  return slpPaint(
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c)),
    shape,
  );
}
function slpBlob(cv, type) {
  return new Promise(function (ok, no) {
    cv.toBlob(
      function (b) {
        if (b) ok(b);
        else no(new Error('The picture could not be read.'));
      },
      type,
      0.9,
    );
  });
}
/* A PNG is exact. A photo makes a very large one, so a large picture is kept as a JPEG. */
function slpFile(cv) {
  return slpBlob(cv, 'image/png')
    .then(function (b) {
      return b.size > SLP.heavy ? slpBlob(cv, 'image/jpeg') : b;
    })
    .then(function (b) {
      return b.arrayBuffer().then(function (a) {
        return { bytes: new Uint8Array(a), ext: b.type.slice(6), w: cv.width, h: cv.height };
      });
    });
}
function slpRead(p, recs) {
  var rec = recs[p.of.getAttribute('data-pic')],
    drawn = !rec
      ? slpInk(p.of)
      : rec.svg && !rec.crop
        ? slpPaint(imgSrc(rec), rec.nw / rec.nh || 1.5)
        : iaCanvas(rec, SLP.wide);
  return drawn.then(slpFile);
}

/* ---------- in the file ---------- */
function ocPicked(s0) {
  return (s0.pics || []).filter(function (p) {
    return p.file;
  });
}
function ocPicFile(i, k, p) {
  return 'image' + (i + 1) + '_' + (k + 1) + '.' + p.file.ext;
}
/* Where each picture goes: a column beside the words, or rows when the slide has no words. A small one stays small. */
function ocPicSpots(pics, beside) {
  var cols = beside ? 1 : Math.ceil(Math.sqrt(pics.length)),
    rows = Math.ceil(pics.length / cols),
    gap = 182880,
    left = beside ? 6705600 : 838200,
    w = ((beside ? 4648200 : 10515600) - gap * (cols - 1)) / cols,
    hh = (4572000 - gap * (rows - 1)) / rows;
  return pics.map(function (p, i) {
    var k = Math.min(w / p.file.w, hh / p.file.h, 19050),
      cx = Math.round(p.file.w * k),
      cy = Math.round(p.file.h * k);
    return {
      x: Math.round(left + (i % cols) * (w + gap) + (w - cx) / 2),
      y: Math.round(1600200 + Math.floor(i / cols) * (hh + gap) + (beside ? 0 : (hh - cy) / 2)),
      cx: cx,
      cy: cy,
    };
  });
}
function ocPicXml(pics, beside) {
  return ocPicSpots(pics, beside)
    .map(function (b, i) {
      return (
        `<p:pic><p:nvPicPr><p:cNvPr id="${10 + i}" name="Picture ${i + 1}" descr="${ocX(pics[i].say.replace(/^Picture: /, ''))}"/>` +
        '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
        `<p:blipFill><a:blip r:embed="rId${2 + i}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
        `<p:spPr><a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.cx}" cy="${b.cy}"/></a:xfrm>` +
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
      );
    })
    .join('');
}

/* ---------- the file is packed, its pictures are read, and it is packed again ---------- */
var slpPack = toPptx;
toPptx = function (B, title) {
  SLP.deck = B;
  SLP.again = function () {
    return slpPack(B, title);
  };
  return slpPack.apply(this, arguments);
};
var slpOffice = officeFile;
officeFile = function (scope, fmt) {
  SLP.again = null;
  SLP.deck = [];
  var recs = (SLP.recs = []),
    again,
    pics = [];
  try {
    var out = slpOffice.apply(this, arguments);
    again = SLP.again;
  } finally {
    SLP.recs = null;
  }
  SLP.deck.forEach(function (b) {
    (b.slides || []).forEach(function (s0) {
      pics = pics.concat(s0.pics);
    });
  });
  if (fmt !== 'pptx' || !again || !pics.length) return out;
  return Promise.all(
    pics.map(function (p) {
      return Promise.resolve()
        .then(function () {
          return slpRead(p, recs);
        })
        .then(
          function (f) {
            p.file = f;
          },
          function () {},
        );
    }),
  ).then(function () {
    return Object.assign(out, { data: again() });
  });
};
