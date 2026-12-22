/* Draws a page of a PDF on a canvas (spec/47), from the objects the Reader's parser finds (86a). Everything runs in the
   page and nothing is fetched. Words are drawn at their own place, size and width, in the nearest of three plain
   typefaces. Lines, fills and pictures are drawn too. Patterns, shadings and rare picture formats are left out. */
var PD_SPACES = { DeviceGray: 1, G: 1, CalGray: 1, DeviceRGB: 3, RGB: 3, CalRGB: 3, Lab: 3, DeviceCMYK: 4, CMYK: 4 };
var PD = { side: 4000, pixels: 40e6, seen: {} };

function pdOpen(u8) {
  var s = rdBin(u8);
  if (s.slice(0, 1024).indexOf('%PDF') < 0) return Promise.reject(rdErr('That file is not a PDF.'));
  var sc = rdScan(s),
    P = { bytes: u8, O: sc.O, trailers: sc.trailers, fonts: {}, pics: {} };
  return rdUnpack(P).then(function () {
    P.pages = rdPages(P);
    if (!P.pages.length) throw rdErr('No pages were found in this PDF.');
    return P;
  });
}
/* a value that a page takes from the nodes above it when it has none of its own */
function pdUp(P, node, key) {
  for (var n = 0; node && n < 40; n++) {
    if (node[key] != null) return rdGet(P, node[key]);
    node = rdGet(P, node.Parent);
  }
  return null;
}
/* the page's size in points as seen, and the change from its own space to that */
function pdBox(P, i) {
  var node = P.pages[i].node,
    b = pdUp(P, node, 'CropBox') || pdUp(P, node, 'MediaBox'),
    t = (((pdUp(P, node, 'Rotate') | 0) % 360) + 360) % 360;
  b = Array.isArray(b) && b.length === 4 ? b.map(Number) : [0, 0, 612, 792];
  var x0 = Math.min(b[0], b[2]),
    y0 = Math.min(b[1], b[3]),
    w = Math.abs(b[2] - b[0]) || 612,
    ht = Math.abs(b[3] - b[1]) || 792;
  var m = {
    0: [1, 0, 0, -1, -x0, y0 + ht],
    90: [0, 1, 1, 0, -y0, -x0],
    180: [-1, 0, 0, 1, x0 + w, -y0],
    270: [0, -1, -1, 0, y0 + ht, x0 + w],
  }[t] || [1, 0, 0, -1, -x0, y0 + ht];
  return t % 180 ? { w: ht, h: w, m: m } : { w: w, h: ht, m: m };
}

/* ---------- typefaces ---------- */
function pdFace(P, ref) {
  var f = rdGet(P, ref) || {},
    d = rdGet(P, f.DescendantFonts),
    in_ = d ? rdGet(P, d[0]) || {} : f,
    fd = rdGet(P, in_.FontDescriptor) || {},
    n = rdName(rdGet(P, f.BaseFont)),
    fl = fd.Flags | 0;
  var mono = fl & 1 || /courier|mono|consol/i.test(n),
    serif = !/sans|arial|helvet/i.test(n) && (fl & 2 || /times|serif|roman|garamond|georgia|cambria|cmr/i.test(n));
  return (
    (fl & 64 || /italic|oblique/i.test(n) ? 'italic ' : '') +
    (/bold|black|heavy|semibold/i.test(n) || fd.StemV > 130 ? '700 ' : '400 ') +
    '100px ' +
    (mono
      ? 'ui-monospace,Menlo,Consolas,monospace'
      : serif
        ? 'Georgia,"Times New Roman",serif'
        : 'Arial,Helvetica,sans-serif')
  );
}

