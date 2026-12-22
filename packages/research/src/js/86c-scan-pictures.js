/* ---------- Scanned pages, part 1: the page pictures (spec/34). ---------- */
/* A scanned PDF holds a picture of each page and no words. The pictures are taken out of the file here, in the page.
   Nothing here sends anything: 86d reads the words, when the person asks. */
var SCAN = { busy: '', max: 8, side: 1800, save: 10 };

/* ---------- the page pictures. ---------- */
/* Undoes the PNG row filters a packed picture may use. */
function scanUnfilter(u, w, comps, bits) {
  var bpp = Math.max(1, (comps * bits) >> 3),
    row = Math.ceil((w * comps * bits) / 8),
    rows = Math.floor(u.length / (row + 1)),
    out = new Uint8Array(row * rows);
  for (var y = 0; y < rows; y++) {
    var f = u[y * (row + 1)];
    for (var x = 0; x < row; x++) {
      var v = u[y * (row + 1) + 1 + x],
        a = x >= bpp ? out[y * row + x - bpp] : 0,
        b = y ? out[(y - 1) * row + x] : 0,
        c = y && x >= bpp ? out[(y - 1) * row + x - bpp] : 0;
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        var pa = Math.abs(b - c),
          pb = Math.abs(a - c),
          pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * row + x] = v & 255;
    }
  }
  return out;
}
/* Plain grey, black and white, or colour samples become a canvas. */
function scanRaw(u, v, P) {
  var w = rdGet(P, v.Width) | 0,
    ht = rdGet(P, v.Height) | 0,
    bits = v.ImageMask === true ? 1 : rdGet(P, v.BitsPerComponent) | 0 || 8,
    cs = rdName(rdGet(P, v.ColorSpace)),
    comps = cs === 'DeviceRGB' ? 3 : cs === 'DeviceGray' || v.ImageMask === true ? 1 : 0,
    parms = rdGet(P, v.DecodeParms);
  if (Array.isArray(parms)) parms = rdGet(P, parms[parms.length - 1]);
  if (!comps || (bits !== 8 && !(bits === 1 && comps === 1))) return null;
  if (parms && parms.Predictor >= 10) u = scanUnfilter(u, w, comps, bits);
  else if (parms && parms.Predictor === 2) return null;
  var dec = rdGet(P, v.Decode),
    flip = Array.isArray(dec) && dec[0] === 1,
    row = Math.ceil((w * comps * bits) / 8);
  if (!w || !ht || w * ht > 60e6 || u.length < row * ht) return null;
  var cv = document.createElement('canvas');
  cv.width = w;
  cv.height = ht;
  var g = cv.getContext('2d'),
    im = g.createImageData(w, ht);
  for (var y = 0; y < ht; y++)
    for (var x = 0; x < w; x++) {
      var o = (y * w + x) * 4;
      for (var k = 0; k < 3; k++) {
        var s =
          bits === 1
            ? ((u[y * row + (x >> 3)] >> (7 - (x & 7))) & 1) * 255
            : u[y * row + x * comps + (comps === 3 ? k : 0)];
        im.data[o + k] = flip ? 255 - s : s;
      }
      im.data[o + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  return cv;
}
/* The picture objects a page draws, also inside one form. Small ones, such as a logo, are not the page. */
function scanObjects(P, res, depth, out) {
  var X = rdGet(P, (rdGet(P, res) || {}).XObject) || {};
  Object.keys(X).forEach(function (k) {
    var rec = X[k] && X[k].r != null ? P.O[X[k].r] : null,
      v = rec && rec.v;
    if (!v) return;
    if (rdName(v.Subtype) === 'Form' && depth < 2) scanObjects(P, v.Resources || res, depth + 1, out);
    else if (rdName(v.Subtype) === 'Image' && (rdGet(P, v.Width) | 0) >= 200) out.push(rec);
  });
  return out;
}
/* One picture as a canvas no larger than Claude needs, or null when it is packed in a way a browser cannot open. */
function scanPicture(P, rec) {
  var fs = rdFilters(rec.v),
    last = fs[fs.length - 1],
    jpeg = last === 'DCTDecode' || last === 'DCT',
    data = P.bytes.subarray(rec.raw[0], rec.raw[1]),
    job;
  if (jpeg && fs.length === 1) job = Promise.resolve(data);
  else {
    var part = {
      v: { Filter: (Array.isArray(rec.v.Filter) ? rec.v.Filter : [rec.v.Filter]).slice(0, jpeg ? -1 : undefined) },
      raw: rec.raw,
    };
    if (
      rdFilters(part.v).some(function (f) {
        return !/^(FlateDecode|Fl|ASCIIHexDecode|AHx|ASCII85Decode|A85)$/.test(f);
      })
    )
      return Promise.resolve(null);
    job = rdStream(P, part).then(rdBytes);
  }
  return job
    .then(function (u) {
      if (!jpeg) return scanRaw(u, rec.v, P);
      return createImageBitmap(new Blob([u], { type: 'image/jpeg' }));
    })
    .then(function (im) {
      if (!im) return null;
      var k = Math.min(1, SCAN.side / Math.max(im.width, im.height)),
        cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(im.width * k));
      cv.height = Math.max(1, Math.round(im.height * k));
      var g = cv.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(im, 0, 0, cv.width, cv.height);
      return cv;
    })
    .catch(function () {
      return null;
    });
}
/* A page's pictures, ready to send. The parsed file is kept for this visit only. */
function scanPage(d, n) {
  if (!d.scan) return Promise.reject(rdErr('Choose the file again first.'));
  if (!d.scan.P) {
    var s = rdBin(d.scan.u8),
      sc = rdScan(s),
      P = { bytes: d.scan.u8, O: sc.O, trailers: sc.trailers, fonts: {} };
    d.scan.P = rdUnpack(P).then(function () {
      return { P: P, pages: rdPages(P) };
    });
  }
  return d.scan.P.then(function (f) {
    var pg = f.pages[n - 1],
      recs = pg ? scanObjects(f.P, pg.res, 0, []) : [];
    if (!recs.length) throw rdErr('page ' + n + ' holds no picture of a page.');
    if (recs.length > SCAN.max) throw rdErr('page ' + n + ' is cut into too many pictures.');
    return Promise.all(
      recs.map(function (r) {
        return scanPicture(f.P, r);
      }),
    );
  }).then(function (cvs) {
    if (
      cvs.some(function (c) {
        return !c;
      })
    )
      throw rdErr(
        'page ' + n + ' is stored in a way this app cannot open. Save the scan again as a PDF with JPEG pictures.',
      );
    return cvs;
  });
}
function scanBlob(cv) {
  return new Promise(function (ok, no) {
    cv.toBlob(function (b) {
      if (b) ok(b);
      else no(rdErr('A page could not be prepared.'));
    }, 'image/png');
  });
}
