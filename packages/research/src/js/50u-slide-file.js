/* ---------- the shapes of a slide in the PowerPoint file (spec/53). ----------
   Each thing read off a slide (50t) is written as a shape of its own (ECMA-376 PresentationML). */
/* a link keeps the colour of the theme, not PowerPoint's blue */
var PPT_INK =
  '<a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr ' +
  'xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst>';
function pptEmu(v) {
  return Math.round(v * 9525);
}
function pptFill(c) {
  return c ? '<a:solidFill><a:srgbClr val="' + c + '"/></a:solidFill>' : '<a:noFill/>';
}
function pptFrame(r, tag, turn) {
  return (
    `<${tag}:xfrm${turn || ''}><a:off x="${pptEmu(r.x)}" y="${pptEmu(r.y)}"/>` +
    `<a:ext cx="${Math.max(0, pptEmu(r.w))}" cy="${Math.max(0, pptEmu(r.h))}"/></${tag}:xfrm>`
  );
}
function pptRunXml(r, F) {
  var look =
    `lang="en-GB" sz="${Math.max(100, Math.round(r.sz * 100))}" b="${r.b ? 1 : 0}" i="${r.i ? 1 : 0}" dirty="0"`,
    /* a line has its letters in their order: colour, then font, then link */
    link = r.href ? `<a:hlinkClick r:id="rId${F.first + F.links.push(r.href)}">${PPT_INK}</a:hlinkClick>` : '',
    pr = pptFill(r.c) + `<a:latin typeface="${r.f}"/><a:cs typeface="${r.f}"/>` + link;
  return r.t
    .split('\n')
    .map(function (t) {
      return t ? `<a:r><a:rPr ${look}>${pr}</a:rPr><a:t>${ocX(t)}</a:t></a:r>` : '';
    })
    .join('<a:br/>');
}
/* a paragraph; its bullet hangs in the room to the left, as on the screen */
function pptParaXml(p, F) {
  var sz = p.runs[0].sz,
    hang = p.bullet || p.num ? pptEmu((sz / 0.75) * 1.3) : 0,
    left = hang + pptEmu((sz / 0.75) * 1.3 * p.lvl),
    mark = p.bullet
      ? '<a:buFont typeface="Arial"/><a:buChar char="\u2022"/>'
      : p.num
        ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"${p.num > 1 ? ` startAt="${p.num}"` : ''}/>`
        : '<a:buNone/>';
  return (
    `<a:p><a:pPr marL="${left}" indent="${-hang}" algn="${p.al}"><a:lnSpc><a:spcPct val="${Math.round((p.lh / 1.17) * 100000)}"/></a:lnSpc>` +
    `<a:spcBef><a:spcPts val="${p.before * 100}"/></a:spcBef>` +
    (hang ? `<a:buClr><a:srgbClr val="${F.accent}"/></a:buClr>` : '') +
    mark +
    '</a:pPr>' +
    p.runs
      .map(function (r) {
        return pptRunXml(r, F);
      })
      .join('') +
    '</a:p>'
  );
}
function pptTextXml(s0, id, name, F) {
  var r = Object.assign({}, s0),
    p0 = s0.paras[0],
    hang = p0 && (p0.bullet || p0.num) && !s0.fill ? (p0.runs[0].sz / 0.75) * 1.3 : 0,
    pad = s0.pad.map(pptEmu);
  /* the box starts where the bullet is */
  r.x -= hang;
  r.w += hang;
  var shape = s0.round && s0.fill ? 'roundRect' : 'rect',
    av =
      shape === 'rect'
        ? '<a:avLst/>'
        : `<a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round((s0.round / Math.min(r.w, r.h)) * 100000))}"/></a:avLst>`;
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr${s0.fill ? '' : ' txBox="1"'}/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${pptFrame(r, 'a')}<a:prstGeom prst="${shape}">${av}</a:prstGeom>${pptFill(s0.fill)}<a:ln><a:noFill/></a:ln></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="${pad[0]}" tIns="${pad[1]}" rIns="${pad[2]}" bIns="${pad[3]}" anchor="t"><a:normAutofit/></a:bodyPr><a:lstStyle/>` +
    (s0.paras
      .map(function (p) {
        return pptParaXml(p, F);
      })
      .join('') || '<a:p><a:endParaRPr lang="en-GB"/></a:p>') +
    '</p:txBody></p:sp>'
  );
}
function pptTableXml(s0, id, name, F) {
  var edge =
    ['L', 'R', 'T']
      .map(function (k) {
        return `<a:ln${k} w="0"><a:noFill/></a:ln${k}>`;
      })
      .join('') + `<a:lnB w="9525">${pptFill(s0.line)}</a:lnB>`;
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${name}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    pptFrame(s0, 'p') +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>' +
    s0.cols
      .map(function (w) {
        return `<a:gridCol w="${pptEmu(w)}"/>`;
      })
      .join('') +
    '</a:tblGrid>' +
    s0.rows
      .map(function (r) {
        return (
          `<a:tr h="${pptEmu(r.h)}">` +
          s0.cols
            .map(function (w, i) {
              var paras = r.cells[i] || [];
              return (
                '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>' +
                (paras
                  .map(function (p) {
                    return pptParaXml(p, F);
                  })
                  .join('') || '<a:p><a:endParaRPr lang="en-GB" sz="1200"/></a:p>') +
                `</a:txBody><a:tcPr marL="76200" marR="76200" marT="45720" marB="45720">${edge}<a:noFill/></a:tcPr></a:tc>`
              );
            })
            .join('') +
          '</a:tr>'
        );
      })
      .join('') +
    '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
  );
}
/* A picture. One that fills its box is cut at its sides, as on the screen. One that does not is shown whole. */
function pptPicXml(s0, id, name, rel) {
  var f = s0.pic.file,
    k = f.w / f.h / (s0.w / s0.h),
    r = Object.assign({}, s0),
    crop = '';
  if (s0.cut && Math.abs(k - 1) > 0.01) {
    var side = Math.round((1 - (k > 1 ? 1 / k : k)) * 50000);
    crop = k > 1 ? `<a:srcRect l="${side}" r="${side}"/>` : `<a:srcRect t="${side}" b="${side}"/>`;
  } else if (!s0.cut) {
    r.w = k > 1 ? s0.w : s0.w * k;
    r.h = k > 1 ? s0.h / k : s0.h;
    r.x += (s0.w - r.w) / 2;
    r.y += (s0.h - r.h) / 2;
  }
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}" descr="${ocX(s0.pic.say.replace(/^Picture: /, ''))}"/>` +
    '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
    `<p:blipFill><a:blip r:embed="${rel}"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${pptFrame(r, 'a')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
}
function pptLinkXml(s0, id, name) {
  var a = s0.a,
    b = s0.b,
    r = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) },
    turn = (b[0] < a[0] ? ' flipH="1"' : '') + (b[1] < a[1] ? ' flipV="1"' : ''),
    end = '" w="med" len="med"/>';
  return (
    `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
    `<p:spPr>${pptFrame(r, 'a', turn)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="38100">${pptFill(s0.c)}` +
    `<a:headEnd type="${s0.from ? 'triangle' : 'none'}${end}<a:tailEnd type="${s0.to ? 'triangle' : 'none'}${end}</a:ln></p:spPr></p:cxnSp>`
  );
}
/* the quiet shape of a theme (97f) */
function pptDeco(theme, accent, id) {
  var at = {
    night: { x: 1000, y: 460, w: 460, h: 460, c: '1D2140', round: true },
    poster: { x: 0, y: 702, w: 1280, h: 18 },
    journal: { x: 64, y: 30, w: 1152, h: 3 },
    forest: { x: 0, y: 0, w: 18, h: 720 },
  }[theme];
  if (!at) return '';
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Theme"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${pptFrame(at, 'a')}` +
    `<a:prstGeom prst="${at.round ? 'ellipse' : 'rect'}"><a:avLst/></a:prstGeom>${pptFill(at.c || accent)}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`
  );
}
/* One slide. Its things get names that are the same on the slide before, so PowerPoint's Morph finds them. */
function pptSlide(s0, before, ns, grp) {
  var F = s0.face,
    id = 10,
    pics = ocPicked(s0),
    had = {},
    glide = F.go === 'glide';
  /* the links in the words come after the layout and the pictures in the slide's list of files */
  F.links = [];
  F.first = 1 + pics.length;
  if (glide && before && before.face)
    before.face.shapes.forEach(function (x) {
      had[x.kind + x.key] = 1;
    });
  var body = F.shapes
    .map(function (x) {
      var k = x.kind === 'pic' ? pics.indexOf(x.pic) : 0;
      x.id = id++;
      x.stays = glide && !!x.key && !!had[x.kind + x.key];
      var name = x.key && glide ? '!!' + ocX(x.key) : { text: 'Words', table: 'Table', pic: 'Picture', link: 'Link' }[x.kind] + ' ' + x.id;
      if (x.kind === 'table') return pptTableXml(x, x.id, name, F);
      if (x.kind === 'pic' && k >= 0) {
        x.words = false;
        return pptPicXml(x, x.id, name, 'rId' + (2 + k));
      }
      if (x.kind === 'link') {
        var out = pptLinkXml(x, x.id, name);
        if (!x.say) return out;
        x.sayId = id++;
        var w = x.say.w + 24;
        return (
          out +
          pptTextXml(
            {
              x: x.say.x - 12,
              y: x.say.y,
              w: w,
              h: x.say.h,
              pad: [0, 0, 0, 0],
              paras: [{ runs: [x.say.run], al: 'ctr', lh: 1.17, before: 0, lvl: 0 }],
            },
            x.sayId,
            'Link words ' + x.sayId,
            F,
          )
        );
      }
      /* a picture that could not be read: its name, where it would be */
      x.words = x.kind === 'pic';
      if (x.words)
        x = Object.assign({}, x, {
          pad: [0, 0, 0, 0],
          paras: [
            { runs: [{ t: x.pic.say, sz: 15, c: F.ink, f: 'Arial' }], al: 'l', lh: 1.3, before: 0, lvl: 0 },
          ],
        });
      return pptTextXml(x, x.id, name, F);
    })
    .join('');
  return (
    OC_XML +
    `<p:sld${ns}><p:cSld><p:bg><p:bgPr>${pptFill(F.bg)}<a:effectLst/></p:bgPr></p:bg><p:spTree>${grp}${pptDeco(F.theme, F.accent, 2)}${body}</p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    pptTurn(F.go) +
    pptTiming(F) +
    '</p:sld>'
  );
}