/* ---------- colours ---------- */
function pdRgb(c) {
  var k = function (x) {
    return Math.round(255 * Math.min(1, Math.max(0, +x || 0)));
  };
  if (c.length >= 4)
    return [0, 1, 2].map(function (i) {
      return k((1 - c[i]) * (1 - c[3]));
    });
  return c.length === 3 ? c.map(k) : [k(c[0]), k(c[0]), k(c[0])];
}
/* a colour space as {n: numbers for each colour, to: those numbers to red, green and blue} */
function pdSpace(P, v, res) {
  v = rdGet(P, v);
  var named = rdName(v),
    own = named && (rdGet(P, (rdGet(P, res) || {}).ColorSpace) || {})[named];
  if (own) v = rdGet(P, own);
  var kind = rdName(Array.isArray(v) ? rdGet(P, v[0]) : v);
  if (PD_SPACES[kind]) return { n: PD_SPACES[kind], to: pdRgb };
  if (kind === 'ICCBased') return { n: (rdGet(P, v[1]) || {}).N || 3, to: pdRgb };
  if (kind === 'Pattern') return { n: 0, to: null };
  if (kind === 'Indexed' || kind === 'I') {
    var base = pdSpace(P, v[1], res),
      rec = v[3] && v[3].r != null ? P.O[v[3].r] : null,
      tab = rec && rec.raw ? rec.dec || '' : (rdGet(P, v[3]) || {}).s || '';
    return {
      n: 1,
      list: true,
      to: function (c) {
        var o = [];
        for (var i = 0; i < base.n; i++) o.push(tab.charCodeAt((c[0] | 0) * base.n + i) / 255);
        return base.to(o);
      },
    };
  }
  /* a spot colour: its full strength is known, and paler tints are mixed with white */
  if (kind === 'Separation' || kind === 'DeviceN') {
    var alt = pdSpace(P, v[2], res),
      fn = rdGet(P, v[3]) || {},
      full = Array.isArray(fn.C1) && fn.C1.length === alt.n ? alt.to(fn.C1) : [0, 0, 0],
      names = rdGet(P, v[1]);
    return {
      n: Array.isArray(names) ? names.length : 1,
      to: function (c) {
        var t = Math.max.apply(null, c);
        return full.map(function (x) {
          return Math.round(255 - (255 - x) * t);
        });
      },
    };
  }
  return { n: 1, to: pdRgb };
}

