/* Drawing a PDF page, part 2 (spec/47): runs the page's own drawing orders, one after another, on a canvas (89zzw). */
function pdState() {
  var gray = { n: 1, to: pdRgb };
  return {
    fs: gray,
    ss: gray,
    fc: [0, 0, 0],
    sc: [0, 0, 0],
    fa: 1,
    sa: 1,
    font: null,
    face: '',
    size: 1,
    tc: 0,
    tw: 0,
    th: 1,
    tl: 0,
    rise: 0,
    mode: 0,
  };
}
function pdCss(c, a) {
  return 'rgba(' + c.join(',') + ',' + a + ')';
}
/* the width of a letter in one of the three typefaces, at 100 px */
function pdWide(g, face, ch) {
  var m = PD.seen[face] || (PD.seen[face] = {});
  return m[ch] == null ? (m[ch] = g.measureText(ch).width) : m[ch];
}
/* a run of letters. Each is set where the file puts it, and drawn as wide as the file says it is. */
function pdWords(g, st, tx, str) {
  var f = st.font;
  if (!f) return;
  g.save();
  g.font = st.face;
  g.fillStyle = pdCss(st.fc, st.fa);
  g.strokeStyle = pdCss(st.sc, st.sa);
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (f.bytes === 2 && i + 1 < str.length) code = (code << 8) | str.charCodeAt(++i);
    var ch = rdChar(f, code),
      wide = pdWide(g, st.face, ch) / 100,
      /* a file that uses a standard typeface may leave its widths out */
      w = f.w[code] != null ? f.w[code] / 1000 : f.bytes === 1 && !Object.keys(f.w).length ? wide : f.dw / 1000,
      has = ch.trim() ? wide : 0;
    if (has && st.mode !== 3 && st.mode !== 7) {
      var k = w && Math.abs(w - has) > 0.02 ? Math.min(1.6, Math.max(0.5, w / has)) : 1;
      g.save();
      g.transform.apply(g, tx.tm);
      g.transform((st.size * st.th * k) / 100, 0, 0, -st.size / 100, 0, st.rise);
      if (st.mode === 1) g.strokeText(ch, 0, 0);
      else g.fillText(ch, 0, 0);
      g.restore();
    }
    tx.tm = rdMul([1, 0, 0, 1, (w * st.size + st.tc + (code === 32 && f.bytes === 1 ? st.tw : 0)) * st.th, 0], tx.tm);
  }
  g.restore();
}
/* the settings a page keeps by name: how clear things are, and how thick lines are */
function pdGs(P, g, st, res, name) {
  var e = rdGet(P, (rdGet(P, (rdGet(P, res) || {}).ExtGState) || {})[name]) || {};
  if (typeof rdGet(P, e.ca) === 'number') st.fa = rdGet(P, e.ca);
  if (typeof rdGet(P, e.CA) === 'number') st.sa = rdGet(P, e.CA);
  if (typeof e.LW === 'number') g.lineWidth = e.LW;
}
function pdTint(c, rgb) {
  var o = pdCanvas(c.width, c.height),
    g = o.getContext('2d');
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = pdCss(rgb, 1);
  g.fillRect(0, 0, o.width, o.height);
  return o;
}
function pdDo(P, g, st, res, fonts, name, depth) {
  var x = (rdGet(P, (rdGet(P, res) || {}).XObject) || {})[name],
    rec = x && x.r != null ? P.O[x.r] : null;
  if (!rec || !rec.v) return;
  if (rdName(rec.v.Subtype) === 'Form') {
    if (!rec.dec || depth > 4) return;
    g.save();
    if (Array.isArray(rec.v.Matrix)) g.transform.apply(g, rec.v.Matrix.map(Number));
    var b = rdGet(P, rec.v.BBox);
    if (Array.isArray(b)) {
      g.beginPath();
      g.rect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      g.clip();
    }
    pdRun(P, g, rec.dec, rec.fonts || fonts, rec.v.Resources || res, Object.assign({}, st), depth + 1);
    g.restore();
    return;
  }
  var c = P.pics[x.r];
  g.save();
  g.globalAlpha = st.fa;
  /* a picture fills one unit, upside down to the page's own space */
  g.transform(1, 0, 0, -1, 0, 1);
  if (c) g.drawImage(c.stencil ? pdTint(c, st.fc) : c, 0, 0, 1, 1);
  g.restore();
}
/* sets a colour from the numbers before the order. fill: for fills and words, not lines */
function pdInk(P, st, op, a, res) {
  var fill = op === op.toLowerCase(),
    k = op.toLowerCase(),
    n = { g: 1, rg: 3, k: 4 }[k],
    sp = fill ? 'fs' : 'ss',
    c = fill ? 'fc' : 'sc';
  if (n) st[sp] = { n: n, to: pdRgb };
  if (k === 'cs') {
    st[sp] = pdSpace(P, a[0], res);
    st[c] = [0, 0, 0];
    return;
  }
  var nums = a.filter(function (x) {
    return typeof x === 'number';
  });
  /* a pattern is not drawn: a pale grey stands in for it */
  st[c] = st[sp].to && nums.length ? st[sp].to(nums) : [225, 225, 225];
}
function pdPath(g, op, a, at) {
  if (op === 'm') g.moveTo(a[0], a[1]);
  else if (op === 'l') g.lineTo(a[0], a[1]);
  else if (op === 'c') g.bezierCurveTo(a[0], a[1], a[2], a[3], a[4], a[5]);
  else if (op === 'v') g.bezierCurveTo(at[0], at[1], a[0], a[1], a[2], a[3]);
  else if (op === 'y') g.bezierCurveTo(a[0], a[1], a[2], a[3], a[2], a[3]);
  else if (op === 'h') g.closePath();
  else if (op === 're') {
    g.rect(a[0], a[1], a[2], a[3]);
    return [a[0], a[1]];
  }
  return a.length > 1 ? a.slice(-2) : at;
}
/* paints the path so far, then uses it as the window for what follows when the page asked for that */
function pdPaint(g, st, op, clip) {
  var odd = /\*/.test(op) ? 'evenodd' : 'nonzero';
  if (/[sb]/.test(op)) g.closePath();
  if (/[fFbB]/.test(op)) {
    g.fillStyle = pdCss(st.fc, st.fa);
    g.fill(odd);
  }
  if (/[sSbB]/.test(op)) {
    g.strokeStyle = pdCss(st.sc, st.sa);
    var t = g.getTransform(),
      w = g.lineWidth,
      k = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) || 1;
    /* a hairline is still one pixel wide */
    g.lineWidth = Math.max(w, 1 / k);
    g.stroke();
    g.lineWidth = w;
  }
  if (clip) g.clip(clip);
  g.beginPath();
}
function pdText(P, g, st, tx, op, a, look) {
  var move = function (x, y) {
    tx.lm = rdMul([1, 0, 0, 1, x, y], tx.lm);
    tx.tm = tx.lm.slice();
  };
  var show = function (v) {
    if (v && v.s != null) pdWords(g, st, tx, v.s);
  };
  if (op === 'BT') tx.tm = tx.lm = [1, 0, 0, 1, 0, 0];
  else if (op === 'Tf') {
    look(rdName(a[0]));
    st.size = +a[1] || 1;
  } else if (op === 'Tc') st.tc = +a[0] || 0;
  else if (op === 'Tw') st.tw = +a[0] || 0;
  else if (op === 'Tz') st.th = (+a[0] || 100) / 100;
  else if (op === 'TL') st.tl = +a[0] || 0;
  else if (op === 'Ts') st.rise = +a[0] || 0;
  else if (op === 'Tr') st.mode = a[0] | 0;
  else if (op === 'Td') move(+a[0] || 0, +a[1] || 0);
  else if (op === 'TD') {
    st.tl = -(+a[1] || 0);
    move(+a[0] || 0, +a[1] || 0);
  } else if (op === 'Tm' && a.length >= 6) {
    tx.lm = a.slice(-6).map(Number);
    tx.tm = tx.lm.slice();
  } else if (op === 'T*') move(0, -st.tl);
  else if (op === 'Tj') show(a[0]);
  else if (op === "'") {
    move(0, -st.tl);
    show(a[0]);
  } else if (op === '"') {
    st.tw = +a[0] || 0;
    st.tc = +a[1] || 0;
    move(0, -st.tl);
    show(a[2]);
  } else if (op === 'TJ')
    (Array.isArray(a[0]) ? a[0] : []).forEach(function (x) {
      if (typeof x === 'number') tx.tm = rdMul([1, 0, 0, 1, (-x / 1000) * st.size * st.th, 0], tx.tm);
      else show(x);
    });
}
var PD_TEXT = /^(BT|T[fcwzLsrdDmjJ*]|'|")$/,
  PD_PATH = /^(m|l|c|v|y|h|re)$/,
  PD_PAINT = /^(S|s|f|F|f\*|B|B\*|b|b\*|n)$/,
  PD_INK = /^(g|G|rg|RG|k|K|cs|CS|sc|SC|scn|SCN)$/;
function pdRun(P, g, s_, fonts, res, st, depth) {
  var tx = { tm: [1, 0, 0, 1, 0, 0], lm: [1, 0, 0, 1, 0, 0] },
    F = rdGet(P, (rdGet(P, res) || {}).Font) || {},
    stack = [],
    ops = [],
    at = [0, 0],
    clip = '',
    p = 0;
  var look = function (n) {
    st.font = fonts[n] || null;
    st.face = (F[n] && F[n].r != null && P.fonts['f' + F[n].r]) || pdFace(P, F[n]);
  };
  g.beginPath();
  for (;;) {
    var t = rdTok(s_, p);
    if (!t) break;
    p = t.p;
    var v = t.v;
    if (v && (v.op === '[' || v.op === '<<')) {
      var o = rdObj(s_, p - v.op.length);
      if (!o) break;
      ops.push(o.v);
      p = o.p;
      continue;
    }
    if (!v || v.op == null || v.op === ']' || v.op === '>>') {
      ops.push(v);
      continue;
    }
    var op = v.op,
      a = ops;
    ops = [];
    if (PD_TEXT.test(op)) pdText(P, g, st, tx, op, a, look);
    else if (PD_PATH.test(op)) at = pdPath(g, op, a, at);
    else if (PD_PAINT.test(op)) {
      pdPaint(g, st, op, clip);
      clip = '';
    } else if (PD_INK.test(op)) pdInk(P, st, op.replace(/n$|N$/, ''), a, res);
    else if (op === 'W') clip = 'nonzero';
    else if (op === 'W*') clip = 'evenodd';
    else if (op === 'q') {
      g.save();
      stack.push(Object.assign({}, st));
    } else if (op === 'Q' && stack.length) {
      g.restore();
      st = stack.pop();
    } else if (op === 'cm' && a.length >= 6) g.transform.apply(g, a.slice(-6).map(Number));
    else if (op === 'w') g.lineWidth = +a[0] || 0;
    else if (op === 'J') g.lineCap = ['butt', 'round', 'square'][a[0] | 0] || 'butt';
    else if (op === 'j') g.lineJoin = ['miter', 'round', 'bevel'][a[0] | 0] || 'miter';
    else if (op === 'd') g.setLineDash(Array.isArray(a[0]) ? a[0].map(Number) : []);
    else if (op === 'gs') pdGs(P, g, st, res, rdName(a[0]));
    else if (op === 'Do') pdDo(P, g, st, res, fonts, rdName(a[0]), depth);
    else if (op === 'BI') {
      var e = s_.slice(p).search(/\sEI[\s]/);
      p = e < 0 ? s_.length : p + e + 4;
    }
  }
  /* a page that opens more than it closes leaves nothing behind */
  while (stack.length) {
    g.restore();
    stack.pop();
  }
}
