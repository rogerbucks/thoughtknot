/* ---------- links and pictures in Word and PDF files (spec/33). ----------
   A Word or PDF file has the web links of its words, and the pictures of a page where the page has them. The blocks
   of the export (34) say where each one goes. Pictures are read into image files first, as for slides (50ga), and then
   the file is made. A picture that cannot be read, such as one on a website not allowed yet, stays as its name. */
var OCP = { want: false, recs: null };

/* ---------- links ---------- */
/* an address as a file needs it: whole, and in plain characters. Anything but a web address gives ''. */
function ocUrl(u) {
  try {
    var x = new URL(String(u));
  } catch (e) {
    return '';
  }
  if (!/^https?:$/.test(x.protocol)) return '';
  return x.href.replace(/[^\x21-\x7e]|["<>\\^`{|}]/g, encodeURIComponent);
}
/* Words cut into [{t, u, b}]: u is the address where they are a link. lead {n, u} links the first n characters. */
function ocSegs(text, lead, bold) {
  var t = String(text == null ? '' : text),
    out = [],
    add = function (s0, u) {
      if (s0) out.push({ t: s0, u: u || null, b: !!bold });
    },
    from = lead && lead.u ? lead.n : 0,
    at = from;
  if (from) add(t.slice(0, from), lead.u);
  t.slice(from).replace(/https?:\/\/[^\s<>"[\]]+/g, function (m, i) {
    /* a full stop or a bracket after an address belongs to the sentence */
    var u = m.replace(/[.,;:!?'\u201d\u2019*_]+$/, '');
    while (/\)$/.test(u) && u.split(')').length > u.split('(').length)
      u = u.slice(0, -1).replace(/[.,;:!?'\u201d\u2019*_]+$/, '');
    var href = ocUrl(u);
    if (!href) return m;
    add(t.slice(at, from + i));
    add(u, href);
    at = from + i + u.length;
    return m;
  });
  add(t.slice(at));
  return out.length ? out : [{ t: '', u: null, b: !!bold }];
}
/* the name of an item in a table is a link to the item's own page on the web */
function ocItemLinks(b) {
  if (!b.table || !b.ids) return b;
  return Object.assign({}, b, {
    links: b.ids.map(function (tag, k) {
      var i = tag.slice(0, 2) === 'i:' && itemById(tag.slice(2)),
        name = i ? i.name + (i.code ? ' (' + i.code + ')' : '') : '',
        u = i && ocUrl(i.url);
      return u && String(b.table.rows[k][0]).indexOf(name) === 0 ? { n: name.length, u: u } : null;
    }),
  });
}

/* ---------- where the pictures of a page go ---------- */
/* the pictures an element holds, each as {say, of} */
function ocPicsOf(e) {
  return sldEl(e).reduce(function (all, p) {
    return all.concat(sldHeld(p).pics);
  }, []);
}
/* A section's pictures: by the element that holds them, and the pictures that stand on their own. A part that has a
   line of its own in the section shows its pictures there, and not under its parent as well. */
function ocSectionPics(c, pick, pid) {
  var E = pick ? xPicked(pick) : elemsOf(c),
    own = pick ? E.pics : c.kind === 'board' ? ordSort(imgsIn(E.ctx), pid ? ordAts(pid) : {}) : [],
    all = E.items.concat(E.notes).filter(sldMayLeave),
    line = {},
    by = {};
  all.forEach(function (e) {
    line[e.id] = 1;
  });
  SLD.may = function (r) {
    return !line[r.id] && sldPartMayLeave(r);
  };
  all.forEach(function (e) {
    by[e.id] = ocPicsOf(e);
  });
  return {
    by: by,
    own: own.reduce(function (all, m) {
      return all.concat(ocPicsOf(m));
    }, []),
  };
}
/* a note's words without the names of its pictures, which come right after it */
function ocUnsaid(text, pics) {
  var left = pics.map(function (p) {
    return p.say;
  });
  if (!left.length) return text;
  return String(text)
    .split('\n')
    .filter(function (l) {
      var at = left.indexOf(l.trim());
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function ocPicBlocks(list) {
  return (list || []).map(function (p) {
    return { pic: p };
  });
}
/* A picture inside a note follows the note. One inside an item follows the table of items. The section's own
   pictures come last. */
function ocWithPics(B, pid) {
  var out = [],
    cur = null,
    level = 0,
    end = function () {
      if (cur) out = out.concat(ocPicBlocks(cur.own));
      cur = null;
    };
  B.forEach(function (b) {
    if (b.h && b.h <= level) end();
    if (b.cid || b.pick) {
      cur = ocSectionPics(cById(b.cid), b.pick, pid);
      level = b.h;
    }
    var pics = function (tag) {
      return (cur && cur.by[tag.slice(2)]) || [];
    };
    if (!cur || !b.ids || !b.ids.some((tag) => pics(tag).length)) return out.push(b);
    if (b.table) {
      out.push(b);
      b.ids.forEach(function (tag) {
        out = out.concat(ocPicBlocks(pics(tag)));
      });
      return;
    }
    var from = 0,
      said = b.ul.map(function (t, k) {
        return ocUnsaid(t, pics(b.ids[k]));
      });
    b.ids.forEach(function (tag, k) {
      if (!pics(tag).length && k < b.ids.length - 1) return;
      out.push({ ul: said.slice(from, k + 1), ids: b.ids.slice(from, k + 1) });
      out = out.concat(ocPicBlocks(pics(tag)));
      from = k + 1;
    });
  });
  end();
  return out;
}
/* inside the export, after what may not leave the app is taken out of view */
var ocfBlocks = xBlocks;
xBlocks = function (scope) {
  var B = ocfBlocks.apply(this, arguments);
  if (!OCP.want || !Array.isArray(B)) return B;
  B = B.map(ocItemLinks);
  try {
    return ocWithPics(B, scope.kind === 'page' ? scope.id : '');
  } finally {
    SLD.may = null;
  }
};

/* ---------- the picture in the file ---------- */
/* what is said of a picture to someone who cannot see it */
function ocPicSay(p) {
  return String(p.say || 'Picture').replace(/^Picture: /, '');
}
/* its size in points: as wide as the text at most, 300 high at most, and a small one stays small */
function ocPicSize(f, wide) {
  var k = Math.min(wide / f.w, 300 / f.h, 0.75);
  return { w: f.w * k, h: f.h * k };
}
function ocWordPic(p, n) {
  var z = ocPicSize(p.file, 451),
    size = 'cx="' + Math.round(z.w * 12700) + '" cy="' + Math.round(z.h * 12700) + '"',
    A = 'http://schemas.openxmlformats.org/drawingml/2006/',
    named = 'id="' + n + '" name="Picture ' + n + '" descr="' + ocX(ocPicSay(p)) + '"';
  return (
    '<w:r><w:drawing><wp:inline xmlns:wp="' +
    A +
    `wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr ${named}/>` +
    `<a:graphic xmlns:a="${A}main"><a:graphicData uri="${A}picture"><pic:pic xmlns:pic="${A}picture">` +
    `<pic:nvPicPr><pic:cNvPr ${named}/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="pic${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    '</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
  );
}
/* the relationships of a Word part: its pictures as pic1, pic2 and its links as link1, link2 */
function ocWordRels(pics, urls) {
  var rel = function (id, type, to) {
    return `<Relationship Id="${id}" Type="${OC_REL}/${type}" Target="${ocX(to)}"`;
  };
  return pics
    .map(function (p, i) {
      return rel('pic' + (i + 1), 'image', 'media/picture' + (i + 1) + '.' + p.file.ext) + '/>';
    })
    .concat(
      urls.map(function (u, i) {
        return rel('link' + (i + 1), 'hyperlink', u) + ' TargetMode="External"/>';
      }),
    )
    .join('');
}

/* ---------- PDF ---------- */
/* the colour of a link, and back to black */
var PDF_LINK = ['0.043 0.341 0.816 rg', '0 g'];
/* the line under a link */
function pdfUnder(l) {
  var y = (l.y - l.size * 0.12).toFixed(2);
  return `0.043 0.341 0.816 RG 0.5 w ${l.x0.toFixed(2)} ${y} m ${l.x1.toFixed(2)} ${y} l S 0 G`;
}
function pdfLinkObj(l, more) {
  var box = [l.x0, l.y - l.size * 0.25, l.x1, l.y + l.size * 0.95].map(function (v) {
    return v.toFixed(2);
  });
  return (
    `<< /Type /Annot /Subtype /Link /Rect [${box.join(' ')}] /Border [0 0 0] /F 4${more || ''} ` +
    `/A << /S /URI /URI (${l.url.replace(/[\\()]/g, '\\$&')}) >> >>`
  );
}
function pdfAnnots(ns) {
  return ns.length ? ' /Annots [' + ns.map((n) => n + ' 0 R').join(' ') + ']' : '';
}
function pdfPicNames(ns) {
  return ns.length ? ' /XObject << ' + ns.map((n, i) => '/Im' + (i + 1) + ' ' + n + ' 0 R').join(' ') + ' >>' : '';
}
/* A JPEG goes in as it is. Anything else goes in as its colours, packed without loss, so a drawing stays sharp. */
function pdfPic(f) {
  var dict = function (w, hh, filter) {
    return `/Type /XObject /Subtype /Image /Width ${w} /Height ${hh} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${filter}`;
  };
  if (f.ext === 'jpeg') return Promise.resolve({ dict: dict(f.w, f.h, 'DCTDecode'), bytes: f.bytes });
  return createImageBitmap(new Blob([f.bytes], { type: 'image/' + f.ext })).then(function (im) {
    var cv = document.createElement('canvas'),
      g = cv.getContext('2d');
    cv.width = f.w;
    cv.height = f.h;
    g.drawImage(im, 0, 0);
    var px = g.getImageData(0, 0, f.w, f.h).data,
      rgb = new Uint8Array(f.w * f.h * 3);
    for (var i = 0, o = 0; i < px.length; i += 4) {
      rgb[o++] = px[i];
      rgb[o++] = px[i + 1];
      rgb[o++] = px[i + 2];
    }
    return pdfDeflate(rgb).then(function (z) {
      if (z) return { dict: dict(f.w, f.h, 'FlateDecode'), bytes: z };
      return slpBlob(cv, 'image/jpeg')
        .then((b) => b.arrayBuffer())
        .then((a) => ({ dict: dict(f.w, f.h, 'DCTDecode'), bytes: new Uint8Array(a) }));
    });
  });
}
/* the file: a header, each object, and the table of where they are. An object is its text, or {dict, bytes}. */
function pdfBytes(version, objs, trailer) {
  var parts = [],
    len = 0,
    add = function (bytes) {
      parts.push(bytes);
      len += bytes.length;
    },
    off = [];
  add(pdfAscii('%PDF-' + version + '\n%\u00e2\u00e3\u00cf\u00d3\n'));
  objs.forEach(function (o, i) {
    off.push(len);
    if (typeof o === 'string') return add(pdfAscii(i + 1 + ' 0 obj\n' + o + '\nendobj\n'));
    add(pdfAscii(i + 1 + ' 0 obj\n<< ' + o.dict + ' /Length ' + o.bytes.length + ' >>\nstream\n'));
    add(o.bytes);
    add(pdfAscii('\nendstream\nendobj\n'));
  });
  var size = objs.length + 1,
    at = len;
  add(
    pdfAscii(
      `xref\n0 ${size}\n0000000000 65535 f \n` +
        off.map((o) => ('000000000' + o).slice(-10) + ' 00000 n \n').join('') +
        `trailer\n<< /Size ${size} ${trailer} >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  var all = new Uint8Array(len),
    to = 0;
  parts.forEach(function (p) {
    all.set(p, to);
    to += p.length;
  });
  return all;
}

/* ---------- the pictures are read, and then the file is made ---------- */
function ocReadPics(B, recs, fmt) {
  return Promise.all(
    B.map(function (b) {
      if (!b.pic) return b;
      return Promise.resolve()
        .then(() => slpRead(b.pic, recs))
        .then(function (f) {
          b.pic.file = f;
          return fmt === 'pdf' ? pdfPic(f) : null;
        })
        .then(
          function (x) {
            b.pic.pdf = x;
            return b;
          },
          () => ({ p: b.pic.say }),
        );
    }),
  );
}
var ocfFile = officeFile;
officeFile = function (scope, fmt) {
  if (fmt === 'pptx') return ocfFile.apply(this, arguments);
  var was = SLP.recs,
    recs = (SLP.recs = []),
    B;
  OCP.want = true;
  try {
    B = xBlocks(scope);
  } finally {
    OCP.want = false;
    SLP.recs = was;
  }
  return ocReadPics(B, recs, fmt).then(function (ready) {
    return officeOf(ready, xName(scope), fmt);
  });
};