/* ---------- pictures ---------- */
/* undoes the row by row packing that PNG style filters use */
function pdUnfilter(u, p) {
  var bpp = Math.max(1, ((p.Colors || 1) * (p.BitsPerComponent || 8)) >> 3),
    row = Math.ceil(((p.Columns || 1) * (p.Colors || 1) * (p.BitsPerComponent || 8)) / 8),
    n = Math.floor(u.length / (row + 1)),
    o = new Uint8Array(n * row);
  for (var y = 0; y < n; y++) {
    var k = u[y * (row + 1)];
    for (var x = 0; x < row; x++) {
      var at = y * row + x,
        a = x >= bpp ? o[at - bpp] : 0,
        b = y ? o[at - row] : 0,
        c = x >= bpp && y ? o[at - row - bpp] : 0,
        g = 0;
      if (k === 1) g = a;
      else if (k === 2) g = b;
      else if (k === 3) g = (a + b) >> 1;
      else if (k === 4) {
        var pa = Math.abs(b - c),
          pb = Math.abs(a - c),
          pc = Math.abs(a + b - 2 * c);
        g = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      o[at] = u[y * (row + 1) + 1 + x] + g;
    }
  }
  return o;
}
/* a picture's bytes with its packing taken off. jpg: a photo the browser itself can open. */
function pdData(P, rec) {
  var fs = rdFilters(rec.v),
    ps = rdGet(P, rec.v.DecodeParms || rec.v.DP),
    u = P.bytes.subarray(rec.raw[0], rec.raw[1]);
  ps = Array.isArray(ps) ? ps : [ps];
  var step = function (i) {
    var f = fs[i],
      p = rdGet(P, ps[i]) || {};
    if (!f) return Promise.resolve({ u: u });
    if (f === 'DCTDecode' || f === 'DCT') return Promise.resolve({ jpg: u });
    var job = null;
    if (f === 'FlateDecode' || f === 'Fl') job = rdInflate(u);
    if (f === 'ASCII85Decode' || f === 'A85') job = Promise.resolve(rdA85(rdBin(u)));
    if (f === 'ASCIIHexDecode' || f === 'AHx') job = Promise.resolve(rdHex(rdBin(u)));
    if (!job) return Promise.resolve(null);
    return job.then(function (x) {
      u = p.Predictor >= 10 ? pdUnfilter(x, p) : x;
      return step(i + 1);
    });
  };
  return step(0);
}
/* numbers of any whole width, row by row, each row starting on a whole byte */
function pdSamples(u, w, ht, n, bits) {
  if (bits === 8) return u;
  var o = new Uint16Array(w * ht * n),
    row = Math.ceil((w * n * bits) / 8);
  for (var y = 0; y < ht; y++)
    for (var x = 0; x < w * n; x++) {
      var at = x * bits,
        b = u[y * row + (at >> 3)] || 0;
      o[y * w * n + x] = bits === 16 ? b : (b >> (8 - bits - (at & 7))) & ((1 << bits) - 1);
    }
  return o;
}
function pdCanvas(w, ht) {
  var c = document.createElement('canvas');
  c.width = w;
  c.height = ht;
  return c;
}
/* A picture as a canvas, or null when it cannot be drawn. A stencil comes in black and is coloured when it is used. */
function pdPicture(P, rec, res) {
  var v = rec.v,
    w = rdGet(P, v.Width) | 0,
    ht = rdGet(P, v.Height) | 0,
    stencil = v.ImageMask === true;
  if (!w || !ht || w * ht > PD.pixels) return Promise.resolve(null);
  var soft = v.SMask && v.SMask.r != null ? P.O[v.SMask.r] : null,
    bits = stencil ? 1 : rdGet(P, v.BitsPerComponent) || 8,
    cv = rdGet(P, v.ColorSpace),
    tab = Array.isArray(cv) && cv[3] && cv[3].r != null ? P.O[cv[3].r] : null;
  return Promise.all([
    pdData(P, rec),
    soft && soft.raw ? pdPicture(P, soft, res) : null,
    tab && tab.raw ? rdStream(P, tab) : null,
  ])
    .then(function (r) {
      if (!r[0]) return null;
      var c = pdCanvas(w, ht),
        g = c.getContext('2d');
      if (r[0].jpg)
        return createImageBitmap(new Blob([r[0].jpg], { type: 'image/jpeg' })).then(function (bm) {
          g.drawImage(bm, 0, 0, w, ht);
          return pdMask(c, r[1]);
        });
      var sp = stencil ? { n: 1 } : pdSpace(P, v.ColorSpace, res),
        d = rdGet(P, v.Decode),
        flip = Array.isArray(d) && d[0] > d[1],
        px = pdSamples(r[0].u, w, ht, sp.n, bits),
        top = sp.list ? 1 : (1 << Math.min(bits, 8)) - 1,
        im = g.createImageData(w, ht),
        memo = {};
      for (var i = 0; i < w * ht; i++) {
        var one = px[i * sp.n],
          rgb = null;
        if (stencil) rgb = !one === !flip ? [0, 0, 0] : null;
        else {
          rgb = sp.n === 1 ? memo[one] : null;
          if (!rgb) {
            var cs = [];
            for (var k = 0; k < sp.n; k++) cs.push(flip ? 1 - px[i * sp.n + k] / top : px[i * sp.n + k] / top);
            rgb = sp.to ? sp.to(cs) : [255, 255, 255];
            if (sp.n === 1) memo[one] = rgb;
          }
        }
        if (rgb) im.data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
      }
      g.putImageData(im, 0, 0);
      return pdMask(c, r[1]);
    })
    .catch(function () {
      return null;
    });
}
/* a second, grey picture says how clear each part of the first is */
function pdMask(c, soft) {
  if (!soft) return c;
  var g = c.getContext('2d'),
    m = pdCanvas(c.width, c.height),
    mg = m.getContext('2d');
  mg.drawImage(soft, 0, 0, c.width, c.height);
  var a = mg.getImageData(0, 0, c.width, c.height).data,
    im = g.getImageData(0, 0, c.width, c.height);
  for (var i = 0; i < a.length; i += 4) im.data[i + 3] = a[i];
  g.putImageData(im, 0, 0);
  return c;
}
/* Everything a page's drawing needs is loaded before it starts: the typefaces, and the pictures on it or in its forms. */
function pdLoad(P, res, depth) {
  res = rdGet(P, res) || {};
  var X = rdGet(P, res.XObject) || {},
    F = rdGet(P, res.Font) || {};
  Object.keys(F).forEach(function (k) {
    if (F[k] && F[k].r != null && !P.fonts['f' + F[k].r]) P.fonts['f' + F[k].r] = pdFace(P, F[k]);
  });
  return Promise.all(
    Object.keys(X).map(function (k) {
      var rec = X[k] && X[k].r != null ? P.O[X[k].r] : null;
      if (!rec || !rec.raw || !rec.v) return null;
      if (rdName(rec.v.Subtype) === 'Form') return depth < 4 ? pdLoad(P, rec.v.Resources || res, depth + 1) : null;
      if (P.pics[X[k].r]) return null;
      return pdPicture(P, rec, res).then(function (c) {
        if (c) c.stencil = rec.v.ImageMask === true;
        P.pics[X[k].r] = c;
      });
    }),
  );
}
/* one page on a canvas of this many device pixels across. Resolves to the canvas. */
function pdDraw(P, i, across) {
  var pg = P.pages[i],
    box = pdBox(P, i),
    k = Math.min(across, PD.side) / box.w;
  k = Math.min(k, PD.side / box.h);
  var list = rdGet(P, pg.node.Contents),
    from = Array.isArray(list) ? list : pg.node.Contents ? [pg.node.Contents] : [];
  return Promise.all(
    from.map(function (x) {
      return rdStream(P, x && x.r != null ? P.O[x.r] : null);
    }),
  ).then(function (parts) {
    return Promise.all([rdFonts(P, pg.res, 0), pdLoad(P, pg.res, 0)]).then(function (r) {
      var c = pdCanvas(Math.max(1, Math.round(box.w * k)), Math.max(1, Math.round(box.h * k))),
        g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.setTransform(k, 0, 0, k, 0, 0);
      g.transform.apply(g, box.m);
      pdRun(P, g, parts.join('\n'), r[0], pg.res, pdState(), 0);
      P.pics = {};
      return c;
    });
  });
}
